"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Leaf, Menu, NavIcons, X } from "@/components/ui/icons";
import { cn } from "@/lib/cn";

export interface NavItem { href: string; label: string; icon: keyof typeof NavIcons; badge?: number }

/** Menu lateral: item atual em destaque (cor, negrito e aria-current). */
export function NavList({ items, onNavigate }: { items: NavItem[]; onNavigate?: () => void }) {
  const path = usePathname();
  return (
    <nav aria-label="Principal" className="flex flex-col gap-1">
      {items.map((it) => {
        const active = it.href === "/" ? path === "/" : path.startsWith(it.href);
        const Icon = NavIcons[it.icon];
        return (
          <Link
            key={it.href} href={it.href} onClick={onNavigate} aria-current={active ? "page" : undefined}
            className={cn("flex h-10 items-center gap-3 rounded-sm px-3 text-sm no-underline", active ? "bg-side-active font-semibold text-side-on-active" : "font-medium text-side-text hover:bg-side-hover")}
          >
            <Icon size={18} aria-hidden />
            <span className="truncate">{it.label}</span>
            {it.badge ? <span className="num ml-auto rounded-full bg-side-hover px-1.5 text-xs">{it.badge}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}

export function Brand({ brandName, logoUrl }: { brandName: string; logoUrl: string | null }) {
  return (
    <Link href="/" className="flex h-topbar min-w-0 items-center gap-2 px-2 text-side-text no-underline">
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logoUrl} alt="" className="h-8 w-8 rounded-sm object-contain" />
      ) : (
        <Leaf size={26} aria-hidden className="shrink-0 text-side-logo" />
      )}
      <span className="truncate text-xl font-semibold">{brandName}</span>
    </Link>
  );
}

/** Abaixo de 768 px o menu lateral vira gaveta. */
export function MobileNav({ items, brandName, logoUrl }: { items: NavItem[]; brandName: string; logoUrl: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="md:hidden">
      <button type="button" aria-label="Abrir menu" onClick={() => setOpen(true)} className="flex h-9 w-9 items-center justify-center rounded-sm text-text hover:bg-surface-sunken"><Menu size={20} /></button>
      {open && (
        <div className="fixed inset-0 z-40 flex">
          <div className="side-gradient flex w-sidebar max-w-[80vw] flex-col overflow-y-auto px-3 pb-4 text-side-text shadow-lg">
            <div className="flex items-center justify-between">
              <Brand brandName={brandName} logoUrl={logoUrl} />
              <button type="button" aria-label="Fechar menu" onClick={() => setOpen(false)} className="flex h-9 w-9 items-center justify-center rounded-sm hover:bg-side-hover"><X size={16} /></button>
            </div>
            <NavList items={items} onNavigate={() => setOpen(false)} />
          </div>
          <button type="button" aria-label="Fechar menu" className="overlay flex-1" onClick={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}
