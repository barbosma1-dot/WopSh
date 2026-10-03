import * as React from 'react';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';

type Diff = {
  kind: 'group' | 'member';
  id: string;
  name: string;
  field: string;
  label: string;
  wop_value: string | null;
  benfeitor_value: string | null;
};
type Candidate = {
  member_id: string;
  member_name: string;
  profile_id: string;
  profile_name: string;
  profile_email: string;
  reason: 'email' | 'nome';
};
type SyncSummary = {
  synced?: boolean;
  message?: string;
  groups_created?: number;
  groups_adopted?: number;
  members_created?: number;
  members_updated?: number;
  members_linked?: number;
  members_skipped_inactive?: number;
  unmatched?: string[];
};

const show = (v: string | null) => (v && v.trim() ? v : '—');

export default function BenfeitorSyncCard() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<SyncSummary | null>(null);
  const [diffs, setDiffs] = useState<Diff[]>([]);
  const [cands, setCands] = useState<Candidate[]>([]);

  const load = useCallback(async () => {
    const [d, c] = await Promise.all([supabase.rpc('wop_ext_differences'), supabase.rpc('wop_link_candidates')]);
    setDiffs(Array.isArray(d.data) ? (d.data as Diff[]) : []);
    setCands(Array.isArray(c.data) ? (c.data as Candidate[]) : []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const runSync = async () => {
    setBusy(true);
    setError(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch('/api/integrations/benfeitor/sync', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session?.access_token}` }
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) setError(body?.error || 'Não foi possível sincronizar com o Benfeitor.');
      else setSummary(body);
      await load();
    } catch {
      setError('Não foi possível sincronizar com o Benfeitor.');
    } finally {
      setBusy(false);
    }
  };

  const link = async (c: Candidate) => {
    const { error: e } = await supabase.rpc('wop_link_member', { p_member: c.member_id, p_profile: c.profile_id });
    if (e) setError(e.message);
    await load();
  };

  const accept = async (d: Diff) => {
    const { error: e } = await supabase.rpc('wop_ext_accept', { p_kind: d.kind, p_id: d.id, p_field: d.field });
    if (e) setError(e.message);
    await load();
  };

  return (
    <div className="bg-white p-6 rounded-[2rem] border border-gray-100 shadow-sm space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-black text-gray-900 tracking-tight">Sincronização com o Benfeitor da Paz</h3>
          <p className="text-xs font-bold text-gray-400">
            Traz grupos e participantes do Benfeitor. O que você ajustar aqui no Wop é mantido e aparece como diferença.
          </p>
        </div>
        <button
          onClick={runSync}
          disabled={busy}
          className="shrink-0 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-black disabled:opacity-50"
        >
          {busy ? 'Sincronizando…' : 'Sincronizar agora'}
        </button>
      </div>

      {error && <p className="text-xs font-bold text-amber-600">{error}</p>}

      {summary && (
        <p className="text-xs font-bold text-gray-500">
          {summary.synced === false
            ? summary.message
            : `Grupos novos: ${summary.groups_created ?? 0} · vinculados a grupos existentes: ${summary.groups_adopted ?? 0} · participantes novos: ${summary.members_created ?? 0} · atualizados: ${summary.members_updated ?? 0} · ligados a usuários: ${summary.members_linked ?? 0} · inativos ignorados: ${summary.members_skipped_inactive ?? 0}`}
          {summary.unmatched && summary.unmatched.length > 0 && ` · Sem missão correspondente no Wop: ${summary.unmatched.join(', ')}`}
        </p>
      )}

      {cands.length > 0 && (
        <div className="space-y-2">
          <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">Vínculos sugeridos ({cands.length})</p>
          {cands.map((c) => (
            <div key={`${c.member_id}-${c.profile_id}`} className="flex items-center justify-between gap-3 text-xs border border-gray-100 rounded-xl p-3">
              <span className="font-bold text-gray-700">
                {c.member_name} <span className="text-gray-400">↔</span> {c.profile_name} ({c.profile_email})
                <span className="ml-2 text-[10px] uppercase text-gray-400">
                  {c.reason === 'email' ? 'e-mail ainda não confirmado' : 'mesmo nome'}
                </span>
              </span>
              <button onClick={() => link(c)} className="px-3 py-1.5 rounded-lg bg-gray-900 text-white font-black">
                Vincular
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2">
        <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">Diferenças com o Benfeitor ({diffs.length})</p>
        {diffs.length === 0 && <p className="text-xs font-bold text-gray-400">Nenhuma diferença.</p>}
        {diffs.map((d) => (
          <div key={`${d.kind}-${d.id}-${d.field}`} className="flex items-center justify-between gap-3 text-xs border border-gray-100 rounded-xl p-3">
            <span className="font-bold text-gray-700">
              {d.name} · {d.label}: Wop <b>{show(d.wop_value)}</b> × Benfeitor <b>{show(d.benfeitor_value)}</b>
            </span>
            {d.benfeitor_value && d.field !== 'active' && (
              <button onClick={() => accept(d)} className="shrink-0 px-3 py-1.5 rounded-lg border border-gray-300 font-black text-gray-700">
                Usar o do Benfeitor
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
