"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { NavIcons, Menu, X } from "@/components/ui/icons";
import { cn } from "@/lib/cn";

export interface NavItem { href: string; label: string; icon: keyof typeof NavIcons; badge?: number }

function NavList({ items, compact, onNavigate }: { items: NavItem[]; compact?: boolean; onNavigate?: () => void }) {
  const path = usePathname();
  return (
    <nav aria-label="Principal" className="flex flex-col gap-1 p-3">
      {items.map((it) => {
        const active = it.href === "/" ? path === "/" : path.startsWith(it.href);
        const Icon = NavIcons[it.icon];
        return (
          <Link
            key={it.href} href={it.href} onClick={onNavigate} title={it.label} aria-current={active ? "page" : undefined}
            className={cn("flex h-control items-center gap-3 rounded-sm px-3 text-md font-medium no-underline", active ? "bg-brand-subtle text-brand-subtle-fg" : "text-text-secondary hover:bg-surface-sunken")}
          >
            <Icon size={20} aria-hidden />
            <span className={cn(compact && "lg:inline hidden")}>{it.label}</span>
            {it.badge ? <span className={cn("num ml-auto rounded-sm bg-surface-sunken px-1.5 text-xs text-text-secondary", compact && "hidden lg:inline")}>{it.badge}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}

/** Menu no topo, em pílulas. Abaixo de 768 px vira gaveta. */
export function TopNav({ items }: { items: NavItem[] }) {
  const path = usePathname();
  return (
    <nav aria-label="Principal" className="order-last hidden w-full flex-wrap justify-center gap-1 md:flex xl:order-none xl:w-auto xl:flex-1">
      {items.map((it) => {
        const active = it.href === "/" ? path === "/" : path.startsWith(it.href);
        return (
          <Link
            key={it.href} href={it.href} aria-current={active ? "page" : undefined}
            className={cn("flex h-control items-center gap-2 rounded-full px-3 text-sm font-medium no-underline", active ? "bg-brand-subtle text-brand-subtle-fg" : "text-text-secondary hover:bg-surface-sunken")}
          >
            {it.label}
            {it.badge ? <span className="num rounded-full bg-surface-sunken px-1.5 text-xs text-text-secondary">{it.badge}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}

/** "Configurações": pílula clara no canto, como no desenho aprovado. */
export function SettingsLink({ href, label }: { href: string; label: string }) {
  const active = usePathname().startsWith(href);
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={cn("hidden h-control items-center rounded-full border-2 bg-text px-4 text-sm font-semibold text-bg no-underline md:flex", active ? "border-brand" : "border-transparent")}>
      {label}
    </Link>
  );
}

export function Brand({ brandName, logoUrl, compact }: { brandName: string; logoUrl: string | null; compact?: boolean }) {
  return (
    <div className="flex h-topbar min-w-0 items-center gap-3 px-2">
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logoUrl} alt="" className="h-7 w-7 rounded-sm object-contain" />
      ) : (
        <span aria-hidden className="flex h-7 w-7 items-center justify-center rounded-sm bg-brand text-sm font-semibold text-brand-fg">{brandName.slice(0, 1).toUpperCase()}</span>
      )}
      <span className={cn("truncate text-lg font-semibold", compact && "hidden lg:inline")}>{brandName}</span>
    </div>
  );
}

export function MobileNav({ items, brandName, logoUrl }: { items: NavItem[]; brandName: string; logoUrl: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="md:hidden">
      <button type="button" aria-label="Abrir menu" onClick={() => setOpen(true)} className="flex h-9 w-9 items-center justify-center rounded-sm text-text hover:bg-surface-sunken"><Menu size={20} /></button>
      {open && (
        <div className="fixed inset-0 z-40 flex">
          <div className="w-sidebar max-w-[80vw] bg-surface-muted shadow-lg">
            <div className="flex items-center justify-between pr-2">
              <Brand brandName={brandName} logoUrl={logoUrl} />
              <button type="button" aria-label="Fechar menu" onClick={() => setOpen(false)} className="flex h-9 w-9 items-center justify-center rounded-sm hover:bg-surface-sunken"><X size={16} /></button>
            </div>
            <NavList items={items} onNavigate={() => setOpen(false)} />
          </div>
          <button type="button" aria-label="Fechar menu" className="overlay flex-1" onClick={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}
