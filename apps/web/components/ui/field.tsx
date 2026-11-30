import { cn } from "@/lib/cn";

const control = "h-control w-full rounded-sm border border-border bg-surface px-3 text-md text-text placeholder:text-text-muted focus:border-brand focus:shadow-focus disabled:bg-surface-sunken disabled:text-text-disabled";

export function Field({ label, help, error, htmlFor, children }: { label: string; help?: string; error?: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={htmlFor} className="text-sm font-medium">{label}</label>
      {children}
      {error ? <p className="text-xs text-danger">{error}</p> : help ? <p className="text-xs text-text-muted">{help}</p> : null}
    </div>
  );
}
export function Input({ className, ...p }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(control, className)} {...p} />;
}
export function Select({ className, ...p }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(control, className)} {...p} />;
}
export function Textarea({ className, ...p }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(control, "h-auto min-h-20 py-2", className)} {...p} />;
}
