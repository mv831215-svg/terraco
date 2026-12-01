"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Notice } from "@/components/ui/notice";
import { ProgressBar } from "@/components/ui/progress";
import { Download } from "@/components/ui/icons";
import { bytes, num } from "@/lib/format";

export interface ExportItem { id: string; label: string; filename: string; size: number | null; checked: boolean }

/** Programa instalado: copia os resultados escolhidos para uma pasta, pendrive ou HD externo. */
export function ExportData({ projectId, items, variant }: { projectId: string; items: ExportItem[]; variant: "primary" | "secondary" }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [state, setState] = useState<{ step: "idle" | "busy" | "done" | "error"; text?: string; percent?: number; file?: string }>({ step: "idle" });
  useEffect(() => window.aeromi?.onExportProgress?.((p) => {
    if (p.projectId === projectId) setState((s) => (s.step === "busy" ? { step: "busy", percent: p.percent, file: p.file } : s));
  }), [projectId]);
  const isOn = (i: ExportItem) => picked[i.id] ?? i.checked;
  const chosen = items.filter(isOn);
  const total = chosen.reduce((s, i) => s + (i.size ?? 0), 0);
  const run = async () => {
    if (!window.aeromi) return setState({ step: "error", text: "Abra este projeto pelo programa Aeromi para copiar os arquivos." });
    setState({ step: "busy", percent: 0 });
    const r = await window.aeromi.exportFiles(projectId, chosen.map((i) => i.id));
    if (r.canceled) setState({ step: "idle" });
    else if (!r.ok) setState({ step: "error", text: r.error ?? "Não consegui copiar os arquivos." });
    else setState({ step: "done", text: `${r.count} arquivos copiados para ${r.folder}.` });
  };
  const busy = state.step === "busy";
  return (
    <>
      <Button size="sm" variant={variant} onClick={() => { if (!busy) setState({ step: "idle" }); setOpen(true); }}><Download size={16} aria-hidden />Exportar dados</Button>
      <Modal open={open} onOpenChange={setOpen} title="Exportar dados do projeto" description="Os arquivos são copiados para uma pasta nova, no pendrive, HD externo ou pasta que você escolher.">
        <ul className="flex flex-col">
          {items.map((i) => (
            <li key={i.id} className="border-b border-border">
              <label className="grid cursor-pointer grid-cols-[24px_1fr_auto] items-start gap-2 py-2">
                <input type="checkbox" className="mt-1 h-4 w-4 accent-brand" checked={isOn(i)} disabled={busy} onChange={(e) => setPicked((p) => ({ ...p, [i.id]: e.target.checked }))} />
                <span className="text-sm">{i.label}<span className="num block break-all text-xs text-text-muted">{i.filename}</span></span>
                <span className="num text-xs text-text-muted">{bytes(i.size)}</span>
              </label>
            </li>
          ))}
        </ul>
        {busy && <div className="mt-3"><p className="mb-1 text-sm">Copiando {state.file ?? ""}. Não retire o pendrive.</p><ProgressBar percent={state.percent ?? 0} label="Cópia dos arquivos" /></div>}
        {state.step === "done" && <Notice severity="info" title="Dados exportados" className="mt-3">{state.text}</Notice>}
        {state.step === "error" && <Notice severity="danger" title="A cópia não terminou" className="mt-3">{state.text}</Notice>}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <span className="num text-xs text-text-muted">{num(chosen.length)} {chosen.length === 1 ? "arquivo" : "arquivos"} · {bytes(total)}</span>
          <span className="flex gap-2">
            <Button onClick={() => setOpen(false)}>{state.step === "done" ? "Fechar" : "Cancelar"}</Button>
            <Button variant="primary" onClick={run} disabled={busy || !chosen.length}><Download size={16} aria-hidden />Escolher pasta e copiar</Button>
          </span>
        </div>
      </Modal>
    </>
  );
}
