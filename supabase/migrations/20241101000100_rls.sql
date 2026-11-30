-- Terraço — segurança por organização (RLS). Regras:
--  * membro vê só a própria organização; o revendedor (organização-mãe) vê também as filhas (somente leitura);
--  * escrita exige papel na PRÓPRIA organização (viewer não escreve; operator opera; owner/admin administram);
--  * a chave de serviço só existe no servidor (rotas /api/agent e portal): nunca no navegador.

create function public.my_org_ids() returns setof uuid language sql stable security definer set search_path = '' as $$
  select org_id from public.memberships where user_id = auth.uid()
$$;

create function public.visible_org_ids() returns setof uuid language sql stable security definer set search_path = '' as $$
  select org_id from public.memberships where user_id = auth.uid()
  union
  select o.id from public.organizations o
    join public.memberships m on m.org_id = o.parent_org_id
   where m.user_id = auth.uid()
$$;

create function public.has_org_role(_org uuid, _roles text[]) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m where m.org_id = _org and m.user_id = auth.uid() and m.role = any(_roles))
$$;

-- Liga RLS (inclusive para o dono da tabela) e nega tudo a anon.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
  end loop;
end $$;

revoke all on all tables in schema public from anon;
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
-- O hash do token do agente nunca vai para o navegador.
revoke select on public.machines from authenticated;
grant select (id, org_id, name, os, cpu, gpu, ram_gb, metashape_version, license_status, agent_version, status, free_disk_gb, last_seen_at, revoked_at, created_at)
  on public.machines to authenticated;
revoke insert, update on public.machines from authenticated;
grant update (name) on public.machines to authenticated;     -- "Renomear" (W7); o resto só o servidor altera
revoke insert, update, delete on public.audit_log from authenticated;   -- o log só recebe linhas pelo servidor
revoke insert, update, delete on public.pairing_codes from authenticated;
revoke insert, update, delete on public.subscriptions from authenticated;
revoke insert, delete on public.organizations from authenticated;       -- criar organização só pelas funções abaixo

-- organizations
create policy org_select on public.organizations for select to authenticated using (id in (select public.visible_org_ids()));
create policy org_update on public.organizations for update to authenticated
  using (public.has_org_role(id, array['owner','admin'])) with check (public.has_org_role(id, array['owner','admin']));

-- profiles_user: o próprio e quem divide organização
create policy profile_select on public.profiles_user for select to authenticated
  using (id = auth.uid() or id in (select user_id from public.memberships where org_id in (select public.my_org_ids())));
create policy profile_insert on public.profiles_user for insert to authenticated with check (id = auth.uid());
create policy profile_update on public.profiles_user for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- memberships: lista da própria organização; administra owner/admin
create policy mem_select on public.memberships for select to authenticated using (org_id in (select public.my_org_ids()));
create policy mem_insert on public.memberships for insert to authenticated with check (public.has_org_role(org_id, array['owner','admin']));
create policy mem_update on public.memberships for update to authenticated
  using (public.has_org_role(org_id, array['owner','admin'])) with check (public.has_org_role(org_id, array['owner','admin']));
create policy mem_delete on public.memberships for delete to authenticated using (public.has_org_role(org_id, array['owner','admin']));

-- machines (escrita de estado é do servidor; o painel só renomeia e revoga pela rota do servidor)
create policy machines_select on public.machines for select to authenticated using (org_id in (select public.visible_org_ids()));
create policy machines_update on public.machines for update to authenticated
  using (public.has_org_role(org_id, array['owner','admin'])) with check (public.has_org_role(org_id, array['owner','admin']));

-- tabelas de negócio comuns: lê quem vê a organização; escreve operator+ da própria
do $$
declare t text;
begin
  foreach t in array array['clients','projects','jobs','alerts','outputs','deliveries'] loop
    execute format('create policy %1$s_select on public.%1$I for select to authenticated using (org_id in (select public.visible_org_ids()))', t);
    execute format('create policy %1$s_insert on public.%1$I for insert to authenticated with check (public.has_org_role(org_id, array[''owner'',''admin'',''operator'']))', t);
    execute format('create policy %1$s_update on public.%1$I for update to authenticated using (public.has_org_role(org_id, array[''owner'',''admin'',''operator''])) with check (public.has_org_role(org_id, array[''owner'',''admin'',''operator'']))', t);
    execute format('create policy %1$s_delete on public.%1$I for delete to authenticated using (public.has_org_role(org_id, array[''owner'',''admin'']))', t);
  end loop;
end $$;

-- perfis: os do sistema (org_id nulo) são de leitura para todos; os da empresa, de owner/admin
create policy profiles_select on public.processing_profiles for select to authenticated
  using (org_id is null or org_id in (select public.visible_org_ids()));
create policy profiles_insert on public.processing_profiles for insert to authenticated
  with check (org_id is not null and public.has_org_role(org_id, array['owner','admin']));
create policy profiles_update on public.processing_profiles for update to authenticated
  using (org_id is not null and public.has_org_role(org_id, array['owner','admin']))
  with check (org_id is not null and public.has_org_role(org_id, array['owner','admin']));
