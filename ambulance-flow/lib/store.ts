import { neon } from '@neondatabase/serverless';

// Persistence for simulations, scenarios and evaluations.
// - With DATABASE_URL (Neon Postgres, e.g. from the Vercel Marketplace): stored in Postgres.
// - Without it (local `npm run dev`): kept in memory for the life of the dev server.

export type ScenarioRow = { id: string; name: string; config: string; created_at: string };
export type EvaluationRow = { id: string; name: string; result: string; created_at: string; model_version: number };
export type RunRow = { id: string; scenario_id: string; name: string; status: string; state: string; revision: number; created_at: string; updated_at: string; model_version: number };
export type RunSummary = Pick<RunRow, 'id' | 'scenario_id' | 'name' | 'status' | 'revision' | 'created_at' | 'updated_at'>;
export type EventRow = { id: string; run_id: string; sequence: number; payload: string };

export interface Store {
  getRunState(id: string): Promise<string | null>;
  listRuns(): Promise<RunSummary[]>;
  insertRun(run: RunRow, first: EventRow): Promise<void>;
  /** Saves the state only if the stored revision still equals `expected`; appends `pending` events in the same write. */
  saveRun(args: { id: string; expected: number; state: string; revision: number; status: string; updatedAt: string; pending: EventRow[] }): Promise<boolean>;
  listEventPayloads(runId: string): Promise<string[]>;
  getScenario(id: string): Promise<ScenarioRow | null>;
  listScenarios(): Promise<ScenarioRow[]>;
  insertScenario(row: ScenarioRow): Promise<void>;
  listEvaluations(): Promise<EvaluationRow[]>;
  insertEvaluation(row: EvaluationRow): Promise<void>;
}

// ---------- In-memory (local development) ----------
type MemoryTables = { scenarios: Map<string, ScenarioRow>; runs: Map<string, RunRow>; events: Map<string, EventRow>; evaluations: Map<string, EvaluationRow> };
const g = globalThis as typeof globalThis & { __kineticMemory?: MemoryTables };
const mem: MemoryTables = (g.__kineticMemory ??= { scenarios: new Map(), runs: new Map(), events: new Map(), evaluations: new Map() });
const newestFirst = <T extends Record<string, unknown>>(rows: T[], field: keyof T) => [...rows].sort((a, b) => String(b[field]).localeCompare(String(a[field])));

const memoryStore: Store = {
  async getRunState(id) { return mem.runs.get(id)?.state ?? null; },
  async listRuns() {
    return newestFirst([...mem.runs.values()].filter(r => r.model_version === 4), 'updated_at').slice(0, 50)
      .map(({ id, scenario_id, name, status, revision, created_at, updated_at }) => ({ id, scenario_id, name, status, revision, created_at, updated_at }));
  },
  async insertRun(run, first) { mem.runs.set(run.id, run); mem.events.set(first.id, first); },
  async saveRun({ id, expected, state, revision, status, updatedAt, pending }) {
    const row = mem.runs.get(id);
    if (!row || row.revision !== expected) return false;
    Object.assign(row, { state, revision, status, updated_at: updatedAt });
    for (const e of pending) mem.events.set(e.id, e);
    return true;
  },
  async listEventPayloads(runId) {
    return [...mem.events.values()].filter(e => e.run_id === runId).sort((a, b) => a.sequence - b.sequence).map(e => e.payload);
  },
  async getScenario(id) { return mem.scenarios.get(id) ?? null; },
  async listScenarios() { return newestFirst([...mem.scenarios.values()], 'created_at').slice(0, 100); },
  async insertScenario(row) { mem.scenarios.set(row.id, row); },
  async listEvaluations() { return newestFirst([...mem.evaluations.values()].filter(e => e.model_version === 4), 'created_at').slice(0, 20); },
  async insertEvaluation(row) { mem.evaluations.set(row.id, row); },
};

