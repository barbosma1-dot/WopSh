-- Wop Sh — Tarefa 11c: consumidor do feed contínuo do PO (identidade, nível, área, escopo e catálogo).
-- Idempotente. O Wop nunca apaga dados por causa do feed; admin local do Wop nunca é alterado pelo feed.
-- Escrita só por funções SECURITY DEFINER executáveis apenas por service_role (a Function do Wop).
-- Modelo do Wop: regional é TEXTO (missions.regional, profiles.regional ...); não há tabela de setores.
-- Papéis do Wop mantidos (sem migrar): regional_coordinator | coordinator | ministry_coordinator/pastor | member/formador/nucleo.

-- 1) Colunas de área e marca de sincronização (só mudam por sincronização com o PO)
alter table public.profiles add column if not exists area text;
alter table public.profiles add column if not exists po_synced_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'wop_profiles_area_chk') then
    alter table public.profiles add constraint wop_profiles_area_chk check (area is null or area in ('financeiro','apostolico','formativo'));
  end if;
end $$;

-- 2) Guarda: ninguém (nem admin do Wop) edita area/po_synced_at pelo navegador
create or replace function public.wop_guard_profiles_po()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then new.area := null; new.po_synced_at := null;
    else new.area := old.area; new.po_synced_at := old.po_synced_at; end if;
  end if;
  return new;
end $$;
drop trigger if exists wop_guard_profiles_po_trg on public.profiles;
create trigger wop_guard_profiles_po_trg before insert or update on public.profiles
  for each row execute function public.wop_guard_profiles_po();

-- 3) Estado, mapa de entidades e log (sem acesso de API)
create table if not exists public.wop_po_sync_state (
  id            int primary key default 1 check (id = 1),
  last_cursor   bigint not null default 0,
  has_snapshot  boolean not null default false,
  last_sync_at  timestamptz,
  last_ok_at    timestamptz,
  last_status   text,
  last_error    text,
  last_mode     text,
  running_since timestamptz
);
insert into public.wop_po_sync_state(id) values (1) on conflict (id) do nothing;

create table if not exists public.wop_po_entity_map (
  entity_type  text not null check (entity_type in ('regional','mission','sector')),
  po_id        uuid not null,
  wop_ref      text,                      -- missão: id (texto); regional: nome atual no Wop; setor: sempre nulo; nulo = sem vínculo aprovado no PO
  po_name      text,
  po_parent_id uuid,
  area         text,
  active       boolean not null default true,
  updated_at   timestamptz not null default now(),
  primary key (entity_type, po_id)
);
create index if not exists wop_po_entity_map_ref_idx on public.wop_po_entity_map (entity_type, wop_ref);

create table if not exists public.wop_po_sync_log (
  id     bigint generated always as identity primary key,
  at     timestamptz not null default now(),
  level  text not null default 'info',
  kind   text not null,
  ref    text,
  detail text
);
create index if not exists wop_po_sync_log_at_idx on public.wop_po_sync_log (at desc);

alter table public.wop_po_sync_state enable row level security;
alter table public.wop_po_entity_map enable row level security;
alter table public.wop_po_sync_log   enable row level security;
revoke all on public.wop_po_sync_state, public.wop_po_entity_map, public.wop_po_sync_log from public, anon, authenticated;

-- 4) Auxiliares internos
create or replace function public.wop_po_uuid(t text) returns uuid
language sql immutable set search_path = public, pg_temp as $$
  select case when t ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then t::uuid end
$$;

