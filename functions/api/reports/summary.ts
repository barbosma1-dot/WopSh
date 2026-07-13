import { createClient } from '@supabase/supabase-js';

export async function onRequest(context: any) {
  // CORS Headers
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  };

  // Trata requisições OPTIONS (Preflight)
  if (context.request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: corsHeaders,
    });
  }

  try {
    const authHeader = context.request.headers.get("Authorization");
    // No Cloudflare Pages, variáveis de ambiente residem em context.env
    const supabaseUrl = context.env.SUPABASE_URL || context.env.VITE_SUPABASE_URL;
    const serviceRoleKey = context.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl) {
      return new Response(
        JSON.stringify({ error: "Configuração do Supabase (SUPABASE_URL) ausente no ambiente do servidor." }),
        { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    if (!serviceRoleKey) {
      return new Response(
        JSON.stringify({ error: "Configuração da chave de serviço (SUPABASE_SERVICE_ROLE_KEY) ausente no ambiente do servidor." }),
        { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    // 3. Proteção com Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return new Response(
        JSON.stringify({ error: "Cabeçalho de autorização inválido ou ausente. Esperado: Bearer <token>" }),
        { status: 401, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    const token = authHeader.substring(7);
    if (token !== serviceRoleKey) {
      return new Response(
        JSON.stringify({ error: "Não autorizado: Chave de serviço inválida" }),
        { status: 401, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    // Inicializa o cliente do Supabase com a chave de serviço para ignorar RLS e consolidar o relatório global
    const supabaseClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        persistSession: false
      }
    });

    // Busca missões
    const { data: missions, error: missionsError } = await supabaseClient
      .from('missions')
      .select('id, name');

    if (missionsError) {
      return new Response(
        JSON.stringify({ error: `Erro ao buscar missões: ${missionsError.message}` }),
        { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    // Busca membros
    const { data: members, error: membersError } = await supabaseClient
      .from('members')
      .select('mission_id, type, status');

    if (membersError) {
      return new Response(
        JSON.stringify({ error: `Erro ao buscar membros: ${membersError.message}` }),
        { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
      );
    }

    // Estrutura de agregação
    const summaries: Record<string, {
      missionId: string | null;
      missionName: string;
      totalMembers: number;
      byType: {
        obra: number;
        CAL: number;
        CV: number;
      };
      byStatus: {
        frequente: number;
        flutuante: number;
        evadido: number;
        desligado: number;
      };
      details: {
        obra: Record<string, number>;
        CAL: Record<string, number>;
        CV: Record<string, number>;
      };
    }> = {};

    // Helper para gerar estrutura vazia
    const createEmptyStats = (id: string | null, name: string) => ({
      missionId: id,
      missionName: name,
      totalMembers: 0,
      byType: { obra: 0, CAL: 0, CV: 0 },
      byStatus: { frequente: 0, flutuante: 0, evadido: 0, desligado: 0 },
      details: {
        obra: { frequente: 0, flutuante: 0, evadido: 0, desligado: 0 },
        CAL: { frequente: 0, flutuante: 0, evadido: 0, desligado: 0 },
        CV: { frequente: 0, flutuante: 0, evadido: 0, desligado: 0 }
      }
    });

    // Popula com as missões cadastradas para garantir que apareçam mesmo vazias
    missions.forEach((m: any) => {
      summaries[m.id] = createEmptyStats(m.id, m.name);
    });

    // Processa cada membro
    members.forEach((member: any) => {
      const mId = member.mission_id;
      const key = mId && summaries[mId] ? mId : 'sem_missao';

      if (!summaries[key]) {
        summaries[key] = createEmptyStats(null, 'Sem Missão');
      }

      const summary = summaries[key];
      summary.totalMembers += 1;

      // Normalização de tipo ('membro da comunidade' -> 'CV', 'postulante' -> 'CAL')
      let mType: 'obra' | 'CAL' | 'CV' = 'obra';
      const rawType = member.type || '';
      if (rawType === 'membro da comunidade' || rawType === 'CV') {
        mType = 'CV';
      } else if (rawType === 'postulante' || rawType === 'CAL') {
        mType = 'CAL';
      }

      // Normalização de status ('oscilante' -> 'flutuante', 'ausente' -> 'evadido')
      let mStatus: 'frequente' | 'flutuante' | 'evadido' | 'desligado' = 'frequente';
      const rawStatus = member.status || '';
      if (rawStatus === 'oscilante' || rawStatus === 'flutuante') {
        mStatus = 'flutuante';
      } else if (rawStatus === 'ausente' || rawStatus === 'evadido') {
        mStatus = 'evadido';
      } else if (rawStatus === 'desligado') {
        mStatus = 'desligado';
      }

      // Incrementa os contadores gerais por tipo e status
      summary.byType[mType] = (summary.byType[mType] || 0) + 1;
      summary.byStatus[mStatus] = (summary.byStatus[mStatus] || 0) + 1;

      // Incrementa o cruzamento detalhado (ex: quantos do tipo CAL estão frequentes)
      if (!summary.details[mType]) {
        summary.details[mType] = { frequente: 0, flutuante: 0, evadido: 0, desligado: 0 };
      }
      summary.details[mType][mStatus] = (summary.details[mType][mStatus] || 0) + 1;
    });

    // Converte para um array ordenado por nome da missão
    const result = Object.values(summaries).sort((a, b) => {
      if (a.missionId === null) return 1; // "Sem Missão" fica no final
      if (b.missionId === null) return -1;
      return a.missionName.localeCompare(b.missionName);
    });

    return new Response(JSON.stringify({
      success: true,
      timestamp: new Date().toISOString(),
      data: result
    }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        ...corsHeaders
      }
    });

  } catch (error: any) {
    return new Response(
      JSON.stringify({ error: `Internal Server Error: ${error.message || error}` }),
      { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } }
    );
  }
}
