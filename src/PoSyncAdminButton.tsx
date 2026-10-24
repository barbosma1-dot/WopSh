import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import HubAdminPanel from './HubAdminPanel';

// Botão discreto, só para admin do Wop: "Hub" (painel de gestão central de usuários, níveis e catálogo).
// O antigo "Sync PO" foi removido: o Wop é a fonte e não puxa mais do PO.
export default function PoSyncAdminButton() {
  const [isAdmin, setIsAdmin] = useState(false);
  const [hubOpen, setHubOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    const check = async (uid?: string) => {
      if (!uid) { if (alive) setIsAdmin(false); return; }
      const { data } = await supabase.from('profiles').select('role').eq('id', uid).limit(1);
      if (alive) setIsAdmin(data?.[0]?.role === 'admin');
    };
    supabase.auth.getSession().then(({ data }) => check(data.session?.user.id));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, s) => { setTimeout(() => check(s?.user.id), 0); });
    return () => { alive = false; subscription.unsubscribe(); };
  }, []);

  if (!isAdmin) return null;
  const btn = { fontSize: 12, padding: '6px 10px', borderRadius: 8, border: 'none', background: '#032756', color: '#fff', cursor: 'pointer' } as const;
  return (
    <div style={{ position: 'fixed', left: 12, bottom: 12, zIndex: 60, fontFamily: 'system-ui, sans-serif' }}>
      <button style={btn} onClick={() => setHubOpen(true)}>Hub</button>
      {hubOpen && <HubAdminPanel onClose={() => setHubOpen(false)} />}
    </div>
  );
}