create or replace function public.wop_po_norm_area(t text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case translate(lower(btrim(coalesce(t,''))), 'óô', 'oo')
           when 'financeiro' then 'financeiro' when 'apostolico' then 'apostolico'
           when 'formativo' then 'formativo' else null end
$$;

-- nível numérico: 4 regional, 3 missão, 2 setor/ministério, 1 demais (admin nunca passa por aqui)
create or replace function public.wop_po_level(r text) returns int
language sql immutable set search_path = public, pg_temp as $$
  select case r when 'regional_coordinator' then 4 when 'mission_coordinator' then 3 when 'coordinator' then 3
                when 'sector_coordinator' then 2 when 'ministry_coordinator' then 2 when 'pastor' then 2 else 1 end
$$;

create or replace function public.wop_po_log(p_level text, p_kind text, p_ref text, p_detail text default null)
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into public.wop_po_sync_log(level, kind, ref, detail) values (p_level, p_kind, left(p_ref, 80), left(p_detail, 300))
$$;

-- renomeia o texto de regional em todas as tabelas que têm a coluna; retorna linhas alteradas
create or replace function public.wop_po_rename_regional(p_old text, p_new text)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare t text; n int := 0; c int;
begin
  for t in select c.table_name from information_schema.columns c
            where c.table_schema = 'public' and c.column_name = 'regional'
              and c.table_name in ('missions','groups','profiles','members','meetings','communions','access_codes') loop
    execute format('update public.%I set regional = $1 where btrim(regional) = $2 and regional is distinct from $1', t) using p_new, p_old;
    get diagnostics c = row_count; n := n + c;
  end loop;
  return n;
end $$;

-- 5) Catálogo: um evento (regional | mission | sector). Retorna true se mudou algo no Wop.
create or replace function public.wop_po_apply_catalog(p_ev jsonb)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_type text := p_ev->>'type';
  v_po uuid := public.wop_po_uuid(p_ev->>'id');
  v_ext text := nullif(btrim(coalesce(p_ev->>'external_id','')), '');
  v_ref text; v_cur text; v_parent uuid; v_area text; v_n int := 0; v_cnt int; v_reg text; v_mid uuid;
  v_name text := regexp_replace(btrim(coalesce(p_ev->>'name','')), '\s+', ' ', 'g');
begin
  if v_type not in ('regional','mission','sector') or v_po is null then
    perform public.wop_po_log('warn','catalogo_invalido', p_ev->>'id', v_type); return false;
  end if;

  if p_ev->>'op' = 'deactivate' then
    update public.wop_po_entity_map set active = false, updated_at = now()
     where entity_type = v_type and po_id = v_po and active;
    return found;
  end if;

  v_parent := case v_type when 'mission' then public.wop_po_uuid(p_ev->>'regional_id')
                          when 'sector'  then public.wop_po_uuid(p_ev->>'mission_id') end;
  v_area := case when v_type = 'sector' then public.wop_po_norm_area(p_ev->>'area') end;

  if v_type = 'regional' then
    -- referência atual = o que já está no mapa (após renomear) ou o external_id aprovado no PO (nome atual no Wop)
    select wop_ref into v_cur from public.wop_po_entity_map where entity_type = 'regional' and po_id = v_po;
    v_cur := coalesce(v_cur, v_ext);
    if v_cur is not null and not exists (select 1 from public.missions where btrim(regional) in (v_cur, v_name)) then
      perform public.wop_po_log('warn','external_id_inexistente', v_po::text, 'regional');
      v_cur := null;
    end if;
    v_ref := v_cur;
  elsif v_type = 'mission' then
    v_mid := public.wop_po_uuid(v_ext);
    if v_mid is not null then
      if exists (select 1 from public.missions where id = v_mid) then v_ref := v_mid::text;
      else perform public.wop_po_log('warn','external_id_inexistente', v_po::text, 'mission'); end if;
    end if;
  else
    v_ref := null; -- o Wop não tem setores: só o mapa
  end if;

  insert into public.wop_po_entity_map(entity_type, po_id, wop_ref, po_name, po_parent_id, area, active, updated_at)
  values (v_type, v_po, v_ref, nullif(v_name,''), v_parent, v_area, true, now())
  on conflict (entity_type, po_id) do update
    set wop_ref = excluded.wop_ref, po_name = excluded.po_name, po_parent_id = excluded.po_parent_id,
        area = excluded.area, active = true, updated_at = now();

  if v_ref is null then return false; end if;

  if v_type = 'regional' then
    if v_name <> '' and v_ref <> v_name then
      if exists (select 1 from public.missions where btrim(regional) = v_name) then
        perform public.wop_po_log('warn','regional_nome_ja_existe', v_po::text, 'renomeacao ignorada');
      else
        v_cnt := public.wop_po_rename_regional(v_ref, v_name); v_n := v_n + v_cnt;
        update public.wop_po_entity_map set wop_ref = v_name where entity_type = 'regional' and po_id = v_po;
        if v_cnt = 0 then v_n := v_n + 1; end if;
      end if;
    end if;
  elsif v_type = 'mission' then
    update public.missions set name = v_name where id = v_mid and v_name <> '' and name is distinct from v_name;
    get diagnostics v_cnt = row_count; v_n := v_n + v_cnt;
    select m.wop_ref into v_reg from public.wop_po_entity_map m
     where m.entity_type = 'regional' and m.po_id = v_parent and m.active and m.wop_ref is not null;
    if v_reg is not null then
      update public.missions set regional = v_reg where id = v_mid and regional is distinct from v_reg;
      get diagnostics v_cnt = row_count; v_n := v_n + v_cnt;
    end if;
  end if;
  return v_n > 0;
