import { duration, num } from "@/lib/format";

/** Trilho de 6 px; preenchimento na cor "processando"; percentual e tempo restante. */
export function ProgressBar({ percent, etaSeconds, label }: { percent: number; etaSeconds?: number | null; label?: string }) {
  const p = Math.max(0, Math.min(100, percent));
  return (
    <div className="flex flex-col gap-1">
      <div role="progressbar" aria-valuenow={Math.round(p)} aria-valuemin={0} aria-valuemax={100} aria-label={label ?? "Progresso"} className="h-[6px] w-full overflow-hidden rounded-sm bg-surface-sunken">
        <div className="h-full rounded-sm bg-running transition-[width] duration-500" style={{ width: `${p}%` }} />
      </div>
      <div className="flex justify-between text-xs text-text-muted">
        <span className="num">{num(p, 0)}%</span>
        {etaSeconds != null && p < 100 && <span>faltam {duration(etaSeconds)}</span>}
      </div>
    </div>
  );
}
