-- ============================================================================
-- WOP SH — Tarefa 11: relatório consolidado sem service role
-- Rodar no SQL Editor do projeto WOP (idempotente, sem apagar dados).
-- Cria a tabela fechada wop_report_keys e a RPC wop_report_summary(p_key).
-- A Function /api/reports/summary passa a usar só a anon key + uma chave própria.
-- ============================================================================
begin;

create table if not exists public.wop_report_keys (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  key_hash    text not null unique,            -- sha256 (hex) da chave; a chave em si NUNCA é gravada
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

alter table public.wop_report_keys enable row level security;   -- sem policies: só postgres/service_role
revoke all on public.wop_report_keys from anon, authenticated;

create or replace function public.wop_report_summary(p_key text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_hash text;
begin
  if p_key is null or length(p_key) < 32 or length(p_key) > 200 then
    raise exception 'chave inválida' using errcode = '42501';
  end if;

  v_hash := encode(sha256(convert_to(p_key, 'UTF8')), 'hex');

  if not exists (select 1 from public.wop_report_keys k where k.key_hash = v_hash and k.active) then
    raise exception 'chave inválida' using errcode = '42501';
  end if;

  -- Só contagens por missão/tipo/status: nenhum nome, e-mail ou dado pessoal.
  return jsonb_build_object(
    'missions', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name))
      from public.missions m
    ), '[]'::jsonb),
    'counts', coalesce((
      select jsonb_agg(jsonb_build_object('mission_id', c.mission_id, 'type', c.type, 'status', c.status, 'n', c.n))
      from (
        select mb.mission_id, mb.type, mb.status, count(*)::int as n
        from public.members mb
        group by mb.mission_id, mb.type, mb.status
      ) c
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.wop_report_summary(text) from public;
grant execute on function public.wop_report_summary(text) to anon, authenticated, service_role;

commit;

-- ----------------------------------------------------------------------------
-- DEPOIS DE RODAR: criar a chave (NÃO cole a chave aqui, só o hash)
--   1) No seu computador:   openssl rand -hex 32      -> esta é a CHAVE (guarde num cofre)
--   2) Calcule o hash:      printf %s "<CHAVE>" | sha256sum   -> copie os 64 caracteres
--   3) Rode no SQL Editor:
--        insert into public.wop_report_keys (name, key_hash) values ('Portal Shalom', '<HASH>');
--   Para revogar:  update public.wop_report_keys set active = false where name = 'Portal Shalom';
-- ----------------------------------------------------------------------------
