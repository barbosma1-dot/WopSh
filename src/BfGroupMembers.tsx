import * as React from 'react';
import type { BfOverviewGroup } from './lib/benfeitorOverview';

export type PartFilter = 'todos' | 'fizeram' | 'nao';

// Membros de uma célula/grupo de oração no mês escolhido, direto do Benfeitor da Paz.
export default function BfGroupMembers({ group, month, filter, onFilter, onOpenMember }: {
  group: BfOverviewGroup;
  month: string;
  filter: PartFilter;
  onFilter: (f: PartFilter) => void;
  onOpenMember: (memberId: string) => void;
}) {
  const [y, m] = month.split('-');
  const list = group.members.filter((x) =>
    filter === 'todos' ? true : filter === 'fizeram' ? x.fez : x.member && !x.fez
  );
  const chip = (id: PartFilter, label: string, n: number) => (
    <button
      key={id}
      onClick={() => onFilter(id)}
      className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all ${
        filter === id ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-gray-500 border-gray-100 hover:border-indigo-100'
      }`}
    >
      {label} ({n})
    </button>
  );
  const nFez = group.members.filter((x) => x.fez).length;
  const nNao = group.members.filter((x) => x.member && !x.fez).length;
  return (
    <div className="space-y-4">
      <p className="text-xs font-bold text-gray-400">
        {group.fez} de {group.total} membros partilharam em {m}/{y} (Benfeitor da Paz). Toque no nome para ver o histórico.
      </p>
      <div className="flex flex-wrap gap-2">
        {chip('todos', 'Todos', group.members.length)}
        {chip('fizeram', 'Partilharam', nFez)}
        {chip('nao', 'Não partilharam', nNao)}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {list.map((x, i) => {
          const body = (
            <>
              <span className="font-black text-gray-900 leading-tight">{x.name}</span>
              <span
                className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-widest border whitespace-nowrap ${
                  x.fez
                    ? 'bg-green-50 text-green-600 border-green-100'
                    : x.member
                      ? 'bg-orange-50 text-orange-600 border-orange-100'
                      : 'bg-gray-50 text-gray-400 border-gray-100'
                }`}
              >
                {x.fez ? 'Partilhou' : x.member ? 'Não partilhou' : 'Fora do grupo'}
              </span>
            </>
          );
          const cls = 'bg-white p-5 rounded-[2rem] shadow-sm border border-gray-100 flex items-center justify-between gap-3 text-left';
          return x.member_id ? (
            <button key={`${x.member_id}-${i}`} onClick={() => onOpenMember(x.member_id as string)} className={`${cls} hover:shadow-lg hover:border-indigo-100 transition-all`}>
              {body}
            </button>
          ) : (
            <div key={`n-${i}`} className={cls}>{body}</div>
          );
        })}
        {list.length === 0 && <p className="text-sm font-bold text-gray-400">Nenhum membro neste filtro.</p>}
      </div>
    </div>
  );
}
