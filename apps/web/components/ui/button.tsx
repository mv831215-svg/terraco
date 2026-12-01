import Link from "next/link";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/cn";

// Um botão principal (bg-brand) por tela. O resto é secundário ou fantasma.
export const buttonStyles = cva(
  "inline-flex items-center justify-center gap-2 rounded-full font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50 min-w-9",
  {
    variants: {
      variant: {
        primary: "bg-brand text-brand-fg hover:bg-brand-hover",
        secondary: "border border-border-strong bg-surface text-text hover:bg-surface-sunken",
        ghost: "bg-transparent text-text hover:bg-surface-sunken",
        danger: "border border-danger-border bg-surface text-danger hover:bg-danger-bg",
      },
      size: { md: "h-control px-4 text-md", sm: "h-control-sm px-3 text-sm" },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);
type Props = VariantProps<typeof buttonStyles>;

export function Button({ variant, size, className, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & Props) {
  return <button className={cn(buttonStyles({ variant, size }), className)} {...p} />;
}
export function LinkButton({ variant, size, className, ...p }: React.ComponentProps<typeof Link> & Props) {
  return <Link className={cn(buttonStyles({ variant, size }), "no-underline", variant === "primary" ? "text-brand-fg" : "text-text", className)} {...p} />;
}
