"use client";
import * as Dialog from "@radix-ui/react-dialog";
import { cn } from "@/lib/cn";
import { X } from "./icons";

/** Modal de 480 px (simples) ou 720 px (formulário); título 18/600; ações à direita. */
export function Modal({ open, onOpenChange, title, description, size = "simple", children }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; size?: "simple" | "form"; children: React.ReactNode }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay fixed inset-0 z-40" />
        <Dialog.Content
          className={cn("fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-lg border border-border bg-surface-solid p-6 shadow-lg backdrop-blur-xl", size === "simple" ? "max-w-[480px]" : "max-w-[720px]")}
        >
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <Dialog.Title className="text-xl font-semibold">{title}</Dialog.Title>
              {description ? <Dialog.Description className="mt-1 text-sm text-text-secondary">{description}</Dialog.Description> : <Dialog.Description className="sr-only">{title}</Dialog.Description>}
            </div>
            <Dialog.Close className="flex h-9 w-9 items-center justify-center rounded-sm text-text-secondary hover:bg-surface-sunken" aria-label="Fechar"><X size={16} /></Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
