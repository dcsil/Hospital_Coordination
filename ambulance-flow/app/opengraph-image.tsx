import { ImageResponse } from 'next/og';

// Preview image shown when the link is shared (Open Graph / Twitter card).
export const alt = 'Kinetic · Ambulance Flow';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', width: '100%', height: '100%', padding: 90, background: '#f6f7f4', color: '#25392f', fontFamily: 'sans-serif' }}>
        <div style={{ display: 'flex', fontSize: 26, letterSpacing: 4, color: '#235d48' }}>TEAM KINETIC · RESEARCH SIMULATION</div>
        <div style={{ display: 'flex', fontSize: 110, fontWeight: 700, marginTop: 28 }}>Kinetic</div>
        <div style={{ display: 'flex', fontSize: 44, marginTop: 10 }}>Ambulance flow simulation</div>
        <div style={{ display: 'flex', fontSize: 28, color: '#7e887f', marginTop: 36 }}>Emergency response · hospital offload · policy comparison</div>
      </div>
    ),
    size,
  );
}
