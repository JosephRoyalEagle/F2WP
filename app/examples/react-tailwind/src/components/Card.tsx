import type { ReactNode } from "react";
type Tone = "light" | "dark";
export function Card({ title, tone = "light", children }: { title: string; tone?: Tone; children: ReactNode }) {
  let look = "rounded-xl p-6 shadow-sm";
  if (tone === "dark") look += " bg-brand text-white";
  else look += " bg-white";
  return <article className={look}><h3 className="mb-2 text-lg font-semibold">{title}</h3>{children}</article>;
}
