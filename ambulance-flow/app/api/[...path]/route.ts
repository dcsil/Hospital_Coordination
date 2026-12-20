import { edService } from '@/lib/live-ed-service';
import { hospitalPredictions } from '@/lib/hospital-offload';
import { roadService } from '@/lib/road-travel';
import { originSchema } from '@/lib/patient-journey';
import { z } from 'zod';
import { advance, choices, compare, createRun, decide, forecast, metrics, record, setCapacity, injectEmergency, type Run } from '@/lib/simulation';
import { configSchema, controlSchema } from '@/lib/validation';
import { store } from '@/lib/store';

export const dynamic = 'force-dynamic';
const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }

async function load(id: string): Promise<Run> {
  const state = await store.getRunState(id);
  if (!state) throw new HttpError(404, 'Simulation not found.');
  const run: Run = JSON.parse(state);
  if (run.modelVersion !== 4) throw new HttpError(409, 'This saved run uses an older hospital model. Start a new scenario.');
  return attachEd(run);
}
async function attachEd(run: Run) { run.liveEd = await edService.get(); run.liveEdEvaluatedAt = new Date().toISOString(); return run; }
async function save(run: Run, expected: number, previousSequence: number) {
  const pending = run.events.filter(e => e.sequence > previousSequence);
  run.events = run.events.slice(-80);
  run.revision = expected + 1;
  const updatedAt = new Date().toISOString();
  const saved = await store.saveRun({
    id: run.id, expected, revision: run.revision, status: run.status, updatedAt,
    state: JSON.stringify(run),
    pending: pending.map(e => ({ id: `${run.id}:${e.sequence}`, run_id: run.id, sequence: e.sequence, payload: JSON.stringify(e) })),
  });
  if (!saved) throw new HttpError(409, 'The run changed in another tab. Refreshing its state; retry your action.');
}
async function handle(request: Request) {
  const url = new URL(request.url); const p = url.pathname.replace(/^\/api\//, '').split('/'); const method = request.method;
  if (method === 'POST' && request.headers.get('origin') && request.headers.get('origin') !== url.origin) throw new HttpError(403, 'Cross-origin write requests are not allowed.');
  if(method==='GET' && p[0]==='ed-data')return json({snapshot:await edService.get(),evaluatedAt:new Date().toISOString()});
  if(method==='GET' && p[0]==='hospitals'){const snapshot=await edService.get();const evaluatedAt=new Date().toISOString();return json({hospitals:hospitalPredictions(snapshot,evaluatedAt),evaluatedAt});}
  if(method==='GET' && p[0]==='travel'){const parsed=originSchema.safeParse({lat:url.searchParams.has('lat')?Number(url.searchParams.get('lat')):NaN,lng:url.searchParams.has('lng')?Number(url.searchParams.get('lng')):NaN});if(!parsed.success)return json({error:'Provide valid Toronto coordinates.'},400);return json(await roadService.get(parsed.data));}
  if (p[0] === 'health') return json({ ok: true, mode: 'simulation', storage: process.env.DATABASE_URL ? 'postgres' : 'memory', travelSource:'Estimated simulation travel' });
  if (method === 'GET' && p[0] === 'scenarios') {
    if (p[1]) { const row = await store.getScenario(p[1]); if (!row) throw new HttpError(404, 'Scenario not found.'); return json({ ...row, config: JSON.parse(row.config) }); }
    const rows = await store.listScenarios(); return json(rows.map(r => ({ ...r, config: JSON.parse(r.config) })));
  }
  if (method === 'POST' && p[0] === 'scenarios') { const config = configSchema.parse(await request.json()); const id = crypto.randomUUID(); await store.insertScenario({ id, name: config.name, config: JSON.stringify(config), created_at: new Date().toISOString() }); return json({ id, config }, 201); }
  if (method === 'GET' && p[0] === 'evaluations') { const rows = await store.listEvaluations(); return json(rows.map(r => ({ ...r, result: JSON.parse(r.result) }))); }
  if (method === 'POST' && p[0] === 'runs' && p[1] === 'compare') {
    const body = z.object({ config: configSchema, seeds: z.array(z.number().int().min(0).max(2147483647)).min(3).max(10).refine(s => new Set(s).size === s.length, 'Use distinct seeds.') }).parse(await request.json());
    const liveEd=await edService.get();const liveEdEvaluatedAt=new Date().toISOString();const result = compare(body.config, body.seeds,{liveEd,liveEdEvaluatedAt}); result.id = crypto.randomUUID(); result.createdAt = new Date().toISOString();
    await store.insertEvaluation({ id: result.id, name: body.config.name, result: JSON.stringify(result), created_at: result.createdAt, model_version: 4 });
    return json(result);
  }
  if (p[0] === 'runs' && !p[1]) {
    if (method === 'GET') return json(await store.listRuns());
    const body = z.object({ scenarioId: z.string().min(1) }).parse(await request.json());
    const s = await store.getScenario(body.scenarioId); if (!s) throw new HttpError(404, 'Scenario not found.');
    const run = await attachEd(createRun(configSchema.parse(JSON.parse(s.config)), crypto.randomUUID(), body.scenarioId));
    await store.insertRun(
      { id: run.id, scenario_id: run.scenarioId, name: run.config.name, status: run.status, state: JSON.stringify(run), revision: 0, created_at: run.createdAt, updated_at: run.createdAt, model_version: 4 },
      { id: `${run.id}:1`, run_id: run.id, sequence: 1, payload: JSON.stringify(run.events[0]) },
    );
    return json(run, 201);
  }
  if (p[0] === 'runs' && p[1]) {
    const run = await load(p[1]);
    if (method === 'GET') {
      if (p[2] === 'state') return json(run);
      if (p[2] === 'metrics') return json(metrics(run));
      if (p[2] === 'predictions') return json(run.hospitals.map(h => ({ hospitalId: h.id, horizons: [15, 30, 60].map(minutes => ({ minutes, ...forecast(run, h, minutes) })) })));
      if (p[2] === 'choices') { const id = url.searchParams.get('ambulanceId'); if (!id || !run.ambulances.some(a => a.id === id)) throw new HttpError(404, 'Ambulance not found.'); return json(choices(run, id)); }
      if (p[2] === 'events') { const payloads = await store.listEventPayloads(run.id); return json(payloads.map(x => JSON.parse(x))); }
      if (p[2] === 'export') { const payloads = await store.listEventPayloads(run.id); return json({ ...run, events: payloads.map(x => JSON.parse(x)), metrics: metrics(run), methodology: 'Synthetic simulation; completed-case metrics exclude unfinished cases. Travel is a distance-based estimate, not road routing.' }); }
    }
    if (method === 'POST' && (p[2] === 'control' || p[2] === 'decisions')) {
      const raw = z.object({ revision: z.number().int().min(0) }).passthrough().parse(await request.json()); const revision = raw.revision; const previousSequence = run.sequence; if (revision !== run.revision) throw new HttpError(409, 'Run state changed. Refresh and try again.');
      if (run.status === 'completed' || run.status === 'stopped') throw new HttpError(409, 'This run has ended. Start a new run from its scenario.');
      if (p[2] === 'decisions') { const body = z.object({ ambulanceId: z.string(), hospitalId: z.string() }).parse(raw); decide(run, body.ambulanceId, body.hospitalId); }
      else { const body = controlSchema.parse(raw);
        if (body.action === 'advance') advance(run, body.minutes ?? 1);
        if(body.action==='step'){const paused=run.status==='paused';run.status='running';advance(run,body.minutes??5);if(paused&&run.status==='running')run.status='paused';}
        if (body.action === 'pause') run.status = 'paused';
        if (body.action === 'resume') run.status = 'running';
        if (body.action === 'stop') run.status = 'stopped';
        if (body.action === 'policy') { run.config.policy = z.enum(['nearest', 'coordinated']).parse(body.policy); record(run, 'policy', `Destination policy changed to ${run.config.policy}.`); }
        if (body.action === 'manual') { run.config.manual = z.boolean().parse(body.manual); record(run, 'approval_mode', `Dispatcher approval ${run.config.manual ? 'enabled' : 'disabled'} for simulated cases.`); }
        if (body.action === 'emergency') injectEmergency(run,body.lat!==undefined&&body.lng!==undefined?{lat:body.lat,lng:body.lng}:undefined);
        if (body.action === 'capacity') setCapacity(run, z.string().parse(body.hospitalId), z.number().int().min(0).max(6).parse(body.capacity));
      }
      await save(run, revision, previousSequence); return json(run);
    }
  }
  throw new HttpError(404, 'API endpoint not found.');
}
async function safe(request: Request) { try { return await handle(request); } catch (error) { if (error instanceof z.ZodError) return json({ error: error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ') }, 400); if (error instanceof HttpError) return json({ error: error.message }, error.status); if (error instanceof SyntaxError) return json({ error: 'Invalid JSON request.' }, 400); const message = error instanceof Error ? error.message : 'Unknown error'; if (/not awaiting|constraints|not found/.test(message)) return json({ error: message }, 400); console.error(error); return json({ error: 'Something went wrong. Please try again.' }, 500); } }
export const GET = safe;
export const POST = safe;
