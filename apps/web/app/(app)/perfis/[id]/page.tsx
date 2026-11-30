import { notFound } from "next/navigation";
import { duplicateProfileAction, saveProfileAction } from "@/app/actions";
import { PageHeader } from "@/components/app-shell";
import { ActionForm } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Pill } from "@/components/ui/pill";
import { PARAMS, SECTIONS, outOfRange } from "@/lib/profile-meta";
import { requireSession } from "@/lib/server/auth";
import { read } from "@/lib/server/db";
import { num } from "@/lib/format";

export const metadata = { title: "Perfil · Terraço" };

const show = (v: unknown) => (Array.isArray(v) ? v.join(", ") : typeof v === "number" ? num(v, Number.isInteger(v) ? 0 : 3).replace(/,?0+$/, "") : String(v));

export default async function ProfileEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireSession();
  const { id } = await params;
  const { p, base, versions } = read((db) => {
    const p = db.processing_profiles.find((x) => x.id === id && (x.org_id === null || x.org_id === s.org.id));
    return { p, base: db.processing_profiles.find((x) => x.org_id === null && x.slug === "topografia_plana"), versions: p?.org_id ? db.processing_profiles.filter((x) => x.org_id === p.org_id && x.name === p.name).sort((a, b) => b.version - a.version) : [] };
  });
  if (!p) notFound();
  const system = p.org_id === null;
  const admin = s.role === "owner" || s.role === "admin";
  const editable = !system && admin;
  const latest = versions[0];
  return (
    <>
      <PageHeader title={p.name} subtitle={<span className="flex items-center gap-2">{p.terrain_type}{system ? <Pill tone="neutral" icon="info">Perfil do sistema (somente leitura)</Pill> : <Pill tone="info" icon="file">Versão {p.version}</Pill>}</span>}
        actions={system && admin ? <form action={duplicateProfileAction.bind(null, p.id)}><Button type="submit" variant="primary">Duplicar para editar</Button></form> : undefined} />
      {system && <Notice severity="info" title="Perfis do sistema não são editáveis" className="mb-4">Duplique para criar uma cópia da empresa e ajustar os parâmetros. Salvar cria uma nova versão; o histórico fica.</Notice>}
      {!system && latest && latest.id !== p.id && <Notice severity="warning" title={`Esta é a versão ${p.version}; a mais recente é a ${latest.version}`} className="mb-4" />}
      <div className="grid gap-6 lg:grid-cols-[200px_1fr]">
        <nav aria-label="Seções do perfil" className="flex flex-row flex-wrap gap-1 lg:sticky lg:top-4 lg:flex-col lg:self-start">
          {SECTIONS.map((sec) => <a key={sec.id} href={`#${sec.id}`} className="flex h-control items-center rounded-sm px-3 text-md font-medium text-text-secondary no-underline hover:bg-surface-sunken">{sec.label}</a>)}
        </nav>
        <ActionForm action={saveProfileAction.bind(null, p.id)} className="flex flex-col gap-6">
          {SECTIONS.map((sec) => {
            const stages = sec.stages.filter((st) => p.params[st]);
            if (stages.length === 0) return null;
            return (
              <Card key={sec.id} className="scroll-mt-4">
                <h2 id={sec.id} className="mb-1 text-xl font-semibold">{sec.label}</h2>
                {sec.stages.some((st) => p.skip_stages.includes(st)) && <p className="mb-2 text-xs text-text-muted">Este perfil pula: {sec.stages.filter((st) => p.skip_stages.includes(st)).join(", ")}.</p>}
                <div className="divide-y divide-border">
                  {stages.flatMap((st) => Object.entries(p.params[st]).map(([key, value]) => {
                    const meta = PARAMS[st]?.[key];
                    const rec = base?.params[st]?.[key];
                    const scalar = !Array.isArray(value);
                    const bad = outOfRange(meta, value);
                    const name = `p:${st}:${key}`;
                    return (
                      <div key={name} className="grid gap-2 py-3 md:grid-cols-[1fr_220px]">
                        <div>
                          <div className="flex flex-wrap items-center gap-2"><label htmlFor={name} className="text-md font-medium">{meta?.label ?? key}</label><span className="num text-xs text-text-muted">{key}</span></div>
                          <p className="text-sm text-text-secondary">{meta?.help ?? "—"}</p>
                          <p className="text-xs text-text-muted">Recomendado: <span className="num">{rec === undefined ? "—" : show(rec)}{meta?.unit ? ` ${meta.unit}` : ""}</span>{meta?.min !== undefined ? <> · faixa segura <span className="num">{num(meta.min, 2).replace(/,?0+$/, "")}–{num(meta.max ?? 0, 2).replace(/,?0+$/, "")}</span></> : null}</p>
                        </div>
                        <div className="flex flex-col gap-1">
                          {typeof value === "boolean" ? (
                            <Select id={name} name={name} defaultValue={String(value)} disabled={!editable}><option value="true">Sim</option><option value="false">Não</option></Select>
                          ) : meta?.options && scalar ? (
                            <Select id={name} name={name} defaultValue={String(value)} disabled={!editable}>{meta.options.map((o) => <option key={o} value={o}>{o}</option>)}</Select>
                          ) : (
                            <div className="flex items-center gap-2"><Input id={name} name={scalar ? name : undefined} defaultValue={show(value)} disabled={!editable || !scalar} className="num" inputMode={typeof value === "number" ? "decimal" : undefined} />{meta?.unit && <span className="w-12 text-sm text-text-secondary">{meta.unit}</span>}</div>
                          )}
                          {bad && <Pill tone="warning" icon="triangle-alert">Fora da faixa segura</Pill>}
                        </div>
                      </div>
                    );
                  }))}
                </div>
              </Card>
            );
          })}
          {editable && <div className="flex justify-end"><Button type="submit" variant="primary">Salvar nova versão</Button></div>}
        </ActionForm>
      </div>
    </>
  );
}