end $$;

-- 6) Usuário: um evento. Retorna {matched, changed}. Nunca toca admin local; nunca concede admin.
create or replace function public.wop_po_apply_user(p_ev jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_ext text := btrim(coalesce(p_ev->>'external_user_id',''));
  v_email text := lower(btrim(coalesce(p_ev->>'email','')));
  u public.profiles; n int; v_nivel text := p_ev->>'nivel'; v_area text;
  v_reg text; v_mis uuid; v_ok boolean; v_cur int; v_new int; v_canon text;
  v_role text; v_r text; v_m uuid; v_cnt int;
begin
  if v_ext = '' then perform public.wop_po_log('warn','usuario_sem_id', null); return jsonb_build_object('matched', null, 'changed', false); end if;

  select count(*) into n from public.profiles where id::text = v_ext;
  if n = 1 then
    select * into u from public.profiles where id::text = v_ext;
  elsif n = 0 and v_email <> '' then
    select count(*) into n from public.profiles where lower(email) = v_email;
    if n = 1 then
      select * into u from public.profiles where lower(email) = v_email;
      perform public.wop_po_log('info','usuario_casado_por_email', v_ext);
    end if;
  end if;
  if n > 1 then perform public.wop_po_log('warn','usuario_ambiguo', v_ext); return jsonb_build_object('matched', null, 'changed', false); end if;
  if u.id is null then perform public.wop_po_log('info','usuario_sem_vinculo_no_wop', v_ext); return jsonb_build_object('matched', null, 'changed', false); end if;
  if u.role = 'admin' then
    perform public.wop_po_log('info','admin_local_ignorado', u.id::text);
    return jsonb_build_object('matched', u.id, 'changed', false);
  end if;

  if p_ev->>'op' = 'deactivate' then
    update public.profiles set role = 'member', mission_id = null, regional = null, area = null
     where id = u.id and (role, mission_id, regional, area) is distinct from ('member', null, null, null);
    get diagnostics v_cnt = row_count;
    update public.profiles set po_synced_at = now() where id = u.id;
    return jsonb_build_object('matched', u.id, 'changed', v_cnt > 0);
  end if;

  if v_nivel not in ('regional_coordinator','mission_coordinator','sector_coordinator','user') then
    perform public.wop_po_log('warn','nivel_invalido', u.id::text, v_nivel);
    return jsonb_build_object('matched', u.id, 'changed', false);
  end if;
  v_area := public.wop_po_norm_area(p_ev->>'area');

  select m.wop_ref into v_reg from public.wop_po_entity_map m
   where m.entity_type='regional' and m.po_id = public.wop_po_uuid(p_ev->>'regional_id') and m.active and m.wop_ref is not null;
  select public.wop_po_uuid(m.wop_ref) into v_mis from public.wop_po_entity_map m
   where m.entity_type='mission' and m.po_id = public.wop_po_uuid(p_ev->>'mission_id') and m.active and m.wop_ref is not null;
  if v_mis is not null and not exists (select 1 from public.missions where id = v_mis) then v_mis := null; end if;

  v_ok := case v_nivel
            when 'regional_coordinator' then v_reg is not null
            when 'mission_coordinator'  then v_mis is not null
            when 'sector_coordinator'   then v_mis is not null   -- o Wop não tem setor: o escopo é a missão
            else true end;
  v_cur := public.wop_po_level(u.role);
  v_new := public.wop_po_level(v_nivel);
  v_canon := case v_nivel when 'regional_coordinator' then 'regional_coordinator' when 'mission_coordinator' then 'coordinator'
                          when 'sector_coordinator' then 'ministry_coordinator' else 'member' end;

  v_role := u.role; v_r := u.regional; v_m := u.mission_id;

  if v_ok then
    -- mesmo nível equivalente: mantém o papel atual do Wop (pastor, formador, nucleo...); senão o papel canônico
    v_role := case when v_cur = v_new then u.role else v_canon end;
    if v_nivel = 'regional_coordinator' then
      v_r := v_reg; v_m := null;
    elsif v_nivel in ('mission_coordinator','sector_coordinator') then
      v_m := v_mis; v_r := coalesce((select nullif(btrim(regional),'') from public.missions where id = v_mis), v_reg);
    else
      v_r := coalesce(v_reg, u.regional); v_m := coalesce(v_mis, u.mission_id);
    end if;
  elsif v_new < v_cur then
    -- escopo não mapeado, mas o PO reduziu o nível: o acesso cai já (para 'member'), sem escopo elevado
    v_role := 'member'; v_m := null; v_r := null;
    perform public.wop_po_log('warn','queda_sem_escopo_mapeado', u.id::text, v_nivel);
  else
    perform public.wop_po_log('warn','escopo_nao_mapeado_sem_alteracao', u.id::text, v_nivel);
  end if;

  update public.profiles set role = v_role, regional = v_r, mission_id = v_m, area = v_area
   where id = u.id and (role, regional, mission_id, area) is distinct from (v_role, v_r, v_m, v_area);
  get diagnostics v_cnt = row_count;
  update public.profiles set po_synced_at = now() where id = u.id;
  return jsonb_build_object('matched', u.id, 'changed', v_cnt > 0);
end $$;

-- 7) Orquestração (somente service_role)
create or replace function public.wop_po_sync_claim(p_force boolean default false)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.wop_po_sync_state;
begin
  delete from public.wop_po_sync_log where at < now() - interval '30 days';
  select * into s from public.wop_po_sync_state where id = 1 for update;
  if s.running_since is not null and s.running_since > now() - interval '5 minutes' then
    return jsonb_build_object('run', false, 'reason', 'running');
  end if;
  if not coalesce(p_force, false) and s.last_sync_at is not null and s.last_sync_at > now() - interval '60 seconds' then
    return jsonb_build_object('run', false, 'reason', 'recent');
  end if;
  update public.wop_po_sync_state set running_since = now() where id = 1;
  return jsonb_build_object('run', true, 'cursor', s.last_cursor, 'has_snapshot', s.has_snapshot);
