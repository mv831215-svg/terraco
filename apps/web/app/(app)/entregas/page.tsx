import { headers } from "next/headers";
import Link from "next/link";
import { disableDeliveryAction } from "@/app/actions";
import { PageHeader } from "@/components/app-shell";
import { CopyButton } from "@/components/copy-button";
import { Button, LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty";
import { Select } from "@/components/ui/field";
import { Pill } from "@/components/ui/pill";
import { Table, Td, Th } from "@/components/ui/table";
import { requireSession } from "@/lib/server/auth";
import { read } from "@/lib/server/db";
import { deliveryState } from "@/lib/server/store";
import { dateOnly } from "@/lib/format";

export const metadata = { title: "Entregas · Terraço" };

export default async function DeliveriesPage() {
  const s = await requireSession();
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost:3000"}`;
  const d = read((db) => ({
    rows: db.deliveries.filter((x) => x.org_id === s.org.id).sort((a, b) => b.created_at.localeCompare(a.created_at)).map((x) => {
      const p = db.projects.find((y) => y.id === x.project_id);
      const waiting = x.output_ids.some((id) => !db.outputs.find((o) => o.id === id)?.storage_path);
      return { x, p, client: db.clients.find((c) => c.id === p?.client_id)?.name ?? "—", waiting };
    }),
    candidates: db.projects.filter((p) => p.org_id === s.org.id && !p.archived_at && ["done", "needs_review", "delivered"].includes(p.status)),
  }));
  return (
    <>
      <PageHeader title="Entregas" subtitle="Links do portal do cliente: sem login, com validade."
        actions={d.candidates.length ? (
          <form method="get" action="/entregas/nova" className="flex gap-2">
            <Select name="projeto" aria-label="Projeto para entregar" className="min-w-56">{d.candidates.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
            <Button type="submit" variant="primary">Nova entrega</Button>
          </form>
        ) : undefined} />
      {d.rows.length === 0 ? <EmptyState title="Nenhuma entrega ainda" actions={<LinkButton href="/projetos" variant="secondary">Ver projetos</LinkButton>}>Quando um projeto estiver conferido, use “Conferir e entregar” para gerar o link do cliente.</EmptyState> : (
        <Table>
          <thead><tr><Th>Projeto</Th><Th>Cliente</Th><Th>Criada em</Th><Th>Validade</Th><Th align="right">Visualizações</Th><Th>Estado</Th><Th>Ações</Th></tr></thead>
          <tbody>{d.rows.map(({ x, p, client, waiting }) => {
            const st = deliveryState(x);
            const link = `${origin}/p/${x.token}`;
            return (
              <tr key={x.id}>
                <Td>{p ? <Link href={`/projetos/${p.id}`} className="font-medium text-text no-underline hover:underline">{p.name}</Link> : "—"}</Td><Td>{client}</Td><Td>{dateOnly(x.created_at)}</Td><Td>{dateOnly(x.expires_at)}</Td><Td align="right" mono>{x.views}</Td>
                <Td>{st === "ok" ? (waiting ? <Pill tone="running" icon="loader-circle">Enviando arquivos</Pill> : <Pill tone="success" icon="circle-check">Ativa</Pill>) : st === "expired" ? <Pill tone="warning" icon="triangle-alert">Vencida</Pill> : <Pill tone="neutral" icon="circle-x">Desativada</Pill>}</Td>
                <Td><div className="flex gap-1">{st === "ok" && <><CopyButton text={link} /><CopyButton variant="ghost" label="Texto para WhatsApp" text={`Olá! Segue o link do seu levantamento${p ? ` “${p.name}”` : ""}: ${link} (válido até ${dateOnly(x.expires_at)}).`} /><form action={disableDeliveryAction.bind(null, x.id)}><Button size="sm" variant="danger" type="submit">Desativar</Button></form></>}</div></Td>
              </tr>
            );
          })}</tbody>
        </Table>
      )}
    </>
  );
}
