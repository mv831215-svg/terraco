import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { read } from "./db";
import { localAccount, localMode } from "./local";
import type { Membership, Org, Role, User } from "../types";

const secret = () => process.env.TERRACO_SECRET ?? "segredo-de-desenvolvimento";
const COOKIE = "terraco_session";

export function hashPassword(pw: string): string {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(pw, salt, 32).toString("hex")}`;
}
export function verifyPassword(pw: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const a = Buffer.from(hash, "hex");
  const b = scryptSync(pw, salt, 32);
  return a.length === b.length && timingSafeEqual(a, b);
}

const mac = (v: string) => createHmac("sha256", secret()).update(v).digest("hex");
export const makeSessionValue = (userId: string, orgId: string) => `${userId}.${orgId}.${mac(`${userId}.${orgId}`)}`;

export async function setSession(userId: string, orgId: string) {
  (await cookies()).set(COOKIE, makeSessionValue(userId, orgId), { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30 });
}
export async function clearSession() {
  (await cookies()).delete(COOKIE);
}

export interface Session { user: User; org: Org; role: Role; membership: Membership }

export function parseSession(value: string | undefined): { userId: string; orgId: string } | null {
  if (!value) return null;
  const [userId, orgId, sig] = value.split(".");
  if (!userId || !orgId || !sig) return null;
  const want = Buffer.from(mac(`${userId}.${orgId}`));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  return { userId, orgId };
}

export async function getSession(): Promise<Session | null> {
  const cookie = (await cookies()).get(COOKIE)?.value; // lido antes: mantém a página dinâmica
  const parsed = localMode() ? localAccount() : parseSession(cookie);
  if (!parsed) return null;
  return read((db) => {
    const membership = db.memberships.find((m) => m.user_id === parsed.userId && m.org_id === parsed.orgId);
    const user = db.users.find((u) => u.id === parsed.userId);
    const org = db.organizations.find((o) => o.id === parsed.orgId);
    return membership && user && org ? { user, org, role: membership.role, membership } : null;
  });
}

/** Páginas internas: sem sessão, volta para o login. */
export async function requireSession(): Promise<Session> {
  const s = await getSession();
  if (!s) redirect("/entrar");
  return s;
}

export const canWrite = (role: Role) => role !== "viewer";
export const canAdmin = (role: Role) => role === "owner" || role === "admin";
