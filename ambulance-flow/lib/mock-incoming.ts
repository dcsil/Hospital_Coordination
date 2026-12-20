import { HOSPITAL_SITES, type Run } from './simulation.ts';

/** Made-up ambulances en route to real hospitals. Shown on the incoming pages until a simulation starts. */
const MOCK_AMBULANCES = [
  { id: 'AMB-M1', hospital: 'tgh', eta: 6, care: 'specialist' },
  { id: 'AMB-M2', hospital: 'mgh', eta: 12, care: 'general' },
  { id: 'AMB-M3', hospital: 'tgh', eta: 19, care: 'general' },
  { id: 'AMB-M4', hospital: 'twh', eta: 27, care: 'general' },
  { id: 'AMB-M5', hospital: 'sun', eta: 34, care: 'specialist' },
];

/** A minimal run-shaped object (clock at 0) that the incoming components read. Display only; never sent to the API. */
export const mockIncomingRun = {
  modelVersion: 4,
  time: 0,
  hospitals: HOSPITAL_SITES,
  incidents: MOCK_AMBULANCES.map(m => ({ id: `CASE-${m.id}`, care: m.care })),
  ambulances: MOCK_AMBULANCES.map(m => ({ id: m.id, status: 'EN_ROUTE', destination: m.hospital, until: m.eta, incidentId: `CASE-${m.id}` })),
} as unknown as Run;
