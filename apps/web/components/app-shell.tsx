import { signOutAction } from "@/app/actions";
import { Brand, MobileNav, SettingsLink, TopNav, type NavItem } from "@/components/shell";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { brandCss, deriveBrand } from "@/lib/brand";
import type { Session } from "@/lib/server/auth";
import { read } from "@/lib/server/db";
import { localMode } from "@/lib/server/local";

/** Layout do painel: menu no topo e conteúdo até 1840 px. */
export function AppShell({ session, children }: { session: Session; children: React.ReactNode }) {
  const { org, user, role } = session;
  const brand = deriveBrand(org.brand_color);
  const counts = read((db) => ({
    queue: db.jobs.filter((j) => j.org_id === org.id && (j.status === "queued" || j.status === "running")).length,
    children: db.organizations.filter((o) => o.parent_org_id === org.id).length,
  }));
  const local = localMode();
  const items: NavItem[] = [
    { href: "/", label: "Visão geral", icon: "overview" },
    { href: "/projetos", label: "Projetos", icon: "projects" },
    { href: "/fila", label: "Fila", icon: "queue", badge: counts.queue || undefined },
    { href: "/maquinas", label: "Máquinas", icon: "machines" },
    { href: "/perfis", label: "Perfis", icon: "profiles" },
    { href: "/clientes", label: "Clientes", icon: "clients" },
    ...(local ? [] : [{ href: "/entregas", label: "Entregas", icon: "deliveries" as const }]),
    ...(!local && org.plan === "revenda" ? [{ href: "/revenda", label: "Revenda", icon: "reseller" as const }] : []),
    { href: "/configuracoes", label: "Configurações", icon: "settings" },
  ];
  const name = org.brand_name || org.name;
  const settings = items[items.length - 1];
  return (
    <div className="brand-scope flex min-h-screen flex-col">
      <style>{brandCss(brand)}</style>
      <header className="mx-auto flex w-full max-w-[1840px] flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2">
        <div className="flex min-w-0 items-center gap-1">
          <MobileNav items={items} brandName={name} logoUrl={org.brand_logo_url} />
          <div className="max-w-[170px] sm:max-w-[240px]"><Brand brandName={name} logoUrl={org.brand_logo_url} /></div>
        </div>
        <TopNav items={items.slice(0, -1)} />
        <div className="flex items-center gap-2">
          <SettingsLink href={settings.href} label={settings.label} />
          <ThemeToggle />
          {!local && <>
            <span className="hidden text-sm text-text-secondary 2xl:inline">{user.full_name} · {role === "owner" ? "Dono" : role === "admin" ? "Admin" : role === "operator" ? "Operador" : "Leitor"}</span>
            <form action={signOutAction}><Button type="submit" variant="ghost" size="sm">Sair</Button></form>
          </>}
        </div>
      </header>
      <main className="mx-auto w-full max-w-[1840px] flex-1 p-4">{children}</main>
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-text-secondary">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
