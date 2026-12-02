import { cn } from "@/lib/cn";

const TONE = {
  green: "bg-brand-subtle text-brand-subtle-fg", amber: "bg-warning-bg text-warning", blue: "bg-info-bg text-info",
  red: "bg-danger-bg text-danger", spray: "bg-spray-bg text-spray-fg",
} as const;
export type Tone = keyof typeof TONE;

/** Quadrado colorido do ícone: a cor só agrupa; quem informa é o texto ao lado. */
export function IconTile({ tone, children, size = "md" }: { tone: Tone; children: React.ReactNode; size?: "sm" | "md" }) {
  return <span aria-hidden className={cn("flex shrink-0 items-center justify-center rounded-md", size === "md" ? "h-12 w-12" : "h-10 w-10", TONE[tone])}>{children}</span>;
}

export function Stat({ tone, icon, label, value, note, percent, compact }: { tone: Tone; icon: React.ReactNode; label: string; value: string; note?: string; percent?: number; compact?: boolean }) {
  return (
    <div className={cn("flex flex-col justify-center gap-2 rounded-lg border border-border bg-surface", compact ? "p-3" : "p-4 shadow-sm")}>
      <div className="flex items-center gap-3">
        <IconTile tone={tone} size={compact ? "sm" : "md"}>{icon}</IconTile>
        <div className="min-w-0">
          <div className="text-xs text-text-muted">{label}</div>
          <div className={cn("num truncate", compact ? "text-xl font-normal" : "text-3xl font-light")}>{value}</div>
          {note && <div className="text-xs text-text-secondary">{note}</div>}
        </div>
      </div>
      {percent !== undefined && ( // proporção já escrita no valor; a barra é só o desenho dela
        <div aria-hidden className="h-[6px] overflow-hidden rounded-sm bg-surface-sunken"><div className="h-full rounded-sm bg-brand" style={{ width: `${Math.max(0, Math.min(100, percent))}%` }} /></div>
      )}
    </div>
  );
}
