"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { ProgressBar } from "@/components/ui/progress";
import { FolderOpen, Plus } from "@/components/ui/icons";

// Ponte com o programa instalado (apps/desktop/preload.js). No navegador comum ela não existe.
export interface DetectResult {
  features: Array<{ geometry: { coordinates: [number, number][][] } }>;
  stats: { mapped_m2: number; spots: number; left_out: number; left_out_m2: number; resolution_m: number };
}
declare global {
  interface Window {
    aeromi?: {
      addPhotos: (projectId: string, projectName: string) => Promise<{ ok: boolean; count?: number; canceled?: boolean; error?: string }>;
      onImportProgress: (cb: (p: { projectId: string; done: number; total: number }) => void) => () => void;
      openFolder: (path: string) => Promise<{ ok: boolean; error?: string }>;
      detectSpots: (projectId: string, options: { boundary: [number, number][] | null; sensitivity: string; min_area_m2: number; margin_m: number }) => Promise<{ ok: boolean; error?: string; result?: DetectResult }>;
      onSpotProgress: (cb: (p: { projectId: string; percent: number }) => void) => () => void;
      exportSpray: (projectId: string) => Promise<{ ok: boolean; canceled?: boolean; error?: string; folder?: string; count?: number }>;
      exportFiles: (projectId: string, ids: string[]) => Promise<{ ok: boolean; canceled?: boolean; error?: string; folder?: string; count?: number }>;
      onExportProgress: (cb: (p: { projectId: string; percent: number; file: string }) => void) => () => void;
    };
  }
}

/** "Adicionar fotos", como no Agisoft: escolhe as fotos, o programa copia e o processamento começa sozinho. */
export function AddPhotos({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [state, setState] = useState<{ step: "idle" | "busy" | "done" | "error"; text?: string; percent?: number }>({ step: "idle" });
  useEffect(() => window.aeromi?.onImportProgress((p) => {
    if (p.projectId === projectId) setState({ step: "busy", percent: (100 * p.done) / Math.max(p.total, 1) });
  }), [projectId]);
  const add = async () => {
    if (!window.aeromi) return setState({ step: "error", text: "Abra este projeto pelo programa Aeromi para adicionar as fotos." });
    setState({ step: "busy", percent: 0 });
    const r = await window.aeromi.addPhotos(projectId, projectName);
    if (r.canceled) setState({ step: "idle" });
    else if (!r.ok) setState({ step: "error", text: r.error ?? "Não consegui importar as fotos." });
    else setState({ step: "done", text: `${r.count} fotos adicionadas. O processamento começa em instantes.` });
  };
  if (state.step === "done") return <Notice severity="info" title="Fotos adicionadas" className="mb-4">{state.text}</Notice>;
  return (
    <Notice severity={state.step === "error" ? "danger" : "info"} title={state.step === "busy" ? "Copiando as fotos" : "Faltam as fotos deste projeto"} className="mb-4"
      actions={state.step === "busy" ? undefined : <Button variant="primary" onClick={add}><Plus size={16} />Adicionar fotos</Button>}>
      {state.step === "busy"
        ? <><p className="mb-2">Não retire o cartão de memória.</p><ProgressBar percent={state.percent ?? 0} label="Cópia das fotos" /></>
        : state.text ?? "Escolha as fotos no cartão do drone ou numa pasta (Ctrl+A seleciona todas). Elas são copiadas para este computador."}
    </Notice>
  );
}

/** Abre no Explorador de Arquivos o local de um resultado. */
export function OpenFolder({ path, label = "Abrir pasta", variant = "ghost" }: { path: string; label?: string; variant?: "ghost" | "primary" | "secondary" }) {
  const [error, setError] = useState("");
  return (
    <span className="inline-flex items-center gap-2">
      <Button size="sm" variant={variant} onClick={async () => {
        const r = window.aeromi ? await window.aeromi.openFolder(path) : { ok: false, error: "Disponível no programa Aeromi." };
        setError(r.ok ? "" : r.error ?? "Não consegui abrir.");
      }}><FolderOpen size={16} />{label}</Button>
      {error && <span role="alert" className="text-xs text-danger">{error}</span>}
    </span>
  );
}
