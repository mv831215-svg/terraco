"use client";
import { useState } from "react";
import { createProjectAction } from "@/app/actions";
import { ActionForm } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Pill } from "@/components/ui/pill";
import { Plus } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { LICENSE } from "@/lib/stages";
import { cn } from "@/lib/cn";

export interface NPProfile { id: string; name: string; terrain: string; delivers: string; system: boolean }
export interface NPMachine { id: string; name: string; status: "online" | "busy" | "offline"; license: string; gpu: string | null }

/** W4 — Novo projeto (modal de 720 px, 3 passos): Dados · Processamento · Fotos. */
export function NewProjectButton({ clients, profiles, machines, variant = "primary", local = false }: { clients: { id: string; name: string }[]; profiles: NPProfile[]; machines: NPMachine[]; variant?: "primary" | "secondary"; local?: boolean }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(1);
  const [name, setName] = useState("");
  const [profile, setProfile] = useState(profiles.find((p) => p.name.includes("terreno plano"))?.id ?? profiles[0]?.id ?? "");
  const ordered = [...machines].sort((a, b) => Number(b.status !== "offline") - Number(a.status !== "offline") || Number(!!b.gpu) - Number(!!a.gpu));
  const usable = (m: NPMachine) => m.license === "active" || m.license === "trial";
  const [machine, setMachine] = useState(ordered.find((m) => m.status !== "offline" && usable(m))?.id ?? "");
  const chosen = machines.find((m) => m.id === machine);

  return (
    <>
      <Button variant={variant} onClick={() => { setOpen(true); setStep(1); }}><Plus size={16} />Novo projeto</Button>
      <Modal open={open} onOpenChange={setOpen} size="form" title="Novo projeto" description={`Passo ${step} de 3 — ${["Dados", "Processamento", "Fotos"][step - 1]}`}>
        <ActionForm action={createProjectAction} className="flex flex-col gap-4">
          <div className={step === 1 ? "flex flex-col gap-4" : "hidden"}>
            <Field label="Nome do projeto" htmlFor="np-name"><Input id="np-name" name="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Levantamento Fazenda Boa Vista" required /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Cliente" htmlFor="np-client" help="Escolha um cliente ou cadastre um novo abaixo.">
                <Select id="np-client" name="client_id" defaultValue=""><option value="">Sem cliente</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
              </Field>
              <Field label="Novo cliente" htmlFor="np-newclient"><Input id="np-newclient" name="new_client_name" placeholder="Nome do cliente" /></Field>
            </div>
            <Field label="Local" htmlFor="np-loc"><Input id="np-loc" name="location_name" placeholder="Cidade/UF ou nome da área" /></Field>
          </div>

          <div className={step === 2 ? "flex flex-col gap-5" : "hidden"}>
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Perfil de processamento</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {profiles.map((p) => (
                  <label key={p.id} className={cn("flex cursor-pointer flex-col gap-1 rounded-md border p-3", profile === p.id ? "border-brand bg-brand-subtle" : "border-border bg-surface hover:bg-surface-sunken")}>
                    <span className="flex items-center gap-2">
                      <input type="radio" name="profile_id" value={p.id} checked={profile === p.id} onChange={() => setProfile(p.id)} className="accent-brand" />
                      <span className="text-sm font-semibold">{p.name}</span>
                    </span>
                    <span className="text-xs text-text-secondary">{p.terrain}</span>
                    <span className="text-xs text-text-muted">Entrega: {p.delivers}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Máquina</legend>
              {machines.length === 0 ? (
                <Notice severity="warning" title="Nenhuma máquina conectada">Conecte uma máquina em Máquinas antes de criar o projeto.</Notice>
              ) : (
                <div className="flex flex-col gap-2">
                  {ordered.map((m) => (
                    <label key={m.id} className={cn("flex items-center justify-between gap-3 rounded-md border p-3", usable(m) ? "cursor-pointer" : "cursor-not-allowed opacity-70", machine === m.id ? "border-brand bg-brand-subtle" : "border-border bg-surface")}>
                      <span className="flex items-center gap-2">
                        <input type="radio" name="machine_id" value={m.id} disabled={!usable(m)} checked={machine === m.id} onChange={() => setMachine(m.id)} className="accent-brand" />
                        <span className="text-sm font-medium">{m.name}</span>
                        <span className="text-xs text-text-muted">{m.status === "offline" ? "offline" : m.status === "busy" ? "processando" : "online"}{m.gpu ? ` · ${m.gpu}` : " · sem GPU"}</span>
                      </span>
                      <Pill tone={LICENSE[m.license].tone} icon={LICENSE[m.license].icon}>{LICENSE[m.license].label}</Pill>
                    </label>
                  ))}
                </div>
              )}
              {chosen && (chosen.license === "demo" || chosen.license === "missing") && (
                <Notice severity="danger" title="Licença do Agisoft ausente ou em demonstração" className="mt-2">A exportação fica bloqueada. Ative a licença na máquina antes de criar o projeto.</Notice>
              )}
            </fieldset>
          </div>

          <div className={step === 3 ? "flex flex-col gap-3" : "hidden"}>
            {local ? (
              <Notice severity="info" title="As fotos vêm no próximo passo">
                Depois de criar o projeto, clique em <strong>Adicionar fotos</strong>. Tudo fica neste computador.
              </Notice>
            ) : (
              <Notice severity="info" title="A pasta das fotos fica no computador do operador">
                {chosen ? <>A máquina <strong>{chosen.name}</strong> vai pedir a pasta das fotos.</> : "Escolha uma máquina no passo anterior."} As fotos nunca sobem para a nuvem: só status, alertas e prévias.
              </Notice>
            )}
            <dl className="grid grid-cols-[120px_1fr] gap-y-1 text-sm">
              <dt className="text-text-muted">Projeto</dt><dd>{name || "—"}</dd>
              <dt className="text-text-muted">Perfil</dt><dd>{profiles.find((p) => p.id === profile)?.name ?? "—"}</dd>
              <dt className="text-text-muted">Máquina</dt><dd>{chosen?.name ?? "—"}</dd>
            </dl>
          </div>

          {/* Cada botão tem key própria: sem isso o React reaproveita o mesmo <button> e troca type="button" por "submit"
              durante o próprio clique em "Continuar", e o formulário seria enviado antes do passo 3. */}
          <div className="mt-2 flex items-center justify-between gap-2">
            <Button type="button" variant="ghost" onClick={() => (step === 1 ? setOpen(false) : setStep(step - 1))}>{step === 1 ? "Cancelar" : "Voltar"}</Button>
            {step < 3 ? (
              <Button key="next" type="button" variant="secondary" onClick={() => setStep(step + 1)} disabled={step === 1 && !name.trim()}>Continuar</Button>
            ) : (
              <Button key="submit" type="submit" variant="primary" disabled={!chosen || !usable(chosen)}>Criar projeto</Button>
            )}
          </div>
        </ActionForm>
      </Modal>
    </>
  );
}
