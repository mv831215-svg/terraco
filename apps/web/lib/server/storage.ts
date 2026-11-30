import "server-only";
import fs from "node:fs";
import path from "node:path";
import { createHmac, timingSafeEqual } from "node:crypto";
import { dataDir } from "./db";

// Storage privado simulado: arquivos em TERRACO_DATA_DIR/storage, acessados só por URL assinada de curta duração.
const secret = () => process.env.TERRACO_SECRET ?? "segredo-de-desenvolvimento";
const dir = () => path.join(dataDir(), "storage");

const sign = (method: string, id: string, exp: number) => createHmac("sha256", secret()).update(`${method}:${id}:${exp}`).digest("hex");

export function signedUrl(id: string, method: "GET" | "PUT", ttlSeconds = 900, download?: string): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const q = new URLSearchParams({ e: String(exp), s: sign(method, id, exp) });
  if (download) q.set("n", download);
  return `/api/storage/${id}?${q.toString()}`;
}

export function verifySignature(method: string, id: string, exp: string | null, sig: string | null): boolean {
  if (!exp || !sig) return false;
  const e = Number(exp);
  if (!Number.isFinite(e) || e < Date.now() / 1000) return false;
  const want = Buffer.from(sign(method, id, e));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

export function putFile(id: string, data: Buffer) {
  fs.mkdirSync(dir(), { recursive: true });
  fs.writeFileSync(path.join(dir(), id), data);
}
export function getFile(id: string): Buffer | null {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  try { return fs.readFileSync(path.join(dir(), id)); } catch { return null; }
}
export const hasFile = (id: string) => getFile(id) !== null;
