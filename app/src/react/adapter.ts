import fs from "node:fs";
import path from "node:path";
import type * as t from "@babel/types";
import type { Config } from "../config.ts";
import type { Diagnostics } from "../diagnostics.ts";
import { evaluate, resetBudget } from "../frontend/evaluate.ts";
import { singlePage } from "../frontend/browser.ts";
import { crawl, isDynamic } from "../frontend/dynamic.ts";
import { Project } from "../frontend/modules.ts";
import { flatParts } from "../frontend/shell.ts";
import { finishSite } from "../frontend/site.ts";
import { Styles } from "../frontend/styles.ts";
import type { IRNode, IRPage, IRSite } from "../ir.ts";
import { jsxHost } from "./jsx.ts";
import { libraries } from "./library.ts";
import { ReactRenderer } from "./render.ts";

/**
 * Part du fichier d'entrée et rend ce qu'il affiche : routeur, contextes et mises en page
 * sont donc trouvés où qu'ils soient dans le projet.
 */
export async function analyzeReact(root: string, cfg: Config, diag: Diagnostics): Promise<IRSite> {
  resetBudget();
  singlePage(!usesRouter(root));
  const project = new Project(root), styles = new Styles(project, diag), renderer = new ReactRenderer(project, diag, styles);
  project.library = libraries(renderer);
  project.host = (file, source) => jsxHost(file, source, diag, spec => project.importValue(spec, "*", file) as Record<string, unknown>);

  let shell: IRNode[] = [], pages: IRPage[] = [];
  const entry = path.join(project.root, cfg.entry);
  if (!fs.existsSync(entry)) diag.add("error", "ENTRY", `Fichier d'entrée introuvable : ${cfg.entry}`, { file: entry }, "Indiquer son chemin dans « entry » (f2wp.config.json).");
  else try {
    const mod = project.module(entry);
    const app = rootElement(mod.body);
    if (!app) diag.add("error", "ENTRY", "Aucun appel à createRoot(…).render(…) trouvé.", { file: entry, line: 1 });
    else {
      const nodes = renderer.render(evaluate(app, mod.scope));
      if (renderer.pages) {
        shell = nodes;
        pages = renderer.pages.filter(p => !isDynamic(p.path)).map(p => renderer.page(p));
        const patterns = renderer.pages.filter(p => isDynamic(p.path)).map(p => ({ ...p, loc: p.chain.at(-1)!.loc }));
        pages.push(...crawl(patterns, shell, pages, diag, (at, p, params) => { resetBudget(); return renderer.page(p, at, params); }));
      }
      else { const one = renderer.single(nodes); shell = one.shell; pages = [one.page]; }
    }
  } catch (e) {
    const x = e as Error & { loc?: { line: number } };
    diag.add("error", x.loc ? "SCRIPT_SYNTAX" : "NOT_STATIC", x.message, { file: entry, line: x.loc?.line ?? 1 });
  }
  if (!pages.length && !diag.count("error")) diag.add("error", "NO_PAGES", "Aucune page trouvée.", { file: entry }, "Déclarer les pages dans <Routes> ou createBrowserRouter.");
  return finishSite({ framework: "react", name: cfg.name, project, diag, styles, shell: flatParts(shell), pages, active: renderer.active.map });
}

/** Sans package.json lisible, on suppose un routeur : l'adresse de la page n'est alors connue que dans les pages. */
function usesRouter(root: string): boolean {
  try { const p = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")); return Object.keys({ ...p.dependencies, ...p.devDependencies }).some(d => /router|wouter/.test(d)); }
  catch { return true; }
}

/** Argument de createRoot(…).render(…), root.render(…), hydrateRoot(el, …) ou ReactDOM.render(…, el). */
function rootElement(body: t.Statement[]): t.Node | undefined {
  for (const st of body) {
    if (st.type === "IfStatement") { const r = rootElement(st.consequent.type === "BlockStatement" ? st.consequent.body : [st.consequent]); if (r) return r; }
    const n = st.type === "ExpressionStatement" ? st.expression : st.type === "VariableDeclaration" ? st.declarations[0]?.init : undefined;
    if (n?.type !== "CallExpression" && n?.type !== "OptionalCallExpression") continue;
    const c = n.callee, name = c.type === "Identifier" ? c.name : (c.type === "MemberExpression" || c.type === "OptionalMemberExpression") && c.property.type === "Identifier" ? c.property.name : "";
    if (name === "render") return n.arguments[0];
    if (name === "hydrateRoot") return n.arguments[1];
  }
  return undefined;
}
