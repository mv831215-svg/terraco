import { cn } from "@/lib/cn";

// Cabeçalho --surface-muted 12/500; linhas de 44 px; números à direita em mono.
export function Table({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("overflow-x-auto rounded-md border border-border bg-surface", className)}>
      <table className="w-full border-collapse text-md">{children}</table>
    </div>
  );
}
export const Th = ({ className, align, ...p }: React.ThHTMLAttributes<HTMLTableCellElement> & { align?: "right" }) => (
  <th className={cn("whitespace-nowrap bg-surface-muted px-4 py-2 text-left text-xs font-medium text-text-secondary", align === "right" && "text-right", className)} {...p} />
);
export const Td = ({ className, align, mono, ...p }: React.TdHTMLAttributes<HTMLTableCellElement> & { align?: "right"; mono?: boolean }) => (
  <td className={cn("h-11 border-t border-border px-4 align-middle", align === "right" && "text-right", mono && "num", className)} {...p} />
);
