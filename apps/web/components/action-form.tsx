"use client";
import { useActionState } from "react";
import { Notice } from "@/components/ui/notice";

export interface FormState { error?: string; ok?: string }
type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

/** Formulário com server action: mostra o erro (o que aconteceu e o que fazer) ou a confirmação. */
export function ActionForm({ action, children, className }: { action: Action; children: React.ReactNode; className?: string }) {
  const [state, run, pending] = useActionState<FormState, FormData>(action, {});
  return (
    <form action={run} className={className} aria-busy={pending}>
      {children}
      {state.error && <Notice severity="danger" title={state.error} className="mt-3" />}
      {state.ok && <Notice severity="info" title={state.ok} className="mt-3" />}
    </form>
  );
}
