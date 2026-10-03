import * as React from 'react';
import { useEffect, useState } from 'react';
import { Heart, ChevronDown } from 'lucide-react';
import { supabase } from './supabase';

type Point = { year: number; month: number; total: number; fez: number };
type Fallback = { percentage: string; count: number; total: number };

const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const pct = (fez: number, total: number) => (total > 0 ? (fez / total) * 100 : 0);

async function load(groupId: string, from?: number): Promise<{ series: Point[]; current: { year: number; month: number } } | null> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) return null;
  const qs = `group_id=${encodeURIComponent(groupId)}${from ? `&from=${from}` : ''}`;
  const res = await fetch(`/api/integrations/benfeitor/comunhao?${qs}`, { headers: { Authorization: `Bearer ${session.access_token}` } });
  if (!res.ok) return null;
  const body = await res.json().catch(() => null);
  const series: Point[] = body?.group?.series;
  if (!Array.isArray(series) || series.length === 0 || !body?.current) return null;
  return { series, current: body.current };
}

// Mostra a porcentagem do mês atual; ao clicar, mostra todos os meses do histórico (desde 2024).
export default function GroupCommunionCard({ groupId, fallback }: { groupId: string; fallback: Fallback }) {
  const [series, setSeries] = useState<Point[] | null>(null);
  const [current, setCurrent] = useState<{ year: number; month: number } | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [full, setFull] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState(false);

  useEffect(() => {
    let alive = true;
    setSeries(null); setCurrent(null); setExpanded(false); setFull(false); setHistoryError(false);
    load(groupId).then((r) => { if (alive && r) { setSeries(r.series); setCurrent(r.current); } }).catch(() => {});
    return () => { alive = false; };
  }, [groupId]);

  const now = current ? series?.find((p) => p.year === current.year && p.month === current.month) : undefined;
  const hasSource = !!now;
  const total = hasSource ? now!.total : fallback.total;
  const fez = hasSource ? now!.fez : fallback.count;
  const percentage = hasSource ? pct(fez, total) : parseFloat(fallback.percentage) || 0;

  const toggle = async () => {
    if (!hasSource) return;
    const next = !expanded;
    setExpanded(next);
    if (next && !full && !loadingHistory) {
      setLoadingHistory(true); setHistoryError(false);
      try {
        const r = await load(groupId, 2024);
        if (r) { setSeries(r.series); setFull(true); } else setHistoryError(true);
      } catch { setHistoryError(true); }
      finally { setLoadingHistory(false); }
    }
  };

  const rows = [...(series ?? [])].reverse();

  return (
    <div
      className={`bg-white p-8 rounded-[2.5rem] border border-gray-100 shadow-sm ${hasSource ? 'cursor-pointer' : ''}`}
      onClick={toggle}
      role={hasSource ? 'button' : undefined}
      aria-expanded={hasSource ? expanded : undefined}
    >
      <div className="flex items-center gap-4 mb-6">
        <div className="w-12 h-12 bg-pink-50 text-pink-600 rounded-2xl flex items-center justify-center">
          <Heart className="w-6 h-6" />
        </div>
        <div className="flex-1">
          <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">
            {expanded ? 'Comunhão (histórico)' : 'Comunhão (Mês)'}
          </p>
          <p className="font-black text-gray-900">{percentage.toFixed(1)}%</p>
        </div>
        {hasSource && <ChevronDown className={`w-5 h-5 text-gray-400 transition-transform ${expanded ? 'rotate-180' : ''}`} />}
      </div>
      <div className="h-2 w-full bg-gray-50 rounded-full overflow-hidden">
        <div className="h-full bg-pink-500 transition-all duration-1000" style={{ width: `${percentage}%` }} />
      </div>
      <p className="mt-3 text-[10px] font-black text-gray-400 uppercase tracking-widest">
        {fez} de {total} membros ativos{hasSource ? ' · toque para ver o histórico' : ''}
      </p>

      {expanded && (
        <div className="mt-6 space-y-3 border-t border-gray-100 pt-5" onClick={(e) => e.stopPropagation()}>
          {loadingHistory && <p className="text-xs font-bold text-gray-400">Carregando histórico…</p>}
          {historyError && <p className="text-xs font-bold text-amber-600">Não foi possível carregar o histórico.</p>}
          {!loadingHistory && rows.map((p) => {
            const v = pct(p.fez, p.total);
            return (
              <div key={`${p.year}-${p.month}`} className="space-y-1">
                <div className="flex justify-between text-[10px] font-black uppercase tracking-widest">
                  <span className="text-gray-400">{MONTHS[p.month - 1]}/{String(p.year).slice(2)}</span>
                  <span className="text-gray-900">{v.toFixed(0)}% · {p.fez} de {p.total}</span>
                </div>
                <div className="h-1.5 w-full bg-gray-50 rounded-full overflow-hidden">
                  <div className="h-full bg-pink-400" style={{ width: `${v}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
