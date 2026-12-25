/** Dernière étape commune à tous les adaptateurs : liens, feuilles externes, styles. */
import fs from "node:fs";
import path from "node:path";
import postcss from "postcss";
import parser from "postcss-selector-parser";
import type { Diagnostics } from "../diagnostics.ts";
import { ASSET, isElement, type IRNode, type IRPage, type IRSite } from "../ir.ts";
import type { Project } from "./modules.ts";
import type { Styles } from "./styles.ts";

export interface Draft {
  framework: string; name: string; project: Project; diag: Diagnostics; styles: Styles; shell: IRNode[]; pages: IRPage[];
  scopeClasses?: string[];
  /** Routes nommées : nom → chemin. */
  names?: Map<string, string>;
  /** Classes posées sur un lien quand sa page est affichée : classe repère du lien → classes. */
  active?: Map<string, string[]>;
  /** Même principe pour le <li> d'un menu (classes, ou aria-current si la liste est vide). */
  activeItems?: Map<string, string[]>;
  /** Page HTML hôte ; index.html par défaut. */
  html?: string;
}

export async function finishSite(d: Draft): Promise<IRSite> {
  const { project, diag, shell, pages } = d;
  if (pages.length && !pages.some(p => p.path === "/")) diag.add("error", "NO_HOME", "Aucune page d'accueil (route « / »).");
  const index = path.join(project.root, d.html ?? "index.html");
  // « Services | Atelier Lumen » : WordPress ajoute déjà le nom du site.
  for (const p of pages) { const [head, tail] = p.title.split(/\s+[|·–—-]\s+(?=[^|·–—]*$)/); if (tail === d.name && head) p.title = head; }
  const known = new Set(pages.map(p => p.path));
  const links = (nodes: IRNode[]): void => nodes.forEach(n => {
    if (n.type === "part") return links(n.children);
    if (!isElement(n)) return;
    const h = n.attrs.href;
    if (h?.startsWith("route:")) {
      const [name, hash] = h.slice(6).split("#");
      const p = d.names?.get(name!);
      if (p) n.attrs.href = p + (hash ? "#" + hash : "");
      else diag.add("error", "UNKNOWN_ROUTE", `Route inconnue : « ${name} ».`, n.loc);
    } else if (h?.startsWith("/") && !h.startsWith("//")) {
      const p = h.replace(/[?#].*$/, "").replace(/(.)\/$/, "$1");
      const file = project.resolve(p, index);
      if (file) n.attrs.href = ASSET + file;
      else if (!known.has(p)) diag.add("warning", "BROKEN_LINK", `Lien vers une page inexistante : ${h}`, n.loc);
    }
    links(n.children);
  });
  links(shell); pages.forEach(p => links(p.nodes));

  const html = fs.existsSync(index) ? fs.readFileSync(index, "utf8") : "";
  const external = [...html.matchAll(/<link\b[^>]*>/gi)].map(m => m[0]).filter(l => /rel=["']?stylesheet/i.test(l))
    .map(l => l.match(/href=["']([^"']+)/i)?.[1]?.replaceAll("&amp;", "&") ?? "").filter(u => /^(https?:)?\/\//.test(u));
  if (/<script[^>]+tailwind/i.test(html)) diag.add("error", "CSS_CDN", "Tailwind est chargé par un script CDN.", { file: index }, "L'installer avec npm.");
  for (const u of external) if (/bootstrap|tailwind/i.test(u))
    diag.add("error", "CSS_CDN", `Bibliothèque CSS chargée depuis un CDN : ${u}`, { file: index }, "L'installer avec npm et l'importer dans le fichier d'entrée, pour que F2WP adapte ses styles aux blocs.");

  const classes = new Set<string>([...(d.active?.values() ?? []), ...(d.activeItems?.values() ?? [])].flat());
  const collect = (nodes: IRNode[]): void => nodes.forEach(n => {
    if (n.type === "raw") for (const m of n.html.matchAll(/class=["']([^"']+)/g)) m[1]!.split(/\s+/).forEach(c => classes.add(c));
    if (isElement(n)) n.attrs.class?.split(/\s+/).forEach(c => c && classes.add(c));
    if (isElement(n) || n.type === "part") collect(n.children);
  });
  collect(shell); pages.forEach(p => collect(p.nodes));
  await d.styles.finish([...classes]);
  if (d.active?.size) for (const s of d.styles.list) s.css = activeRules(s.css, d.active, "router-link-active");
  if (d.activeItems?.size) for (const s of d.styles.list) s.css = activeRules(s.css, d.activeItems, "current-menu-item");

  return {
    irVersion: "1.0", framework: d.framework, lang: html.match(/<html[^>]*\blang=["']([\w-]+)/i)?.[1] ?? "fr",
    pages, shell, styles: d.styles.list, scopeClasses: d.scopeClasses ?? [], externalStyles: [...new Set([...external, ...d.styles.external])], publicDir: project.publicDir,
  };
}

/**
 * « .actif » n'est posée que par le routeur, au clic. On double chaque règle concernée avec
 * « .repère.router-link-active », que le générateur traduit en [aria-current=page].
 * Pour un <li>, WordPress pose lui-même « .current-menu-item ».
 */
function activeRules(css: string, active: Map<string, string[]>, state: string): string {
  const root = postcss.parse(css);
  root.walkRules(r => {
    if (r.parent?.type === "atrule" && /keyframes$/.test((r.parent as postcss.AtRule).name)) return;
    r.selector = parser(list => {
      for (const s of [...list.nodes]) for (const [mark, names] of active) {
        const copy = s.clone() as parser.Selector;
        let hit = false;
        copy.walkClasses(c => { if (names.includes(c.value)) { hit = true; c.replaceWith(parser.className({ value: mark }), parser.className({ value: state })); } });
        if (state === "current-menu-item") copy.walkAttributes(a => {
          let first: parser.Node = a;
          for (let p = a.prev(); p && p.type !== "combinator"; p = p.prev()) first = p;
          if (a.attribute !== "aria-current" || (first.type === "tag" && first.value === "a")) return;
          hit = true; a.replaceWith(parser.className({ value: mark }), parser.className({ value: state }));
        });
        if (hit) list.append(copy);
      }
    }).processSync(r.selector);
  });
  return root.toString();
}
