import { describe, expect, it } from "vitest";
import { ago, bytes, cmPerPx, dateOnly, duration, epsgLabel, gb, ha, km, num } from "@/lib/format";

describe("formatação pt-BR (vírgula decimal, ponto de milhar, unidade sempre visível)", () => {
  it("números", () => {
    expect(num(1234.5, 1)).toBe("1.234,5");
    expect(num(48_000_000)).toBe("48.000.000");
    expect(num(0.1, 2)).toBe("0,10");
  });
  it("unidades do domínio", () => {
    expect(cmPerPx(1.82)).toBe("1,82 cm/px");
    expect(ha(36.4)).toBe("36,4 ha");
    expect(ha(null)).toBe("—");
    expect(km(2.85)).toBe("2,85 km");
    expect(gb(412)).toBe("412 GB");
    expect(epsgLabel(31974)).toBe("EPSG:31974");
  });
  it("bytes em unidades decimais", () => {
    expect(bytes(null)).toBe("—");
    expect(bytes(512)).toBe("512 B");
    expect(bytes(1_820_000_000)).toBe("1,8 GB");
    expect(bytes(85_000)).toBe("85 KB");
  });
  it("duração e tempo decorrido", () => {
    expect(duration(45)).toBe("45 s");
    expect(duration(95)).toBe("1 min 35 s");
    expect(duration(3720)).toBe("1 h 2 min");
    const now = Date.parse("2024-05-10T12:00:00Z");
    expect(ago("2024-05-10T11:59:58Z", now)).toBe("agora");
    expect(ago("2024-05-10T11:30:00Z", now)).toBe("há 30 min");
    expect(ago(null)).toBe("nunca");
  });
  it("datas no fuso de Boa Vista", () => {
    expect(dateOnly("2024-05-10T12:00:00Z")).toBe("10/05/2024");
  });
});
