import fs from "node:fs";
import path from "node:path";
import type * as t from "@babel/types";
import { babelParse } from "@vue/compiler-sfc";
import type { Config } from "../config.ts";
import type { Diagnostics } from "../diagnostics.ts";
import { type IRNode, type IRPage, type IRSite } from "../ir.ts";
import { evaluate, NotStatic, resetBudget, Scope } from "../frontend/evaluate.ts";
import { singlePage, visit } from "../frontend/browser.ts";
import { crawl, heading, isDynamic, type Params, refuse, supported } from "../frontend/dynamic.ts";
import { Project } from "../frontend/modules.ts";
import { splitSingle } from "../frontend/shell.ts";
import { hasSlot } from "../frontend/html.ts";
import { finishSite } from "../frontend/site.ts";
import { Renderer } from "./component.ts";

interface Route { path: string; file: string; props?: boolean; line?: number; name?: string; title?: string; description?: string }

export async function analyzeVue(root: string, cfg: Config, diag: Diagnostics): Promise<IRSite> {
  resetBudget();
  const project = new Project(root);
  const renderer = new Renderer(project, diag);
  const app = path.join(project.root, cfg.app);
  const entry = path.join(project.root, cfg.entry);

  const routes = readRoutes(project, cfg, diag);
  singlePage(!routes.length);
  if (fs.existsSync(entry)) {
    for (const st of babelParse(fs.readFileSync(entry, "utf8"), { sourceType: "module", plugins: ["typescript"] }).program.body) {
      if (st.type === "ExpressionStatement") readDirectives(st.expression, project.module(entry).scope, renderer.directives);
      if (st.type === "VariableDeclaration") for (const d of st.declarations) if (d.init) readDirectives(d.init, project.module(entry).scope, renderer.directives);
      if (st.type !== "ImportDeclaration") continue;
      const f = project.resolve(st.source.value, entry);
      if (f?.endsWith(".vue")) renderer.load(f);
      else renderer.styles.addImport(st.source.value, entry, st.loc?.start.line);
    }
  } else diag.add("warning", "ENTRY", `Fichier d'entrée introuvable : ${cfg.entry}. Le CSS qu'il importe n'est pas exporté.`, { file: entry, line: 1 }, "Indiquer son chemin dans « entry » (f2wp.config.json).");

  renderer.routes = new Map(routes.filter(r => r.name).map(r => [r.name!, r.path]));
  let single: IRPage | undefined;
  const none = () => diag.add("error", "NO_PAGES", "Aucune page trouvée.", undefined, `Déclarer les routes dans ${cfg.router} ou placer les pages dans ${cfg.pages}.`);

  let shell: IRNode[] = [{ type: "page-slot" }];
  if (fs.existsSync(app)) {
    renderer.partsMode = true;
    shell = renderer.render(app);
    renderer.partsMode = false;
    if (!routes.length && !hasSlot(shell)) {
      // Pas de routeur : App.vue est toute la page.
      const one = splitSingle(shell);
      shell = one.shell;
      single = { path: "/", title: "Accueil", nodes: one.body };
    } else if (!routes.length) none();
    else if (!hasSlot(shell)) diag.add("error", "NO_ROUTER_VIEW", "App.vue ne contient pas <RouterView />.", { file: app });
  } else if (!routes.length) none();
  const page = (r: Route, at = r.path, params: Params = {}): IRPage => {
    renderer.route = { path: at, fullPath: at, name: r.name, params, query: {}, hash: "", meta: { title: r.title, description: r.description } };
    visit(at);
    const nodes = renderer.render(r.file, r.props ? params : {});
    return { path: at, title: (isDynamic(r.path) ? heading(nodes) : undefined) ?? r.title ?? path.basename(r.file, ".vue").replace(/(Page|View)$/, ""), description: r.description, nodes };
  };
  const pages = single ? [single] : routes.filter(r => !isDynamic(r.path)).map(r => page(r));
  const patterns = routes.filter(r => isDynamic(r.path)).map(r => ({ ...r, loc: { file: path.join(project.root, cfg.router), line: r.line ?? 1 } }));
  pages.push(...crawl(patterns, shell, pages, diag, (at, r, params) => { resetBudget(); return page(r, at, params); }));

  return finishSite({
    framework: "vue", name: cfg.name, project, diag, styles: renderer.styles, shell, pages, scopeClasses: [...renderer.scopeNames],
    names: new Map(routes.filter(r => r.name).map(r => [r.name!, r.path])),
  });
}

/** createApp(App).directive("reveal", reveal).mount("#app"), en une ou plusieurs instructions. */
function readDirectives(n: t.Node, scope: Scope, out: Map<string, unknown>): void {
  if (n.type !== "CallExpression" || n.callee.type !== "MemberExpression") return;
  readDirectives(n.callee.object, scope, out);
  const [name, value] = n.arguments;
  if (n.callee.property.type !== "Identifier" || n.callee.property.name !== "directive" || name?.type !== "StringLiteral" || !value) return;
  try { out.set(name.value, evaluate(value, scope)); } catch { /* signalée là où elle est utilisée */ }
}

