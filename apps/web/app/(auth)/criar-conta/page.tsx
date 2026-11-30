import Link from "next/link";
import { redirect } from "next/navigation";
import { signUpAction } from "@/app/actions";
import { ActionForm } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/field";
import { getSession } from "@/lib/server/auth";

export const metadata = { title: "Criar conta · Terraço" };

export default async function SignUpPage() {
  if (await getSession()) redirect("/");
  return (
    <Card className="w-full max-w-[400px] p-6">
      <h1 className="mb-1 text-2xl font-semibold">Criar conta</h1>
      <p className="mb-5 text-sm text-text-secondary">Você vira o dono da empresa e convida a equipe depois.</p>
      <ActionForm action={signUpAction} className="flex flex-col gap-4">
        <Field label="Seu nome" htmlFor="name"><Input id="name" name="name" autoComplete="name" required /></Field>
        <Field label="Empresa" htmlFor="org"><Input id="org" name="org" autoComplete="organization" required /></Field>
        <Field label="E-mail" htmlFor="email"><Input id="email" name="email" type="email" autoComplete="email" required /></Field>
        <Field label="Senha" htmlFor="password" help="Pelo menos 8 caracteres."><Input id="password" name="password" type="password" autoComplete="new-password" minLength={8} required /></Field>
        <Button type="submit" variant="primary" className="w-full">Criar conta</Button>
      </ActionForm>
      <p className="mt-4 text-center text-sm text-text-secondary">Já tem conta? <Link href="/entrar">Entrar</Link></p>
    </Card>
  );
}
