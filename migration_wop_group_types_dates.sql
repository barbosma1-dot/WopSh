-- =====================================================================
-- WOP SH — Sincronização Benfeitor -> Wop: tipo do grupo (Célula / Grupo de Oração)
-- e data de entrada dos participantes.
--  1) Grupos vinham todos como "Grupo de Oração". O tipo agora vem do Benfeitor (coluna tipo, se existir)
--     ou do nome: "Célula", D1/P1/T3.. e DEF => célula; "G.O" => grupo de oração; sem pista => não muda.
--  2) joined_at (Crescimento Global) passa a usar data_entrada do Benfeitor, em vez do dia da sincronização.
--  3) Correção única dos 99 grupos já importados (idempotente).
-- Edições manuais do Wop são preservadas (só muda se o valor ainda é o que o Benfeitor tinha enviado).
-- Idempotente. Não apaga dados.
-- =====================================================================

create or replace function public.wop_group_type_guess(p_name text, p_tipo text) returns text
language plpgsql immutable set search_path = public, pg_temp as $$
declare t text := public.wop_norm(p_tipo); n text := public.wop_norm(p_name);
begin
  if t = 'celula' then return 'celula'; end if;
  if t in ('grupo', 'grupo de oracao', 'go') then return 'grupo'; end if;
  if t = 'ministerio' then return 'ministério'; end if;
  if n like '%celula%' then return 'celula'; end if;
  if n ~ '^g ?o( |$)' or n like '%grupo de oracao%' then return 'grupo'; end if;
  if n ~ '^(d|p|t)[0-9]' or n ~ '^def( |$)' then return 'celula'; end if;
  return null;
end $$;

