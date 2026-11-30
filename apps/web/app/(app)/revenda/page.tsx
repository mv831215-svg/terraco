import { notFound } from "next/navigation";
import { createChildOrgAction, supportAccessAction } from "@/app/actions";
import { PageHeader } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty";
import { Field, Input } from "@/components/ui/field";
import { Pill } from "@/components/ui/pill";
import { Table, Td, Th } from "@/components/ui/table";
import { requireSession } from "@/lib/server/auth";
import { resellerChildren } from "@/lib/server/store";

export const metadata = { title: "Revenda · Terraço" };

export default async function ResellerPage() {
  const s = await requireSession();
  if (s.org.plan !== "revenda") notFound();
  const kids = resellerChildren(s.org.id);
  return (
    <>
      <PageHeader title="Revenda" subtitle="Organizações-cliente, licenças e cobrança por máquina ativa." />
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        {kids.length === 0 ? <EmptyState title="Nenhuma organização-cliente">Crie a primeira ao lado: ela recebe a sua marca e vira uma conta separada.</EmptyState> : (
          <Table>
            <thead><tr><Th>Organização</Th><Th>Plano</Th><Th align="right">Máquinas ativas/limite</Th><Th>Pagamento</Th><Th>Suporte</Th></tr></thead>
            <tbody>{kids.map(({ org, sub, machinesActive }) => (
              <tr key={org.id}>
                <Td className="font-medium">{org.name}</Td><Td>{org.plan}</Td><Td align="right" mono>{machinesActive}/{sub?.machines_limit ?? 0}</Td>
                <Td>{sub?.status === "active" ? <Pill tone="success" icon="circle-check">Em dia</Pill> : <Pill tone="info" icon="clock">Em teste</Pill>}</Td>
                <Td>
                  <form action={supportAccessAction.bind(null, org.id)} className="flex items-center gap-1">
                    <Input name="reason" placeholder="Motivo do acesso" aria-label={`Motivo do acesso de suporte a ${org.name}`} required className="h-control-sm min-w-40" />
                    <Button type="submit" size="sm" variant="secondary">Entrar como suporte</Button>
                  </form>
                </Td>
              </tr>
            ))}</tbody>
          </Table>
        )}
        <Card className="self-start"><CardTitle>Criar organização</CardTitle>
          <ActionForm action={createChildOrgAction} className="flex flex-col gap-3">
            <Field label="Nome" htmlFor="r-name"><Input id="r-name" name="name" required /></Field>
            <Field label="Limite de máquinas" htmlFor="r-limit"><Input id="r-limit" name="limit" type="number" min={0} defaultValue={1} className="num" /></Field>
            <Button type="submit" variant="primary">Criar organização</Button>
          </ActionForm>
          <p className="mt-3 text-xs text-text-muted">Entrar como suporte fica registrado no histórico das duas organizações.</p>
        </Card>
      </div>
    </>
  );
}
