-- =====================================================================
-- WOP SH — Sincronização Benfeitor -> Wop (cópia com diferenças)
-- JÁ APLICADA no Supabase do Wop (migrations wop_sync_benfeitor e wop_sync_benfeitor_trim_names).
-- Este arquivo é o histórico para o repositório; idempotente, não apaga dados.
-- =====================================================================

alter table public.groups
  add column if not exists ext_source text, add column if not exists ext_id text,
  add column if not exists ext_synced_at timestamptz, add column if not exists ext_snapshot jsonb;
alter table public.members
  add column if not exists ext_source text, add column if not exists ext_id text, add column if not exists ext_email text,
  add column if not exists ext_synced_at timestamptz, add column if not exists ext_snapshot jsonb;

create unique index if not exists groups_ext_uidx on public.groups (ext_source, ext_id) where ext_id is not null;
create unique index if not exists members_ext_uidx on public.members (ext_source, ext_id) where ext_id is not null;
create index if not exists members_ext_email_idx on public.members (lower(ext_email)) where ext_email is not null;

create or replace function public.wop_norm(t text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select btrim(regexp_replace(
    translate(lower(coalesce(t, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc'),
    '[^a-z0-9]+', ' ', 'g'))
$$;

create or replace function public.wop_bd_text(ts timestamptz) returns text
language sql stable set search_path = public, pg_temp as $$
  select to_char(ts at time zone 'America/Sao_Paulo', 'YYYY-MM-DD')
$$;

create or replace function public.wop_bd_from(t text) returns timestamptz
language sql stable set search_path = public, pg_temp as $$
  select case when t ~ '^\d{4}-\d{2}-\d{2}' then (left(t, 10) || ' 12:00:00-03')::timestamptz end
$$;

create or replace function public.wop__diff(k text, i uuid, n text, f text, l text, w text, b text, mid uuid)
returns jsonb language sql immutable set search_path = public, pg_temp as $$
  select jsonb_build_object('kind', k, 'id', i, 'name', n, 'field', f, 'label', l,
                            'wop_value', w, 'benfeitor_value', b, 'mission_id', mid)
$$;

-- Liga um participante vindo do Benfeitor a um usuário (profile). Sem checagem: uso interno.
create or replace function public.wop__link(p_member uuid, p_profile uuid) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.members;
begin
  select * into s from public.members where id = p_member and ext_id is not null;
  if not found then raise exception 'Participante não encontrado ou não veio do Benfeitor' using errcode = 'P0002'; end if;
  if not exists (select 1 from public.profiles where id = p_profile) then
    raise exception 'Usuário não encontrado' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.profiles where id = p_member) then return false; end if;

  update public.members set ext_source = null, ext_id = null where id = s.id;

  if exists (select 1 from public.members where id = p_profile) then
    update public.members t set
      phone = coalesce(t.phone, s.phone), birth_date = coalesce(t.birth_date, s.birth_date),
      group_id = coalesce(t.group_id, s.group_id), mission_id = coalesce(t.mission_id, s.mission_id),
      ext_source = s.ext_source, ext_id = s.ext_id, ext_email = s.ext_email,
      ext_synced_at = s.ext_synced_at, ext_snapshot = s.ext_snapshot
    where t.id = p_profile;
  else
    insert into public.members (id, name, phone, birth_date, status, type, formative_level, role, instagram,
                                group_id, ministry_id, mission_id, regional, joined_at, photo_url,
                                ext_source, ext_id, ext_email, ext_synced_at, ext_snapshot)
    values (p_profile, s.name, s.phone, s.birth_date, s.status, s.type, s.formative_level, s.role, s.instagram,
            s.group_id, s.ministry_id, s.mission_id, s.regional, s.joined_at, s.photo_url,
            s.ext_source, s.ext_id, s.ext_email, s.ext_synced_at, s.ext_snapshot);
  end if;

  update public.communions set member_id = p_profile where member_id = s.id;
  delete from public.members where id = s.id;
  return true;
end $$;

-- Aprovação manual pelo coordenador (com checagem de escopo)
create or replace function public.wop_link_member(p_member uuid, p_profile uuid) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.members;
begin
  select * into s from public.members where id = p_member;
  if not found then raise exception 'Participante não encontrado' using errcode = 'P0002'; end if;
  if auth.uid() is not null and not public.wop_can_manage(s.mission_id, s.group_id, s.regional) then
    raise exception 'Sem permissão para vincular este participante' using errcode = '42501';
  end if;
  return public.wop__link(p_member, p_profile);
end $$;

-- Ligação automática: só com e-mail confirmado em auth.users
create or replace function public.wop_try_autolink(p_profile uuid) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_email text; v_ok boolean; s uuid;
begin
  select lower(email) into v_email from public.profiles where id = p_profile;
  select (email_confirmed_at is not null) into v_ok from auth.users where id = p_profile;
  if v_email is null or not coalesce(v_ok, false) then return false; end if;
  select m.id into s from public.members m
   where m.ext_source = 'benfeitor' and lower(m.ext_email) = v_email
     and not exists (select 1 from public.profiles x where x.id = m.id)
   order by m.ext_synced_at limit 1;
  if s is null then return false; end if;
  return public.wop__link(s, p_profile);
end $$;

create or replace function public.wop_profiles_autolink() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  begin perform public.wop_try_autolink(new.id); exception when others then null; end;
  return new;
end $$;

drop trigger if exists wop_profiles_autolink_trg on public.profiles;
create trigger wop_profiles_autolink_trg after insert on public.profiles
  for each row execute function public.wop_profiles_autolink();

create or replace function public.wop_sync_benfeitor(p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_trusted boolean := auth.uid() is null;
  v_role text := public.wop_me_role();
  mis jsonb; g jsonb; m jsonb; p record;
  v_mission uuid; v_regional text; v_group uuid; v_code text; v_try int;
  v_old jsonb; v_new jsonb; r_g public.groups; r_m public.members;
  c_gn int := 0; c_ga int := 0; c_gu int := 0; c_mn int := 0; c_mu int := 0; c_skip int := 0; c_ml int := 0;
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
      v_new := jsonb_build_object('name', btrim(g ->> 'name'));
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
          values (btrim(g ->> 'name'), v_code, 'grupo', v_mission, v_regional, 'benfeitor', g ->> 'ext_id', now(), v_new);
          c_gn := c_gn + 1;
        end if;
      else
        v_old := coalesce(r_g.ext_snapshot, '{}'::jsonb);
        if btrim(r_g.name) is not distinct from (v_old ->> 'name') and (v_old ->> 'name') is distinct from (v_new ->> 'name') then
          update public.groups set name = v_new ->> 'name', ext_synced_at = now(), ext_snapshot = v_new where id = r_g.id;
          c_gu := c_gu + 1;
        else
          update public.groups set ext_synced_at = now(), ext_snapshot = v_new where id = r_g.id;
        end if;
      end if;
    end loop;

    for m in select * from jsonb_array_elements(coalesce(mis -> 'members', '[]'::jsonb)) loop
      v_new := jsonb_build_object(
        'name', btrim(m ->> 'name'),
        'phone', nullif(btrim(coalesce(m ->> 'phone', '')), ''),
        'birth_date', nullif(left(coalesce(m ->> 'birth_date', ''), 10), ''),
        'active', coalesce((m ->> 'active')::boolean, true),
        'group_ext_id', nullif(m ->> 'group_ext_id', ''),
        'email', lower(nullif(btrim(coalesce(m ->> 'email', '')), '')));
      select id into v_group from public.groups where ext_source = 'benfeitor' and ext_id = v_new ->> 'group_ext_id';
      select * into r_m from public.members where ext_source = 'benfeitor' and ext_id = m ->> 'ext_id';
      if not found then
        if (v_new ->> 'active')::boolean is not true then c_skip := c_skip + 1; continue; end if;
        insert into public.members (name, phone, birth_date, status, type, group_id, mission_id, regional,
                                    ext_source, ext_id, ext_email, ext_synced_at, ext_snapshot)
        values (v_new ->> 'name', v_new ->> 'phone', public.wop_bd_from(v_new ->> 'birth_date'), 'frequente', 'obra',
                v_group, v_mission, v_regional, 'benfeitor', m ->> 'ext_id', v_new ->> 'email', now(), v_new);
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

  return jsonb_build_object('groups_created', c_gn, 'groups_adopted', c_ga, 'groups_updated', c_gu,
                            'members_created', c_mn, 'members_updated', c_mu,
                            'members_skipped_inactive', c_skip, 'members_linked', c_ml);
end $$;

create or replace function public.wop_link_candidates() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'member_id', x.member_id, 'member_name', x.member_name, 'mission_id', x.mission_id,
           'profile_id', x.profile_id, 'profile_name', x.profile_name, 'profile_email', x.email,
           'reason', x.reason) order by x.member_name), '[]'::jsonb)
  from (
    select s.id member_id, s.name member_name, s.mission_id, pr.id profile_id,
           coalesce(nullif(pr.display_name, ''), pr.email) profile_name, pr.email,
           case when lower(pr.email) = lower(s.ext_email) then 'email' else 'nome' end reason
      from public.members s
      join public.profiles pr
        on lower(pr.email) = lower(s.ext_email)
        or public.wop_norm(coalesce(pr.display_name, '')) = public.wop_norm(s.name)
     where s.ext_source = 'benfeitor'
       and not exists (select 1 from public.profiles x where x.id = s.id)
       and not exists (select 1 from public.members t where t.id = pr.id and t.ext_id is not null)
       and (auth.uid() is null or public.wop_can_manage(s.mission_id, s.group_id, s.regional))
  ) x
$$;

create or replace function public.wop_ext_differences() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare out jsonb := '[]'::jsonb; r record; wg text; bg text; v_all boolean := auth.uid() is null;
begin
  for r in select g.id, g.name, g.mission_id, g.ext_snapshot s from public.groups g
            where g.ext_source = 'benfeitor' and g.ext_snapshot is not null
              and (v_all or public.wop_can_manage(g.mission_id, g.id, g.regional)) loop
    if btrim(r.name) is distinct from (r.s ->> 'name') then
      out := out || public.wop__diff('group', r.id, btrim(r.name), 'name', 'Nome do grupo', btrim(r.name), r.s ->> 'name', r.mission_id);
    end if;
  end loop;

  for r in select m.id, m.name, m.phone, m.birth_date, m.group_id, m.mission_id, m.ext_snapshot s from public.members m
            where m.ext_source = 'benfeitor' and m.ext_snapshot is not null
              and (v_all or public.wop_can_manage(m.mission_id, m.group_id, m.regional)) loop
    if btrim(r.name) is distinct from (r.s ->> 'name') then
      out := out || public.wop__diff('member', r.id, btrim(r.name), 'name', 'Nome', btrim(r.name), r.s ->> 'name', r.mission_id);
    end if;
    if nullif(btrim(r.phone), '') is distinct from (r.s ->> 'phone') then
      out := out || public.wop__diff('member', r.id, btrim(r.name), 'phone', 'Telefone', nullif(btrim(r.phone), ''), r.s ->> 'phone', r.mission_id);
    end if;
    if public.wop_bd_text(r.birth_date) is distinct from (r.s ->> 'birth_date') then
      out := out || public.wop__diff('member', r.id, btrim(r.name), 'birth_date', 'Nascimento', public.wop_bd_text(r.birth_date), r.s ->> 'birth_date', r.mission_id);
    end if;
    wg := (select g.ext_id from public.groups g where g.id = r.group_id);
    bg := r.s ->> 'group_ext_id';
    if wg is distinct from bg then
      out := out || public.wop__diff('member', r.id, btrim(r.name), 'group', 'Grupo',
               (select g.name from public.groups g where g.id = r.group_id),
               (select g.name from public.groups g where g.ext_source = 'benfeitor' and g.ext_id = bg limit 1), r.mission_id);
    end if;
    if (r.s ->> 'active') = 'false' then
      out := out || public.wop__diff('member', r.id, btrim(r.name), 'active', 'Situação', 'ativo', 'inativo no Benfeitor', r.mission_id);
    end if;
  end loop;
  return out;
end $$;

create or replace function public.wop_ext_accept(p_kind text, p_id uuid, p_field text) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare g public.groups; m public.members;
begin
  if p_kind = 'group' then
    select * into g from public.groups where id = p_id and ext_source = 'benfeitor';
    if not found then raise exception 'Grupo não encontrado' using errcode = 'P0002'; end if;
    if auth.uid() is not null and not public.wop_can_manage(g.mission_id, g.id, g.regional) then
      raise exception 'Sem permissão' using errcode = '42501';
    end if;
    if p_field <> 'name' then raise exception 'Campo inválido'; end if;
    update public.groups set name = g.ext_snapshot ->> 'name' where id = g.id;
    return true;
  elsif p_kind = 'member' then
    select * into m from public.members where id = p_id and ext_source = 'benfeitor';
    if not found then raise exception 'Participante não encontrado' using errcode = 'P0002'; end if;
    if auth.uid() is not null and not public.wop_can_manage(m.mission_id, m.group_id, m.regional) then
      raise exception 'Sem permissão' using errcode = '42501';
    end if;
    if p_field = 'name' then update public.members set name = m.ext_snapshot ->> 'name' where id = m.id;
    elsif p_field = 'phone' then update public.members set phone = m.ext_snapshot ->> 'phone' where id = m.id;
    elsif p_field = 'birth_date' then update public.members set birth_date = public.wop_bd_from(m.ext_snapshot ->> 'birth_date') where id = m.id;
    elsif p_field = 'group' then
      update public.members set group_id = (select g2.id from public.groups g2
                                             where g2.ext_source = 'benfeitor' and g2.ext_id = m.ext_snapshot ->> 'group_ext_id' limit 1)
       where id = m.id;
    else raise exception 'Campo inválido'; end if;
    return true;
  end if;
  raise exception 'Tipo inválido';
end $$;

-- O Benfeitor lê a cópia que o Wop guarda (RPC protegida por chave em integration_keys)
create or replace function public.wop_integration_roster(p_key text) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if not public.wop_integration_check(p_key) then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'groups', coalesce((select jsonb_agg(jsonb_build_object('ext_id', g.ext_id, 'name', g.name))
                          from public.groups g where g.ext_source = 'benfeitor'), '[]'::jsonb),
    'members', coalesce((select jsonb_agg(jsonb_build_object(
                  'ext_id', m.ext_id, 'name', m.name, 'phone', nullif(btrim(m.phone), ''),
                  'birth_date', public.wop_bd_text(m.birth_date),
                  'group_ext_id', (select g.ext_id from public.groups g where g.id = m.group_id),
                  'linked', exists (select 1 from public.profiles p where p.id = m.id)))
                  from public.members m where m.ext_source = 'benfeitor'), '[]'::jsonb));
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and p.proname in ('wop_norm','wop_bd_text','wop_bd_from','wop__diff','wop__link','wop_link_member',
                                'wop_try_autolink','wop_profiles_autolink','wop_sync_benfeitor','wop_link_candidates',
                                'wop_ext_differences','wop_ext_accept')
  loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated, service_role', f.sig);
  end loop;
end $$;
revoke all on function public.wop_integration_roster(text) from public;
grant execute on function public.wop_integration_roster(text) to anon, authenticated, service_role;
