import { cn } from "@/lib/cn";
import { StateIcon } from "./icons";
import type { IconName, PillTone } from "@/lib/stages";

const TONE: Record<PillTone, string> = {
  success: "bg-success-bg text-success border-success-border",
  warning: "bg-warning-bg text-warning border-warning-border",
  danger: "bg-danger-bg text-danger border-danger-border",
  info: "bg-info-bg text-info border-info-border",
  running: "bg-running-bg text-running border-running-border",
  neutral: "bg-surface-sunken text-text-secondary border-border",
};

/** Estado nunca só por cor: ícone + palavra. */
export function Pill({ tone, icon, children, className }: { tone: PillTone; icon: IconName; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex h-[22px] items-center gap-1 rounded-full border px-2 text-xs font-medium", TONE[tone], className)}>
      <StateIcon name={icon} size={14} />
      {children}
    </span>
  );
}
export const StatusPill = ({ meta }: { meta: { label: string; tone: PillTone; icon: IconName } }) => <Pill tone={meta.tone} icon={meta.icon}>{meta.label}</Pill>;