create or replace function public.wop_sync_benfeitor(p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_trusted boolean := auth.uid() is null;
  v_role text := public.wop_me_role();
  mis jsonb; g jsonb; m jsonb; p record;
  v_mission uuid; v_regional text; v_group uuid; v_code text; v_try int;
  v_old jsonb; v_new jsonb; r_g public.groups; r_m public.members;
  v_gtype text; v_newtype text;
  c_gn int := 0; c_ga int := 0; c_gu int := 0; c_gt int := 0; c_mn int := 0; c_mu int := 0; c_skip int := 0; c_ml int := 0;
begin
  if not v_trusted and (v_role is null or v_role not in ('admin', 'regional_coordinator', 'coordinator')) then
    raise exception 'Sem permissão para sincronizar' using errcode = '42501';
  end if;

  for mis in select * from jsonb_array_elements(coalesce(p_payload -> 'missions', '[]'::jsonb)) loop
    v_mission := nullif(mis ->> 'wop_mission_id', '')::uuid;
    continue when v_mission is null;
    select regional into v_regional from public.missions where id = v_mission;
    if not v_trusted and not public.wop_can_manage(v_mission, null, v_regional) then
      raise exception 'Sem permissão para esta missão' using errcode = '42501';
    end if;

    for g in select * from jsonb_array_elements(coalesce(mis -> 'groups', '[]'::jsonb)) loop
      v_gtype := public.wop_group_type_guess(g ->> 'name', g ->> 'tipo');
      v_new := jsonb_build_object('name', btrim(g ->> 'name'), 'type', v_gtype);
      select * into r_g from public.groups where ext_source = 'benfeitor' and ext_id = g ->> 'ext_id';
      if not found then
        select * into r_g from public.groups
         where mission_id = v_mission and ext_id is null and public.wop_norm(name) = public.wop_norm(g ->> 'name')
         order by created_at limit 1;
        if found then
          update public.groups set ext_source = 'benfeitor', ext_id = g ->> 'ext_id',
                 ext_synced_at = now(), ext_snapshot = v_new where id = r_g.id;
          c_ga := c_ga + 1;
        else
          v_try := 0;
          loop
            v_code := lpad((floor(random() * 1000000))::int::text, 6, '0');
            exit when not exists (select 1 from public.groups where join_code = v_code);
            v_try := v_try + 1;
            if v_try > 50 then raise exception 'Sem código de grupo livre'; end if;
          end loop;
          insert into public.groups (name, join_code, type, mission_id, regional, ext_source, ext_id, ext_synced_at, ext_snapshot)
          values (btrim(g ->> 'name'), v_code, coalesce(v_gtype, 'grupo'), v_mission, v_regional, 'benfeitor', g ->> 'ext_id', now(), v_new);
          c_gn := c_gn + 1;
        end if;
      else
        v_old := coalesce(r_g.ext_snapshot, '{}'::jsonb);
        v_newtype := case when v_gtype is not null and r_g.type is not distinct from coalesce(v_old ->> 'type', 'grupo')
                          then v_gtype else r_g.type end;
        if btrim(r_g.name) is not distinct from (v_old ->> 'name') and (v_old ->> 'name') is distinct from (v_new ->> 'name') then
          update public.groups set name = v_new ->> 'name', type = v_newtype, ext_synced_at = now(), ext_snapshot = v_new where id = r_g.id;
          c_gu := c_gu + 1;
        else
          update public.groups set type = v_newtype, ext_synced_at = now(), ext_snapshot = v_new where id = r_g.id;
        end if;
        if v_newtype is distinct from r_g.type then c_gt := c_gt + 1; end if;
      end if;
    end loop;

    for m in select * from jsonb_array_elements(coalesce(mis -> 'members', '[]'::jsonb)) loop
      v_new := jsonb_build_object(
        'name', btrim(m ->> 'name'),
        'phone', nullif(btrim(coalesce(m ->> 'phone', '')), ''),
        'birth_date', nullif(left(coalesce(m ->> 'birth_date', ''), 10), ''),
        'active', coalesce((m ->> 'active')::boolean, true),
        'group_ext_id', nullif(m ->> 'group_ext_id', ''),
        'type', public.wop_member_type_db(m ->> 'tipo'),
        'email', lower(nullif(btrim(coalesce(m ->> 'email', '')), '')),
        'data_entrada', nullif(left(coalesce(m ->> 'data_entrada', ''), 10), ''));
      select id into v_group from public.groups where ext_source = 'benfeitor' and ext_id = v_new ->> 'group_ext_id';
      select * into r_m from public.members where ext_source = 'benfeitor' and ext_id = m ->> 'ext_id';
      if not found then
        if (v_new ->> 'active')::boolean is not true then c_skip := c_skip + 1; continue; end if;
        insert into public.members (name, phone, birth_date, status, type, group_id, mission_id, regional,
                                    joined_at, ext_source, ext_id, ext_email, ext_synced_at, ext_snapshot)
        values (v_new ->> 'name', v_new ->> 'phone', public.wop_bd_from(v_new ->> 'birth_date'), 'frequente', coalesce(v_new ->> 'type', 'obra'),
                v_group, v_mission, v_regional, coalesce(public.wop_bd_from(v_new ->> 'data_entrada'), now()),
                'benfeitor', m ->> 'ext_id', v_new ->> 'email', now(), v_new);
        c_mn := c_mn + 1;
      else
        v_old := coalesce(r_m.ext_snapshot, '{}'::jsonb);
        update public.members set
          name = case when btrim(r_m.name) is not distinct from (v_old ->> 'name') then v_new ->> 'name' else r_m.name end,
          phone = case when nullif(btrim(r_m.phone), '') is not distinct from (v_old ->> 'phone')
                       then v_new ->> 'phone' else r_m.phone end,
          birth_date = case when public.wop_bd_text(r_m.birth_date) is not distinct from (v_old ->> 'birth_date')
                            then public.wop_bd_from(v_new ->> 'birth_date') else r_m.birth_date end,
          group_id = case when r_m.group_id is not distinct from
                            (select id from public.groups where ext_source = 'benfeitor' and ext_id = v_old ->> 'group_ext_id')
                          then v_group else r_m.group_id end,
          type = case when (v_new ->> 'type') is not null
                       and r_m.type is not distinct from coalesce(v_old ->> 'type', 'obra')
                      then v_new ->> 'type' else r_m.type end,
          joined_at = case
                        when (v_new ->> 'data_entrada') is null then r_m.joined_at
                        when not (v_old ? 'data_entrada') then public.wop_bd_from(v_new ->> 'data_entrada')
                        when public.wop_bd_text(r_m.joined_at) is not distinct from (v_old ->> 'data_entrada')
                          then public.wop_bd_from(v_new ->> 'data_entrada')
                        else r_m.joined_at end,
          status = case
                     when (v_new ->> 'active')::boolean is false
                          and r_m.status = case when coalesce((v_old ->> 'active')::boolean, true) then 'frequente' else 'desligado' end
                       then 'desligado'
                     when (v_new ->> 'active')::boolean is true
                          and coalesce((v_old ->> 'active')::boolean, true) is false and r_m.status = 'desligado'
                       then 'frequente'
                     else r_m.status end,
          ext_email = v_new ->> 'email', ext_synced_at = now(), ext_snapshot = v_new
        where id = r_m.id;
        c_mu := c_mu + 1;
      end if;
    end loop;
  end loop;

  for p in
    select pr.id from public.profiles pr join auth.users u on u.id = pr.id
     where u.email_confirmed_at is not null
       and exists (select 1 from public.members s
                    where s.ext_source = 'benfeitor' and lower(s.ext_email) = lower(pr.email)
                      and not exists (select 1 from public.profiles x where x.id = s.id))
  loop
    if public.wop_try_autolink(p.id) then c_ml := c_ml + 1; end if;
  end loop;

  return jsonb_build_object('groups_created', c_gn, 'groups_adopted', c_ga, 'groups_updated', c_gu, 'groups_retyped', c_gt,
                            'members_created', c_mn, 'members_updated', c_mu,
                            'members_skipped_inactive', c_skip, 'members_linked', c_ml);
end $$;

-- Correção única dos grupos já importados (só onde o tipo ainda é o padrão "grupo" e o Benfeitor nunca informou tipo)
update public.groups g
   set type = public.wop_group_type_guess(g.name, null),
       ext_snapshot = coalesce(g.ext_snapshot, '{}'::jsonb) || jsonb_build_object('type', public.wop_group_type_guess(g.name, null))
 where g.ext_source = 'benfeitor'
   and g.type = 'grupo'
   and (g.ext_snapshot ->> 'type') is null
   and public.wop_group_type_guess(g.name, null) is not null;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and p.proname in ('wop_group_type_guess', 'wop_sync_benfeitor')
  loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated, service_role', f.sig);
  end loop;
end $$;
