"use client";
import { useRouter } from "next/navigation";
import { Select } from "@/components/ui/field";

export function PeriodSelect({ value }: { value: string }) {
  const router = useRouter();
  return (
    <Select aria-label="Período" className="w-auto" value={value} onChange={(e) => router.push(e.target.value ? `/?periodo=${e.target.value}` : "/")}>
      <option value="">Todo o período</option><option value="7">Últimos 7 dias</option><option value="30">Últimos 30 dias</option>
    </Select>
  );
}
