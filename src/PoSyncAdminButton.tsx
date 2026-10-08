import { useEffect, useState } from 'react';
import { supabase } from './lib/supabase';
import { triggerPoSync, shouldReloadAfterSync } from './lib/poSync';

// Botão discreto, só para admin do PA: "Sincronizar agora" e "Ressincronizar tudo" com o PO.
export default function PoSyncAdminButton() {
  const [isAdmin, setIsAdmin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [info, setInfo] = useState('');
  const [source, setSource] = useState<'po' | 'wop'>('po');

  useEffect(() => {
    let alive = true;
    const check = async (uid?: string) => {
      if (!uid) { if (alive) setIsAdmin(false); return; }
      const { data } = await supabase.from('users').select('role').or(`id.eq.${uid},auth_id.eq.${uid}`).limit(1);
      if (alive) setIsAdmin(data?.[0]?.role === 'admin');
    };
    supabase.auth.getSession().then(({ data }) => check(data.session?.user.id));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, s) => { setTimeout(() => check(s?.user.id), 0); });
    return () => { alive = false; subscription.unsubscribe(); };
  }, []);

  const loadStatus = async () => {
    const { data, error } = await supabase.rpc('pa_po_sync_status');
    if (error || !data) { setInfo('Sem status disponível.'); return; }
    const s = data.state || {};
    setSource(data.source === 'wop' ? 'wop' : 'po');
    const src = data.source === 'wop' ? 'Wop' : 'PO';
    const when = s.last_ok_at ? new Date(s.last_ok_at).toLocaleString('pt-BR') : 'nunca';
    setInfo(`Último sync ok: ${when}\nStatus: ${s.last_status || '-'} (${s.last_mode || '-'})\nFonte: ${src}\nCursor: ${data.source === 'wop' ? (s.wop_cursor ?? 0) : (s.last_cursor ?? 0)}\nEntidades sem vínculo no ${src}: ${data.source === 'wop' ? (data.wop_unmapped ?? 0) : (data.unmapped ?? 0)}${s.last_error ? `\nErro: ${s.last_error}` : ''}`);
  };

  const run = async (full: boolean) => {
    if (full && !window.confirm(source === 'wop'
      ? 'Ressincronizar TUDO com o Wop? Quem não aparece no Wop não é alterado; só perde acesso quem estiver inativo lá.'
      : 'Ressincronizar TUDO com o PO? Quem não estiver no PO perderá o acesso aqui.')) return;
    setBusy(true);
    const res = await triggerPoSync({ force: true, full });
    setBusy(false);
    await loadStatus();
    if (res.error) setInfo(prev => `Falha: ${res.error}\n${prev}`);
    else if (shouldReloadAfterSync(res)) window.location.reload();
  };

  const simulate = async () => {
    setBusy(true);
    const res = await triggerPoSync({ dry: true });
    setBusy(false);
    if (res.error) { setInfo(`Simulação falhou: ${res.error}`); return; }
    const u = res.users || {};
    const m = res.catalog_unmapped || {};
    setInfo(`SIMULAÇÃO (nada foi gravado)\nUsuários que mudariam: ${u.changed ?? 0}\nRebaixados: ${u.demoted ?? 0} · Promovidos: ${u.promoted ?? 0}\nSó escopo: ${u.scope_only ?? 0}\nNomes de catálogo que mudariam: ${res.catalog_renames ?? 0}\nSem vínculo no Wop: regionais ${m.regional ?? 0}, missões ${m.mission ?? 0}, setores ${m.sector ?? 0}\nVinculadas: ${m.mapeadas ?? 0}\nUsuários do PA ausentes no Wop (não mudam): ${res.applied?.users_absent_in_wop ?? 0}`);
  };

  if (!isAdmin) return null;
  const btn = { fontSize: 12, padding: '6px 10px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' } as const;
  return (
    <div style={{ position: 'fixed', left: 12, bottom: 12, zIndex: 60, fontFamily: 'system-ui, sans-serif' }}>
      {open && (
        <div style={{ background: '#fff', border: '1px solid #cbd5e1', borderRadius: 10, padding: 10, marginBottom: 6, width: 260, boxShadow: '0 4px 12px rgba(0,0,0,.15)' }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button style={btn} disabled={busy} onClick={() => run(false)}>{busy ? 'Sincronizando…' : 'Sincronizar agora'}</button>
            <button style={btn} disabled={busy} onClick={() => run(true)}>Ressincronizar tudo</button>
            <button style={btn} disabled={busy} onClick={simulate}>Simular (Wop)</button>
          </div>
          {info && <pre style={{ fontSize: 11, whiteSpace: 'pre-wrap', margin: '8px 0 0', color: '#334155' }}>{info}</pre>}
        </div>
      )}
      <button style={{ ...btn, background: '#032756', color: '#fff', border: 'none' }} onClick={() => { setOpen(o => !o); if (!open) loadStatus(); }}>
        Sync {source === 'wop' ? 'Wop' : 'PO'}
      </button>
    </div>
  );
}
