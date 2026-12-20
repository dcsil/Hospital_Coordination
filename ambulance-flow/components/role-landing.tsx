'use client';
import { Ambulance, Hospital as HospitalIcon, Radio, type LucideIcon } from 'lucide-react';
import type { Role } from './workspace';

const roles: { id: Role; name: string; icon: LucideIcon }[] = [
  { id: 'driver', name: 'Driver', icon: Ambulance },
  { id: 'dispatch', name: 'Dispatch', icon: Radio },
  { id: 'hospital', name: 'Hospital', icon: HospitalIcon },
];

export default function RoleLanding({ onSelect }: { onSelect: (role: Role) => void }) {
  return (
    <main className="role-landing" style={{ minHeight: '100vh', background: '#fff', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 24, boxSizing: 'border-box' }}>
      <style>{`
        .role-landing h1 { font-size: 28px; font-weight: 600; color: #25392f; margin: 0 0 48px; text-align: center; letter-spacing: -0.01em; }
        .role-grid { display: flex; flex-wrap: wrap; gap: 24px; justify-content: center; }
        .role-card { width: 200px; aspect-ratio: 1 / 1; max-width: 40vw; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; border: 1px solid #e5e9e1; border-radius: 14px; background: #fff; color: #25392f; font: inherit; font-size: 16px; font-weight: 500; cursor: pointer; transition: background-color .15s ease, border-color .15s ease, transform .15s ease, box-shadow .15s ease; }
        .role-card:hover { background: #f6f7f4; border-color: #cfd8cc; transform: translateY(-2px); box-shadow: 0 4px 14px rgba(37, 57, 47, .06); }
        .role-card:focus-visible { outline: 2px solid #235d48; outline-offset: 3px; }
      `}</style>
      <h1>Are you a driver, dispatch or hospital?</h1>
      <div className="role-grid">
        {roles.map(({ id, name, icon: Icon }) => (
          <button key={id} type="button" className="role-card" onClick={() => onSelect(id)}>
            <Icon size={32} strokeWidth={1.6} />
            <span>{name}</span>
          </button>
        ))}
      </div>
    </main>
  );
}
