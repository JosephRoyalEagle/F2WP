/** Aides communes aux adaptateurs pour produire l'IR. */
import type { Diagnostics } from "../diagnostics.ts";
import { ASSET, isElement, type IRElement, type IRNode } from "../ir.ts";

export const camel = (s: string) => s.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
export const kebab = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
export const hasSlot = (nodes: IRNode[]): boolean => nodes.some(n => n.type === "page-slot" || ((isElement(n) || n.type === "part") && hasSlot(n.children)));

/** Chaîne, tableau ou objet { classe: condition } → liste de classes. */
export function classes(v: unknown): string {
  if (typeof v === "string") return v.trim().replace(/\s+/g, " ");
  if (Array.isArray(v)) return v.map(classes).filter(Boolean).join(" ");
  if (v && typeof v === "object") return Object.entries(v).filter(([, on]) => on).map(([k]) => k).join(" ");
  return "";
}

/** Remplace les chemins d'images et de médias par des références absolues vérifiées. */
export function resolveAssets(el: IRElement, find: (path: string) => string | undefined, diag: Diagnostics, hint: string): void {
  for (const k of ["src", "poster"]) {
    const v = el.attrs[k];
    if (!v || /^(https?:|data:|\/\/|asset:)/.test(v)) {
      if (v && !v.startsWith(ASSET) && el.tag === "img") diag.add("warning", "EXTERNAL_IMAGE", `Image externe conservée par son URL : ${v.slice(0, 80)}`, el.loc, "Placer l'image dans src/assets pour qu'elle rejoigne la médiathèque.");
      continue;
    }
    const f = find(v);
    if (f) el.attrs[k] = ASSET + f;
    else diag.add("error", "ASSET_MISSING", `Fichier introuvable : ${v}`, el.loc, hint);
  }
  if (el.attrs.srcset && !el.attrs.srcset.startsWith("http")) { delete el.attrs.srcset; diag.add("info", "SRCSET", "srcset retiré : WordPress gère les tailles d'image.", el.loc); }
}
