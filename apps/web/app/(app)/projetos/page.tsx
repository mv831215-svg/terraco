import Link from "next/link";
import { archiveProjectAction, duplicateProjectAction } from "@/app/actions";
import { PageHeader } from "@/components/app-shell";
import { Live } from "@/components/live";
import { NewProjectButton } from "@/components/new-project";
import { Button, LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty";
import { Input, Select } from "@/components/ui/field";
import { StatusPill } from "@/components/ui/pill";
import { ProgressBar } from "@/components/ui/progress";
import { Table, Td, Th } from "@/components/ui/table";
import { requireSession } from "@/lib/server/auth";
import { read } from "@/lib/server/db";
import { newProjectData } from "@/lib/server/view";
import { ago, ha } from "@/lib/format";
import { PROJECT_STATUS, STAGE_LABEL } from "@/lib/stages";
import type { ProjectStatus } from "@/lib/types";

export const metadata = { title: "Projetos · Terraço" };
type SP = Promise<{ estado?: string; cliente?: string; maquina?: string; periodo?: string; q?: string }>;

export default async function ProjectsPage({ searchParams }: { searchParams: SP }) {
  const s = await requireSession();
  const f = await searchParams;
  const data = read((db) => {
    const days = f.periodo ? Number(f.periodo) : 0;
    const q = (f.q ?? "").toLowerCase();
    const rows = db.projects
      .filter((p) => p.org_id === s.org.id && !p.archived_at)
      .filter((p) => !f.estado || p.status === f.estado)
      .filter((p) => !f.cliente || p.client_id === f.cliente)
      .filter((p) => !f.maquina || p.machine_id === f.maquina)
      .filter((p) => !days || Date.now() - new Date(p.updated_at).getTime() < days * 864e5)
      .filter((p) => !q || p.name.toLowerCase().includes(q))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    return {
      rows: rows.map((p) => ({ p, client: db.clients.find((c) => c.id === p.client_id)?.name ?? "—", machine: db.machines.find((m) => m.id === p.machine_id)?.name ?? "—", job: db.jobs.filter((j) => j.project_id === p.id && j.status === "running")[0] })),
      total: db.projects.filter((p) => p.org_id === s.org.id && !p.archived_at).length,
      machines: db.machines.filter((m) => m.org_id === s.org.id && !m.revoked_at),
    };
  });
  const np = newProjectData(s.org.id);
  const filtered = Boolean(f.estado || f.cliente || f.maquina || f.periodo || f.q);
  return (
    <>
      <Live active={data.rows.some((r) => r.p.status === "running")} />
      <PageHeader title="Projetos" subtitle={`${data.total} projeto(s) na empresa.`} actions={<NewProjectButton {...np} />} />
      <form method="get" className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-6" role="search" aria-label="Filtrar projetos">
        <Input name="q" defaultValue={f.q} placeholder="Buscar por nome" aria-label="Buscar por nome" className="lg:col-span-2" />
        <Select name="estado" defaultValue={f.estado ?? ""} aria-label="Estado"><option value="">Todos os estados</option>{(Object.keys(PROJECT_STATUS) as ProjectStatus[]).map((k) => <option key={k} value={k}>{PROJECT_STATUS[k].label}</option>)}</Select>
        <Select name="cliente" defaultValue={f.cliente ?? ""} aria-label="Cliente"><option value="">Todos os clientes</option>{np.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        <Select name="maquina" defaultValue={f.maquina ?? ""} aria-label="Máquina"><option value="">Todas as máquinas</option>{data.machines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>
        <div className="flex gap-2">
          <Select name="periodo" defaultValue={f.periodo ?? ""} aria-label="Período"><option value="">Qualquer data</option><option value="7">Últimos 7 dias</option><option value="30">Últimos 30 dias</option></Select>
          <Button type="submit" variant="secondary">Filtrar</Button>
        </div>
      </form>
      {data.rows.length === 0 ? (
        filtered ? <EmptyState title="Nenhum projeto com estes filtros" actions={<LinkButton href="/projetos" variant="secondary">Limpar filtros</LinkButton>}>Tente outro estado, cliente ou período.</EmptyState>
          : <EmptyState title="Crie seu primeiro projeto" actions={<LinkButton href="/maquinas" variant="secondary">Conectar uma máquina</LinkButton>}>Conecte uma máquina e crie um projeto para ver o processamento aqui.</EmptyState>
      ) : (
        <Table>
          <thead><tr><Th>Nome</Th><Th>Cliente</Th><Th>Etapa atual</Th><Th className="min-w-40">Progresso</Th><Th>Máquina</Th><Th align="right">Área (ha)</Th><Th>Atualizado</Th><Th>Ações</Th></tr></thead>
          <tbody>
            {data.rows.map(({ p, client, machine, job }) => (
              <tr key={p.id}>
                <Td><Link href={`/projetos/${p.id}`} className="font-medium text-text no-underline hover:underline">{p.name}</Link></Td>
                <Td>{client}</Td>
                <Td><div className="flex flex-col gap-1"><StatusPill meta={PROJECT_STATUS[p.status]} />{p.current_stage && <span className="text-xs text-text-muted">{STAGE_LABEL[p.current_stage]}</span>}</div></Td>
                <Td>{job ? <ProgressBar percent={job.progress} etaSeconds={job.eta_seconds} label={`Progresso de ${p.name}`} /> : <span className="text-text-muted">—</span>}</Td>
                <Td>{machine}</Td>
                <Td align="right" mono>{ha(p.area_ha).replace(" ha", "")}</Td>
                <Td className="whitespace-nowrap text-text-secondary">{ago(p.updated_at)}</Td>
                <Td>
                  <div className="flex gap-1">
                    <LinkButton href={`/projetos/${p.id}`} size="sm" variant="ghost">Abrir</LinkButton>
                    <form action={duplicateProjectAction.bind(null, p.id)}><Button size="sm" variant="ghost" type="submit">Duplicar configuração</Button></form>
                    <form action={archiveProjectAction.bind(null, p.id)}><Button size="sm" variant="ghost" type="submit">Arquivar</Button></form>
                  </div>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}