function readRoutes(project: Project, cfg: Config, diag: Diagnostics): Route[] {
  const file = [cfg.router, cfg.router.replace(/\.ts$/, ".js")].map(f => path.join(project.root, f)).find(fs.existsSync);
  return file ? parseRouter(file, project, diag) : scanPages(path.join(project.root, cfg.pages));
}

/** Sans routeur : Home.vue → /, About.vue → /about. */
function scanPages(dir: string): Route[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith(".vue")).sort().map(f => {
    const base = f.replace(/\.vue$/, "").replace(/(Page|View)$/, "");
    const slug = base.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
    return { file: path.join(dir, f), path: ["home", "index", "accueil"].includes(slug) ? "/" : "/" + slug, title: base };
  });
}

function parseRouter(file: string, project: Project, diag: Diagnostics): Route[] {
  const body = babelParse(fs.readFileSync(file, "utf8"), { sourceType: "module", plugins: ["typescript"] }).program.body;
  const components = new Map<string, string>();
  let list: t.ArrayExpression | undefined;
  const strip = (n: t.Node | null | undefined): t.Node | null | undefined => n && (n.type === "TSAsExpression" || n.type === "TSSatisfiesExpression") ? strip(n.expression) : n;
  const visit = (id: string, init: t.Node | null | undefined) => {
    const n = strip(init);
    if (id === "routes" && n?.type === "ArrayExpression") list = n;
    if (n?.type === "CallExpression" && n.arguments[0]?.type === "ObjectExpression")
      for (const p of n.arguments[0].properties) if (p.type === "ObjectProperty" && p.key.type === "Identifier" && p.key.name === "routes") visit("routes", p.value);
    if (n?.type === "ArrowFunctionExpression") { const f = lazy(n); if (f) components.set(id, f); }
  };
  const lazy = (n: t.Node): string | undefined => {
    if (n.type !== "ArrowFunctionExpression") return;
    const c = n.body as t.CallExpression & { source?: t.Node };
    const src = c.type === "CallExpression" && c.callee.type === "Import" ? c.arguments[0] : (c as t.Node).type === "ImportExpression" ? c.source : undefined;
    return src?.type === "StringLiteral" ? project.resolve(src.value, file) : undefined;
  };
  for (const st of body) {
    if (st.type === "ImportDeclaration") {
      const f = project.resolve(st.source.value, file);
      if (f?.endsWith(".vue")) for (const s of st.specifiers) components.set(s.local.name, f);
    }
    const d = st.type === "ExportNamedDeclaration" || st.type === "ExportDefaultDeclaration" ? st.declaration : st;
    if (d?.type === "VariableDeclaration") for (const v of d.declarations) if (v.id.type === "Identifier") visit(v.id.name, v.init);
    if (d?.type === "CallExpression") visit("", d);
  }
  const at = (n: t.Node) => ({ file, line: n.loc?.start.line ?? 1 });
  if (!list) { diag.add("error", "ROUTER", "Tableau « routes » introuvable ou non statique.", { file }); return []; }

  const out: Route[] = [];
  const read = (arr: t.ArrayExpression, base: string) => {
    for (const e of arr.elements) {
      if (e?.type !== "ObjectExpression") { if (e) diag.add("error", "ROUTER", "Route non statique.", at(e)); continue; }
      const get = (k: string) => e.properties.find((p): p is t.ObjectProperty => p.type === "ObjectProperty" && p.key.type === "Identifier" && p.key.name === k)?.value;
      const val = (n: t.Node | undefined) => { try { return n && evaluate(n, new Scope()); } catch (x) { if (x instanceof NotStatic) return undefined; throw x; } };
      const raw = val(get("path"));
      if (typeof raw !== "string") { diag.add("error", "ROUTER", "Chemin de route non statique.", at(e)); continue; }
      const p = raw.startsWith("/") ? raw : `${base}/${raw}`;
      const full = p.replace(/\/+/g, "/").replace(/(.)\/$/, "$1") || "/";
      if (full.includes("*")) { diag.add("info", "ROUTE_404", `Route ${full} ignorée : WordPress gère la page 404.`, at(e)); continue; }
      if (!supported(full)) { refuse(diag, full, at(e)); continue; }
      if (get("redirect")) { diag.add("warning", "REDIRECT", `Redirection ignorée : ${full}`, at(e)); continue; }
      const kids = strip(get("children"));
      if (kids?.type === "ArrayExpression") {
        if (get("component")) diag.add("error", "NESTED_LAYOUT", `Mise en page imbriquée non prise en charge : ${full}`, at(e), "Utiliser une seule coquille (App.vue) et des composants.");
        read(kids, full); continue;
      }
      const c = get("component");
      const f = c?.type === "Identifier" ? components.get(c.name) : c ? lazy(c) : undefined;
      if (!f) { diag.add("error", "ROUTER", `Composant de la route ${full} introuvable.`, at(e)); continue; }
      const meta = (val(get("meta")) ?? {}) as Record<string, unknown>;
      const name = val(get("name"));
      out.push({ path: full, file: f, props: val(get("props")) === true, line: e.loc?.start.line, name: typeof name === "string" ? name : undefined, title: typeof meta.title === "string" ? meta.title : undefined, description: typeof meta.description === "string" ? meta.description : undefined });
    }
  };
  read(list, "");
  return out;
}
