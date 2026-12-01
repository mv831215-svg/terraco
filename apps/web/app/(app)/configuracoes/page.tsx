import Link from "next/link";
import { inviteAction, saveBrandAction, setPlanAction, updateOrgAction } from "@/app/actions";
import { PageHeader } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { BrandPreview } from "@/components/brand-preview";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Table, Td, Th } from "@/components/ui/table";
import { requireSession } from "@/lib/server/auth";
import { read } from "@/lib/server/db";
import { listMembers } from "@/lib/server/store";
import { demoEnabled } from "@/lib/server/demo";
import { dateOnly } from "@/lib/format";
import { cn } from "@/lib/cn";

export const metadata = { title: "Configurações · Aeromi" };
const TABS = [["empresa", "Empresa"], ["marca", "Marca"], ["equipe", "Equipe"], ["entrega", "Padrão de entrega"], ["plano", "Plano e cobrança"]] as const;
const ROLE = { owner: "Dono", admin: "Administrador", operator: "Operador", viewer: "Leitor" } as const;
const PLAN = { basico: "Básico", profissional: "Profissional", empresa: "Empresa", revenda: "Revenda" } as const;

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ aba?: string }> }) {
  const s = await requireSession();
  const { aba = "empresa" } = await searchParams;
  const admin = s.role === "owner" || s.role === "admin";
  const members = listMembers(s.org.id);
  const sub = read((db) => ({ sub: db.subscriptions.find((x) => x.org_id === s.org.id), machines: db.machines.filter((m) => m.org_id === s.org.id && !m.revoked_at).length }));
  return (
    <>
      <PageHeader title="Configurações" />
      {!admin && <Notice severity="info" title="Só donos e administradores alteram as configurações" className="mb-4" />}
      <nav aria-label="Abas" className="mb-4 flex gap-2 overflow-x-auto pb-1">
        {TABS.map(([k, label]) => <Link key={k} href={`/configuracoes?aba=${k}`} aria-current={aba === k ? "page" : undefined} className={cn("flex h-control items-center whitespace-nowrap rounded-sm border px-4 text-sm font-semibold no-underline", aba === k ? "border-brand bg-brand-subtle text-brand-subtle-fg" : "border-border bg-surface text-text-secondary hover:bg-surface-sunken")}>{label}</Link>)}
      </nav>
      {aba === "empresa" && (
        <Card className="max-w-xl"><CardTitle>Dados da empresa</CardTitle>
          <ActionForm action={updateOrgAction} className="flex flex-col gap-3">
            <Field label="Nome da empresa" htmlFor="o-name"><Input id="o-name" name="name" defaultValue={s.org.name} disabled={!admin} required /></Field>
            {admin && <Button type="submit" variant="primary" className="self-start">Salvar</Button>}
          </ActionForm>
        </Card>
      )}
      {aba === "marca" && (
        <Card className="max-w-xl"><CardTitle>Marca própria</CardTitle>
          <ActionForm action={saveBrandAction} className="flex flex-col gap-4">
            <BrandPreview initialColor={s.org.brand_color ?? ""} initialName={s.org.brand_name ?? ""} orgName={s.org.name} />
            <Field label="Logotipo" htmlFor="b-logo" help="PNG, JPG, SVG ou WebP, até 200 KB. Aparece no menu, no portal, no relatório e no agente."><input id="b-logo" name="logo" type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" disabled={!admin} className="text-sm" /></Field>
            {admin && <Button type="submit" variant="primary" className="self-start">Salvar marca</Button>}
          </ActionForm>
          <p className="mt-3 text-xs text-text-muted">Domínio próprio (ex.: mapas.suaempresa.com.br) entra na fase 3.</p>
        </Card>
      )}
      {aba === "equipe" && (
        <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
          <Table><thead><tr><Th>Pessoa</Th><Th>E-mail</Th><Th>Papel</Th></tr></thead><tbody>
            {members.map((m) => <tr key={m.user_id}><Td>{m.user?.full_name ?? "Convidado"}</Td><Td>{m.user?.email ?? m.invited_email}</Td><Td>{ROLE[m.role]}{m.invited_email ? " · convite pendente" : ""}</Td></tr>)}
          </tbody></Table>
          {admin && <Card className="self-start"><CardTitle>Convidar</CardTitle>
            <ActionForm action={inviteAction} className="flex flex-col gap-3">
              <Field label="E-mail" htmlFor="i-mail"><Input id="i-mail" name="email" type="email" required /></Field>
              <Field label="Papel" htmlFor="i-role" help="Operador cria e processa projetos; leitor só consulta."><Select id="i-role" name="role" defaultValue="operator"><option value="admin">Administrador</option><option value="operator">Operador</option><option value="viewer">Leitor</option></Select></Field>
              <Button type="submit" variant="primary">Convidar</Button>
            </ActionForm></Card>}
        </div>
      )}
      {aba === "entrega" && (
        <Card className="max-w-2xl"><CardTitle>Padrão de entrega</CardTitle>
          <p className="mb-3 text-sm text-text-secondary">Todo operador entrega do mesmo jeito: nomes de arquivo, formatos e relatório definidos pela empresa.</p>
          <dl className="grid grid-cols-[200px_1fr] gap-y-2 text-sm">
            <dt className="text-text-muted">Nome dos arquivos</dt><dd className="num">&lt;PROJETO&gt;_&lt;produto&gt;.&lt;ext&gt;</dd>
            <dt className="text-text-muted">Ortomosaico</dt><dd className="num">_ortomosaico.tif (GeoTIFF LZW, em blocos, com pirâmides e canal alfa)</dd>
            <dt className="text-text-muted">Modelos de elevação</dt><dd className="num">_MDT.tif · _MDS.tif (sem dado: −32767)</dd>
            <dt className="text-text-muted">Índice de vegetação</dt><dd className="num">_VARI_cores.tif · _VARI_valores.tif</dd>
            <dt className="text-text-muted">Curvas de nível</dt><dd className="num">_curvas.shp · .dxf · .geojson · _curvas_comparacao.png</dd>
            <dt className="text-text-muted">Relatório e prévia</dt><dd className="num">_relatorio.pdf (fase 3) · _previa.webp</dd>
          </dl>
          <p className="mt-3 text-xs text-text-muted">Edição do padrão por empresa: próxima versão. Hoje vale o padrão do sistema.</p>
        </Card>
      )}
      {aba === "plano" && (
        <Card className="max-w-xl"><CardTitle>Plano e cobrança</CardTitle>
          <dl className="grid grid-cols-[200px_1fr] gap-y-2 text-sm">
            <dt className="text-text-muted">Plano</dt><dd className="font-medium">{PLAN[s.org.plan]}</dd>
            <dt className="text-text-muted">Máquinas</dt><dd className="num">{sub.machines} de {sub.sub?.machines_limit ?? "—"}</dd>
            <dt className="text-text-muted">Situação</dt><dd>{sub.sub?.status === "trialing" ? "Em teste" : sub.sub?.status === "active" ? "Ativa" : sub.sub?.status}</dd>
            <dt className="text-text-muted">Renova em</dt><dd>{dateOnly(sub.sub?.current_period_end)}</dd>
          </dl>
          <Notice severity="info" title="Cobrança ainda não conectada" className="mt-4">A integração de pagamento (Stripe, Asaas ou Mercado Pago) entra na fase 3.</Notice>
          {admin && demoEnabled() && (
            <ActionForm action={setPlanAction} className="mt-4 flex items-end gap-2 border-t border-border pt-4">
              <Field label="Trocar de plano (só na demonstração)" htmlFor="pl"><Select id="pl" name="plan" defaultValue={s.org.plan}>{Object.entries(PLAN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
              <Button type="submit" variant="secondary">Aplicar</Button>
            </ActionForm>
          )}
        </Card>
      )}
    </>
  );
}
