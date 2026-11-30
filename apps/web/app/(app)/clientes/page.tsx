import Link from "next/link";
import { createClientAction } from "@/app/actions";
import { PageHeader } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { Field, Input, Textarea } from "@/components/ui/field";
import { StatusPill } from "@/components/ui/pill";
import { Table, Td, Th } from "@/components/ui/table";
import { requireSession } from "@/lib/server/auth";
import { read } from "@/lib/server/db";
import { dateOnly } from "@/lib/format";
import { PROJECT_STATUS } from "@/lib/stages";

export const metadata = { title: "Clientes · Terraço" };

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const s = await requireSession();
  const { id } = await searchParams;
  const d = read((db) => {
    const clients = db.clients.filter((c) => c.org_id === s.org.id).sort((a, b) => a.name.localeCompare(b.name));
    return {
      rows: clients.map((c) => {
        const projects = db.projects.filter((p) => p.client_id === c.id && !p.archived_at);
        const deliveries = db.deliveries.filter((x) => projects.some((p) => p.id === x.project_id));
        return { c, projects, deliveries, last: deliveries.map((x) => x.created_at).sort().at(-1) };
      }),
    };
  });
  const sel = d.rows.find((r) => r.c.id === id);
  return (
    <>
      <PageHeader title="Clientes" subtitle="Quem recebe os seus mapas." />
      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="flex flex-col gap-4">
          {d.rows.length === 0 ? <EmptyState title="Nenhum cliente ainda">Cadastre o primeiro cliente ao lado, ou crie um direto no novo projeto.</EmptyState> : (
            <Table>
              <thead><tr><Th>Nome</Th><Th>Documento</Th><Th>Contato</Th><Th align="right">Projetos</Th><Th>Última entrega</Th></tr></thead>
              <tbody>{d.rows.map(({ c, projects, last }) => (
                <tr key={c.id}><Td><Link href={`/clientes?id=${c.id}`} className="font-medium text-text no-underline hover:underline">{c.name}</Link></Td><Td mono>{c.document ?? "—"}</Td><Td>{c.email ?? c.phone ?? "—"}</Td><Td align="right" mono>{projects.length}</Td><Td>{dateOnly(last)}</Td></tr>
              ))}</tbody>
            </Table>
          )}
          {sel && (
            <Card>
              <CardTitle>{sel.c.name}</CardTitle>
              <h4 className="mb-2 text-sm font-semibold">Projetos</h4>
              {sel.projects.length === 0 ? <p className="text-sm text-text-secondary">Nenhum projeto.</p> : <ul className="mb-3 flex flex-col gap-2">{sel.projects.map((p) => <li key={p.id} className="flex items-center justify-between gap-2 text-sm"><Link href={`/projetos/${p.id}`}>{p.name}</Link><StatusPill meta={PROJECT_STATUS[p.status]} /></li>)}</ul>}
              <h4 className="mb-2 text-sm font-semibold">Entregas</h4>
              {sel.deliveries.length === 0 ? <p className="text-sm text-text-secondary">Nenhuma entrega.</p> : <ul className="text-sm">{sel.deliveries.map((x) => <li key={x.id}>{dateOnly(x.created_at)} · {x.views} visualização(ões)</li>)}</ul>}
            </Card>
          )}
        </div>
        <Card className="self-start">
          <CardTitle>Novo cliente</CardTitle>
          <ActionForm action={createClientAction} className="flex flex-col gap-3">
            <Field label="Nome" htmlFor="c-name"><Input id="c-name" name="name" required /></Field>
            <Field label="CPF/CNPJ" htmlFor="c-doc"><Input id="c-doc" name="document" className="num" /></Field>
            <Field label="E-mail" htmlFor="c-mail"><Input id="c-mail" name="email" type="email" /></Field>
            <Field label="Telefone" htmlFor="c-tel"><Input id="c-tel" name="phone" /></Field>
            <Field label="Observações" htmlFor="c-notes"><Textarea id="c-notes" name="notes" /></Field>
            <Button type="submit" variant="primary">Salvar cliente</Button>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
