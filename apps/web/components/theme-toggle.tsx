"use client";
import { useEffect, useState } from "react";
import { Moon, Sun } from "@/components/ui/icons";

export function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => { setDark(document.documentElement.getAttribute("data-theme") === "dark"); }, []);
  const toggle = () => {
    const next = dark ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("terraco-theme", next); } catch { /* sem armazenamento: vale só nesta visita */ }
    setDark(!dark);
  };
  return (
    <button type="button" onClick={toggle} aria-label={dark ? "Usar tema claro" : "Usar tema escuro"} className="flex h-9 w-9 items-center justify-center rounded-sm text-text-secondary hover:bg-surface-sunken">
      {dark ? <Sun size={16} /> : <Moon size={16} />}
    </button>
  );
}
