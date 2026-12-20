'use client';
import { useEffect, useMemo, useState } from 'react';
import { ArrowUp, Clock3, CornerUpLeft, CornerUpRight, Flag, LocateFixed, Minus, Navigation, Plus } from 'lucide-react';
import { HOSPITAL_SITES, type Point } from '@/lib/simulation';

// Simulated navigation for demonstration only: a schematic street map, not Google Maps and not live traffic.
// Travel times use the simulation's estimate (0.55 km/min); every street name is illustrative.
const ORIGIN: Point = { lat: 43.6608, lng: -79.3843 };
const ORIGIN_NAME = 'Queen St W & Spadina Ave';
const BOUNDS = { minLat: 43.62, maxLat: 43.75, minLng: -79.52, maxLng: -79.25 };
const W = 900;
const H = 600;
const KM_PER_DEG_LAT = 111;
const KM_PER_DEG_LNG = 111 * Math.cos((43.66 * Math.PI) / 180);
const SPEED_KM_PER_MIN = 0.55;
const DESTINATIONS = HOSPITAL_SITES.slice(0, 5);
const LAT_LINES = range(43.625, 43.745, 0.0075);
const LNG_LINES = range(-79.515, -79.265, 0.01);
const PARKS = [
  { lat: 43.646, lng: -79.418, dLat: 0.008, dLng: 0.012 },
  { lat: 43.668, lng: -79.398, dLat: 0.006, dLng: 0.01 },
  { lat: 43.702, lng: -79.36, dLat: 0.01, dLng: 0.014 },
];

function range(from: number, to: number, step: number) { return Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step); }
const project = (p: Point) => ({ x: ((p.lng - BOUNDS.minLng) / (BOUNDS.maxLng - BOUNDS.minLng)) * W, y: ((BOUNDS.maxLat - p.lat) / (BOUNDS.maxLat - BOUNDS.minLat)) * H });
const lerp = (a: Point, b: Point, t: number): Point => ({ lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t });
const kmVector = (a: Point, b: Point) => ({ east: (b.lng - a.lng) * KM_PER_DEG_LNG, north: (b.lat - a.lat) * KM_PER_DEG_LAT });
const lengthKm = (a: Point, b: Point) => Math.hypot(...Object.values(kmVector(a, b)));
const estimateMinutes = (km: number) => Math.max(3, Math.ceil(km / SPEED_KM_PER_MIN));

type Seg = { a: Point; b: Point; street: string; km: number; east: number; north: number };
type Step = { text: string; turn: 'start' | 'left' | 'right' | 'straight' | 'arrive'; end: number };
type Route = { label: string; km: number; minutes: number; segs: Seg[]; steps: Step[] };

/** Two-leg route: travel along one street to a corner, then turn onto the second street to the hospital. */
function buildRoute(dest: Point & { name: string }, cornerFirst: boolean): Route {
  const corner: Point = cornerFirst ? { lat: dest.lat, lng: ORIGIN.lng } : { lat: ORIGIN.lat, lng: dest.lng };
  const names = cornerFirst ? ['Spadina Ave', 'Dundas St W'] : ['Queen St W', 'Bathurst St'];
  const segs: Seg[] = [{ a: ORIGIN, b: corner, street: names[0] }, { a: corner, b: dest, street: names[1] }]
    .filter(s => lengthKm(s.a, s.b) > 0.01)
    .map(s => ({ ...s, km: lengthKm(s.a, s.b), ...kmVector(s.a, s.b) }));
  const direction = (s: Seg) => Math.abs(s.east) > Math.abs(s.north) ? (s.east > 0 ? 'east' : 'west') : (s.north > 0 ? 'north' : 'south');
  const steps: Step[] = [];
  let cumulative = 0;
  segs.forEach((s, i) => {
    cumulative += s.km;
    let turn: Step['turn'] = 'start';
    if (i > 0) {
      const prev = segs[i - 1];
      const cross = prev.east * s.north - prev.north * s.east;
      const sine = cross / (Math.hypot(prev.east, prev.north) * Math.hypot(s.east, s.north));
      turn = Math.abs(sine) < 0.3 ? 'straight' : sine > 0 ? 'left' : 'right';
    }
    const text = i === 0 ? `Head ${direction(s)} on ${s.street}` : turn === 'straight' ? `Continue on ${s.street}` : `Turn ${turn} onto ${s.street}`;
    steps.push({ text, turn, end: cumulative });
  });
  const km = segs.reduce((sum, s) => sum + s.km, 0);
  steps.push({ text: `Arrive at ${dest.name}`, turn: 'arrive', end: km });
  return { label: '', km, minutes: estimateMinutes(km), segs, steps };
}