// ---------- Neon Postgres (deployed) ----------
function postgresStore(url: string): Store {
  const sql = neon(url);
  let ready: Promise<unknown> | null = null;
  const ensure = () => (ready ??= (async () => {
    await sql`CREATE TABLE IF NOT EXISTS scenarios (id text PRIMARY KEY, name text NOT NULL, config text NOT NULL, created_at text NOT NULL)`;
    await sql`CREATE TABLE IF NOT EXISTS simulation_runs (id text PRIMARY KEY, scenario_id text NOT NULL, name text NOT NULL, status text NOT NULL, state text NOT NULL, revision integer NOT NULL, created_at text NOT NULL, updated_at text NOT NULL, model_version integer NOT NULL)`;
    await sql`CREATE TABLE IF NOT EXISTS simulation_events (id text PRIMARY KEY, run_id text NOT NULL, sequence integer NOT NULL, payload text NOT NULL)`;
    await sql`CREATE TABLE IF NOT EXISTS evaluations (id text PRIMARY KEY, name text NOT NULL, result text NOT NULL, created_at text NOT NULL, model_version integer NOT NULL)`;
  })());

  return {
    async getRunState(id) { await ensure(); const rows = await sql`SELECT state FROM simulation_runs WHERE id = ${id}`; return (rows[0]?.state as string | undefined) ?? null; },
    async listRuns() { await ensure(); return (await sql`SELECT id, scenario_id, name, status, revision, created_at, updated_at FROM simulation_runs WHERE model_version = 4 ORDER BY updated_at DESC LIMIT 50`) as RunSummary[]; },
    async insertRun(run, first) {
      await ensure();
      await sql`INSERT INTO simulation_runs (id, scenario_id, name, status, state, revision, created_at, updated_at, model_version) VALUES (${run.id}, ${run.scenario_id}, ${run.name}, ${run.status}, ${run.state}, ${run.revision}, ${run.created_at}, ${run.updated_at}, ${run.model_version})`;
      await sql`INSERT INTO simulation_events (id, run_id, sequence, payload) VALUES (${first.id}, ${first.run_id}, ${first.sequence}, ${first.payload})`;
    },
    async saveRun({ id, expected, state, revision, status, updatedAt, pending }) {
      await ensure();
      // One statement: the state update and its new events commit together, or not at all.
      const pendingJson = JSON.stringify(pending.map(e => ({ sequence: e.sequence, payload: e.payload })));
      const rows = await sql`
        WITH upd AS (
          UPDATE simulation_runs SET state = ${state}, revision = ${revision}, status = ${status}, updated_at = ${updatedAt}
          WHERE id = ${id} AND revision = ${expected} RETURNING id
        ), ins AS (
          INSERT INTO simulation_events (id, run_id, sequence, payload)
          SELECT ${id}::text || ':' || (e->>'sequence'), ${id}::text, (e->>'sequence')::int, e->>'payload'
          FROM upd, jsonb_array_elements(${pendingJson}::jsonb) AS e
          ON CONFLICT (id) DO NOTHING RETURNING 1
        )
        SELECT (SELECT count(*) FROM upd)::int AS changed`;
      return Number((rows[0] as { changed?: number } | undefined)?.changed ?? 0) > 0;
    },
    async listEventPayloads(runId) { await ensure(); const rows = await sql`SELECT payload FROM simulation_events WHERE run_id = ${runId} ORDER BY sequence`; return rows.map(r => String(r.payload)); },
    async getScenario(id) { await ensure(); const rows = await sql`SELECT id, name, config, created_at FROM scenarios WHERE id = ${id}`; return (rows[0] as ScenarioRow | undefined) ?? null; },
    async listScenarios() { await ensure(); return (await sql`SELECT id, name, config, created_at FROM scenarios ORDER BY created_at DESC LIMIT 100`) as ScenarioRow[]; },
    async insertScenario(row) { await ensure(); await sql`INSERT INTO scenarios (id, name, config, created_at) VALUES (${row.id}, ${row.name}, ${row.config}, ${row.created_at})`; },
    async listEvaluations() { await ensure(); return (await sql`SELECT id, name, result, created_at, model_version FROM evaluations WHERE model_version = 4 ORDER BY created_at DESC LIMIT 20`) as EvaluationRow[]; },
    async insertEvaluation(row) { await ensure(); await sql`INSERT INTO evaluations (id, name, result, created_at, model_version) VALUES (${row.id}, ${row.name}, ${row.result}, ${row.created_at}, ${row.model_version})`; },
  };
}

export const store: Store = process.env.DATABASE_URL ? postgresStore(process.env.DATABASE_URL) : memoryStore;
