import * as React from 'react';

// Situação de grupos de oração, células e ministérios (vem do Benfeitor: data de encerramento = inativo).
export type GroupStatusFilter = 'ativos' | 'inativos' | 'todos';

export const isGroupActive = (g: { isActive?: boolean }): boolean => g.isActive !== false;

export const matchesGroupStatus = (g: { isActive?: boolean }, filter: GroupStatusFilter): boolean =>
  filter === 'todos' || (filter === 'ativos') === isGroupActive(g);

export function GroupStatusSelect({ value, onChange }: { value: GroupStatusFilter; onChange: (v: GroupStatusFilter) => void }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as GroupStatusFilter)}
      aria-label="Situação do grupo"
      className="px-6 py-3 bg-white border border-gray-100 rounded-2xl font-black text-xs text-indigo-600 focus:ring-4 focus:ring-indigo-500/10 outline-none shadow-sm transition-all uppercase tracking-widest"
    >
      <option value="ativos">Ativos</option>
      <option value="inativos">Inativos</option>
      <option value="todos">Todos</option>
    </select>
  );
}

export function GroupInactiveBadge({ group }: { group: { isActive?: boolean } }) {
  if (isGroupActive(group)) return null;
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-gray-100 text-gray-500 border border-gray-200 text-[9px] font-black uppercase tracking-widest">
      Inativo
    </span>
  );
}