end $$;

create or replace function public.wop_po_sync_finish(p_status text, p_error text, p_mode text)
returns void language sql security definer set search_path = public, pg_temp as $$
  update public.wop_po_sync_state
     set running_since = null, last_sync_at = now(), last_status = left(p_status, 20),
         last_error = left(p_error, 300), last_mode = left(p_mode, 20),
         last_ok_at = case when p_status = 'ok' then now() else last_ok_at end
   where id = 1
$$;

create or replace function public.wop_po_apply_events(p_events jsonb, p_next_cursor bigint)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare e jsonb; v_cat int := 0; v_usr int := 0; v_err int := 0; v_ev jsonb := coalesce(p_events, '[]'::jsonb); r jsonb;
begin
  if jsonb_typeof(v_ev) <> 'array' then raise exception 'events deve ser array' using errcode = '22023'; end if;
  for e in select value from jsonb_array_elements(v_ev)
            where value->>'type' in ('regional','mission','sector') and value->>'op' = 'upsert'
            order by case value->>'type' when 'regional' then 1 when 'mission' then 2 else 3 end, (value->>'cursor')::bigint loop
    begin
      if public.wop_po_apply_catalog(e) then v_cat := v_cat + 1; end if;
    exception when others then
      v_err := v_err + 1; perform public.wop_po_log('error','erro_catalogo', e->>'id', sqlerrm);
    end;
  end loop;
  for e in select value from jsonb_array_elements(v_ev)
            where value->>'type' in ('regional','mission','sector') and value->>'op' = 'deactivate'
            order by (value->>'cursor')::bigint loop
    begin
      if public.wop_po_apply_catalog(e) then v_cat := v_cat + 1; end if;
    exception when others then
      v_err := v_err + 1; perform public.wop_po_log('error','erro_catalogo', e->>'id', sqlerrm);
    end;
  end loop;
  for e in select value from jsonb_array_elements(v_ev) where value->>'type' = 'user' order by (value->>'cursor')::bigint loop
    begin
      r := public.wop_po_apply_user(e);
      if (r->>'changed')::boolean then v_usr := v_usr + 1; end if;
    exception when others then
      v_err := v_err + 1; perform public.wop_po_log('error','erro_usuario', e->>'external_user_id', sqlerrm);
    end;
  end loop;
  if v_err = 0 and p_next_cursor is not null then
    update public.wop_po_sync_state set last_cursor = greatest(last_cursor, p_next_cursor) where id = 1;
  end if;
  return jsonb_build_object('catalog_changed', v_cat, 'users_changed', v_usr, 'errors', v_err);
