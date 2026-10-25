import { supabase } from '../supabase';

// Visão do mês lida ao vivo do Benfeitor da Paz: todas as células e grupos de oração, com os membros e quem partilhou.
export interface BfOverviewMember { member_id: string | null; name: string; active: boolean; member: boolean; fez: boolean }
export interface BfOverviewGroup {
  id: string | null;      // id do grupo no Wop (nulo = ainda não sincronizado)
  ext_id: string;
  name: string;
  tipo: string | null;
  active: boolean;        // situação atual no Benfeitor
  total: number;          // membros do grupo naquele mês
  fez: number;            // quantos partilharam
  members: BfOverviewMember[];
}
export interface BfOverview {
  month: string;          // yyyy-MM
  groups: BfOverviewGroup[];
  missions: { id: string; name: string; total: number; fez: number }[];
  not_in_wop: number;
  generated_at: string;
}

export async function fetchBenfeitorOverview(month: string): Promise<{ ok: true; data: BfOverview } | { ok: false; message: string }> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) return { ok: false, message: 'Sessão expirada. Entre novamente.' };
  try {
    const res = await fetch(`/api/integrations/benfeitor/comunhao?overview=1&month=${encodeURIComponent(month)}`, {
      headers: { Authorization: `Bearer ${session.access_token}` }
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, message: body?.error || 'Não foi possível ler o Benfeitor da Paz.' };
    return { ok: true, data: body as BfOverview };
  } catch {
    return { ok: false, message: 'Sem conexão com o servidor.' };
  }
}
