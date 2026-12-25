/**
 * Tailwind 3 et 4, avec les compilateurs officiels embarqués dans F2WP.
 * La configuration du projet est lue de façon statique, jamais exécutée.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type * as t from "@babel/types";
import { babelParse } from "@vue/compiler-sfc";
import postcss from "postcss";
import { compile } from "tailwindcss";
import tailwind3 from "tailwindcss3";
import type { IRStyle } from "../ir.ts";
import { evaluate, hasClosure, Scope } from "./evaluate.ts";
import { resolveCss, type StyleContext } from "./styles.ts";

const DIRECTIVE = /@(tailwind|apply|theme|utility|reference|custom-variant|variant|plugin|config|source)\b|@import\s+(url\()?["']?tailwindcss|[\s:(,]theme\(|--(spacing|alpha)\(/;
export const usesTailwind = (css: string) => DIRECTIVE.test(css);

const req = createRequire(import.meta.url);
const DIR = { 3: path.dirname(req.resolve("tailwindcss3/package.json")), 4: path.dirname(req.resolve("tailwindcss/package.json")) };

function version(root: string, css: string): 3 | 4 {
  try {
    const p = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as Record<string, Record<string, string> | undefined>;
    const v = (p.devDependencies?.tailwindcss ?? p.dependencies?.tailwindcss)?.match(/\d+/)?.[0];
    if (v) return +v >= 4 ? 4 : 3;
  } catch { /* pas de package.json : on se fie à la syntaxe */ }
  return /@tailwind\s+(base|components)/.test(css) ? 3 : 4;
}

/** Lit une configuration JS/TS (ESM ou CommonJS) sans l'exécuter. */
function readConfig(file: string, major: 3 | 4, ctx: StyleContext): Record<string, unknown> {
  const fail = (m: string, line?: number, hint?: string) => { ctx.diag.add("error", "TAILWIND_CONFIG", m, { file, line }, hint); return {}; };
  const scope = new Scope();
  const lib = (spec: string): unknown => {
    const name = spec.match(/^tailwindcss\/(defaultTheme|colors)(\.js)?$/)?.[1];
    if (!name) return undefined;
    const m = req(path.join(DIR[major], major === 3 ? `${name}.js` : `dist/${name === "colors" ? "colors" : "default-theme"}.js`)) as { default?: object };
    // Copie en données simples : les couleurs obsolètes de la v3 sont des accesseurs bavards.
    const src = (m.default ?? m) as object;
    return Object.fromEntries(Object.entries(Object.getOwnPropertyDescriptors(src)).filter(([, d]) => "value" in d).map(([k, d]) => [k, d.value]));
  };
  const required = (n: t.Node | null | undefined) => n?.type === "CallExpression" && n.callee.type === "Identifier" && n.callee.name === "require" && n.arguments[0]?.type === "StringLiteral" ? n.arguments[0].value : undefined;
  let node: t.Node | undefined;
  for (const st of babelParse(fs.readFileSync(file, "utf8"), { sourceType: "module", plugins: ["typescript"] }).program.body) {
    if (st.type === "ImportDeclaration") for (const s of st.specifiers) { const v = lib(st.source.value); if (v) scope.set(s.local.name, v); else if (st.source.value.startsWith(".")) scope.set(s.local.name, ctx.project.importValue(st.source.value, s.type === "ImportSpecifier" && s.imported.type === "Identifier" ? s.imported.name : "default", file)); }
    if (st.type === "VariableDeclaration") for (const d of st.declarations) {
      const spec = required(d.init);
      if (d.id.type !== "Identifier") continue;
      if (spec) { const v = lib(spec); if (v) scope.set(d.id.name, v); continue; }
      const init = unwrap(d.init);
      if (init?.type === "ObjectExpression" && !node) { node = init; scope.set("\0" + d.id.name, init); }
      try { scope.set(d.id.name, evaluate(d.init, scope)); } catch { /* signalé si utilisé */ }
    }
    let out: t.Node | undefined;
    if (st.type === "ExportDefaultDeclaration") out = unwrap(st.declaration);
    if (st.type === "ExpressionStatement" && st.expression.type === "AssignmentExpression" && st.expression.left.type === "MemberExpression" && st.expression.left.object.type === "Identifier" && st.expression.left.object.name === "module") out = unwrap(st.expression.right);
    if (out?.type === "Identifier") out = scope.has("\0" + out.name) ? scope.get("\0" + out.name) as t.Node : undefined;
    if (out) node = out;
  }
  if (node?.type !== "ObjectExpression") return fail("Configuration Tailwind non statique.", node?.loc?.start.line, "Exporter directement un objet.");
  const out: Record<string, unknown> = {};
  for (const p of node.properties) {
    const line = p.loc?.start.line;
    if (p.type !== "ObjectProperty" || p.key.type !== "Identifier") { fail("Propriété de configuration non statique.", line); continue; }
    if (p.key.name === "content") continue; // F2WP fournit lui-même les classes utilisées
    if (p.key.name === "plugins") {
      if (p.value.type !== "ArrayExpression" || p.value.elements.length) fail("Les plugins Tailwind ne sont pas pris en charge.", line, "Retirer le plugin et écrire les styles nécessaires en CSS.");
      continue;
    }
    try {
      const v = evaluate(p.value, scope);
      if (hasClosure(v)) fail(`« ${p.key.name} » contient une fonction.`, line, "Écrire les valeurs directement.");
      else out[p.key.name] = v;
    } catch (e) { fail(`« ${p.key.name} » : ${(e as Error).message}.`, line); }
  }
  return out;
}
const unwrap = (n: t.Node | null | undefined): t.Node | undefined => n?.type === "TSSatisfiesExpression" || n?.type === "TSAsExpression" ? unwrap(n.expression) : n ?? undefined;

