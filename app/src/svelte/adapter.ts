import fs from "node:fs";
import path from "node:path";
import { babelParse } from "@vue/compiler-sfc";
import type { Config } from "../config.ts";
import type { Diagnostics } from "../diagnostics.ts";
import { singlePage } from "../frontend/browser.ts";
import { crawl, heading, isDynamic, type Params, refuse, supported } from "../frontend/dynamic.ts";
import { invoke, NotStatic, resetBudget } from "../frontend/evaluate.ts";
import { Project } from "../frontend/modules.ts";
import { ActiveMarks, flatParts, splitSingle, titleFrom } from "../frontend/shell.ts";
import { finishSite } from "../frontend/site.ts";
import { Styles } from "../frontend/styles.ts";
import { isElement, type IRElement, type IRNode, type IRPage, type IRSite } from "../ir.ts";
import { NO_PATH, SvelteRenderer } from "./component.ts";
import { libraries } from "./library.ts";

interface Page { path: string; file: string; layouts: string[]; dirs: string[] }

/** Svelte 4 ou 5 : SvelteKit (src/routes) ou site d'une page monté par src/main. */
export async function analyzeSvelte(root: string, cfg: Config, diag: Diagnostics): Promise<IRSite> {
  resetBudget();
  const project = new Project(root), styles = new Styles(project, diag), renderer = new SvelteRenderer(project, diag, styles);
  project.library = libraries(renderer);
  project.host = file => renderer.host(file);
  const routes = path.join(project.root, "src/routes"), kit = fs.existsSync(routes);

  singlePage(!kit);
  if (kit) project.publicDir = path.join(project.root, "static");

  const links = new ActiveMarks("nav-active"), items = new ActiveMarks("nav-item-active");
  let shell: IRNode[] = [], pages: IRPage[] = [];
  const site = kit ? scan(routes, diag) : [];
  if (kit) {
    const fixed = site.filter(p => !isDynamic(p.path));
    const data = new Map(fixed.map(p => [p, loadData(p, project, diag)]));
    const first = site[0]?.layouts ?? [];
    let n = 0;
    while (n < first.length && site.every(p => p.layouts[n] === first[n])) n++;
    const common = first.slice(0, n);
    if (!n && site.some(p => p.layouts.length)) diag.add("warning", "LAYOUT", "Toutes les pages n'ont pas la même mise en page : l'en-tête et le pied de page sont recopiés dans chaque page.", { file: site.find(p => p.layouts.length)!.layouts[0]!, line: 1 }, "Placer l'en-tête et le pied de page dans src/routes/+layout.svelte.");
    const nest = (files: string[], d: unknown, end: () => IRNode[]): IRNode[] => files.length ? renderer.layout(files[0]!, d, () => nest(files.slice(1), d, end)) : end();
    const frame = (p: string, d: unknown, params?: Params) => {
      resetBudget(); renderer.visit(p, d, params); renderer.shell = true;
      try { return nest(common, d, () => [{ type: "page-slot" }]); } finally { renderer.shell = false; }
    };
    const home = site.find(p => p.path === "/");
    shell = frame(NO_PATH, home ? data.get(home) : {});
    if (site.length && !hasPageSlot(shell)) diag.add("error", "NO_ROUTER_VIEW", "La mise en page n'affiche pas les pages.", { file: common[0]!, line: 1 }, "Ajouter {@render children()} (ou <slot /> avec Svelte 4).");
    const base = renderer.head;
    // Le lien actif dépend de la page : on compare la mise en page de chaque page à celle, neutre, du site.
    const active = (at: string, d: unknown, params?: Params) => common.length && compare(shell, frame(at, d, params), at, links, items, () =>
      diag.add("warning", "LAYOUT_PATH", "La mise en page change selon la page affichée : seuls les liens actifs du menu sont conservés.", { file: common[0]!, line: 1 }, "Placer ce contenu dans les pages concernées."));
    for (const p of fixed) active(p.path, data.get(p));
    if (JSON.stringify(shell).includes("\\u0000")) diag.add("error", "LAYOUT_PATH", "L'adresse de la page est affichée dans la mise en page.", { file: common[0]!, line: 1 }, "Placer ce contenu dans les pages.");
    const page = (p: Page, d: unknown, at = p.path, params?: Params): IRPage => {
      resetBudget(); renderer.visit(at, d, params); renderer.head = { ...base };
      const nodes = nest(p.layouts.slice(n), d, () => renderer.render(p.file, { data: d }));
      const own = renderer.head.title !== base.title ? renderer.head.title : undefined;
      return { path: at, title: (isDynamic(p.path) ? own ?? heading(nodes) : renderer.head.title) ?? titleFrom(at), description: renderer.head.description, nodes };
    };
    pages = fixed.map(p => page(p, data.get(p)));
    const patterns = site.filter(p => isDynamic(p.path)).map(p => ({ ...p, loc: { file: p.file, line: 1 } }));
    pages.push(...crawl(patterns, shell, pages, diag, (at, p, params) => {
      const d = loadData(p, project, diag, at, params);
      active(at, d, params);
      return page(p, d, at, params);
    }));
  } else {
    const entry = path.join(project.root, cfg.entry), app = readEntry(entry, project, renderer, cfg, diag);
    if (app) {
      renderer.shell = true;
      const one = splitSingle(renderer.render(app));
      shell = one.shell;
      pages = [{ path: "/", title: renderer.head.title ?? "Accueil", description: renderer.head.description, nodes: one.body }];
    }
  }
  if (!pages.length && !diag.count("error")) diag.add("error", "NO_PAGES", "Aucune page trouvée.", { file: routes, line: 1 }, "Créer src/routes/+page.svelte.");
  return finishSite({
    framework: "svelte", name: cfg.name, project, diag, styles, shell: flatParts(shell), pages, scopeClasses: [...renderer.scopeNames],
    active: links.map, activeItems: items.map, html: kit ? "src/app.html" : undefined,
  });
}

