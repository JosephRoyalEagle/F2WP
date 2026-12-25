import fs from "node:fs";
import path from "node:path";
import type * as t from "@babel/types";
import type { Config } from "../config.ts";
import type { Diagnostics } from "../diagnostics.ts";
import { evaluate, resetBudget } from "../frontend/evaluate.ts";
import { Project } from "../frontend/modules.ts";
import { finishSite } from "../frontend/site.ts";
import { Styles } from "../frontend/styles.ts";
import type { IRNode, IRPage, IRSite } from "../ir.ts";
import { jsxHost } from "./jsx.ts";
import { libraries } from "./library.ts";
import { flatParts, ReactRenderer } from "./render.ts";

/**
 * Part du fichier d'entrée et rend ce qu'il affiche : routeur, contextes et mises en page
 * sont donc trouvés où qu'ils soient dans le projet.
 */
export async function analyzeReact(root: string, cfg: Config, diag: Diagnostics): Promise<IRSite> {
  resetBudget();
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
      if (renderer.pages) { shell = nodes; pages = renderer.pages.map(p => renderer.page(p)); }
      else { const one = renderer.single(nodes); shell = one.shell; pages = [one.page]; }
    }
  } catch (e) {
    const x = e as Error & { loc?: { line: number } };
    diag.add("error", x.loc ? "SCRIPT_SYNTAX" : "NOT_STATIC", x.message, { file: entry, line: x.loc?.line ?? 1 });
  }
  if (!pages.length && !diag.count("error")) diag.add("error", "NO_PAGES", "Aucune page trouvée.", { file: entry }, "Déclarer les pages dans <Routes> ou createBrowserRouter.");
  // « Services | Atelier Lumen » : WordPress ajoute déjà le nom du site.
  for (const p of pages) { const [head, tail] = p.title.split(/\s+[|·–—-]\s+(?=[^|·–—]*$)/); if (tail === cfg.name && head) p.title = head; }
  return finishSite({ framework: "react", project, diag, styles, shell: flatParts(shell), pages, active: renderer.active });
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
