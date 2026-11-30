"use client";
import { useState } from "react";
import { Field, Input } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { deriveBrand, DEFAULT_BRAND } from "@/lib/brand";

/** Aba Marca (W11): cor com prévia e aviso de contraste (mínimo 4,5:1 contra branco). */
export function BrandPreview({ initialColor, initialName, orgName }: { initialColor: string; initialName: string; orgName: string }) {
  const [color, setColor] = useState(initialColor);
  const [name, setName] = useState(initialName);
  const b = deriveBrand(color);
  const vars = (b.ok ? b.vars : {}) as React.CSSProperties;
  return (
    <div className="flex flex-col gap-4">
      <Field label="Nome na marca" htmlFor="b-name" help="Aparece no menu, no portal, no relatório e no agente."><Input id="b-name" name="brand_name" value={name} onChange={(e) => setName(e.target.value)} placeholder={orgName} /></Field>
      <Field label="Cor da marca" htmlFor="b-color" help="Formato #RRGGBB. Sobrescreve a cor do botão principal, do item ativo e dos links.">
        <div className="flex items-center gap-2">
          <input type="color" aria-label="Escolher cor" value={/^#[0-9a-f]{6}$/i.test(color) ? color : DEFAULT_BRAND} onChange={(e) => setColor(e.target.value.toUpperCase())} className="h-control w-12 cursor-pointer rounded-sm border border-border bg-surface p-1" />
          <Input id="b-color" name="brand_color" value={color} onChange={(e) => setColor(e.target.value)} placeholder="#0E7C66" className="num max-w-40" />
        </div>
      </Field>
      {color && !b.ok && b.reason && <Notice severity="warning" title="Cor sem contraste suficiente">{b.reason}</Notice>}
      {b.ok && <Notice severity="info" title={`Contraste ${b.ratio?.toFixed(1).replace(".", ",")}:1 contra branco`}>Atende ao mínimo de 4,5:1.</Notice>}
      <div style={vars} className="rounded-md border border-border bg-surface p-4">
        <p className="mb-3 text-xs text-text-muted">Prévia</p>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-lg font-semibold">{name || orgName}</span>
          <span className="inline-flex h-control items-center rounded-sm bg-brand px-4 font-medium text-brand-fg">Botão principal</span>
          <span className="inline-flex h-control items-center rounded-sm bg-brand-subtle px-4 font-medium text-brand-subtle-fg">Item selecionado</span>
          <a className="text-brand" href="#prev" onClick={(e) => e.preventDefault()}>Link</a>
        </div>
      </div>
    </div>
  );
}
