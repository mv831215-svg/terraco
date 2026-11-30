import { signOutAction } from "@/app/actions";
import { Sidebar, MobileNav, type NavItem } from "@/components/shell";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { deriveBrand } from "@/lib/brand";
import type { Session } from "@/lib/server/auth";
import { read } from "@/lib/server/db";

/** Layout do painel: menu lateral 232 px, barra superior 56 px, conteúdo até 1440 px com padding de 24 px. */
export function AppShell({ session, children }: { session: Session; children: React.ReactNode }) {
  const { org, user, role } = session;
  const brand = deriveBrand(org.brand_color);
  const counts = read((db) => ({
    queue: db.jobs.filter((j) => j.org_id === org.id && (j.status === "queued" || j.status === "running")).length,
    children: db.organizations.filter((o) => o.parent_org_id === org.id).length,
  }));
  const items: NavItem[] = [
    { href: "/", label: "Visão geral", icon: "overview" },
    { href: "/projetos", label: "Projetos", icon: "projects" },
    { href: "/fila", label: "Fila", icon: "queue", badge: counts.queue || undefined },
    { href: "/maquinas", label: "Máquinas", icon: "machines" },
    { href: "/perfis", label: "Perfis", icon: "profiles" },
    { href: "/clientes", label: "Clientes", icon: "clients" },
    { href: "/entregas", label: "Entregas", icon: "deliveries" },
    ...(org.plan === "revenda" ? [{ href: "/revenda", label: "Revenda", icon: "reseller" as const }] : []),
    { href: "/configuracoes", label: "Configurações", icon: "settings" },
  ];
  const name = org.brand_name || org.name;
  return (
    <div className="flex min-h-screen" style={brand.vars as React.CSSProperties}>
      <Sidebar items={items} brandName={name} logoUrl={org.brand_logo_url} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-topbar items-center justify-between gap-3 border-b border-border bg-surface px-4 md:px-6">
          <div className="flex items-center gap-2">
            <MobileNav items={items} brandName={name} logoUrl={org.brand_logo_url} />
            <span className="text-md font-medium text-text-secondary">{org.name}</span>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <span className="hidden text-sm text-text-secondary sm:inline">{user.full_name} · {role === "owner" ? "Dono" : role === "admin" ? "Admin" : role === "operator" ? "Operador" : "Leitor"}</span>
            <form action={signOutAction}><Button type="submit" variant="ghost" size="sm">Sair</Button></form>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 md:p-6">{children}</main>
      </div>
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
