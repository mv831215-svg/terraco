import { cn } from "@/lib/cn";
import { StateIcon } from "./icons";
import { SEVERITY } from "@/lib/stages";
import type { Severity } from "@/lib/types";

const BAR: Record<Severity, string> = { info: "border-l-info bg-info-bg", warning: "border-l-warning bg-warning-bg", danger: "border-l-danger bg-danger-bg" };
const TEXT: Record<Severity, string> = { info: "text-info", warning: "text-warning", danger: "text-danger" };

/** Alerta: barra esquerda de 3 px na cor do estado, fundo do estado, título 13/600. */
export function Notice({ severity, title, children, actions, className }: { severity: Severity; title: string; children?: React.ReactNode; actions?: React.ReactNode; className?: string }) {
  const meta = SEVERITY[severity];
  return (
    <div role={severity === "info" ? "status" : "alert"} className={cn("rounded-sm border-l-[3px] p-3", BAR[severity], className)}>
      <div className={cn("flex items-center gap-1 text-sm font-semibold", TEXT[severity])}>
        <StateIcon name={meta.icon} size={16} />
        <span>{meta.label}:</span>
        <span className="text-text">{title}</span>
      </div>
      {children && <div className="mt-1 text-sm text-text-secondary">{children}</div>}
      {actions && <div className="mt-2 flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
