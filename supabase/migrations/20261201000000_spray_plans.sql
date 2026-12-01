-- Aplicação localizada em taxa fixa: um plano por projeto (talhão e manchas em lon/lat WGS 84).
create table public.spray_plans (
  project_id  uuid primary key references public.projects(id) on delete cascade,
  org_id      uuid not null references public.organizations(id) on delete cascade,  -- [AJUSTE] regra 5
  boundary    jsonb,
  spots       jsonb not null default '[]'::jsonb,
  rate_l_ha   numeric(6,2) not null check (rate_l_ha > 0 and rate_l_ha <= 200),
  sensitivity text not null check (sensitivity in ('baixa','media','alta')),
  min_area_m2 numeric(8,2) not null check (min_area_m2 >= 0),
  margin_m    numeric(5,2) not null check (margin_m >= 0),
  mapped_m2   numeric(14,1),
  updated_at  timestamptz not null default now()
);
create index spray_plans_org_idx on public.spray_plans(org_id);

create trigger spray_plans_updated_at before update on public.spray_plans for each row execute function public.set_updated_at();
create trigger spray_plans_org before insert or update of project_id, org_id on public.spray_plans for each row execute function public.fill_org_from_project();

alter table public.spray_plans enable row level security;
alter table public.spray_plans force row level security;
revoke all on public.spray_plans from anon;
grant select, insert, update, delete on public.spray_plans to authenticated;

create policy spray_plans_select on public.spray_plans for select to authenticated using (org_id in (select public.visible_org_ids()));
create policy spray_plans_insert on public.spray_plans for insert to authenticated with check (public.has_org_role(org_id, array['owner','admin','operator']));
create policy spray_plans_update on public.spray_plans for update to authenticated
  using (public.has_org_role(org_id, array['owner','admin','operator'])) with check (public.has_org_role(org_id, array['owner','admin','operator']));
create policy spray_plans_delete on public.spray_plans for delete to authenticated using (public.has_org_role(org_id, array['owner','admin','operator']));
