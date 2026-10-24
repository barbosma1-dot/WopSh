// Códigos de convite por cargo no Wop (esquema copiado do PA).
// Passos: Regional/Local → Regional → Missão → Área → Ministério/Função → Nível (Coordenador / Núcleo / Membro).
// O que é automático fica travado. A permissão final é conferida no banco (wop_conv_gerar / wop_conv_pode).
import { useEffect, useMemo, useState } from 'react';
import { Copy, Check, Trash2 } from 'lucide-react';
import { Modal, ModalActions } from './kit';
import { supabase } from './supabase';
import type { Mission, UserProfile } from './types';

interface No { id: string; nome: string; tipo: string; area: string | null; mission_id: string | null; regional_id: string | null; ordem: number }
interface Funcao { id: string; slug: string; nome: string; nivel_sugerido: string; area: string | null }
interface Regional { id: string; name: string }
type Papel = 'responsavel' | 'coordenador' | 'nucleo' | 'membro' | 'gestor_estrategico';

const SEC = '__secretaria';
const AREAS: Array<{ k: string; t: string }> = [
  { k: 'missionaria', t: 'Missionária / Comunitária / Estratégica' },
  { k: 'apostolica', t: 'Apostólica' },
  { k: 'financeira', t: 'Financeira' },
  { k: 'formativa', t: 'Formativa' }
];
// Os nós usam a área no feminino (apostolica); o catálogo de cargos usa o masculino (apostolico).
const AREA_CARGO: Record<string, string> = { missionaria: 'missionario', apostolica: 'apostolico', financeira: 'financeiro', formativa: 'formativo' };
const CARGO_REGIONAL: Record<string, string> = {
  missionaria: 'responsavel-regional', apostolica: 'animador-apostolico-regional',
  financeira: 'economo-regional', formativa: 'animador-formativo-regional'
};
const NIVEIS: Array<{ k: 'coordenador' | 'nucleo' | 'membro'; t: string }> = [
  { k: 'coordenador', t: 'Coordenador' }, { k: 'nucleo', t: 'Núcleo' }, { k: 'membro', t: 'Membro' }
];
const ESTRUTURAL = /^(area|conselho)$/;
// Nós cujo coordenador tem cargo próprio no catálogo, com nome diferente do nó.
const CARGO_COORD_DO_NO: Record<string, string> = {
  'nucleo apostolico': 'cap-coordenador-apostolico',
  'grupos de oracao': 'pastor-grupo-de-oracao',
  'celulas da alianca': 'formador-comunitario-cal'
};
const ROTULO_COORD: Record<string, string> = {
  'cap-coordenador-apostolico': 'Coordenador Apostólico',
  'pastor-grupo-de-oracao': 'Pastor',
  'formador-comunitario-cal': 'Formador Comunitário'
};
const norm = (s: string) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const semCoord = (nome: string) => norm(nome).replace(/^coord\.?\s*/, '').replace(/^coordenador(a)?\s+(de\s+)?/, '');

function ordenarArvore(lista: No[], pais: Array<{ child_id: string; parent_id: string }>): Array<{ n: No; depth: number }> {
  const ids = new Set(lista.map(n => n.id));
  const byId = new Map(lista.map(n => [n.id, n] as const));
  const kids = new Map<string, No[]>();
  const temPai = new Set<string>();
  for (const e of pais) {
    if (!ids.has(e.child_id) || !ids.has(e.parent_id)) continue;
    temPai.add(e.child_id);
    kids.set(e.parent_id, [...(kids.get(e.parent_id) || []), byId.get(e.child_id) as No]);
  }
  const byOrdem = (a: No, b: No) => (a.ordem ?? 0) - (b.ordem ?? 0) || a.nome.localeCompare(b.nome);
  const out: Array<{ n: No; depth: number }> = [];
  const seen = new Set<string>();
  const visita = (n: No, depth: number) => {
    if (seen.has(n.id)) return;
    seen.add(n.id); out.push({ n, depth });
    for (const c of (kids.get(n.id) || []).sort(byOrdem)) visita(c, depth + 1);
  };
  for (const r of lista.filter(n => !temPai.has(n.id)).sort(byOrdem)) visita(r, 0);
  for (const n of [...lista].sort(byOrdem)) visita(n, 0);
  return out;
}

