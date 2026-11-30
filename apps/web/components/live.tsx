"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Atualização em tempo real do painel (demonstração): reconsulta o servidor a cada 2 s enquanto há algo em andamento.
 *  Em produção isto é o Supabase Realtime (jobs, alerts, machines).
 *  Nunca atualiza por baixo de quem está preenchendo: pausa com diálogo aberto ou campo em edição. */
export function Live({ active, everyMs = 2000 }: { active: boolean; everyMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (document.querySelector('[role="dialog"]')) return;
      const el = document.activeElement;
      if (el && el.matches("input:not([type=checkbox]):not([type=radio]), textarea, select")) return;
      router.refresh();
    }, everyMs);
    return () => clearInterval(t);
  }, [active, everyMs, router]);
  return null;
}
