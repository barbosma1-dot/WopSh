import * as React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Heart, Check, X, Edit2, Trash2 } from 'lucide-react';
import { supabase } from './supabase';

// Histórico de comunhão de bens de UM membro, mês a mês.
// Fonte principal: Benfeitor da Paz (via /api/integrations/benfeitor/comunhao?member_id=...).
// Registros lançados no próprio Wop (tabela communions) também contam como "partilhou" naquele mês.

export type LocalCommunionRecord = {
  id: string;
  month: string; // YYYY-MM
  dateLabel: string; // texto pronto (dd/MM/yyyy ou MM/yyyy)
  description?: string;
};

type Point = { year: number; month: number; member: boolean; fez: boolean };
type Loaded = {
  series: Point[];
  current: { year: number; month: number };
  entrada: string | null;
  saida: string | null;
  active: boolean | null;
};

const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const FIRST_YEAR = 2024; // início dos registros do Benfeitor da Paz

const brDate = (iso: string | null) => {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : null;
};

async function load(memberId: string): Promise<{ ok: true; data: Loaded | null } | { ok: false; message: string }> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) return { ok: false, message: 'Sessão expirada. Entre novamente.' };
  const res = await fetch(`/api/integrations/benfeitor/comunhao?member_id=${encodeURIComponent(memberId)}&from=${FIRST_YEAR}`, {
    headers: { Authorization: `Bearer ${session.access_token}` }
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 503) return { ok: false, message: 'Integração com o Benfeitor da Paz não configurada. Mostrando só os registros do Wop.' };
    return { ok: false, message: body?.error || 'Não foi possível carregar o histórico do Benfeitor da Paz.' };
  }
  if (body?.no_source || !body?.member) return { ok: true, data: null };
  return {
    ok: true,
    data: {
      series: Array.isArray(body.member.series) ? body.member.series : [],
      current: body.current,
      entrada: body.member.entrada ?? null,
      saida: body.member.saida ?? null,
      active: typeof body.member.active === 'boolean' ? body.member.active : null
    }
  };
}

type Props = {
  memberId: string;
  memberName: string;
  subtitle?: string;
  levelLabel?: string | null;
  localRecords: LocalCommunionRecord[];
  canEdit: boolean;
  onBack: () => void;
  onEdit?: (recordId: string) => void;
  onDelete?: (recordId: string) => void;
};

