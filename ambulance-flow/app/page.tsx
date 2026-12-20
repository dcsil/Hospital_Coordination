'use client';
import { useState } from 'react';
import RoleLanding from '@/components/role-landing';
import Workspace, { type Role } from '@/components/workspace';

export default function Home() {
  const [role, setRole] = useState<Role | null>(null);
  if (!role) return <RoleLanding onSelect={setRole} />;
  return <Workspace key={role} role={role} onExit={() => setRole(null)} />;
}
