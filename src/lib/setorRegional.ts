// "Conselho Regional" NÃO é uma missão: é um setor dentro do Conselho Regional, com autonomia em relação às
// missões e planejamento próprio (feito no PA), mas sem estrutura de missão (grupos, membros, comunhão).
// No Wop ele não aparece nas listas e seletores de missão. Reconhecido pelo nome ("Conselho Regional Sul"...).
export const isSetorRegional = (m?: { name?: string | null } | null): boolean =>
  /^\s*conselho\s+regional\b/i.test(m?.name || '');

/** Só as missões de verdade (sem os setores do Conselho Regional). */
export const soMissoes = <T extends { name?: string | null }>(list: T[]): T[] => list.filter(m => !isSetorRegional(m));
