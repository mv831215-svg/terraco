import { cn } from "@/lib/cn";

export interface DonutPart { label: string; value: number; tone: "success" | "warning" | "danger" | "info"; }
const STROKE = { success: "stroke-success", warning: "stroke-warning", danger: "stroke-danger", info: "stroke-info" } as const;
const DOT = { success: "bg-success", warning: "bg-warning", danger: "bg-danger", info: "bg-info" } as const;

/** Rosca de proporções: o número grande no centro e a legenda com os valores escritos (a cor só agrupa). */
export function Donut({ parts, center, caption, className }: { parts: DonutPart[]; center: string; caption: string; className?: string }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  const R = 42, C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <div className={cn("flex flex-col items-center gap-3", className)}>
      <div className="relative h-[200px] w-[200px]">
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden>
          <circle cx="50" cy="50" r={R} fill="none" strokeWidth="8" className="stroke-border" />
          {total > 0 && parts.filter((p) => p.value > 0).map((p) => {
            const len = (p.value / total) * C;
            const el = <circle key={p.label} cx="50" cy="50" r={R} fill="none" strokeWidth="8" strokeLinecap="round" className={STROKE[p.tone]} strokeDasharray={`${Math.max(0, len - 3)} ${C}`} strokeDashoffset={-offset} />;
            offset += len;
            return el;
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center"><span className="num text-[48px] font-light leading-none">{center}</span><span className="mt-1 max-w-[110px] text-center text-xs text-text-muted">{caption}</span></div>
      </div>
      <ul className="grid w-full grid-cols-3 gap-2 text-left">
        {parts.map((p) => (
          <li key={p.label}><span className="num block text-2xl font-light">{p.value}</span><span className="flex items-center gap-1.5 text-xs text-text-muted"><span aria-hidden className={cn("h-2 w-2 rounded-full", DOT[p.tone])} />{p.label}</span></li>
        ))}
      </ul>
    </div>
  );
}
