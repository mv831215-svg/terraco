import Link from "next/link";
import { duplicateProfileAction } from "@/app/actions";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Pill } from "@/components/ui/pill";
import { requireSession } from "@/lib/server/auth";
import { visibleProfiles } from "@/lib/server/store";

export const metadata = { title: "Perfis · Terraço" };

export default async function ProfilesPage() {
  const s = await requireSession();
  const all = visibleProfiles(s.org.id);
  const system = all.filter((p) => p.org_id === null);
  const own = all.filter((p) => p.org_id !== null);
  const admin = s.role === "owner" || s.role === "admin";
  const card = (p: (typeof all)[number]) => (
    <Card key={p.id} className="flex flex-col gap-2">
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-lg font-semibold"><Link href={`/perfis/${p.id}`} className="text-text no-underline hover:underline">{p.name}</Link></h3>
        {p.org_id === null ? <Pill tone="neutral" icon="info">Sistema · cadeado</Pill> : <Pill tone="info" icon="file">v{p.version}</Pill>}
      </div>
      <p className="text-sm text-text-secondary">{p.terrain_type}</p>
      <p className="text-xs text-text-muted">{p.description}</p>
      <p className="text-xs">{p.org_id === null && p.slug === "topografia_plana" ? <Pill tone="success" icon="circle-check">Validado no piloto</Pill> : p.org_id === null ? <Pill tone="warning" icon="triangle-alert">Ponto de partida: calibrar em campo</Pill> : null}</p>
      <div className="mt-1 flex gap-2">
        <Link className="text-sm" href={`/perfis/${p.id}`}>{p.org_id === null ? "Ver parâmetros" : "Editar"}</Link>
        {admin && <form action={duplicateProfileAction.bind(null, p.id)}><Button size="sm" variant="secondary" type="submit">Duplicar</Button></form>}
      </div>
    </Card>
  );
  return (
    <>
      <PageHeader title="Perfis" subtitle="Cada perfil guarda os parâmetros de processamento por tipo de terreno e entrega." />
      <h2 className="mb-3 text-xl font-semibold">Perfis do sistema</h2>
      <p className="mb-3 text-sm text-text-secondary">Não são editáveis, mas você pode duplicá-los e ajustar a cópia.</p>
      <div className="mb-8 grid gap-4 md:grid-cols-2 xl:grid-cols-3">{system.map(card)}</div>
      <h2 className="mb-3 text-xl font-semibold">Perfis da empresa</h2>
      {own.length === 0 ? <p className="text-sm text-text-secondary">Nenhum perfil da empresa ainda. Duplique um perfil do sistema para começar.</p> : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{own.map(card)}</div>}
    </>
  );
}
