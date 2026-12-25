import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import postcss from "postcss";
import parser from "postcss-selector-parser";
import * as sass from "sass";
import { ASSET, type IRStyle } from "../ir.ts";
import type { Diagnostics } from "../diagnostics.ts";
import type { Project } from "./modules.ts";
import { compileTailwind } from "./tailwind.ts";

export interface StyleContext { project: Project; diag: Diagnostics; external: string[] }

/** Feuilles du site, dans l'ordre de la cascade. */
export class Styles implements StyleContext {
  readonly list: IRStyle[] = [];
  readonly external: string[] = [];
  readonly project: Project;
  readonly diag: Diagnostics;
  private modules = new Map<string, Record<string, string>>();
  private names = new Set<string>();
  constructor(project: Project, diag: Diagnostics) {
    this.project = project; this.diag = diag;
    project.onImport = (spec, from, line) => this.addImport(spec, from, line);
    project.cssModule = file => this.cssModule(file);
  }

  add(css: string, file: string, dirs: string[] = []) { this.list.push({ file, css: resolveCss(css, file, this, dirs) }); }

  /** Feuille importée depuis un script. Renvoie false si l'import n'est pas un style. */
  addImport(spec: string, from: string, line?: number): boolean {
    const at = { file: from, line };
    if (/\.(less|styl(us)?)(\?|$)/.test(spec)) { this.diag.add("error", "CSS_PREPROCESSOR", `Style non pris en charge : ${spec}`, at, "Utiliser CSS, Sass ou Tailwind."); return true; }
    const f = this.project.resolve(spec, from) ?? this.project.packagePath(spec, true);
    if (!f || !/\.(css|s[ac]ss)$/.test(f)) {
      if (/\.(css|s[ac]ss)$/.test(spec)) { this.diag.add("error", "CSS_IMPORT", `Feuille introuvable : ${spec}`, at, /^[\w@](?!\/)/.test(spec) ? "Lancer npm install dans le projet, F2WP lit la bibliothèque installée." : undefined); return true; }
      return false;
    }
    if (CSS_MODULE.test(f)) { this.cssModule(f); return true; }
    if (this.list.some(s => s.file === f)) return true;
    const { css, dirs } = this.read(f);
    this.add(css, f, dirs);
    return true;
  }

  private read(f: string): { css: string; dirs: string[] } {
    const lang = f.split(".").pop()!, source = fs.readFileSync(f, "utf8");
    return lang === "css" ? { css: source, dirs: [] } : compileSass(source, f, lang, this);
  }

