import * as React from 'react';
import { useEffect, useState } from 'react';
import { supabase } from './supabase';

type Cell = { total: number[]; fez: number[] };
type TypeRow = { type: string; ativos: Cell; inativos_total: number };

const LABELS: Record<string, string> = {
  obra: 'Total da Obra',
  CAL: 'Total da CAL (Aliança)',
  CV: 'Total da CV (Vida)',
  outro: 'Outros'
};
const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

const pct = (fez: number, total: number) => (total > 0 ? Math.round((fez / total) * 100) : 0);

export default function ComunhaoCard() {
  const [year, setYear] = useState(new Date().getFullYear());
  const [month, setMonth] = useState<number | null>(null);
  const [rows, setRows] = useState<TypeRow[]>([]);
  const [geral, setGeral] = useState<Cell | null>(null);
  const [inativos, setInativos] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const res = await fetch(`/api/integrations/benfeitor/comunhao?year=${year}`, {
          headers: { Authorization: `Bearer ${session?.access_token}` }
        });
        const body = await res.json().catch(() => null);
        if (!alive) return;
        if (!res.ok) {
          setError(body?.error || 'Não foi possível consultar a comunhão de bens.');
          setRows([]);
          setGeral(null);
        } else {
          setRows(body.types || []);
          setGeral(body.geral || null);
          setInativos(body.inativos_total || 0);
          setMonth((m) => m ?? body.current_month ?? 12);
        }
      } catch {
        if (alive) setError('Não foi possível consultar a comunhão de bens.');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [year]);

  const mi = (month ?? 12) - 1;

  const Tile = ({ label, c, extra }: { label: string; c: Cell; extra?: string }) => (
    <div className="border border-gray-100 rounded-2xl p-4 space-y-1">
      <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">{label}</p>
      <p className="text-3xl font-black text-gray-900">{pct(c.fez[mi], c.total[mi])}%</p>
      <p className="text-xs font-bold text-gray-400">
        {c.fez[mi]} de {c.total[mi]} membros do mês fizeram · {c.total[mi] - c.fez[mi]} não fizeram
      </p>
      {extra && <p className="text-[11px] font-bold text-gray-300">{extra}</p>}
    </div>
  );

  return (
    <div className="bg-white p-6 rounded-[2rem] border border-gray-100 shadow-sm space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-lg font-black text-gray-900 tracking-tight">Comunhão de bens</h3>
          <p className="text-xs font-bold text-gray-400">Cada mês considera quem era membro naquele mês (datas de entrada e saída do Benfeitor da Paz), não a situação de hoje.</p>
        </div>
        <div className="flex items-center gap-2">
          <select value={month ?? 12} onChange={(e) => setMonth(Number(e.target.value))} className="text-xs font-black border border-gray-200 rounded-xl px-3 py-2">
            {MONTHS.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}
          </select>
          <select value={year} onChange={(e) => setYear(Number(e.target.value))} className="text-xs font-black border border-gray-200 rounded-xl px-3 py-2">
            {[0, 1, 2].map((d) => { const y = new Date().getFullYear() - d; return <option key={y} value={y}>{y}</option>; })}
          </select>
        </div>
      </div>

      {loading && <p className="text-xs font-bold text-gray-400">Carregando…</p>}
      {error && <p className="text-xs font-bold text-amber-600">{error}</p>}
      {!loading && !error && rows.length === 0 && (
        <p className="text-xs font-bold text-gray-400">Nenhum participante do Benfeitor no Wop ainda. Use "Sincronizar agora" acima.</p>
      )}

      {rows.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {geral && geral.total[mi] > 0 && <Tile label="Total geral (Obra + CAL)" c={geral} />}
          {rows.filter((r) => r.ativos.total[mi] > 0).map((r) => (
            <Tile key={r.type} label={LABELS[r.type] || r.type} c={r.ativos} extra={undefined} />
          ))}
        </div>
      )}
      {rows.length > 0 && inativos > 0 && (
        <p className="text-[11px] font-bold text-gray-300">{inativos} participantes estão inativos hoje; entram nos meses em que ainda eram membros.</p>
      )}
    </div>
  );
}