end $$;

create or replace function public.wop_po_apply_snapshot(p_snap jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  rg jsonb; ms jsonb; sc jsonb; us jsonb; r jsonb; v_cat int := 0; v_usr int := 0; v_err int := 0; v_off int := 0;
  a_reg uuid[] := '{}'; a_mis uuid[] := '{}'; a_sec uuid[] := '{}'; a_usr uuid[] := '{}'; v_prev int; v_u uuid; v_cnt int;
  v_users jsonb := coalesce(p_snap->'users', '[]'::jsonb);
begin
  if p_snap is null or p_snap->'catalog' is null or p_snap->'cursor' is null then raise exception 'snapshot inválido' using errcode = '22023'; end if;
  select count(*) into v_prev from public.profiles where po_synced_at is not null and role <> 'admin';
  if jsonb_array_length(v_users) = 0 and v_prev > 0 then
    perform public.wop_po_log('error','snapshot_vazio_recusado', null, 'snapshot sem usuarios; ressincronizacao total recusada');
    raise exception 'snapshot_vazio_recusado' using errcode = '22023';
  end if;

  for rg in select value from jsonb_array_elements(coalesce(p_snap->'catalog'->'regionals','[]'::jsonb)) loop
    begin
      a_reg := a_reg || public.wop_po_uuid(rg->>'id');
      if public.wop_po_apply_catalog(jsonb_build_object('op','upsert','type','regional','id',rg->>'id','name',rg->>'name','external_id',rg->>'external_id')) then v_cat := v_cat + 1; end if;
    exception when others then v_err := v_err + 1; perform public.wop_po_log('error','erro_catalogo', rg->>'id', sqlerrm); end;
  end loop;
  for rg in select value from jsonb_array_elements(coalesce(p_snap->'catalog'->'regionals','[]'::jsonb)) loop
    for ms in select value from jsonb_array_elements(coalesce(rg->'missions','[]'::jsonb)) loop
      begin
        a_mis := a_mis || public.wop_po_uuid(ms->>'id');
        if public.wop_po_apply_catalog(jsonb_build_object('op','upsert','type','mission','id',ms->>'id','name',ms->>'name','external_id',ms->>'external_id','regional_id',rg->>'id')) then v_cat := v_cat + 1; end if;
      exception when others then v_err := v_err + 1; perform public.wop_po_log('error','erro_catalogo', ms->>'id', sqlerrm); end;
    end loop;
  end loop;
  for rg in select value from jsonb_array_elements(coalesce(p_snap->'catalog'->'regionals','[]'::jsonb)) loop
    for ms in select value from jsonb_array_elements(coalesce(rg->'missions','[]'::jsonb)) loop
      for sc in select value from jsonb_array_elements(coalesce(ms->'sectors','[]'::jsonb)) loop
        begin
          a_sec := a_sec || public.wop_po_uuid(sc->>'id');
          if public.wop_po_apply_catalog(jsonb_build_object('op','upsert','type','sector','id',sc->>'id','name',sc->>'name','external_id',sc->>'external_id','mission_id',ms->>'id','area',sc->>'area')) then v_cat := v_cat + 1; end if;
        exception when others then v_err := v_err + 1; perform public.wop_po_log('error','erro_catalogo', sc->>'id', sqlerrm); end;
      end loop;
    end loop;
  end loop;
  a_reg := array_remove(a_reg, null::uuid); a_mis := array_remove(a_mis, null::uuid); a_sec := array_remove(a_sec, null::uuid);
  update public.wop_po_entity_map set active = false, updated_at = now() where entity_type='regional' and active and not (po_id = any(a_reg));
  get diagnostics v_cnt = row_count; v_off := v_off + v_cnt;
  update public.wop_po_entity_map set active = false, updated_at = now() where entity_type='mission' and active and not (po_id = any(a_mis));
  get diagnostics v_cnt = row_count; v_off := v_off + v_cnt;
  update public.wop_po_entity_map set active = false, updated_at = now() where entity_type='sector' and active and not (po_id = any(a_sec));
  get diagnostics v_cnt = row_count; v_off := v_off + v_cnt;

  for us in select value from jsonb_array_elements(v_users) loop
    begin
      r := public.wop_po_apply_user(us || jsonb_build_object('op','upsert'));
      if (r->>'matched') is not null then a_usr := a_usr || (r->>'matched')::uuid; end if;
      if (r->>'changed')::boolean then v_usr := v_usr + 1; end if;
    exception when others then v_err := v_err + 1; perform public.wop_po_log('error','erro_usuario', us->>'external_user_id', sqlerrm); end;
  end loop;
  if v_err = 0 then
    for v_u in select id from public.profiles where po_synced_at is not null and role <> 'admin' and not (id = any(a_usr)) loop
      r := public.wop_po_apply_user(jsonb_build_object('op','deactivate','external_user_id', v_u::text));
      if (r->>'changed')::boolean then v_usr := v_usr + 1; end if;
    end loop;
    update public.wop_po_sync_state set last_cursor = (p_snap->>'cursor')::bigint, has_snapshot = true where id = 1;
  end if;
  return jsonb_build_object('catalog_changed', v_cat, 'users_changed', v_usr, 'entities_deactivated', v_off, 'errors', v_err);
end $$;

-- 8) Status para o admin do Wop (sem e-mails)
create or replace function public.wop_po_sync_status()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and role = 'admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'state', (select to_jsonb(s) - 'id' from public.wop_po_sync_state s where id = 1),
    'unmapped', (select count(*) from public.wop_po_entity_map where active and wop_ref is null and entity_type <> 'sector'),
    'log', coalesce((select jsonb_agg(to_jsonb(l) - 'id' order by l.at desc)
                       from (select * from public.wop_po_sync_log order by at desc limit 20) l), '[]'::jsonb));
end $$;

-- 9) Privilégios
revoke all on function public.wop_po_uuid(text), public.wop_po_norm_area(text), public.wop_po_level(text) from public;
revoke all on function public.wop_po_log(text,text,text,text), public.wop_po_rename_regional(text,text),
                       public.wop_po_apply_catalog(jsonb), public.wop_po_apply_user(jsonb) from public, anon, authenticated;
revoke all on function public.wop_po_sync_claim(boolean), public.wop_po_sync_finish(text,text,text),
                       public.wop_po_apply_events(jsonb,bigint), public.wop_po_apply_snapshot(jsonb) from public, anon, authenticated;
grant execute on function public.wop_po_sync_claim(boolean), public.wop_po_sync_finish(text,text,text),
                          public.wop_po_apply_events(jsonb,bigint), public.wop_po_apply_snapshot(jsonb) to service_role;
revoke all on function public.wop_po_sync_status() from public, anon;
grant execute on function public.wop_po_sync_status() to authenticated, service_role;