  /** CSS Modules : chaque classe reçoit le nom du fichier en préfixe. Renvoie { nom local: classes }. */
  cssModule(file: string): Record<string, string> {
    const hit = this.modules.get(file);
    if (hit) return hit;
    const map: Record<string, string> = {};
    this.modules.set(file, map);
    let name = path.basename(file).replace(CSS_MODULE, "").replace(/[^\w-]/g, "-");
    for (let i = 2, base = name; this.names.has(name); i++) name = `${base}-${i}`;
    this.names.add(name);
    const { css, dirs } = this.read(file);
    let root: postcss.Root;
    try { root = postcss.parse(css, { from: file }); }
    catch (e) { this.diag.add("error", "CSS_SYNTAX", (e as postcss.CssSyntaxError).reason ?? String(e), { file, line: (e as postcss.CssSyntaxError).line }); return map; }
    const frames = new Set<string>();
    root.walkAtRules(/keyframes$/, r => { frames.add(r.params); r.params = `${name}_${r.params}`; });
    root.walkRules(r => {
      if (r.parent?.type === "atrule" && /keyframes$/.test((r.parent as postcss.AtRule).name)) return;
      r.selector = parser(list => list.each(s => this.localize(s, name, map))).processSync(r.selector);
    });
    root.walkDecls(d => {
      if (/^animation(-name)?$/.test(d.prop)) d.value = d.value.replace(/[\w-]+/g, w => frames.has(w) ? `${name}_${w}` : w);
      if (d.prop !== "composes") return;
      const [, list = "", from] = d.value.match(/^(.*?)(?:\s+from\s+(.+))?$/) ?? [];
      const target = from && from !== "global" ? this.project.resolve(from.replace(/["']/g, ""), file) : undefined;
      if (from && from !== "global" && !target) this.diag.add("error", "CSS_IMPORT", `composes : fichier introuvable ${from}`, { file, line: d.source?.start?.line });
      const other = target ? this.cssModule(target) : map;
      const added = list.split(/\s+/).map(c => from === "global" ? c : other[c] ?? (map[c] = `${name}_${c}`));
      for (const m of (d.parent as postcss.Rule).selector.matchAll(/\.([\w-]+)/g)) for (const k of Object.keys(map)) if (map[k]!.split(" ")[0] === m[1]) map[k] += " " + added.join(" ");
      d.remove();
    });
    this.add(root.toString(), file, dirs);
    return map;
  }

  private localize(s: parser.Selector, name: string, map: Record<string, string>) {
    let global = false;
    for (const n of [...s.nodes]) {
      if (n.type === "pseudo" && (n.value === ":global" || n.value === ":local")) {
        if (!n.nodes.length) { global = n.value === ":global"; n.remove(); continue; }
        if (n.value === ":local") n.nodes.forEach(x => this.localize(x, name, map));
        n.replaceWith(...n.nodes.flatMap(x => x.nodes) as never[]);
      } else if (n.type === "pseudo") n.nodes.forEach(x => this.localize(x, name, map));
      else if (n.type === "class" && !global) { const local = n.value; map[local] ??= `${name}_${local}`; n.value = `${name}_${local}`; }
    }
    const first = s.first as parser.Node | undefined;
    if (first) first.spaces.before = "";
  }

  /** Tailwind a besoin des classes réellement rendues : à appeler après le rendu de toutes les pages. */
  async finish(classes: string[]) { await compileTailwind(this.list, classes, this); }
}
const CSS_MODULE = /\.module\.(css|s[ac]ss)$/;

/** Compile Sass en CSS. Sass n'exécute aucun code du projet. */
export function compileSass(source: string, file: string, lang: string, ctx: StyleContext, firstLine = 1): { css: string; dirs: string[] } {
  const { project, diag } = ctx;
  try {
    const r = sass.compileString(source, {
      syntax: lang === "sass" ? "indented" : "scss", url: pathToFileURL(file), logger: sass.Logger.silent, style: "expanded",
      importers: [{
        findFileUrl(spec, { containingUrl }) {
          const s = spec.replace(/^~(?!\/)/, "");
          const base = /^[@~]\//.test(s) ? path.join(project.root, "src", s.slice(2)) : s.startsWith("/") ? path.join(project.root, s)
            : path.resolve(path.dirname(containingUrl ? fileURLToPath(containingUrl) : file), s);
          const dir = path.dirname(base), name = path.basename(base);
          const local = fs.existsSync(dir) && fs.readdirSync(dir).some(f => [name, "_" + name].some(n => f === n || f.startsWith(n + ".")));
          const found = local ? base : project.packagePath(s);
          return found ? pathToFileURL(found) : null;
        },
      }],
    });
    const dirs = r.loadedUrls.filter(u => u.protocol === "file:").map(u => fileURLToPath(u));
    const outside = dirs.find(f => !project.allows(f));
    if (outside) { diag.add("error", "SASS", `Fichier Sass hors du projet : ${outside}`, { file }); return { css: "", dirs: [] }; }
    return { css: r.css, dirs: [...new Set(dirs.map(f => path.dirname(f)))] };
  } catch (e) {
    const x = e as sass.Exception;
    diag.add("error", "SASS", (x.sassMessage ?? x.message).split("\n")[0]!, { file, line: x.span?.url && x.span.url.href !== pathToFileURL(file).href ? undefined : (x.span?.start.line ?? 0) + firstLine },
      /Undefined (variable|mixin)/.test(x.message) ? "Charger le fichier avec « @use » dans ce style : l'option additionalData de Vite n'est pas lue." : undefined);
    return { css: "", dirs: [] };
  }
}

/** Intègre les @import locaux et résout les url() vers des ressources du projet. */
export function resolveCss(css: string, file: string, ctx: StyleContext, dirs: string[] = [], stack: string[] = []): string {
  const { project, diag, external } = ctx;
  let root: postcss.Root;
  try { root = postcss.parse(css, { from: file }); }
  catch (e) { diag.add("error", "CSS_SYNTAX", (e as postcss.CssSyntaxError).reason ?? String(e), { file, line: (e as postcss.CssSyntaxError).line }); return ""; }
  const at = (n: postcss.Node) => ({ file, line: n.source?.start?.line });
  const find = (u: string) => project.resolve(u, file) ?? project.resolve("./" + u, file)
    ?? dirs.map(d => project.resolve(/^[./]/.test(u) ? u : "./" + u, path.join(d, "x"))).find(Boolean) ?? project.packagePath(u.replace(/^~/, ""));

  root.walkAtRules("charset", r => { r.remove(); });
  root.walkAtRules("import", r => {
    const m = r.params.match(/^(?:url\(\s*)?["']?([^"')\s]+)["']?\s*\)?\s*(.*)$/);
    const spec = m?.[1] ?? "";
    if (/^(https?:)?\/\//.test(spec)) { external.push(spec); r.remove(); return; }
    if (/^tailwindcss(\/|$)/.test(spec)) return;
    const target = find(spec);
    if (!target) { diag.add("error", "CSS_IMPORT", `@import introuvable : ${spec}`, at(r), /^[\w@]/.test(spec) ? "Pour une bibliothèque, lancer npm install dans le projet." : undefined); r.remove(); return; }
    if (stack.includes(target)) { r.remove(); return; }
    let nodes: postcss.ChildNode[] = postcss.parse(resolveCss(fs.readFileSync(target, "utf8"), target, ctx, [], [...stack, file])).nodes;
    let rest = m![2]!.trim();
    const layer = rest.match(/^layer(?:\(([^)]*)\))?\s*/);
    if (layer) rest = rest.slice(layer[0].length);
    if (rest) nodes = [postcss.atRule({ name: "media", params: rest, nodes })];
    if (layer) nodes = [postcss.atRule({ name: "layer", params: layer[1] ?? "f2wp-anonyme", nodes })];
    r.replaceWith(nodes);
  });
  root.walkDecls(d => {
    if (/v-bind\(/.test(d.value)) diag.add("error", "CSS_VBIND", "v-bind() dans le CSS n'est pas pris en charge.", at(d), "Utiliser une classe ou une variable CSS.");
    if (!d.value.includes("url(")) return;
    d.value = d.value.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')]*))\s*\)/g, (all, a?: string, b?: string, c?: string) => {
      const u = (a ?? b ?? c ?? "").trim();
      if (!u || /^(data:|https?:|\/\/|#|asset:)/.test(u)) return all;
      const f = find(u);
      if (!f) { diag.add("error", "ASSET_MISSING", `Ressource CSS introuvable : ${u}`, at(d)); return all; }
      return `url("${ASSET}${f}")`;
    });
  });
  root.walkComments(c => { if (/sourceMappingURL/.test(c.text)) c.remove(); });
  return root.toString();
}
