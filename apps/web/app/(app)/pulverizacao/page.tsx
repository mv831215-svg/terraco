import Link from "next/link";
import { PageHeader } from "@/components/app-shell";
import { LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty";
import { ArrowRight, MapIcon, SprayCan } from "@/components/ui/icons";
import { Pill } from "@/components/ui/pill";
import { requireSession } from "@/lib/server/auth";
import { sprayRows } from "@/lib/server/dashboard";
import { dateTime, ha, num } from "@/lib/format";

export const metadata = { title: "Pulverização · Aeromi" };

export default async function SprayListPage() {
  const s = await requireSession();
  const rows = sprayRows(s.org.id).filter((r) => r.preview || r.plan);
  return (
    <>
      <PageHeader title="Pulverização" subtitle="Aplicação localizada em taxa fixa: escolha o levantamento, marque as manchas e exporte para o drone." />
      {rows.length === 0 ? (
        <EmptyState title="Ainda não há mapas prontos" actions={<LinkButton href="/projetos" variant="secondary">Ver projetos</LinkButton>}>Quando um projeto terminar de processar, ele aparece aqui.</EmptyState>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
          {rows.map(({ project: p, preview, plan, summary }) => (
            <li key={p.id}>
              <Link href={`/projetos/${p.id}?aba=pulverizacao`} className="flex h-full flex-col overflow-hidden rounded-lg border border-border bg-surface text-text no-underline shadow-sm hover:border-brand">
                <span className="flex h-40 items-center justify-center overflow-hidden bg-surface-sunken text-text-muted">
                  {preview
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={preview} alt="" className="h-full w-full scale-150 object-cover" />
                    : <MapIcon size={32} aria-hidden />}
                </span>
                <span className="flex flex-1 flex-col gap-2 p-4">
                  <span className="text-lg font-bold">{p.name}</span>
                  {summary && summary.count > 0 ? (
                    <>
                      <span className="flex flex-wrap items-center gap-2"><SprayCan size={18} aria-hidden className="text-spray-fg" /><span className="num text-xl font-semibold">{num(summary.spots_m2 / 10000, 2)} ha</span><span className="text-sm text-text-muted">em {num(summary.count)} {summary.count === 1 ? "mancha" : "manchas"}</span></span>
                      <span className="text-sm text-text-secondary">{num(plan!.rate_l_ha, 1)} L/ha · {num(summary.spot_liters, 1)} L de calda · salvo em {dateTime(plan!.updated_at)}</span>
                    </>
                  ) : <span className="flex flex-wrap items-center gap-2"><Pill tone="neutral" icon="clock">Sem manchas marcadas</Pill>{p.area_ha ? <span className="text-sm text-text-muted">{ha(p.area_ha)}</span> : null}</span>}
                  <span className="mt-auto flex items-center gap-1 text-sm font-semibold text-brand">Abrir mapa<ArrowRight size={14} aria-hidden /></span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