create policy profiles_delete on public.processing_profiles for delete to authenticated
  using (org_id is not null and public.has_org_role(org_id, array['owner','admin']));

-- pairing_codes, subscriptions, audit_log: leitura para quem administra; escrita só pelo servidor/funções
create policy pairing_select on public.pairing_codes for select to authenticated using (public.has_org_role(org_id, array['owner','admin']));
create policy subs_select on public.subscriptions for select to authenticated using (org_id in (select public.visible_org_ids()));
create policy audit_select on public.audit_log for select to authenticated using (public.has_org_role(org_id, array['owner','admin']));

-- ---------------------------------------------------------------------------------------------
-- Funções chamadas pelo painel (SECURITY DEFINER, sempre com auth.uid())

-- W1: criar conta = organização + membership(owner) + perfil do usuário + assinatura de teste
create function public.create_organization_with_owner(_org_name text, _full_name text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); oid uuid;
begin
  if uid is null then raise exception 'Não autenticado'; end if;
  insert into public.organizations(name) values (_org_name) returning id into oid;
  insert into public.memberships(org_id, user_id, role) values (oid, uid, 'owner');
  insert into public.profiles_user(id, full_name) values (uid, _full_name)
    on conflict (id) do update set full_name = coalesce(excluded.full_name, public.profiles_user.full_name);
  insert into public.subscriptions(org_id, plan, machines_limit, status, current_period_end)
    values (oid, 'basico', 1, 'trialing', now() + interval '14 days');
  insert into public.audit_log(org_id, user_id, action, entity, entity_id) values (oid, uid, 'org.create', 'organization', oid::text);
  return oid;
end $$;

-- W12: o revendedor cria a organização-cliente (filha)
create function public.reseller_create_child(_parent uuid, _name text, _machines_limit integer default 1)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); oid uuid;
begin
  if not public.has_org_role(_parent, array['owner','admin']) then raise exception 'Sem permissão'; end if;
  if (select plan from public.organizations where id = _parent) <> 'revenda' then raise exception 'Só o plano Revenda cria organizações-cliente'; end if;
  insert into public.organizations(name, parent_org_id, plan) values (_name, _parent, 'empresa') returning id into oid;
  insert into public.subscriptions(org_id, plan, machines_limit, status) values (oid, 'empresa', _machines_limit, 'trialing');
  insert into public.audit_log(org_id, user_id, action, entity, entity_id, data)
    values (_parent, uid, 'reseller.child_create', 'organization', oid::text, jsonb_build_object('name', _name));
  return oid;
end $$;

-- W12 "entrar como suporte": registra no audit_log de ambas as organizações. O acesso em si é feito pelo servidor.
create function public.log_support_access(_child uuid, _reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); parent uuid;
begin
  select parent_org_id into parent from public.organizations where id = _child;
  if parent is null or not public.has_org_role(parent, array['owner','admin']) then raise exception 'Sem permissão'; end if;
  insert into public.audit_log(org_id, user_id, action, entity, entity_id, data) values
    (_child,  uid, 'support.access', 'organization', _child::text, jsonb_build_object('reason', _reason, 'by_org', parent)),
    (parent,  uid, 'support.access', 'organization', _child::text, jsonb_build_object('reason', _reason));
end $$;

-- W7: código de 6 dígitos válido por 10 minutos
create function public.create_pairing_code(_org uuid) returns text language plpgsql security definer set search_path = '' as $$
declare c text; tries int := 0;
begin
  if not public.has_org_role(_org, array['owner','admin']) then raise exception 'Sem permissão'; end if;
  delete from public.pairing_codes where expires_at < now() or used_at is not null;
  loop
    c := lpad((floor(random() * 1000000))::int::text, 6, '0');
    begin
      insert into public.pairing_codes(code, org_id, expires_at) values (c, _org, now() + interval '10 minutes');
      return c;
    exception when unique_violation then
      tries := tries + 1;
      if tries > 20 then raise exception 'Não foi possível gerar um código'; end if;
    end;
  end loop;
end $$;

-- W12: resumo das organizações-cliente (plano, máquinas ativas/limite) sem expor os dados delas
create function public.reseller_overview(_parent uuid)
returns table(org_id uuid, name text, plan text, machines_active bigint, machines_limit integer, status text)
language sql stable security definer set search_path = '' as $$
  select o.id, o.name, o.plan,
         (select count(*) from public.machines m where m.org_id = o.id and m.revoked_at is null and m.last_seen_at > now() - interval '30 days'),
         s.machines_limit, s.status
    from public.organizations o left join public.subscriptions s on s.org_id = o.id
   where o.parent_org_id = _parent and public.has_org_role(_parent, array['owner','admin'])
$$;

revoke all on function public.create_pairing_code(uuid), public.reseller_create_child(uuid, text, integer),
  public.log_support_access(uuid, text), public.reseller_overview(uuid), public.create_organization_with_owner(text, text) from public, anon;
grant execute on function public.create_pairing_code(uuid), public.reseller_create_child(uuid, text, integer),
  public.log_support_access(uuid, text), public.reseller_overview(uuid), public.create_organization_with_owner(text, text) to authenticated;
