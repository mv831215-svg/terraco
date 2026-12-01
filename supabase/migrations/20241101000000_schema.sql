-- Aeromi — modelo de dados (Postgres/Supabase). Ver docs/especificacao.md, "Modelo de dados".
--
-- Ajustes em relação ao modelo da especificação (marcados com [AJUSTE] e listados em docs/PENDENCIAS.md):
--  * jobs, alerts, outputs e deliveries ganham org_id (preenchido por gatilho a partir do projeto): a
--    regra 5 pede RLS em toda tabela com org_id e isso evita subconsulta por linha;
--  * processing_profiles ganha slug (id estável dos perfis do sistema) e skip_stages (etapas puladas);
--  * projects.paused e jobs.options (Pausar, reprocessar, entrega);
--  * subscriptions.status e organizations.plan ganham CHECK com os valores da especificação.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------------------------
create table public.organizations (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (length(trim(name)) > 0),
  parent_org_id  uuid references public.organizations(id) on delete set null,
  plan           text not null default 'basico' check (plan in ('basico','profissional','empresa','revenda')),
  brand_name     text,
  brand_logo_url text,
  brand_color    text check (brand_color is null or brand_color ~ '^#[0-9A-Fa-f]{6}$'),
  created_at     timestamptz not null default now(),
  check (parent_org_id is null or parent_org_id <> id)
);
create index organizations_parent_idx on public.organizations(parent_org_id);

create table public.profiles_user (
  id         uuid primary key references auth.users(id) on delete cascade,
  full_name  text,
  phone      text,
  avatar_url text
);

