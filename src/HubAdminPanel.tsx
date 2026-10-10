import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase';

// Painel de gestão central do hub (T4a). Só admin do Wop (o botão que abre este painel já filtra; o banco também).
// Usa apenas RPCs/tabelas da T3/T4: wop_t3_status, wop_admin_links_*, wop_admin_regional_upsert, wop_admin_sector_upsert,
// wop_admin_name_divergences, wop_admin_apply_po_name, wop_admin_nivel_list/decide (P3) e leitura de wop_regionals / wop_sectors / wop_funcoes / missions.
// Nada aqui mostra e-mail.

type Tab = 'status' | 'vinculos' | 'niveis' | 'catalogo' | 'nomes';
type Msg = { kind: 'ok' | 'err'; text: string } | null;

const APPS = ['po', 'pa', 'benfeitor', 'portal', 'evansh', 'adoracao'];
const APP_LABEL: Record<string, string> = {
  po: 'PO', pa: 'PA', benfeitor: 'Benfeitor da Paz', portal: 'Portal Shalom', evansh: 'EvanSh', adoracao: 'Adoração Sh'
};
const TYPE_LABEL: Record<string, string> = { regional: 'Regional', mission: 'Missão', sector: 'Setor', funcao: 'Função' };
const AREAS = ['financeiro', 'apostolico', 'formativo', 'missionario'];
const AREA_LABEL: Record<string, string> = {
  financeiro: 'Financeiro', apostolico: 'Apostólico', formativo: 'Formativo', missionario: 'Missionário (Comunitário)'
};

interface Regional { id: string; name: string; active: boolean }
interface Mission { id: string; name: string; regional_id: string | null }
interface Sector { id: string; mission_id: string; name: string; area: string | null; active: boolean }
interface Funcao { id: string; slug: string; nome: string }
interface Catalog { regionals: Regional[]; missions: Mission[]; sectors: Sector[]; funcoes: Funcao[] }
interface EntityLink {
  id: number; entity_type: string; canonical_id: string | null; app: string; external_id: string;
  external_name: string | null; status: string; proposed_at: string;
}
interface UserLink {
  id: number; app: string; external_user_id: string; profile_id: string; display_name: string | null;
  matched_by: string; status: string; proposed_at: string;
}
interface Divergence { entity_type: string; canonical_id: string; wop_name: string; po_name: string }
interface NivelProp {
  id: number; profile_id: string; nome: string | null; missao: string | null; nivel_agora: string;
  nivel_atual: string; nivel_proposto: string; base_nivel: string | null; status: string;
  error_code: string | null; proposed_at: string; decided_at: string | null;
}
const NIVEL_LABEL: Record<string, string> = {
  admin: 'Admin', regional_coordinator: 'Coordenador regional', mission_coordinator: 'Coordenador de missão',
  sector_coordinator: 'Coordenador de setor', user: 'Usuário'
};
const STATUS_LABEL: Record<string, string> = { pending: 'pendente', approved: 'aprovada', rejected: 'rejeitada' };