const hasPageSlot = (nodes: IRNode[]): boolean => nodes.some(n => n.type === "page-slot" || ((isElement(n) || n.type === "part") && hasPageSlot(n.children)));

/** src/routes : un dossier par segment, (groupe) ignoré dans l'adresse. */
function scan(routes: string, diag: Diagnostics): Page[] {
  const out: Page[] = [];
  const walk = (dir: string, url: string, layouts: string[], dirs: string[]) => {
    const files = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    const find = (re: RegExp) => files.find(f => f.isFile() && re.test(f.name))?.name;
    const reset = find(/^\+(layout|page)@.*\.svelte$/);
    if (reset) diag.add("error", "ROUTER", `${reset} : changer de mise en page parente n'est pas pris en charge.`, { file: path.join(dir, reset), line: 1 }, "Utiliser des groupes de routes, par exemple (site) et (nu).");
    const layout = find(/^\+layout\.svelte$/), page = find(/^\+page\.svelte$/), server = find(/^\+server\.[tj]s$/);
    const chain = layout ? [...layouts, path.join(dir, layout)] : layouts, all = [...dirs, dir];
    if (server) diag.add("warning", "SERVER_ROUTE", "Route serveur ignorée.", { file: path.join(dir, server), line: 1 });
    if (page) {
      const file = path.join(dir, page), full = url || "/";
      const route = full.replace(/\[([A-Za-z_]\w*)\]/g, ":$1"); // [slug] → :slug
      if (!supported(route)) refuse(diag, full, { file, line: 1 });
      else out.push({ path: route, file, layouts: chain, dirs: all });
    }
    for (const f of files) if (f.isDirectory()) walk(path.join(dir, f.name), /^\(.*\)$/.test(f.name) ? url : `${url}/${f.name}`, chain, all);
  };
  walk(routes, "", [], []);
  return out;
}

