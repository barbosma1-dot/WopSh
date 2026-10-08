import { supabase } from '../supabase';
import { shouldReloadAfterSync } from './poSyncReload';

export { shouldReloadAfterSync };

export interface PoSyncResult {
  ok?: boolean;
  skipped?: string;
  status?: string;
  mode?: string;
  error?: string;
  configured?: boolean;
  me_changed?: boolean;
  users_changed?: number;
  catalog_changed?: number;
}

export async function triggerPoSync(opts: { force?: boolean; full?: boolean } = {}): Promise<PoSyncResult> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) return { error: 'sem_sessao' };
  const qs = opts.full ? '?full=1' : opts.force ? '?force=1' : '';
  try {
    const r = await fetch(`/api/integrations/po/sync${qs}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.access_token}` }
    });
    const body = await r.json().catch(() => ({}));
    return r.ok ? body : { ...body, error: body.error || `http_${r.status}` };
  } catch {
    return { error: 'rede' };
  }
}

let lastAutoRun = 0;
// Gancho de login: ao entrar (ou reabrir com sessão), pede ao servidor uma sincronização. O banco limita a 1/min.
export function startPoSyncOnLogin(): void {
  supabase.auth.onAuthStateChange((event, session) => {
    if (!session || (event !== 'SIGNED_IN' && event !== 'INITIAL_SESSION')) return;
    if (Date.now() - lastAutoRun < 60000) return;
    lastAutoRun = Date.now();
    setTimeout(async () => {
      const res = await triggerPoSync();
      if (shouldReloadAfterSync(res)) window.location.reload();
    }, 1500);
  });
}
