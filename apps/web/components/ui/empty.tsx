export function EmptyState({ title, children, actions }: { title: string; children?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-md border border-dashed border-border-strong bg-surface p-10 text-center">
      <h3 className="text-lg font-semibold">{title}</h3>
      {children && <p className="max-w-md text-sm text-text-secondary">{children}</p>}
      {actions && <div className="mt-2 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  );
}
export function Loading({ label = "Carregando…" }: { label?: string }) {
  return <div role="status" className="rounded-md border border-border bg-surface p-10 text-center text-sm text-text-secondary">{label}</div>;
}
export function ErrorState({ title = "Algo deu errado", children, actions }: { title?: string; children?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-2 rounded-md border border-danger-border bg-danger-bg p-10 text-center">
      <h3 className="text-lg font-semibold text-danger">{title}</h3>
      {children && <p className="max-w-md text-sm text-text-secondary">{children}</p>}
      {actions}
    </div>
  );
}
