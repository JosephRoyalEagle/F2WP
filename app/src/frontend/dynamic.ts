/**
 * Routes à paramètre (« /services/:slug »). WordPress a besoin d'une page par adresse :
 * les adresses sont celles des liens du site, y compris dans les pages ainsi trouvées.
 */
import type { Diagnostics } from "../diagnostics.ts";
import { type IRNode, type IRPage, type Loc } from "../ir.ts";

export type Params = Record<string, string>;
export interface Pattern { path: string; loc?: Loc }

const MAX_PAGES = 500;
export const isDynamic = (p: string) => /[:*[\]]/.test(p);
/** « :slug » occupe un segment entier ; ni paramètre facultatif, ni motif, ni « * ». */
export const supported = (p: string) => p.split("/").every(s => /^:[A-Za-z_]\w*$/.test(s) || !isDynamic(s));
export const refuse = (diag: Diagnostics, p: string, loc?: Loc) =>
  diag.add("error", "DYNAMIC_ROUTE", `Route dynamique non prise en charge : ${p}`, loc, "Un paramètre simple occupe tout un segment, par exemple /services/:slug.");

export function match(pattern: string, p: string): Params | undefined {
  const a = pattern.split("/"), b = p.split("/"), out: Params = {};
  if (a.length !== b.length) return undefined;
  for (let i = 0; i < a.length; i++) {
    if (!a[i]!.startsWith(":")) { if (a[i] !== b[i]) return undefined; continue; }
    if (!b[i]) return undefined;
    out[a[i]!.slice(1)] = b[i]!;
  }
  return out;
}

/** Adresse d'une route dont les paramètres sont connus ; undefined s'il en manque un. */
export function fill(pattern: string, params: Record<string, unknown>): string | undefined {
  let missing = false;
  const p = pattern.replace(/:([A-Za-z_]\w*)/g, (_, k: string) => { const v = params[k]; if (v === undefined || v === null || v === "") missing = true; return String(v); });
  return missing ? undefined : p;
}

interface Link { path: string; loc?: Loc }
function links(nodes: IRNode[], out: Link[] = []): Link[] {
  for (const n of nodes) if ("children" in n) {
    const h = n.type === "element" && n.tag === "a" ? n.attrs.href : undefined;
    if (h && /^\/(?!\/)/.test(h)) {
      let p = h.replace(/[?#].*$/, "").replace(/(.)\/$/, "$1");
      try { p = decodeURIComponent(p); } catch { /* adresse gardée telle quelle */ }
      out.push({ path: p, loc: n.type === "element" ? n.loc : undefined });
    }
    links(n.children, out);
  }
  return out;
}

/** Rend une page par lien qui correspond à un motif. */
export function crawl<T extends Pattern>(patterns: T[], shell: IRNode[], pages: IRPage[], diag: Diagnostics, render: (p: string, pattern: T, params: Params) => IRPage): IRPage[] {
  const known = new Set(pages.map(p => p.path)), used = new Set<T>(), out: IRPage[] = [];
  const queue = links([...shell, ...pages.flatMap(p => p.nodes)]);
  for (let i = 0; i < queue.length; i++) {
    const { path, loc } = queue[i]!;
    if (known.has(path)) continue;
    let params: Params | undefined;
    const pattern = patterns.find(x => (params = match(x.path, path)));
    if (!pattern) continue;
    known.add(path); used.add(pattern);
    if (!/^(\/[\w-]+)+$/.test(path)) { diag.add("error", "DYNAMIC_ROUTE", `Adresse de page non prise en charge : ${path}`, loc, "Lettres sans accent, chiffres et tirets seulement."); continue; }
    if (out.length >= MAX_PAGES) { diag.add("error", "DYNAMIC_ROUTE", `Plus de ${MAX_PAGES} pages pour les routes à paramètre.`, pattern.loc); break; }
    const page = render(path, pattern, params!);
    out.push(page);
    links(page.nodes, queue);
  }
  for (const p of patterns) if (!used.has(p)) diag.add("error", "DYNAMIC_ROUTE", `Aucun lien du site ne mène à ${p.path} : ses pages sont inconnues.`, p.loc, "Ajouter une liste de liens vers ces pages, ou déclarer une route par page.");
  return out;
}

/** Titre d'une page trouvée par un lien : son premier <h1>, propre à chaque page. */
export function heading(nodes: IRNode[]): string | undefined {
  const text = (list: IRNode[]): string => list.map(n => n.type === "text" ? n.value : "children" in n ? text(n.children) : "").join("");
  for (const n of nodes) if ("children" in n) {
    const t = n.type === "element" && n.tag === "h1" ? text(n.children).replace(/\s+/g, " ").trim() : heading(n.children);
    if (t) return t;
  }
  return undefined;
}