export async function compileTailwind(styles: IRStyle[], classes: string[], ctx: StyleContext): Promise<void> {
  const todo = styles.filter(s => usesTailwind(s.css));
  if (!todo.length) return;
  const major = version(ctx.project.root, todo.map(s => s.css).join("\n"));
  const fail = (s: IRStyle, e: unknown) => { ctx.diag.add("error", "TAILWIND", (e as Error).message.split("\n")[0]!, { file: s.file }); s.css = ""; };

  if (major === 3) {
    const file = ["js", "ts", "cjs", "mjs"].map(x => path.join(ctx.project.root, `tailwind.config.${x}`)).find(fs.existsSync);
    const config = { ...(file ? readConfig(file, 3, ctx) : {}), content: [{ raw: classes.map(c => `"${c}"`).join(" "), extension: "html" }] };
    for (const s of todo) try {
      const css = s.css.replace(/@import\s+["']tailwindcss\/(base|components|utilities)["']\s*;/g, "@tailwind $1;");
      s.css = (await postcss([tailwind3(config as never)]).process(css, { from: undefined })).css;
    } catch (e) { fail(s, e); }
    return;
  }
  for (const s of todo) try {
    const compiler = await compile(s.css.replace(/@tailwind\s+(base|components)\s*;/g, ""), {
      base: path.dirname(s.file), from: s.file,
      async loadStylesheet(id, base) {
        const own = id === "tailwindcss" ? "index.css" : id.match(/^tailwindcss\/((?:theme|preflight|utilities|index)(?:\.css)?)$/)?.[1];
        if (own) { const f = path.join(DIR[4], own.endsWith(".css") ? own : own + ".css"); return { path: f, base: DIR[4], content: fs.readFileSync(f, "utf8") }; }
        const local = base === DIR[4] ? path.join(DIR[4], id) : undefined;
        if (local && path.dirname(local) === DIR[4]) return { path: local, base, content: fs.readFileSync(local, "utf8") };
        const f = ctx.project.resolve(id, path.join(base, "x.css"));
        if (!f) throw new Error(`Feuille introuvable : ${id}`);
        return { path: f, base: path.dirname(f), content: resolveCss(fs.readFileSync(f, "utf8"), f, ctx) };
      },
      async loadModule(id, base, hint) {
        const f = hint === "config" ? ctx.project.resolve(id, path.join(base, "x.css")) : undefined;
        if (!f) throw new Error(`Plugin Tailwind non pris en charge : ${id}`);
        return { path: f, base: path.dirname(f), module: readConfig(f, 4, ctx) as never };
      },
    });
    s.css = compiler.build(classes);
  } catch (e) { fail(s, e); }
}
