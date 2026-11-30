"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Copy } from "@/components/ui/icons";

export function CopyButton({ text, label = "Copiar link", variant = "secondary" }: { text: string; label?: string; variant?: "secondary" | "ghost" }) {
  const [done, setDone] = useState(false);
  return (
    <Button type="button" size="sm" variant={variant} onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 2000); } catch { window.prompt("Copie o texto:", text); } }}>
      <Copy size={14} />{done ? "Copiado" : label}
    </Button>
  );
}