export default function MemberCommunionHistory({ memberId, memberName, subtitle, levelLabel, localRecords, canEdit, onBack, onEdit, onDelete }: Props) {
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true); setLoaded(null); setMessage(null);
    load(memberId)
      .then((r) => {
        if (!alive) return;
        if (r.ok) setLoaded(r.data);
        else setMessage(r.message);
      })
      .catch(() => { if (alive) setMessage('Não foi possível carregar o histórico do Benfeitor da Paz.'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [memberId]);

  const now = new Date();
  const current = loaded?.current ?? { year: now.getFullYear(), month: now.getMonth() + 1 };

  const years = useMemo(() => {
    const set = new Set<number>();
    for (const p of loaded?.series ?? []) set.add(p.year);
    for (const r of localRecords) { const y = Number(r.month.slice(0, 4)); if (y) set.add(y); }
    if (set.size === 0) set.add(current.year);
    return [...set].sort((a, b) => b - a);
  }, [loaded, localRecords, current.year]);

  const cellOf = (year: number, month: number): 'fez' | 'nao' | 'fora' | 'futuro' => {
    const key = `${year}-${String(month).padStart(2, '0')}`;
    const localFez = localRecords.some((r) => r.month === key);
    const p = loaded?.series.find((x) => x.year === year && x.month === month);
    if (localFez || p?.fez) return 'fez';
    if (year > current.year || (year === current.year && month > current.month)) return 'futuro';
    if (p?.member) return 'nao';
    return 'fora';
  };

  const sortedLocal = [...localRecords].sort((a, b) => b.month.localeCompare(a.month));
  const totals = useMemo(() => {
    let fez = 0, eligible = 0;
    for (const y of years) for (let m = 1; m <= 12; m++) {
      const c = cellOf(y, m);
      if (c === 'fez') { fez++; eligible++; } else if (c === 'nao') eligible++;
    }
    return { fez, eligible };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [years, loaded, localRecords]);

  return (
    <div className="space-y-8">
      <div className="flex items-center gap-6">
        <button
          onClick={onBack}
          className="w-12 h-12 bg-white border border-gray-100 rounded-2xl flex items-center justify-center text-gray-600 hover:bg-gray-50 transition-all shadow-sm"
          aria-label="Voltar"
        >
          <ArrowLeft className="w-6 h-6" />
        </button>
        <header>
          <h2 className="text-3xl font-black text-gray-900 tracking-tighter">{memberName}</h2>
          <p className="text-gray-500 font-medium">
            Histórico de Comunhão de Bens{subtitle ? ` • ${subtitle}` : ''}{levelLabel ? ` • ${levelLabel}` : ''}
          </p>
        </header>
      </div>

      {loading && <p className="text-sm font-bold text-gray-400">Carregando histórico…</p>}
      {message && <p className="text-sm font-bold text-amber-600">{message}</p>}
      {!loading && !message && !loaded && (
        <p className="text-sm font-bold text-gray-400">Este membro não veio do Benfeitor da Paz; só aparecem os registros lançados no Wop.</p>
      )}

      {loaded && (loaded.entrada || loaded.saida) && (
        <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">
          {loaded.entrada ? `Entrada ${brDate(loaded.entrada)}` : ''}{loaded.entrada && loaded.saida ? ' • ' : ''}{loaded.saida ? `Saída ${brDate(loaded.saida)}` : ''}
        </p>
      )}

      <div className="bg-gradient-to-br from-indigo-600 to-indigo-800 p-8 rounded-[3rem] text-white shadow-xl shadow-indigo-100 flex items-center justify-between">
        <div>
          <p className="text-[10px] font-black opacity-80 uppercase tracking-widest mb-2">Desde {Math.min(...years)}</p>
          <p className="text-4xl font-black">{totals.eligible > 0 ? ((totals.fez / totals.eligible) * 100).toFixed(0) : 0}%</p>
          <p className="text-[10px] font-black opacity-80 uppercase tracking-widest mt-1">{totals.fez} de {totals.eligible} meses</p>
        </div>
        <div className="w-12 h-12 bg-white/20 rounded-2xl flex items-center justify-center"><Heart className="w-6 h-6" /></div>
      </div>

      {years.map((y) => {
        let fez = 0, eligible = 0;
        const cells = Array.from({ length: 12 }, (_, i) => {
          const c = cellOf(y, i + 1);
          if (c === 'fez') { fez++; eligible++; } else if (c === 'nao') eligible++;
          return c;
        });
        return (
          <section key={y} className="bg-white p-6 md:p-8 rounded-[2.5rem] border border-gray-100 shadow-sm">
            <div className="flex items-end justify-between mb-5">
              <h3 className="text-2xl font-black text-gray-900 tracking-tight">{y}</h3>
              <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">
                {eligible > 0 ? `${fez} de ${eligible} meses • ${((fez / eligible) * 100).toFixed(0)}%` : 'Sem meses como membro'}
              </p>
            </div>
            <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-12 gap-3">
              {cells.map((c, i) => (
                <div
                  key={i}
                  className={`rounded-2xl border p-3 text-center ${
                    c === 'fez' ? 'bg-emerald-50 border-emerald-100 text-emerald-600' :
                    c === 'nao' ? 'bg-orange-50 border-orange-100 text-orange-600' :
                    'bg-gray-50 border-gray-100 text-gray-300'
                  }`}
                  title={c === 'fez' ? 'Partilhou' : c === 'nao' ? 'Não partilhou' : c === 'futuro' ? 'Mês futuro' : 'Não era membro neste mês'}
                >
                  <p className="text-[10px] font-black uppercase tracking-widest">{MONTHS[i]}</p>
                  <div className="flex justify-center mt-1">
                    {c === 'fez' ? <Check size={18} /> : c === 'nao' ? <X size={18} /> : <span className="text-sm font-black leading-[18px]">–</span>}
                  </div>
                </div>
              ))}
            </div>
          </section>
        );
      })}

      <div className="flex flex-wrap gap-4 text-[10px] font-black uppercase tracking-widest text-gray-400">
        <span className="flex items-center gap-1 text-emerald-600"><Check size={12} /> Partilhou</span>
        <span className="flex items-center gap-1 text-orange-600"><X size={12} /> Não partilhou</span>
        <span className="flex items-center gap-1">– Não era membro / mês futuro</span>
      </div>

      {sortedLocal.length > 0 && (
        <div className="space-y-4">
          <h3 className="text-2xl font-black text-gray-900 tracking-tight">Registros lançados no Wop</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {sortedLocal.map((r) => (
              <div key={r.id} className="bg-white p-5 rounded-[2rem] shadow-sm border border-gray-100 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] text-gray-400 font-black uppercase tracking-widest">{r.dateLabel}</p>
                  {r.description && <p className="text-xs text-gray-500 italic mt-1 line-clamp-2">{r.description}</p>}
                </div>
                {canEdit && (
                  <div className="flex gap-2 shrink-0">
                    {onEdit && (
                      <button onClick={() => onEdit(r.id)} className="p-2 text-indigo-600 hover:bg-indigo-50 rounded-xl transition-all" title="Editar">
                        <Edit2 size={18} />
                      </button>
                    )}
                    {onDelete && (
                      <button onClick={() => onDelete(r.id)} className="p-2 text-red-600 hover:bg-red-50 rounded-xl transition-all" title="Excluir">
                        <Trash2 size={18} />
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
