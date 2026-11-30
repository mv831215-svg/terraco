import Link from "next/link";
import { redirect } from "next/navigation";
import { signInAction, demoLoginAction } from "@/app/actions";
import { ActionForm } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/field";
import { getSession } from "@/lib/server/auth";
import { demoEnabled, DEMO_EMAIL } from "@/lib/server/demo";

export const metadata = { title: "Entrar · Terraço" };

export default async function SignInPage() {
  if (await getSession()) redirect("/");
  return (
    <Card className="w-full max-w-[400px] p-6">
      <h1 className="mb-1 text-2xl font-semibold">Entrar no Terraço</h1>
      <p className="mb-5 text-sm text-text-secondary">Mapas prontos a partir das fotos do seu drone.</p>
      <ActionForm action={signInAction} className="flex flex-col gap-4">
        <Field label="E-mail" htmlFor="email"><Input id="email" name="email" type="email" autoComplete="email" required /></Field>
        <Field label="Senha" htmlFor="password" help="Esqueceu a senha? Peça a redefinição ao administrador da sua empresa.">
          <Input id="password" name="password" type="password" autoComplete="current-password" required />
        </Field>
        <Button type="submit" variant="primary" className="w-full">Entrar</Button>
      </ActionForm>
      <p className="mt-4 text-center text-sm text-text-secondary">Ainda não tem conta? <Link href="/criar-conta">Criar conta</Link></p>
      {demoEnabled() && (
        <form action={demoLoginAction} className="mt-5 border-t border-border pt-4">
          <Button type="submit" variant="secondary" className="w-full">Entrar com a conta de demonstração</Button>
          <p className="mt-2 text-center text-xs text-text-muted">Dados de exemplo ({DEMO_EMAIL}). Só no modo de demonstração.</p>
        </form>
      )}
    </Card>
  );
}
