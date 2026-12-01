"use client";
import { useState } from "react";
import { createDeliveryAction } from "@/app/actions";
import { ActionForm } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { Field, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Notice } from "@/components/ui/notice";
import { bytes } from "@/lib/format";

export interface DeliveryOutput { id: string; label: string; filename: string; size: number | null; onCloud: boolean }
export interface OpenAlert { id: string; title: string; message: string; severity: "info" | "warning" | "danger" }

/** W10 — Conferir e entregar: checklist (alertas resolvidos), arquivos, validade do link, permitir download e mensagem. */
export function DeliveryDialog({ projectId, projectName, openAlerts, outputs, defaultOpen = false, variant = "primary" }: { variant?: "primary" | "secondary"; projectId: string; projectName: string; openAlerts: OpenAlert[]; outputs: DeliveryOutput[]; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const blocked = openAlerts.length > 0;
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)}>Conferir e entregar</Button>
      <Modal open={open} onOpenChange={setOpen} size="form" title="Conferir e entregar" description={projectName}>
        <ActionForm action={createDeliveryAction} className="flex flex-col gap-5">
          <input type="hidden" name="project_id" value={projectId} />
          <section aria-label="Conferência">
            <h3 className="mb-2 text-md font-semibold">Conferência</h3>
            {blocked ? (
              <div className="flex flex-col gap-2">
                {openAlerts.map((a) => <Notice key={a.id} severity={a.severity} title={a.title}>{a.message}</Notice>)}
                <p className="text-xs text-text-muted">Marque cada alerta como conferido na aba Alertas para liberar a entrega.</p>
              </div>
            ) : <Notice severity="info" title="Todos os alertas foram conferidos" />}
          </section>
          <fieldset>
            <legend className="mb-2 text-md font-semibold">Arquivos a incluir</legend>
            {outputs.length === 0 ? <p className="text-sm text-text-secondary">Ainda não há arquivos para entregar.</p> : (
              <ul className="flex flex-col gap-1">
                {outputs.map((o) => (
                  <li key={o.id}>
                    <label className="flex min-h-9 cursor-pointer items-center gap-3 rounded-sm px-2 hover:bg-surface-sunken">
                      <input type="checkbox" name="output_ids" value={o.id} defaultChecked className="h-4 w-4 accent-brand" />
                      <span className="flex-1 text-sm">{o.label}<span className="ml-2 text-xs text-text-muted">{o.filename}</span></span>
                      <span className="num text-xs text-text-muted">{bytes(o.size)}</span>
                      <span className="w-28 text-right text-xs text-text-muted">{o.onCloud ? "já na nuvem" : "sobe ao entregar"}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Validade do link" htmlFor="dl-days">
              <Select id="dl-days" name="days" defaultValue="30"><option value="7">7 dias</option><option value="30">30 dias</option><option value="90">90 dias</option><option value="365">1 ano</option></Select>
            </Field>
            <label className="mt-6 flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" name="allow_download" defaultChecked className="h-4 w-4 accent-brand" />Permitir download dos arquivos</label>
          </div>
          <Field label="Mensagem ao cliente" htmlFor="dl-msg" help="Aparece no topo do portal do cliente."><Textarea id="dl-msg" name="message" placeholder="Olá! Segue o levantamento da sua área." /></Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Fechar</Button>
            <Button type="submit" variant="primary" disabled={blocked || outputs.length === 0}>Criar entrega</Button>
          </div>
        </ActionForm>
      </Modal>
    </>
  );
}
