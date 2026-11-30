import { cn } from "@/lib/cn";
import { StateIcon } from "./icons";
import type { IconName, PillTone } from "@/lib/stages";

export function Card({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-md border border-border bg-surface p-5", className)} {...p} />;
}
export function CardTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <h3 className="text-lg font-semibold">{children}</h3>
      {action}
    </div>
  );
}

const DELTA: Record<PillTone, string> = { success: "text-success", warning: "text-warning", danger: "text-danger", info: "text-info", running: "text-running", neutral: "text-text-muted" };

export function MetricCard({ label, value, unit, delta, tone = "neutral", icon }: { label: string; value: string; unit?: string; delta?: string; tone?: PillTone; icon?: IconName }) {
  return (
    <Card>
      <div className="text-xs text-text-muted">{label}</div>
      <div className="mt-1 flex items-baseline gap-1">
        <span className="num text-3xl font-semibold">{value}</span>
        {unit && <span className="text-sm text-text-secondary">{unit}</span>}
      </div>
      {delta && (
        <div className={cn("mt-1 flex items-center gap-1 text-xs", DELTA[tone])}>
          {icon && <StateIcon name={icon} size={14} />}
          {delta}
        </div>
      )}
    </Card>
  );
}
