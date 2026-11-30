"use client";
import { useActionState } from "react";
import { createPairingCodeAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { CopyButton } from "@/components/copy-button";
import { Plus } from "@/components/ui/icons";

type State = Awaited<ReturnType<typeof createPairingCodeAction>>;

/** W7 — Conectar máquina: código de 6 dígitos válido por 10 minutos. */
export function PairingPanel({ origin }: { origin: string }) {
  const [state, run, pending] = useActionState<State, FormData>(async (prev) => createPairingCodeAction(prev), {});
  return (
    <div className="flex flex-col items-end gap-3">
      <form action={run}><Button type="submit" variant="primary" disabled={pending}><Plus size={16} />Conectar máquina</Button></form>
      {state.error && <Notice severity="danger" title={state.error} />}
      {state.code && (
        <Card className="w-full max-w-[480px] p-4">
          <p className="text-sm text-text-secondary">No computador do operador, abra o agente e digite o código. Vale por 10 minutos.</p>
          <div className="num my-3 text-center text-3xl font-semibold tracking-[0.3em]" aria-label={`Código de pareamento ${state.code.split("").join(" ")}`}>{state.code}</div>
          <p className="mb-2 text-xs text-text-muted">Para testar sem o instalador do agente (ainda em desenvolvimento), rode no computador:</p>
          <pre className="num overflow-x-auto rounded-sm bg-surface-muted p-2 text-xs">python -m terraco_agent pair {state.code} --panel {origin}</pre>
          <div className="mt-2"><CopyButton text={`python -m terraco_agent pair ${state.code} --panel ${origin}`} label="Copiar comando" /></div>
        </Card>
      )}
    </div>
  );
}
