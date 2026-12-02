import Link from "next/link";
import { signOutAction } from "@/app/actions";
import { Brand, MobileNav, NavList, type NavItem } from "@/components/shell";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { ArrowRight, Bell, Search, User } from "@/components/ui/icons";
import { brandCss, deriveBrand } from "@/lib/brand";
import type { Session } from "@/lib/server/auth";
import { latestPreview } from "@/lib/server/dashboard";
import { read } from "@/lib/server/db";
import { localMode } from "@/lib/server/local";

const ROLE = { owner: "Dono", admin: "Administrador", operator: "Operador", viewer: "Leitor" } as const;

/** Layout do painel: menu lateral verde, barra de cima com busca e conteúdo até 1680 px. */
export function AppShell({ session, children }: { session: Session; children: React.ReactNode }) {
  const { org, user, role } = session;
  const brand = deriveBrand(org.brand_color);
  const counts = read((db) => ({
    queue: db.jobs.filter((j) => j.org_id === org.id && (j.status === "queued" || j.status === "running")).length,
    alerts: db.alerts.filter((a) => a.org_id === org.id && !a.resolved_at && db.projects.some((p) => p.id === a.project_id && !p.archived_at)).length,
  }));
  const local = localMode();
  const items: NavItem[] = [
    { href: "/", label: "Painel", icon: "overview" },
    { href: "/projetos", label: "Projetos", icon: "projects" },
    { href: "/pulverizacao", label: "Pulverização", icon: "spray" },
    { href: "/fila", label: "Fila", icon: "queue", badge: counts.queue || undefined },
    { href: "/perfis", label: "Perfis", icon: "profiles" },
    { href: "/maquinas", label: "Máquinas", icon: "machines" },
    { href: "/clientes", label: "Clientes", icon: "clients" },
    ...(local ? [] : [{ href: "/entregas", label: "Entregas", icon: "deliveries" as const }]),
    ...(!local && org.plan === "revenda" ? [{ href: "/revenda", label: "Revenda", icon: "reseller" as const }] : []),
    { href: "/configuracoes", label: "Configurações", icon: "settings" },
  ];
  const name = org.brand_name || org.name;
  const latest = latestPreview(org.id);
  return (
    <div className="brand-scope flex min-h-screen">
      <style>{brandCss(brand)}</style>
      <aside className="hidden w-sidebar shrink-0 p-3 pr-0 text-side-text md:block">
        {/* o fundo vai até o fim da página; o menu fica parado enquanto o conteúdo rola */}
        <div className="side-gradient sticky top-3 flex h-[calc(100vh-24px)] flex-col overflow-y-auto rounded-lg border border-side-border px-3 pb-4 shadow-md">
        <Brand brandName={name} logoUrl={org.brand_logo_url} />
        <div className="mt-2"><NavList items={items} /></div>
        {latest && (
          <Link href={`/projetos/${latest.id}?aba=pulverizacao`} className="relative mt-auto block h-[200px] shrink-0 overflow-hidden rounded-md border border-side-border text-side-text no-underline [@media(max-height:760px)]:hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={latest.url} alt="" className="h-full w-full scale-150 object-cover" />
            <span className="side-shade absolute inset-0 flex flex-col justify-end gap-2 p-3">
              <span className="text-md font-semibold leading-tight">Do voo ao mapa de pulverização</span>
              <span className="flex items-center justify-between gap-2 text-xs"><span className="truncate">{latest.name}</span><ArrowRight size={18} aria-hidden /></span>
            </span>
          </Link>
        )}
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="m-3 mb-0 flex min-h-topbar items-center gap-3 rounded-lg border border-border bg-surface px-4 py-2 shadow-md lg:px-6">
          <MobileNav items={items} brandName={name} logoUrl={org.brand_logo_url} />
          <form action="/projetos" method="get" role="search" className="hidden h-control w-full max-w-[340px] items-center gap-2 rounded-sm bg-surface-sunken px-3 text-text-muted focus-within:shadow-focus sm:flex">
            <Search size={16} aria-hidden />
            <input name="q" aria-label="Buscar projeto" placeholder="Buscar projeto…" className="w-full bg-transparent text-sm text-text outline-none placeholder:text-text-muted" />
          </form>
          <span className="flex-1" />
          <Link href="/#alertas" aria-label={`Alertas abertos: ${counts.alerts}`} className="relative flex h-9 w-9 items-center justify-center rounded-sm text-text-secondary hover:bg-surface-sunken">
            <Bell size={19} aria-hidden />
            {counts.alerts > 0 && <span className="num absolute right-0 top-0 rounded-full border border-danger-border bg-danger-bg px-1 text-xs font-semibold text-danger">{counts.alerts}</span>}
          </Link>
          <ThemeToggle />
          <div className="flex items-center gap-2">
            <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-subtle text-brand-subtle-fg"><User size={18} /></span>
            <span className="hidden leading-tight lg:block">
              <span className="block text-sm font-semibold">{local ? "Operador" : user.full_name}</span>
              <span className="block text-xs text-text-muted">{local ? "Este computador" : ROLE[role]}</span>
            </span>
          </div>
          {!local && <form action={signOutAction}><Button type="submit" variant="ghost" size="sm">Sair</Button></form>}
        </header>
        <main className="mx-auto w-full max-w-[1680px] flex-1 p-4 lg:px-6">{children}</main>
      </div>
    </div>
  );
}

export function PageHeader({ title, badge, subtitle, actions }: { title: string; badge?: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1 basis-96">
        <div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl font-bold">{title}</h1>{badge}</div>
        {subtitle && <div className="mt-1 text-sm text-text-muted">{subtitle}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