create table public.memberships (
  org_id  uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role    text not null check (role in ('owner','admin','operator','viewer')),
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index memberships_user_idx on public.memberships(user_id);

create table public.machines (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references public.organizations(id) on delete cascade,
  name              text not null,
  os                text, cpu text, gpu text, ram_gb numeric, metashape_version text,
  license_status    text not null default 'missing' check (license_status in ('active','trial','demo','missing')),
  agent_version     text,
  status            text not null default 'offline' check (status in ('online','busy','offline')),
  free_disk_gb      numeric,
  last_seen_at      timestamptz,
  agent_token_hash  text unique,
  revoked_at        timestamptz,
  created_at        timestamptz not null default now()
);
create index machines_org_idx on public.machines(org_id);

create table public.clients (
  id       uuid primary key default gen_random_uuid(),
  org_id   uuid not null references public.organizations(id) on delete cascade,
  name     text not null check (length(trim(name)) > 0),
  document text, email text, phone text, notes text,
  created_at timestamptz not null default now()
);
create index clients_org_idx on public.clients(org_id);

create table public.processing_profiles (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid references public.organizations(id) on delete cascade,  -- null = padrão do sistema
  slug         text,                                                        -- [AJUSTE] id estável dos perfis do sistema
  name         text not null,
  terrain_type text,
  description  text,
  params       jsonb not null default '{}'::jsonb,                          -- parâmetros por etapa, já com a herança resolvida
  skip_stages  text[] not null default '{}',                                -- [AJUSTE] etapas que o perfil não executa
  is_default   boolean not null default false,
  version      integer not null default 1 check (version >= 1),
  created_at   timestamptz not null default now(),
  check (org_id is not null or slug is not null)                            -- perfil do sistema precisa de slug
);
create unique index processing_profiles_system_slug_idx on public.processing_profiles(slug, version) where org_id is null;
create unique index processing_profiles_org_name_idx on public.processing_profiles(org_id, name, version) where org_id is not null;
create index processing_profiles_org_idx on public.processing_profiles(org_id);

create table public.projects (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  client_id     uuid references public.clients(id) on delete set null,
  machine_id    uuid references public.machines(id) on delete set null,
  profile_id    uuid references public.processing_profiles(id) on delete set null,
  name          text not null check (length(trim(name)) > 0),
  location_name text,
  photos_count  integer not null default 0 check (photos_count >= 0),
  local_path    text,
  area_ha       numeric check (area_ha is null or area_ha >= 0),
  crs_epsg      integer,
  gsd_cm        numeric,
  status        text not null default 'draft' check (status in ('draft','queued','running','needs_review','done','failed','delivered')),
  current_stage text check (current_stage is null or current_stage in
                 ('photo_check','align','optimize','point_cloud','classify_ground','dtm','contours','dsm','orthomosaic','vegetation_index','export','deliver')),
  paused        boolean not null default false,                  -- [AJUSTE] "Pausar" (W5): a fila não entrega jobs deste projeto
  archived_at   timestamptz,
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index projects_org_status_idx on public.projects(org_id, status);
create index projects_client_idx on public.projects(client_id);
create index projects_machine_idx on public.projects(machine_id);

create table public.jobs (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,   -- [AJUSTE]
  project_id    uuid not null references public.projects(id) on delete cascade,
  machine_id    uuid references public.machines(id) on delete set null,
  stage         text not null check (stage in
                 ('photo_check','align','optimize','point_cloud','classify_ground','dtm','contours','dsm','orthomosaic','vegetation_index','export','deliver')),
  status        text not null default 'queued' check (status in ('queued','running','done','failed','skipped')),
  progress      numeric not null default 0 check (progress >= 0 and progress <= 100),
  eta_seconds   integer,
  started_at    timestamptz,
  finished_at   timestamptz,
  attempt       integer not null default 1 check (attempt >= 1),
  position      integer not null default 0,
  error_message text,
  metrics       jsonb not null default '{}'::jsonb,
  options       jsonb not null default '{}'::jsonb,              -- [AJUSTE] opções do job (reprocessar, fotos ignoradas, arquivos a entregar)
  cancel_requested boolean not null default false,
  created_at    timestamptz not null default now()
);
create index jobs_org_status_idx on public.jobs(org_id, status);
create index jobs_project_idx on public.jobs(project_id, created_at);
create index jobs_machine_queue_idx on public.jobs(machine_id, status, position);

create table public.alerts (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,     -- [AJUSTE]
  project_id  uuid not null references public.projects(id) on delete cascade,
  job_id      uuid references public.jobs(id) on delete set null,
  code        text not null,
  severity    text not null check (severity in ('info','warning','danger')),
  title       text not null,
  message     text not null,
  data        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null
);
create index alerts_project_idx on public.alerts(project_id);
create index alerts_open_idx on public.alerts(org_id) where resolved_at is null;

create table public.outputs (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations(id) on delete cascade,    -- [AJUSTE]
  project_id   uuid not null references public.projects(id) on delete cascade,
  type         text not null check (type in ('orthomosaic_tif','dtm_tif','dsm_tif','vari_color_tif','vari_values_tif','contours_shp',
                 'contours_dxf','contours_geojson','report_pdf','preview_png','preview_tiles','map_tiles','comparison_png','project_psx')),
  filename     text not null,
  size_bytes   bigint check (size_bytes is null or size_bytes >= 0),
  sha256       text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  local_path   text,
  storage_path text,                       -- null = o arquivo só existe na máquina do operador
  created_at   timestamptz not null default now()
);
create index outputs_project_idx on public.outputs(project_id);

create table public.deliveries (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations(id) on delete cascade,  -- [AJUSTE]
  project_id     uuid not null references public.projects(id) on delete cascade,
  token          text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),  -- 256 bits aleatórios
  expires_at     timestamptz not null,
  allow_download boolean not null default true,
  message        text,
  output_ids     uuid[] not null default '{}',
  views          integer not null default 0 check (views >= 0),
  disabled_at    timestamptz,
  created_by     uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now()
);
create index deliveries_project_idx on public.deliveries(project_id);
create index deliveries_org_idx on public.deliveries(org_id);

create table public.pairing_codes (
  code       text primary key check (code ~ '^[0-9]{6}$'),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  expires_at timestamptz not null,
  used_at    timestamptz
);
create index pairing_codes_org_idx on public.pairing_codes(org_id);

create table public.subscriptions (
  org_id             uuid primary key references public.organizations(id) on delete cascade,
  plan               text not null default 'basico' check (plan in ('basico','profissional','empresa','revenda')),
  machines_limit     integer not null default 1 check (machines_limit >= 0),
  status             text not null default 'trialing' check (status in ('trialing','active','past_due','canceled')),
  current_period_end timestamptz
);

create table public.audit_log (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  user_id    uuid references auth.users(id) on delete set null,
  action     text not null,
  entity     text,
  entity_id  text,
  data       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_org_idx on public.audit_log(org_id, created_at desc);

-- ---------------------------------------------------------------------------------------------
-- Gatilhos
create function public.set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger projects_updated_at before update on public.projects for each row execute function public.set_updated_at();

-- jobs/alerts/outputs/deliveries herdam o org_id do projeto (e não aceitam outro).
create function public.fill_org_from_project() returns trigger language plpgsql security definer set search_path = '' as $$
declare p_org uuid;
begin
  select org_id into p_org from public.projects where id = new.project_id;
  if p_org is null then raise exception 'Projeto inexistente: %', new.project_id; end if;
  if new.org_id is not null and new.org_id <> p_org then
    raise exception 'org_id (%) não confere com o do projeto (%)', new.org_id, p_org;
  end if;
  new.org_id = p_org;
  return new;
end $$;
create trigger jobs_org before insert or update of project_id, org_id on public.jobs for each row execute function public.fill_org_from_project();
create trigger alerts_org before insert or update of project_id, org_id on public.alerts for each row execute function public.fill_org_from_project();
create trigger outputs_org before insert or update of project_id, org_id on public.outputs for each row execute function public.fill_org_from_project();
create trigger deliveries_org before insert or update of project_id, org_id on public.deliveries for each row execute function public.fill_org_from_project();

-- cliente, máquina e perfil do projeto precisam ser da mesma organização (perfil do sistema vale para todas).
create function public.check_project_refs() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.client_id is not null and not exists (select 1 from public.clients c where c.id = new.client_id and c.org_id = new.org_id) then
    raise exception 'O cliente não pertence a esta organização';
  end if;
  if new.machine_id is not null and not exists (select 1 from public.machines m where m.id = new.machine_id and m.org_id = new.org_id) then
    raise exception 'A máquina não pertence a esta organização';
  end if;
  if new.profile_id is not null and not exists (select 1 from public.processing_profiles p where p.id = new.profile_id and (p.org_id is null or p.org_id = new.org_id)) then
    raise exception 'O perfil não pertence a esta organização';
  end if;
  return new;
end $$;
create trigger projects_refs before insert or update of client_id, machine_id, profile_id, org_id on public.projects for each row execute function public.check_project_refs();

-- Tempo real do painel (só existe no Supabase).
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.jobs, public.alerts, public.machines, public.projects;
  end if;
end $$;