/** Point and heading (degrees, 0 = up on screen) after travelling `traveled` km along the route. */
function positionAt(route: Route, traveled: number) {
  let start = 0;
  let seg = route.segs[route.segs.length - 1];
  let t = 1;
  for (const s of route.segs) {
    if (traveled <= start + s.km) { seg = s; t = s.km ? (traveled - start) / s.km : 1; break; }
    start += s.km;
  }
  t = Math.min(1, Math.max(0, t));
  const pa = project(seg.a);
  const pb = project(seg.b);
  return { pt: lerp(seg.a, seg.b, t), heading: (Math.atan2(pb.x - pa.x, -(pb.y - pa.y)) * 180) / Math.PI };
}

const pathOf = (r: Route) => [ORIGIN, ...r.segs.map(s => s.b)].map((p, i) => { const q = project(p); return `${i ? 'L' : 'M'}${q.x},${q.y}`; }).join(' ');
const turnIcon = (turn: Step['turn']) => (turn === 'left' ? CornerUpLeft : turn === 'right' ? CornerUpRight : turn === 'arrive' ? Flag : ArrowUp);

export default function MockDirections() {
  const [destId, setDestId] = useState(DESTINATIONS[0].id);
  const [choice, setChoice] = useState(0);
  const [mode, setMode] = useState<'preview' | 'navigating' | 'arrived'>('preview');
  const [progress, setProgress] = useState(0);
  const [zoom, setZoom] = useState(1.2);
  const dest = DESTINATIONS.find(d => d.id === destId) ?? DESTINATIONS[0];

  const routes = useMemo(() => {
    const built = [buildRoute(dest, false), buildRoute(dest, true)].sort((a, b) => a.minutes - b.minutes);
    return built.map((r, i) => ({ ...r, label: i === 0 ? 'Fastest' : `Alternative via ${r.segs[0].street}` }));
  }, [dest]);
  const route = routes[Math.min(choice, routes.length - 1)];
  const alternate = routes[choice === 0 ? 1 : 0];

  const traveled = progress * route.km;
  const { pt, heading } = positionAt(route, traveled);
  const remainingKm = Math.max(0, route.km - traveled);
  const remainingMinutes = Math.ceil(route.minutes * (1 - progress));
  const next = route.steps.find(s => s.end > traveled + 1e-6) ?? route.steps[route.steps.length - 1];
  const upcoming = route.steps.filter(s => s.end > traveled + 1e-6).slice(1);

  // Drive simulation: advance the car while navigating, then show the arrival screen.
  useEffect(() => {
    if (mode !== 'navigating') return;
    const id = setInterval(() => setProgress(p => Math.min(1, p + 0.005)), 100);
    return () => clearInterval(id);
  }, [mode]);
  useEffect(() => { if (mode === 'navigating' && progress >= 1) setMode('arrived'); }, [mode, progress]);

  const select = (id: string) => { setDestId(id); setChoice(0); setMode('preview'); setProgress(0); setZoom(1.2); };
  const startNav = () => { setProgress(0); setZoom(2.4); setMode('navigating'); };
  const endNav = () => { setMode('preview'); setProgress(0); setZoom(1.2); };

  const center = mode === 'navigating' ? pt : { lat: (ORIGIN.lat + dest.lat) / 2, lng: (ORIGIN.lng + dest.lng) / 2 };
  const c = project(center);
  const vw = W / zoom;
  const vh = H / zoom;
  const car = project(pt);
  const NextIcon = turnIcon(next.turn);
  const roadWidth = (i: number) => (i % 4 === 0 ? 9 : 4);

  return <div style={{ display: 'grid', gridTemplateColumns: 'minmax(300px, 360px) minmax(0, 1fr)', gap: 0, border: '1px solid var(--line)', borderRadius: 12, overflow: 'hidden', background: '#fff', minHeight: 640 }}>
    <aside style={{ display: 'flex', flexDirection: 'column', borderRight: '1px solid var(--line)', background: '#fff' }}>
      <div style={{ padding: 16, borderBottom: '1px solid var(--line)', display: 'grid', gap: 10 }}>
        <div style={{ fontSize: 13, color: '#5f6368' }}><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 4, background: '#1a73e8', marginRight: 8 }}/>{ORIGIN_NAME}</div>
        <label className="field-label" style={{ margin: 0 }}>
          <span style={{ fontSize: 13, color: '#5f6368' }}><span style={{ display: 'inline-block', width: 8, height: 8, background: '#ea4335', marginRight: 8 }}/>Destination</span>
          <select aria-label="Choose destination" value={dest.id} disabled={mode === 'navigating'} onChange={e => select(e.target.value)}>
            {DESTINATIONS.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
          </select>
        </label>
      </div>

      {mode === 'navigating' && <div style={{ padding: 16, borderBottom: '1px solid var(--line)', display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
          <div style={{ width: 52, height: 52, borderRadius: 8, background: '#1a73e8', color: '#fff', display: 'grid', placeItems: 'center', flexShrink: 0 }}><NextIcon size={28}/></div>
          <div><div style={{ fontSize: 22, fontWeight: 600 }}>{nextKmLabel(nextKmOf(next, traveled))}</div><div style={{ fontSize: 14, color: '#202124' }}>{next.text}</div></div>
        </div>
        <div style={{ height: 6, background: '#e8eaed', borderRadius: 3, overflow: 'hidden' }}><div style={{ width: `${progress * 100}%`, height: '100%', background: '#1a73e8', transition: 'width .1s linear' }}/></div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div><strong style={{ fontSize: 18 }}>{remainingMinutes} min</strong> <span className="subtle">· {remainingKm.toFixed(1)} km · {route.label}</span></div>
          <button className="button" onClick={endNav}>End</button>
        </div>
      </div>}

      {mode === 'arrived' && <div style={{ padding: 16, borderBottom: '1px solid var(--line)', display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', color: '#137333' }}><Flag size={22}/><strong style={{ fontSize: 18 }}>You have arrived</strong></div>
        <div className="subtle">{dest.name} · {dest.address}</div>
        <button className="button primary" onClick={endNav}>Done</button>
      </div>}

      {mode === 'preview' && <div style={{ padding: 16, display: 'grid', gap: 10, borderBottom: '1px solid var(--line)' }}>
        {[route, alternate].map((r, i) => <button key={r.label} onClick={() => setChoice(i === 0 ? 0 : 1)} style={{ textAlign: 'left', padding: 12, borderRadius: 10, border: `1px solid ${(choice === 0 ? i === 0 : i === 1) ? '#1a73e8' : 'var(--line)'}`, background: (choice === 0 ? i === 0 : i === 1) ? '#e8f0fe' : '#fff', cursor: 'pointer', font: 'inherit' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><strong>{r.minutes} min</strong><span className="subtle">{r.km.toFixed(1)} km</span></div>
          <div style={{ fontSize: 13, color: '#5f6368' }}>{r.label}</div>
        </button>)}
        <button className="button primary" onClick={startNav} style={{ justifyContent: 'center' }}><Navigation size={15}/> Start navigation</button>
      </div>}

      <ol style={{ listStyle: 'none', margin: 0, padding: 16, display: 'grid', gap: 14, overflowY: 'auto' }}>
        {(mode === 'preview' ? route.steps : upcoming.length ? upcoming : []).map((s, i) => { const Icon = turnIcon(s.turn); return <li key={i} style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <Icon size={18} style={{ flexShrink: 0, marginTop: 1, color: '#1a73e8' }}/>
          <div style={{ fontSize: 14 }}>{s.text}<div className="subtle" style={{ fontSize: 12 }}>{s.end.toFixed(1)} km from start</div></div>
        </li>; })}
        {mode === 'navigating' && upcoming.length === 0 && <li className="subtle">Final approach</li>}
      </ol>

      <p className="form-note" style={{ padding: '0 16px 16px', marginTop: 'auto' }}>Simulated navigation · illustrative streets · estimated travel, not live traffic.</p>
    </aside>

    <div style={{ position: 'relative', background: '#f2efe9', minHeight: 640 }}>
      <svg viewBox={`${c.x - vw / 2} ${c.y - vh / 2} ${vw} ${vh}`} role="img" aria-label={`Simulated map: route to ${dest.name}`} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}>
        <rect x={-2000} y={project({ lat: 43.635, lng: 0 }).y} width={W + 4000} height={H * 3} fill="#aad3df"/>
        {PARKS.map((p, i) => { const a = project({ lat: p.lat + p.dLat, lng: p.lng }); const b = project({ lat: p.lat, lng: p.lng + p.dLng }); return <rect key={i} x={a.x} y={a.y} width={b.x - a.x} height={b.y - a.y} rx={4} fill="#cde8c4"/>; })}
        {LAT_LINES.map((lat, i) => <line key={`h${i}`} x1={-2000} x2={W + 2000} y1={project({ lat, lng: 0 }).y} y2={project({ lat, lng: 0 }).y} stroke="#fff" strokeWidth={roadWidth(i)}/>)}
        {LNG_LINES.map((lng, i) => <line key={`v${i}`} x1={project({ lat: 0, lng }).x} x2={project({ lat: 0, lng }).x} y1={-2000} y2={H + 2000} stroke="#fff" strokeWidth={roadWidth(i)}/>)}
        {mode === 'preview' && <path d={pathOf(alternate)} fill="none" stroke="#9aa0a6" strokeWidth={9} strokeLinejoin="round" strokeLinecap="round" opacity={0.8}/>}
        <path d={pathOf(route)} fill="none" stroke="#fff" strokeWidth={16} strokeLinejoin="round" strokeLinecap="round"/>
        <path d={pathOf(route)} fill="none" stroke="#1a73e8" strokeWidth={10} strokeLinejoin="round" strokeLinecap="round"/>
        {DESTINATIONS.filter(h => h.id !== dest.id).map(h => { const p = project(h); return <g key={h.id}><circle cx={p.x} cy={p.y} r={6} fill="#fff" stroke="#ea4335" strokeWidth={3}/><text x={p.x + 10} y={p.y + 5} fontSize={15} fill="#5f6368" stroke="#f2efe9" strokeWidth={4} paintOrder="stroke">{h.short}</text></g>; })}
        <circle cx={project(ORIGIN).x} cy={project(ORIGIN).y} r={9} fill="#1a73e8" stroke="#fff" strokeWidth={3}/>
        <g transform={`translate(${project(dest).x},${project(dest).y})`}><path d="M0,0 C-14,-16 -16,-28 0,-46 C16,-28 14,-16 0,0 Z" fill="#ea4335" stroke="#fff" strokeWidth={2.5}/><circle cx={0} cy={-31} r={6} fill="#fff"/></g>
        <g transform={`translate(${car.x},${car.y}) rotate(${heading})`}>
          <circle r={mode === 'navigating' ? 22 : 16} fill="#1a73e8" fillOpacity={0.18}/>
          <path d="M0,-11 L8,8 L0,4 L-8,8 Z" fill="#1a73e8" stroke="#fff" strokeWidth={2.5} strokeLinejoin="round"/>
        </g>
      </svg>

      <div style={{ position: 'absolute', right: 16, bottom: 16, display: 'grid', gap: 8 }}>
        <button className="icon-button" aria-label="Zoom in" onClick={() => setZoom(z => Math.min(4, z * 1.4))} style={{ background: '#fff', boxShadow: '0 1px 4px rgba(0,0,0,.25)' }}><Plus size={18}/></button>
        <button className="icon-button" aria-label="Zoom out" onClick={() => setZoom(z => Math.max(0.8, z / 1.4))} style={{ background: '#fff', boxShadow: '0 1px 4px rgba(0,0,0,.25)' }}><Minus size={18}/></button>
        <button className="icon-button" aria-label="Recenter" onClick={() => setZoom(mode === 'navigating' ? 2.4 : 1.2)} style={{ background: '#fff', boxShadow: '0 1px 4px rgba(0,0,0,.25)' }}><LocateFixed size={18}/></button>
      </div>
      <div style={{ position: 'absolute', left: 16, bottom: 16, background: 'rgba(255,255,255,.92)', borderRadius: 6, padding: '4px 10px', fontSize: 12, color: '#5f6368' }}>
        <Clock3 size={12} style={{ verticalAlign: '-2px', marginRight: 4 }}/>{route.label} · {route.km.toFixed(1)} km
      </div>
    </div>
  </div>;
}

/** Distance from the car to the next step's end, in km. */
function nextKmOf(step: Step, traveled: number) { return Math.max(0, step.end - traveled); }
const nextKmLabel = (km: number) => (km < 0.1 ? 'Now' : `In ${km.toFixed(1)} km`);