const cls = 'w-full px-4 py-3 rounded-xl border border-gray-200 focus:ring-2 focus:ring-indigo-500 outline-none transition-all text-sm font-bold disabled:opacity-50 disabled:bg-gray-50';
const lbl = 'block text-xs font-bold text-gray-400 uppercase mb-2';
const hint = 'text-[11px] font-bold text-gray-400 mt-1';

export const NovoConviteModal = ({ onClose, onCreated, missions, userProfile }: {
  onClose: () => void; onCreated: () => void; missions: Mission[]; userProfile: UserProfile | null;
}) => {
  const [nos, setNos] = useState<No[]>([]);
  const [pais, setPais] = useState<Array<{ child_id: string; parent_id: string }>>([]);
  const [funcoes, setFuncoes] = useState<Funcao[]>([]);
  const [regionals, setRegionals] = useState<Regional[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  const [abr, setAbr] = useState<'regional' | 'local'>('local');
  const [regionalSel, setRegionalSel] = useState('');
  const [missionSel, setMissionSel] = useState('');
  const [area, setArea] = useState('');
  const [noId, setNoId] = useState('');
  const [nivel, setNivel] = useState<'' | 'coordenador' | 'nucleo' | 'membro'>('');
  const [maxUses, setMaxUses] = useState(1);
  const [dias, setDias] = useState(7);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [created, setCreated] = useState<{ code: string; texto: string } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    (async () => {
      const [n, p, f, r] = await Promise.all([
        supabase.from('wop_estrutura').select('id, nome, tipo, area, mission_id, regional_id, ordem').eq('active', true).order('ordem'),
        supabase.from('wop_estrutura_pais').select('child_id, parent_id'),
        supabase.from('wop_funcoes').select('id, slug, nome, nivel_sugerido, area').eq('active', true).order('ordem'),
        supabase.from('wop_regionals').select('id, name').eq('active', true).order('name')
      ]);
      if (n.error || f.error) setLoadErr('Não foi possível carregar a estrutura: ' + (n.error?.message || f.error?.message));
      setNos((n.data || []) as No[]);
      setPais((p.data || []) as Array<{ child_id: string; parent_id: string }>);
      setFuncoes((f.data || []) as Funcao[]);
      setRegionals((r.data || []) as Regional[]);
      setLoading(false);
    })();
  }, []);

  const isAdmin = userProfile?.role === 'admin';
  const podeRegional = isAdmin || userProfile?.role === 'regional_coordinator';
  // 1) Abrangência: quem não é Administrador nem Coordenador Regional é sempre Local.
  const abrEf: 'regional' | 'local' = podeRegional ? abr : 'local';

  // 2) Regional: a minha (travada) para quem não é Administrador.
  const minhaRegional = useMemo(() => {
    const byName = regionals.find(r => r.name.trim() === (userProfile?.regional || '').trim())?.id;
    if (byName) return byName;
    const mReg = missions.find(m => m.id === userProfile?.missionId)?.regional;
    return regionals.find(r => r.name.trim() === (mReg || '').trim())?.id || '';
  }, [regionals, missions, userProfile]);
  const regionalEf = isAdmin ? regionalSel : minhaRegional;
  const regionalNome = regionals.find(r => r.id === regionalEf)?.name || '';

  // 3) Missão: só vale na abrangência Local.
  const missoesDaRegional = missions.filter(m => !regionalEf || (m.regional || '').trim() === regionalNome.trim());
  const missaoEf = abrEf === 'regional' ? '' : (podeRegional
    ? (missoesDaRegional.some(m => m.id === missionSel) ? missionSel : '')
    : (userProfile?.missionId || ''));
  const mission = missions.find(m => m.id === missaoEf);
  const escopoOk = abrEf === 'local' ? !!missaoEf : !!regionalEf;

  // 4) Área e 5) Ministério / Função
  const noDoEscopo = (n: No) => abrEf === 'local' ? n.mission_id === missaoEf : (!n.mission_id && n.regional_id === regionalEf);
  const areaNode = useMemo(() => area && escopoOk
    ? nos.find(n => noDoEscopo(n) && n.area === area && norm(n.tipo) === 'area') : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [nos, area, abrEf, missaoEf, regionalEf, escopoOk]);
  const ministerios = useMemo(() => {
    if (!area || !escopoOk || abrEf === 'regional') return [];
    return ordenarArvore(nos.filter(n => noDoEscopo(n) && n.area === area && !ESTRUTURAL.test(norm(n.tipo))), pais);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nos, pais, area, abrEf, missaoEf, regionalEf, escopoOk]);

  const cargoPorSlug = (slug: string) => funcoes.find(f => f.slug === slug);
  const secCargo = cargoPorSlug('secretaria-do-conselho');
  const regCargo = area ? cargoPorSlug(CARGO_REGIONAL[area]) : undefined;
  // Cargo que lidera a área no Local: Responsável Local (Missionária) e Ecônomo Local (Financeira).
  const respLocal = abrEf !== 'local' ? undefined
    : area === 'missionaria' ? cargoPorSlug('responsavel-local')
    : area === 'financeira' ? cargoPorSlug('economo-local') : undefined;

  const secSel = noId === SEC && !!secCargo && !!areaNode;
  const regSel = abrEf === 'regional' && noId === 'regional' && !!regCargo && !!areaNode;
  const respSel = abrEf === 'local' && !!areaNode && noId === areaNode.id && !!respLocal;
  const noNormal = !secSel && !regSel && !respSel ? ministerios.find(x => x.n.id === noId)?.n : undefined;
  const no: No | undefined = secSel || regSel || respSel ? areaNode : noNormal;
  const travado = secSel || regSel || respSel;

  const acharCoord = (n: No): Funcao | undefined => {
    const nome = norm(n.nome);
    const esp = CARGO_COORD_DO_NO[nome];
    if (esp) return funcoes.find(f => f.slug === esp);
    return funcoes.find(f => {
      if (f.area && f.area !== AREA_CARGO[area]) return false;
      const c = semCoord(f.nome);
      return c === nome || (c.startsWith(nome + ' ') && c.length > nome.length);
    });
  };

  // Resultado: estrutura, papel e cargo do convite.
  const alvo = useMemo((): { papel: Papel; funcao: Funcao | undefined; nivelTxt: string } | null => {
    if (!no) return null;
    if (secSel && secCargo) return { papel: 'gestor_estrategico', funcao: secCargo, nivelTxt: secCargo.nome };
    if (regSel && regCargo) return { papel: regCargo.slug === 'responsavel-regional' ? 'responsavel' : 'coordenador', funcao: regCargo, nivelTxt: regCargo.nome };
    if (respSel && respLocal) return { papel: 'responsavel', funcao: respLocal, nivelTxt: respLocal.nome };
    if (!nivel) return null;
    if (nivel === 'coordenador') { const fc = acharCoord(no); return { papel: 'coordenador', funcao: fc, nivelTxt: ROTULO_COORD[fc?.slug || ''] || 'Coordenador' }; }
    if (nivel === 'nucleo') return { papel: 'nucleo', funcao: cargoPorSlug('nucleo'), nivelTxt: 'Núcleo' };
    return { papel: 'membro', funcao: cargoPorSlug('membro'), nivelTxt: 'Membro' };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [no, nivel, secSel, regSel, respSel, funcoes, area]);

  const pronto = !!(alvo && no && escopoOk);
  const onde = abrEf === 'local' ? (mission?.name || 'missão') : (regionalNome || 'regional');
  const descricao = pronto && alvo && no
    ? (travado ? `${alvo.nivelTxt} · ${onde}` : `${alvo.nivelTxt} em ${no.nome} · ${onde}`) : '';

  const gerar = async () => {
    if (!pronto || !alvo || !no || saving) return;
    setSaving(true); setErr(null);
    const { data, error } = await supabase.rpc('wop_conv_gerar', {
      p_estrutura: no.id, p_papel: alvo.papel, p_funcao: alvo.funcao?.id || null,
      p_max_uses: Math.max(1, maxUses || 1), p_dias: Math.max(1, dias || 7)
    });
    setSaving(false);
    if (error) {
      setErr(error.message === 'sem permissão' || (error as any).code === '42501'
        ? 'Você não tem permissão para gerar este tipo de código neste lugar da estrutura.'
        : 'Erro ao gerar código: ' + error.message);
      return;
    }
    setCreated({ code: (data as any)?.code || '', texto: descricao });
    onCreated();
  };

  const copiar = async () => {
    if (!created) return;
    try { await navigator.clipboard.writeText(created.code.replace('-', '')); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* sem permissão de cópia */ }
  };

  if (created) {
    return (
      <Modal open onClose={onClose} title="Código gerado"
        footer={<ModalActions onCancel={onClose} cancelLabel="Fechar" onConfirm={() => { setCreated(null); setNoId(''); setNivel(''); }} confirmLabel="Gerar outro" />}>
        <div className="text-center space-y-4 py-4">
          <p className="font-mono font-black text-4xl tracking-widest text-gray-900">{created.code}</p>
          <p className="text-sm font-bold text-gray-500">{created.texto}</p>
          <button type="button" onClick={copiar} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-50 text-indigo-600 font-black text-xs uppercase tracking-widest hover:bg-indigo-100">
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {copied ? 'Copiado' : 'Copiar código'}
          </button>
          <p className={hint}>Vale por {dias} dia(s) e {maxUses} uso(s). A pessoa digita o código em “Vincular Novo Grupo”.</p>
        </div>
      </Modal>
    );
  }

  return (
    <Modal open onClose={onClose} title="Novo Código"
      footer={<ModalActions onCancel={onClose} onConfirm={gerar} confirmLabel="Gerar Código" loading={saving} disabled={!pronto || loading} />}>
      <div className="space-y-5">
        {loading && <p className={hint}>Carregando a estrutura…</p>}
        {loadErr && <p className="text-xs font-bold text-red-500">{loadErr}</p>}

        <div>
          <label className={lbl}>Nível (Regional / Local)</label>
          <select className={cls} value={abrEf} disabled={!podeRegional}
            onChange={e => { setAbr(e.target.value as any); setMissionSel(''); setNoId(''); setNivel(''); }}>
            {podeRegional && <option value="regional">Regional</option>}
            <option value="local">Local</option>
          </select>
          {!podeRegional && <p className={hint}>Automático: Local.</p>}
        </div>

        <div>
          <label className={lbl}>Regional</label>
          <select className={cls} value={regionalEf} disabled={!isAdmin}
            onChange={e => { setRegionalSel(e.target.value); setMissionSel(''); setNoId(''); }}>
            {isAdmin && <option value="">{abrEf === 'regional' ? 'Escolha a regional…' : 'Todas'}</option>}
            {regionals.filter(r => isAdmin || r.id === minhaRegional).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
            {!isAdmin && !minhaRegional && <option value="">Sem regional</option>}
          </select>
          {!isAdmin && <p className={hint}>Automático: a sua regional.</p>}
        </div>

        <div>
          <label className={lbl}>Missão</label>
          <select className={cls} value={missaoEf} disabled={abrEf === 'regional' || !podeRegional}
            onChange={e => { setMissionSel(e.target.value); setNoId(''); }}>
            {abrEf === 'regional' ? <option value="">Não se aplica</option> : (<>
              {podeRegional && <option value="">Escolha a missão…</option>}
              {(podeRegional ? missoesDaRegional : missions.filter(m => m.id === missaoEf)).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
            </>)}
          </select>
          {abrEf === 'local' && !podeRegional && <p className={hint}>Automático: a sua missão.</p>}
        </div>

        <div>
          <label className={lbl}>Área</label>
          <select className={cls} value={area} onChange={e => { setArea(e.target.value); setNoId(''); setNivel(''); }}>
            <option value="">Escolha a área…</option>
            {AREAS.map(a => <option key={a.k} value={a.k}>{a.t}</option>)}
          </select>
        </div>

        <div>
          <label className={lbl}>Ministério / Função</label>
          <select className={cls} value={no ? noId : ''} disabled={!area || !escopoOk}
            onChange={e => { setNoId(e.target.value); setNivel(''); }}>
            <option value="">{!area ? 'Escolha a área primeiro'
              : !escopoOk ? (abrEf === 'local' ? 'Escolha a missão primeiro' : 'Escolha a regional primeiro')
              : (abrEf === 'regional' || ministerios.length || respLocal) ? 'Escolha o ministério…' : 'Nenhum ministério encontrado'}</option>
            {areaNode && secCargo && area === 'missionaria' && <option value={SEC}>{secCargo.nome}</option>}
            {areaNode && abrEf === 'regional' && regCargo && <option value="regional">{regCargo.nome}</option>}
            {areaNode && respLocal && <option value={areaNode.id}>{respLocal.nome}</option>}
            {ministerios.map(({ n, depth }) => (
              <option key={n.id} value={n.id}>{'\u00A0\u00A0'.repeat(depth)}{depth ? '› ' : ''}{n.nome}</option>
            ))}
          </select>
        </div>

        <div>
          <label className={lbl}>Nível (Coordenador / Núcleo / Membro)</label>
          <select className={cls} value={travado ? 'coordenador' : nivel} disabled={!no || travado}
            onChange={e => setNivel(e.target.value as any)}>
            <option value="">{no ? 'Escolha o nível…' : 'Escolha o ministério primeiro'}</option>
            {NIVEIS.map(n => <option key={n.k} value={n.k}>{n.k === 'coordenador' && no && !travado ? (ROTULO_COORD[acharCoord(no)?.slug || ''] || n.t) : n.t}</option>)}
          </select>
          {travado && <p className={hint}>Automático: o nível já vem do cargo escolhido.</p>}
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className={lbl}>Limite de usos</label>
            <input type="number" min={1} max={100} value={maxUses || ''} className={cls}
              onChange={e => setMaxUses(e.target.value === '' ? 0 : parseInt(e.target.value) || 0)} />
          </div>
          <div>
            <label className={lbl}>Validade (dias)</label>
            <input type="number" min={1} max={365} value={dias || ''} className={cls}
              onChange={e => setDias(e.target.value === '' ? 0 : parseInt(e.target.value) || 0)} />
          </div>
        </div>

        {pronto && alvo && (
          <p className="text-[11px] font-bold text-gray-500">
            Código de {descricao}.
            {!alvo.funcao && ' Não há cargo equivalente no catálogo; o código leva só o lugar e o nível.'}
          </p>
        )}
        {err && <p className="text-xs font-bold text-red-500">{err}</p>}
      </div>
    </Modal>
  );
};

export interface ConviteCargo {
  id: string; code: string; papel: string; funcao: string | null; estrutura: string; area: string | null;
  missao: string | null; regional: string | null; max_uses: number; uses: number;
  expires_at: string | null; created_at: string; status: 'ativo' | 'esgotado' | 'expirado' | 'revogado';
}
const PAPEL_TXT: Record<string, string> = {
  responsavel: 'Responsável', coordenador: 'Coordenador', nucleo: 'Núcleo', membro: 'Membro', gestor_estrategico: 'Gestor Estratégico'
};
const STATUS_COR: Record<string, string> = {
  ativo: 'bg-green-50 text-green-600', esgotado: 'bg-gray-100 text-gray-500', expirado: 'bg-amber-50 text-amber-600', revogado: 'bg-red-50 text-red-500'
};

export const ConvitesCargoLista = ({ convites, onRevogar, podeRevogar }: {
  convites: ConviteCargo[]; onRevogar: (id: string) => void; podeRevogar: boolean;
}) => (
  <div className="space-y-4">
    <header>
      <h3 className="text-xl font-black text-gray-900 tracking-tighter">Convites por cargo</h3>
      <p className="text-gray-500 text-sm font-medium">Gerados pelo formulário “Novo Código”, ligados à estrutura do Wop.</p>
    </header>
    <div className="bg-white rounded-[2rem] shadow-sm border border-gray-100 overflow-x-auto">
      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="bg-gray-50/50 border-b border-gray-100">
            {['Código', 'Cargo', 'Lugar na estrutura', 'Missão / Regional', 'Usos', 'Situação', ''].map(h => (
              <th key={h} className="px-6 py-5 text-[10px] font-black text-gray-400 uppercase tracking-[0.2em]">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-50">
          {convites.length === 0 && (
            <tr><td colSpan={7} className="px-6 py-8 text-center text-sm font-bold text-gray-400">Nenhum convite por cargo ainda.</td></tr>
          )}
          {convites.map(c => (
            <tr key={c.id} className="hover:bg-gray-50/50 transition-colors">
              <td className="px-6 py-4 font-mono font-black text-gray-900 tracking-widest">{c.code}</td>
              <td className="px-6 py-4 text-sm font-bold text-gray-600">{c.funcao || PAPEL_TXT[c.papel] || c.papel}</td>
              <td className="px-6 py-4 text-sm font-bold text-gray-600">{c.estrutura}</td>
              <td className="px-6 py-4 text-sm font-bold text-gray-600">{c.missao || c.regional || '-'}</td>
              <td className="px-6 py-4 text-sm font-bold text-gray-600">{c.uses} / {c.max_uses}</td>
              <td className="px-6 py-4">
                <span className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-widest ${STATUS_COR[c.status] || ''}`}>{c.status}</span>
              </td>
              <td className="px-6 py-4">
                {podeRevogar && c.status === 'ativo' && (
                  <button onClick={() => onRevogar(c.id)} title="Revogar código"
                    className="p-2 bg-red-50 text-red-600 rounded-xl hover:bg-red-100 transition-all">
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </div>
);