const IGNORE_KEY = 'wop_hub_nomes_ignorados';
const readIgnored = (): string[] => {
  try { const v = JSON.parse(localStorage.getItem(IGNORE_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
};
const writeIgnored = (list: string[]) => { try { localStorage.setItem(IGNORE_KEY, JSON.stringify(list)); } catch { /* sem storage */ } };
const errText = (e: any): string => String(e?.message || e || 'erro');

const card = 'bg-white border border-slate-200 rounded-xl p-3';
const btn = 'text-xs px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50';
const btnMain = 'text-xs px-3 py-1.5 rounded-lg bg-[#032756] text-white hover:opacity-90 disabled:opacity-50';
const input = 'text-sm border border-slate-300 rounded-lg px-2 py-1.5 bg-white';

function Banner({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return (
    <div className={`text-sm rounded-lg px-3 py-2 mb-3 ${msg.kind === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'}`}>
      {msg.text}
    </div>
  );
}

// ---------- Catálogo: linhas editáveis ----------
function RegionalRow({ r, onSave, busy }: { r: Regional; onSave: (id: string | null, name: string, active: boolean) => void; busy: boolean }) {
  const [name, setName] = useState(r.name);
  const [active, setActive] = useState(r.active);
  useEffect(() => { setName(r.name); setActive(r.active); }, [r.name, r.active]);
  const dirty = name.trim() !== r.name || active !== r.active;
  return (
    <div className="flex flex-wrap items-center gap-2 py-1.5 border-b border-slate-100 last:border-0">
      <input className={`${input} flex-1 min-w-[160px]`} value={name} onChange={e => setName(e.target.value)} />
      <label className="text-xs flex items-center gap-1"><input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} /> Ativa</label>
      <button className={btnMain} disabled={busy || !dirty || !name.trim()} onClick={() => onSave(r.id, name, active)}>Salvar</button>
    </div>
  );
}

function SectorRow({ s, missions, onSave, busy }: {
  s: Sector | null; missions: Mission[]; busy: boolean;
  onSave: (id: string | null, missionId: string, name: string, area: string | null, active: boolean) => void;
}) {
  const [missionId, setMissionId] = useState(s?.mission_id || '');
  const [name, setName] = useState(s?.name || '');
  const [area, setArea] = useState(s?.area || '');
  const [active, setActive] = useState(s ? s.active : true);
  useEffect(() => {
    if (s) { setMissionId(s.mission_id); setName(s.name); setArea(s.area || ''); setActive(s.active); }
  }, [s?.mission_id, s?.name, s?.area, s?.active]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = !s || missionId !== s.mission_id || name.trim() !== s.name || (area || '') !== (s.area || '') || active !== s.active;
  const save = () => {
    onSave(s ? s.id : null, missionId, name, area || null, active);
    if (!s) { setName(''); setArea(''); }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 py-1.5 border-b border-slate-100 last:border-0">
      <select className={input} value={missionId} onChange={e => setMissionId(e.target.value)}>
        <option value="">Missão…</option>
        {missions.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
      <input className={`${input} flex-1 min-w-[140px]`} placeholder="Nome do setor" value={name} onChange={e => setName(e.target.value)} />
      <select className={input} value={area} onChange={e => setArea(e.target.value)}>
        <option value="">Sem área</option>
        {AREAS.map(a => <option key={a} value={a}>{AREA_LABEL[a]}</option>)}
      </select>
      {s && <label className="text-xs flex items-center gap-1"><input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} /> Ativo</label>}
      <button className={btnMain} disabled={busy || !dirty || !name.trim() || !missionId} onClick={save}>{s ? 'Salvar' : 'Adicionar'}</button>
    </div>
  );
}

// ---------- Painel ----------
export default function HubAdminPanel({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('status');
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const [cat, setCat] = useState<Catalog>({ regionals: [], missions: [], sectors: [], funcoes: [] });

  // status
  const [status, setStatus] = useState<any>(null);
  // vínculos
  const [kind, setKind] = useState<'entity' | 'user'>('entity');
  const [appF, setAppF] = useState('');
  const [statusF, setStatusF] = useState('pending');
  const [entityRows, setEntityRows] = useState<EntityLink[]>([]);
  const [userRows, setUserRows] = useState<UserLink[]>([]);
  const [sel, setSel] = useState<Set<number>>(new Set());
  // níveis (propostas vindas do Portal)
  const [nivRows, setNivRows] = useState<NivelProp[]>([]);
  const [nivStatus, setNivStatus] = useState('pending');
  const [nivSel, setNivSel] = useState<Set<number>>(new Set());
  // nomes
  const [divs, setDivs] = useState<Divergence[]>([]);
  const [ignored, setIgnored] = useState<string[]>(readIgnored());
  const [showIgnored, setShowIgnored] = useState(false);

  const fail = (e: any) => setMsg({ kind: 'err', text: errText(e) });
  const ok = (text: string) => setMsg({ kind: 'ok', text });

  const loadCatalog = useCallback(async () => {
    const [r, m, s, f] = await Promise.all([
      supabase.from('wop_regionals').select('id,name,active').order('name'),
      supabase.from('missions').select('id,name,regional_id').order('name'),
      supabase.from('wop_sectors').select('id,mission_id,name,area,active').order('name'),
      supabase.from('wop_funcoes').select('id,slug,nome,ordem').order('ordem')
    ]);
    const firstErr = r.error || m.error || s.error || f.error;
    if (firstErr) { fail(firstErr); return; }
    setCat({
      regionals: (r.data || []) as Regional[], missions: (m.data || []) as Mission[],
      sectors: (s.data || []) as Sector[], funcoes: (f.data || []) as Funcao[]
    });
  }, []);

  const loadStatus = useCallback(async () => {
    const { data, error } = await supabase.rpc('wop_t3_status');
    if (error) { fail(error); return; }
    setStatus(data);
  }, []);

  const loadLinks = useCallback(async () => {
    const { data, error } = await supabase.rpc('wop_admin_links_list', {
      p_kind: kind, p_app: appF || null, p_status: statusF || null, p_limit: 500
    });
    if (error) { fail(error); return; }
    setSel(new Set());
    if (kind === 'entity') setEntityRows((data || []) as EntityLink[]); else setUserRows((data || []) as UserLink[]);
  }, [kind, appF, statusF]);

  const loadDivs = useCallback(async () => {
    const { data, error } = await supabase.rpc('wop_admin_name_divergences');
    if (error) { fail(error); return; }
    setDivs((data || []) as Divergence[]);
  }, []);

  const loadNiveis = useCallback(async () => {
    const { data, error } = await supabase.rpc('wop_admin_nivel_list', { p_status: nivStatus, p_limit: 200 });
    if (error) { fail(error); return; }
    setNivSel(new Set());
    setNivRows((data || []) as NivelProp[]);
  }, [nivStatus]);

  useEffect(() => { loadCatalog(); }, [loadCatalog]);
  useEffect(() => { setMsg(null); if (tab === 'status') loadStatus(); if (tab === 'nomes') loadDivs(); }, [tab, loadStatus, loadDivs]);
  useEffect(() => { if (tab === 'vinculos') loadLinks(); }, [tab, loadLinks]);
  useEffect(() => { if (tab === 'niveis') loadNiveis(); }, [tab, loadNiveis]);

  const nameOf = useCallback((type: string, id: string | null): string => {
    if (!id) return '—';
    if (type === 'regional') return cat.regionals.find(x => x.id === id)?.name || id.slice(0, 8);
    if (type === 'mission') return cat.missions.find(x => x.id === id)?.name || id.slice(0, 8);
    if (type === 'funcao') return cat.funcoes.find(x => x.id === id)?.nome || id.slice(0, 8);
    if (type === 'sector') {
      const s = cat.sectors.find(x => x.id === id);
      if (!s) return id.slice(0, 8);
      return `${s.name} (${cat.missions.find(m => m.id === s.mission_id)?.name || '?'})`;
    }
    return id.slice(0, 8);
  }, [cat]);

  const optionsFor = (type: string): { id: string; label: string }[] => {
    if (type === 'regional') return cat.regionals.map(x => ({ id: x.id, label: x.name }));
    if (type === 'mission') return cat.missions.map(x => ({ id: x.id, label: x.name }));
    if (type === 'funcao') return cat.funcoes.map(x => ({ id: x.id, label: x.nome }));
    if (type === 'sector') return cat.sectors.map(x => ({ id: x.id, label: nameOf('sector', x.id) }));
    return [];
  };

  // ----- ações: vínculos -----
  const decide = async (approve: boolean) => {
    let ids = Array.from(sel);
    let skipped = 0;
    if (kind === 'entity' && approve) {
      const withCanon = new Set(entityRows.filter(r => r.canonical_id).map(r => r.id));
      const keep = ids.filter(i => withCanon.has(i));
      skipped = ids.length - keep.length;
      ids = keep;
    }
    if (!ids.length) { fail(skipped ? 'Os itens selecionados não têm id canônico: escolha o canônico antes de aprovar.' : 'Nada selecionado.'); return; }
    setBusy(true);
    const { data, error } = await supabase.rpc('wop_admin_links_decide', { p_kind: kind, p_ids: ids, p_approve: approve });
    setBusy(false);
    if (error) { fail(error); return; }
    const extra = skipped ? ` ${skipped} sem canônico foram ignorados.` : '';
    if ((data?.errors ?? 0) > 0) fail(`${data.ok} ok, ${data.errors} com erro (ex.: já existe outro externo aprovado para o mesmo canônico).${extra}`);
    else ok(`${data?.ok ?? 0} ${approve ? 'aprovado(s)' : 'rejeitado(s)'}.${extra}`);
    loadLinks();
  };

  const setCanonical = async (linkId: number, canonical: string) => {
    if (!canonical) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('wop_admin_link_set_canonical', { p_link_id: linkId, p_canonical: canonical });
    setBusy(false);
    if (error) { fail(error); return; }
    if (data === false) fail('Canônico inválido para este tipo.'); else ok('Canônico atribuído; o vínculo voltou para pendente.');
    loadLinks();
  };

  const toggle = (id: number) => setSel(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const rows = kind === 'entity' ? entityRows : userRows;
  const allSelected = rows.length > 0 && sel.size === rows.length;

  // ----- ações: níveis -----
  const toggleNiv = (id: number) => setNivSel(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const pendingNiv = nivRows.filter(r => r.status === 'pending');
  const allNivSelected = pendingNiv.length > 0 && pendingNiv.every(r => nivSel.has(r.id));
  const decideNiveis = async (approve: boolean) => {
    const ids = Array.from(nivSel);
    if (!ids.length) { fail('Nada selecionado.'); return; }
    if (approve && !window.confirm(`Aprovar ${ids.length} mudança(s) de nível? O nível será alterado no Wop agora.`)) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('wop_admin_nivel_decide', { p_ids: ids, p_approve: approve });
    setBusy(false);
    if (error) { fail(error); return; }
    if ((data?.errors ?? 0) > 0) fail(`${data.ok} ok, ${data.errors} com erro. Veja o motivo na proposta que continuou pendente.`);
    else ok(`${data?.ok ?? 0} ${approve ? 'aprovada(s)' : 'rejeitada(s)'}.`);
    loadNiveis();
  };

  // ----- ações: catálogo -----
  const saveRegional = async (id: string | null, name: string, active: boolean) => {
    setBusy(true);
    const { error } = await supabase.rpc('wop_admin_regional_upsert', { p_id: id, p_name: name, p_active: active });
    setBusy(false);
    if (error) { fail(error.code === '23505' ? 'Já existe uma regional com esse nome.' : error); return; }
    ok(id ? 'Regional salva.' : 'Regional criada.');
    loadCatalog();
  };

  const saveSector = async (id: string | null, missionId: string, name: string, area: string | null, active: boolean) => {
    setBusy(true);
    const { error } = await supabase.rpc('wop_admin_sector_upsert', { p_id: id, p_mission_id: missionId, p_name: name, p_area: area, p_active: active });
    setBusy(false);
    if (error) { fail(error.code === '23505' ? 'Já existe um setor com esse nome nesta missão.' : error); return; }
    ok(id ? 'Setor salvo.' : 'Setor criado.');
    loadCatalog();
  };

  // A regional da missão é o id canônico; o texto antigo acompanha pelo gatilho. Para limpar, zera os dois.
  const setMissionRegional = async (missionId: string, regionalId: string) => {
    setBusy(true);
    const patch = regionalId ? { regional_id: regionalId } : { regional_id: null, regional: null };
    const { error } = await supabase.from('missions').update(patch).eq('id', missionId);
    setBusy(false);
    if (error) { fail(error); return; }
    ok('Regional da missão atualizada.');
    loadCatalog();
  };

  // ----- ações: nomes -----
  const ignoreKey = (d: Divergence) => `${d.canonical_id}|${d.po_name}`;
  const visibleDivs = useMemo(() => divs.filter(d => showIgnored || !ignored.includes(ignoreKey(d))), [divs, ignored, showIgnored]);
  const applyName = async (d: Divergence) => {
    if (!window.confirm(`Trocar "${d.wop_name}" por "${d.po_name}" no Wop? Isso renomeia o catálogo (e o texto da regional nas tabelas antigas).`)) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('wop_admin_apply_po_name', { p_type: d.entity_type, p_canonical: d.canonical_id });
    setBusy(false);
    if (error) { fail(error.message === 'nome_ja_existe' ? 'Já existe outro item com esse nome no Wop.' : error); return; }
    if (data === false) fail('Nada aplicado (vínculo ou nome do PO indisponível).'); else ok('Nome aplicado.');
    loadDivs(); loadCatalog();
  };
  const ignoreDiv = (d: Divergence) => { const n = [...ignored, ignoreKey(d)]; setIgnored(n); writeIgnored(n); };
  const restoreIgnored = () => { setIgnored([]); writeIgnored([]); };

  const tabBtn = (t: Tab, label: string) => (
    <button key={t} onClick={() => setTab(t)}
      className={`text-sm px-3 py-1.5 rounded-lg ${tab === t ? 'bg-[#032756] text-white' : 'bg-slate-100 text-slate-700'}`}>{label}</button>
  );

  const missionsByRegional = cat.missions;

  return (
    <div className="fixed inset-0 z-[70] bg-slate-50 overflow-auto" style={{ fontFamily: 'system-ui, sans-serif' }}>
      <div className="max-w-4xl mx-auto p-3 sm:p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-bold text-slate-900">Hub de usuários — gestão central</h2>
          <button className={btn} onClick={onClose}>Fechar</button>
        </div>
        <div className="flex flex-wrap gap-2 mb-3">
          {tabBtn('status', 'Status')}{tabBtn('vinculos', 'Vínculos')}{tabBtn('niveis', 'Níveis')}{tabBtn('catalogo', 'Catálogo')}{tabBtn('nomes', 'Nomes PO × Wop')}
        </div>
        <Banner msg={msg} />

        {tab === 'status' && (
          <div className="space-y-3">
            {!status ? <div className={card}>Carregando…</div> : (
              <>
                <div className={`${card} grid grid-cols-2 sm:grid-cols-3 gap-2 text-sm`}>
                  <div>Regionais ativas: <b>{status.regionais}</b></div>
                  <div>Setores ativos: <b>{status.setores}</b></div>
                  <div>Funções: <b>{status.funcoes}</b></div>
                  <div>Missões sem regional: <b>{status.missoes_sem_regional_id}</b></div>
                  <div>Perfis sem regional: <b>{status.perfis_sem_regional_id}</b></div>
                </div>
                <div className={card}>
                  <div className="text-sm font-semibold mb-1">Vínculos por app</div>
                  <table className="text-xs w-full">
                    <thead><tr className="text-left text-slate-500"><th>App</th><th>Entidades (pend/aprov/rej)</th><th>Usuários (pend/aprov/rej)</th></tr></thead>
                    <tbody>
                      {APPS.map(a => {
                        const c = (o: any) => ['pending', 'approved', 'rejected'].map(s => o?.[`${a}:${s}`] ?? 0).join(' / ');
                        return <tr key={a} className="border-t border-slate-100"><td className="py-1">{APP_LABEL[a]}</td><td>{c(status.vinculos_entidade)}</td><td>{c(status.vinculos_usuario)}</td></tr>;
                      })}
                    </tbody>
                  </table>
                </div>
                <div className={card}>
                  <div className="text-sm font-semibold mb-1">Auditoria recente (sem e-mails)</div>
                  {(status.auditoria || []).length === 0 && <div className="text-xs text-slate-500">Nada ainda.</div>}
                  {(status.auditoria || []).map((a: any, i: number) => (
                    <div key={i} className="text-xs border-t border-slate-100 py-1">
                      {new Date(a.at).toLocaleString('pt-BR')} · {a.action}{a.app ? ` · ${APP_LABEL[a.app] || a.app}` : ''}{a.entity_type ? ` · ${a.entity_type}` : ''}
                    </div>
                  ))}
                </div>
                <button className={btn} onClick={loadStatus}>Atualizar</button>
              </>
            )}
          </div>
        )}

        {tab === 'vinculos' && (
          <div className="space-y-3">
            <div className={`${card} flex flex-wrap items-center gap-2`}>
              <select className={input} value={kind} onChange={e => setKind(e.target.value as 'entity' | 'user')}>
                <option value="entity">Entidades (regional, missão, setor, função)</option>
                <option value="user">Usuários</option>
              </select>
              <select className={input} value={appF} onChange={e => setAppF(e.target.value)}>
                <option value="">Todos os apps</option>
                {APPS.map(a => <option key={a} value={a}>{APP_LABEL[a]}</option>)}
              </select>
              <select className={input} value={statusF} onChange={e => setStatusF(e.target.value)}>
                <option value="pending">Pendentes</option><option value="approved">Aprovados</option>
                <option value="rejected">Rejeitados</option><option value="">Todos</option>
              </select>
              <button className={btn} onClick={loadLinks}>Atualizar</button>
            </div>
            <div className={card}>
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <label className="text-xs flex items-center gap-1">
                  <input type="checkbox" checked={allSelected} onChange={e => setSel(e.target.checked ? new Set(rows.map(r => r.id)) : new Set())} />
                  Selecionar tudo ({rows.length})
                </label>
                <button className={btnMain} disabled={busy || sel.size === 0} onClick={() => decide(true)}>Aprovar ({sel.size})</button>
                <button className={btn} disabled={busy || sel.size === 0} onClick={() => decide(false)}>Rejeitar ({sel.size})</button>
              </div>
              {rows.length === 0 && <div className="text-sm text-slate-500">Nenhum vínculo com esses filtros.</div>}
              {kind === 'entity' && entityRows.map(r => (
                <div key={r.id} className="border-t border-slate-100 py-2 text-sm">
                  <label className="flex items-start gap-2">
                    <input type="checkbox" className="mt-1" checked={sel.has(r.id)} onChange={() => toggle(r.id)} />
                    <span className="flex-1">
                      <b>{TYPE_LABEL[r.entity_type] || r.entity_type}</b> · {APP_LABEL[r.app] || r.app} · <span className="text-xs text-slate-500">{r.status}</span>
                      <div className="text-xs text-slate-600">Externo: {r.external_name || '—'} <span className="text-slate-400">({r.external_id})</span></div>
                      <div className="text-xs text-slate-600">Canônico no Wop: <b>{nameOf(r.entity_type, r.canonical_id)}</b></div>
                    </span>
                  </label>
                  <div className="ml-6 mt-1">
                    <select className={`${input} text-xs`} disabled={busy} value="" onChange={e => setCanonical(r.id, e.target.value)}>
                      <option value="">{r.canonical_id ? 'Reatribuir canônico…' : 'Escolher canônico…'}</option>
                      {optionsFor(r.entity_type).map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                    </select>
                  </div>
                </div>
              ))}
              {kind === 'user' && userRows.map(r => (
                <div key={r.id} className="border-t border-slate-100 py-2 text-sm">
                  <label className="flex items-start gap-2">
                    <input type="checkbox" className="mt-1" checked={sel.has(r.id)} onChange={() => toggle(r.id)} />
                    <span className="flex-1">
                      <b>{r.display_name || 'Sem nome'}</b> · {APP_LABEL[r.app] || r.app} · <span className="text-xs text-slate-500">{r.status}</span>
                      <div className="text-xs text-slate-600">Id no app: {r.external_user_id} · casado por {r.matched_by}</div>
                    </span>
                  </label>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'niveis' && (
          <div className="space-y-3">
            <div className={`${card} text-xs text-slate-600`}>
              Mudanças de nível sugeridas pelo Portal Shalom. Nada muda até você aprovar; ao aprovar, o nível é aplicado pelas mesmas regras da edição de usuário. Admin técnico não entra aqui.
            </div>
            <div className={`${card} flex flex-wrap items-center gap-2`}>
              <select className={input} value={nivStatus} onChange={e => setNivStatus(e.target.value)}>
                <option value="pending">Pendentes</option><option value="approved">Aprovadas</option>
                <option value="rejected">Rejeitadas</option><option value="all">Todas</option>
              </select>
              <button className={btn} onClick={loadNiveis}>Atualizar</button>
            </div>
            <div className={card}>
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <label className="text-xs flex items-center gap-1">
                  <input type="checkbox" checked={allNivSelected} onChange={e => setNivSel(e.target.checked ? new Set(pendingNiv.map(r => r.id)) : new Set())} />
                  Selecionar pendentes ({pendingNiv.length})
                </label>
                <button className={btnMain} disabled={busy || nivSel.size === 0} onClick={() => decideNiveis(true)}>Aprovar ({nivSel.size})</button>
                <button className={btn} disabled={busy || nivSel.size === 0} onClick={() => decideNiveis(false)}>Rejeitar ({nivSel.size})</button>
              </div>
              {nivRows.length === 0 && <div className="text-sm text-slate-500">Nenhuma proposta com esse filtro.</div>}
              {nivRows.map(r => (
                <div key={r.id} className="border-t border-slate-100 py-2 text-sm">
                  <label className="flex items-start gap-2">
                    <input type="checkbox" className="mt-1" disabled={r.status !== 'pending'} checked={nivSel.has(r.id)} onChange={() => toggleNiv(r.id)} />
                    <span className="flex-1">
                      <b>{r.nome || `Perfil ${r.profile_id.slice(0, 8)}`}</b>{r.missao ? ` · ${r.missao}` : ''} · <span className="text-xs text-slate-500">{STATUS_LABEL[r.status] || r.status}</span>
                      <div className="text-xs text-slate-600">
                        Agora no Wop: <b>{NIVEL_LABEL[r.nivel_agora] || r.nivel_agora}</b> → proposto: <b>{NIVEL_LABEL[r.nivel_proposto] || r.nivel_proposto}</b>
                      </div>
                      {r.status === 'pending' && r.nivel_agora !== r.nivel_atual && (
                        <div className="text-xs text-amber-700">O nível mudou no Wop depois da proposta (era {NIVEL_LABEL[r.nivel_atual] || r.nivel_atual}).</div>
                      )}
                      {r.error_code && <div className="text-xs text-red-700">Última tentativa recusada: {r.error_code}</div>}
                      <div className="text-xs text-slate-400">Proposta em {new Date(r.proposed_at).toLocaleString('pt-BR')}</div>
                    </span>
                  </label>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'catalogo' && (
          <div className="space-y-3">
            <div className={card}>
              <div className="text-sm font-semibold mb-1">Regionais</div>
              {cat.regionals.map(r => <RegionalRow key={r.id} r={r} busy={busy} onSave={saveRegional} />)}
              <RegionalRow key={`novo-${cat.regionals.length}`} r={{ id: '', name: '', active: true }} busy={busy} onSave={(_id, n, a) => saveRegional(null, n, a)} />
              <div className="text-xs text-slate-500 mt-1">Última linha = nova regional. Renomear propaga o texto às tabelas antigas.</div>
            </div>
            <div className={card}>
              <div className="text-sm font-semibold mb-1">Missões → regional</div>
              {missionsByRegional.map(m => (
                <div key={m.id} className="flex flex-wrap items-center gap-2 py-1.5 border-b border-slate-100 last:border-0 text-sm">
                  <span className="flex-1 min-w-[140px]">{m.name}</span>
                  <select className={input} disabled={busy} value={m.regional_id || ''} onChange={e => setMissionRegional(m.id, e.target.value)}>
                    <option value="">Sem regional</option>
                    {cat.regionals.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                </div>
              ))}
            </div>
            <div className={card}>
              <div className="text-sm font-semibold mb-1">Setores</div>
              {cat.sectors.length === 0 && <div className="text-xs text-slate-500 mb-1">Nenhum setor cadastrado.</div>}
              {cat.sectors.map(s => <SectorRow key={s.id} s={s} missions={cat.missions} busy={busy} onSave={saveSector} />)}
              <SectorRow s={null} missions={cat.missions} busy={busy} onSave={saveSector} />
              <div className="text-xs text-slate-500 mt-1">Última linha = novo setor. O setor por usuário ainda não existe (fica para a T4b).</div>
            </div>
          </div>
        )}

        {tab === 'nomes' && (
          <div className="space-y-3">
            <div className={`${card} text-xs text-slate-600`}>
              Compara o nome do PO (vínculos do PO aprovados) com o nome do catálogo do Wop. Nada é renomeado sozinho.
            </div>
            <div className="flex flex-wrap gap-2">
              <button className={btn} onClick={loadDivs}>Atualizar</button>
              <label className="text-xs flex items-center gap-1"><input type="checkbox" checked={showIgnored} onChange={e => setShowIgnored(e.target.checked)} /> Mostrar ignoradas</label>
              {ignored.length > 0 && <button className={btn} onClick={restoreIgnored}>Restaurar ignoradas ({ignored.length})</button>}
            </div>
            <div className={card}>
              {visibleDivs.length === 0 && <div className="text-sm text-slate-500">Nenhuma divergência.</div>}
              {visibleDivs.map(d => (
                <div key={ignoreKey(d)} className="border-t border-slate-100 first:border-0 py-2 text-sm">
                  <b>{TYPE_LABEL[d.entity_type] || d.entity_type}</b>
                  <div className="text-xs">Wop: <b>{d.wop_name}</b></div>
                  <div className="text-xs">PO: <b>{d.po_name}</b></div>
                  <div className="flex gap-2 mt-1">
                    <button className={btnMain} disabled={busy} onClick={() => applyName(d)}>Aplicar nome do PO</button>
                    {!ignored.includes(ignoreKey(d)) && <button className={btn} onClick={() => ignoreDiv(d)}>Ignorar</button>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
