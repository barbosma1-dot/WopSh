// Lógica pura (sem Supabase) para decidir o recarregamento após a sincronização.
export interface PoSyncReloadInfo { me_changed?: boolean }

// Se a sincronização mudou o nível/escopo do próprio usuário, recarrega UMA vez (evita laço).
export function shouldReloadAfterSync(
  res: PoSyncReloadInfo,
  storage: Pick<Storage, 'getItem' | 'setItem'> = sessionStorage,
  now = Date.now()
): boolean {
  if (!res.me_changed) return false;
  const k = 'po_sync_reloaded';
  const last = Number(storage.getItem(k) || 0);
  if (now - last < 120000) return false;
  storage.setItem(k, String(now));
  return true;
}