/** Données renvoyées par les fonctions load(), si elles sont statiques. */
function loadData(p: Page, project: Project, diag: Diagnostics, at = p.path, params: Params = {}): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const dir of p.dirs) for (const kind of ["layout", "page"]) {
    if (kind === "page" && dir !== path.dirname(p.file)) continue;
    for (const name of [`+${kind}.server`, `+${kind}`]) for (const ext of ["ts", "js"]) {
      const file = path.join(dir, `${name}.${ext}`);
      if (!fs.existsSync(file)) continue;
      const load = project.module(file).exports.load;
      if (load === undefined) continue;
      try {
        if (load instanceof NotStatic) throw load;
        Object.assign(data, invoke(load, [{ url: { pathname: at }, params, route: { id: at }, data }]));
      } catch (e) {
        diag.add("error", "NOT_STATIC", `load() : ${(e as Error).message}.`, { file, line: (e as NotStatic).at?.line ?? 1 }, "Renvoyer directement des données locales, sans async ni fetch.");
      }
    }
  }
  return data;
}

/** Sans SvelteKit : styles globaux et composant monté par le fichier d'entrée. */
function readEntry(entry: string, project: Project, renderer: SvelteRenderer, cfg: Config, diag: Diagnostics): string | undefined {
  const fail = (m: string, hint: string) => { diag.add("error", "ENTRY", m, { file: entry, line: 1 }, hint); return undefined; };
  if (!fs.existsSync(entry)) return fail(`Ni src/routes, ni fichier d'entrée ${cfg.entry}.`, "Utiliser SvelteKit, ou indiquer « entry » dans f2wp.config.json.");
  let app: string | undefined;
  for (const st of babelParse(fs.readFileSync(entry, "utf8"), { sourceType: "module", plugins: ["typescript"] }).program.body) {
    if (st.type !== "ImportDeclaration") continue;
    const f = project.resolve(st.source.value, entry);
    if (f?.endsWith(".svelte")) { renderer.load(f); app ??= f; }
    else renderer.styles.addImport(st.source.value, entry, st.loc?.start.line);
  }
  return app ?? fail("Aucun composant .svelte importé par le fichier d'entrée.", "Exemple : import App from \"./App.svelte\".");
}

/** Repère les liens (ou leur <li>) dont les classes changent quand leur page est affichée. */
function compare(neutral: IRNode[], shown: IRNode[], page: string, links: ActiveMarks, items: ActiveMarks, other: () => void): void {
  if (neutral.length !== shown.length) return other();
  neutral.forEach((a, i) => {
    const b = shown[i]!;
    if (a.type === "text" || a.type === "raw" || a.type === "page-slot" || a.type !== b.type) { if (a.type !== b.type || ("value" in a && a.value !== (b as typeof a).value)) other(); return; }
    if (isElement(a)) {
      const e = b as IRElement;
      if (a.tag !== e.tag) return other();
      const own = (x: IRElement) => (x.attrs.class ?? "").split(" ").filter(c => c && !/^nav-(item-)?active(-\d+)?$/.test(c));
      const base = own(a), extra = own(e).filter(c => !base.includes(c));
      const aria = a.attrs["aria-current"] !== e.attrs["aria-current"];
      const target = a.tag === "a" ? a.attrs.href : a.tag === "li" ? firstLink(a) : undefined;
      const same = target?.replace(/(.)\/$/, "$1") === page;
      const add = (m: string) => { if (!a.attrs.class?.split(" ").includes(m)) a.attrs.class = [a.attrs.class, m].filter(Boolean).join(" "); };
      if (same && a.tag === "a" && extra.length) add(links.mark(extra));
      if (same && a.tag === "li" && (extra.length || aria)) add(items.mark(extra));
      if (!target && (extra.length || aria)) other();
      return compare(a.children, e.children, page, links, items, other);
    }
    if (a.type === "part") compare(a.children, (b as typeof a).children, page, links, items, other);
  });
}
const firstLink = (e: IRElement): string | undefined => { for (const c of e.children) if (isElement(c)) { const h = c.tag === "a" ? c.attrs.href : firstLink(c); if (h) return h; } return undefined; };
