import fs from "node:fs";
import path from "node:path";
import type * as t from "@babel/types";
import { babelParse } from "@vue/compiler-sfc";
import { ASSET } from "../ir.ts";
import { declare, evaluate, hoist, NotStatic, Scope, setStatic, type Host } from "./evaluate.ts";
import { shared } from "./browser.ts";

/** Référence vers un composant .vue ou .svelte importé. */
export class ComponentRef { readonly file: string; constructor(file: string) { this.file = file; } }

export interface Module { exports: Record<string, unknown>; scope: Scope; body: t.Statement[] }

const ASSET_EXT = /\.(png|jpe?g|gif|webp|avif|svg|ico|mp4|webm|mp3|pdf|woff2?|ttf|otf)$/i;

/** Résout et lit les fichiers du projet, sans jamais sortir de sa racine. */
export class Project {
  readonly root: string;
  /** Fichiers servis tels quels : public/, ou static/ avec SvelteKit. */
  publicDir: string;
  /** Dossiers node_modules visibles depuis le projet (lecture de CSS uniquement). */
  private readonly libs: string[] = [];
  private modules = new Map<string, Module>();
  /** Feuilles de style importées par les scripts, signalées dans l'ordre d'exécution. */
  onImport?: (spec: string, from: string, line?: number) => boolean;
  cssModule?: (file: string) => Record<string, string>;
  /** Bibliothèques dont l'adaptateur connaît l'équivalent (undefined : inconnue). */
  library?: (spec: string, name: string) => unknown;
  /** Fourni par les adaptateurs qui acceptent le JSX. */
  host?: (file: string, source: string) => Host;
  constructor(root: string) { this.root = fs.realpathSync(root); this.publicDir = path.join(this.root, "public");
    for (let d = this.root; ; d = path.dirname(d)) {
      const lib = path.join(d, "node_modules");
      if (fs.existsSync(lib)) this.libs.push(fs.realpathSync(lib));
      if (d === path.dirname(d)) break;
    }
  }

  private imports?: Record<string, unknown>;
  private aliases(): Record<string, unknown> {
    if (!this.imports) try { this.imports = (JSON.parse(fs.readFileSync(path.join(this.root, "package.json"), "utf8")) as { imports?: Record<string, unknown> }).imports ?? {}; } catch { this.imports = {}; }
    return this.imports;
  }

  allows(file: string): boolean { return [this.root, ...this.libs].some(d => file.startsWith(d + path.sep)); }

  /** Feuille de style ou police d'une bibliothèque installée (ex. bootstrap/dist/css/bootstrap.min.css). */
  packagePath(spec: string, fromScript = false): string | undefined {
    if (!/^(@[\w.-]+\/)?[\w.-]+(\/|$)/.test(spec) || spec.split("/").includes("..")) return undefined;
    for (const lib of this.libs) {
      const f = path.join(lib, spec), dir = path.dirname(f), name = path.basename(f);
      if (fs.existsSync(f) && fs.statSync(f).isFile()) return fs.realpathSync(f);
      if (fs.existsSync(path.join(f, "package.json"))) {
        const p = JSON.parse(fs.readFileSync(path.join(f, "package.json"), "utf8")) as { style?: string; main?: string };
        // Dans un script, « import "bootstrap" » charge son JavaScript ; « import "@fontsource/inter" », sa feuille.
        const style = p.main?.endsWith(".css") ? p.main : fromScript ? undefined : p.style;
        if (style && fs.existsSync(path.join(f, style))) return fs.realpathSync(path.join(f, style));
      }
      if (spec.includes("/") && fs.existsSync(dir) && fs.readdirSync(dir).some(x => new RegExp(`^_?${name.replace(/[.]/g, "\\.")}\\.(s[ac]ss|css)$`).test(x))) return f;
    }
    return undefined;
  }

  resolve(spec: string, from: string): string | undefined {
    const clean = spec.replace(/(?!^)[?#].*$/, ""); // « #lib » en tête est un alias
    let base: string;
    if (clean.startsWith("#")) {
      // Alias déclarés dans « imports » de package.json (« #lib/* » avec SvelteKit 3).
      for (const [key, to] of Object.entries(this.aliases())) {
        const target = typeof to === "string" ? to : to && typeof to === "object" ? (to as Record<string, unknown>).default : undefined;
        const [head, tail = ""] = key.split("*");
        if (typeof target !== "string" || !(key.includes("*") ? clean.startsWith(head!) && clean.endsWith(tail) : clean === key)) continue;
        const f = this.resolve(target.replace("*", clean.slice(head!.length, clean.length - tail.length)), path.join(this.root, "package.json"));
        if (f) return f;
      }
      return undefined;
    }
    if (clean.startsWith("$lib/") || clean === "$lib") return this.resolve("/src/lib" + clean.slice(4), from);
    if (clean.startsWith("@/") || clean.startsWith("~/")) base = path.join(this.root, "src", clean.slice(2));
    else if (clean.startsWith("/src/")) base = path.join(this.root, clean);
    else if (clean.startsWith("/")) base = path.join(this.publicDir, clean);
    else if (clean.startsWith(".")) base = path.resolve(path.dirname(from), clean);
    else return undefined;
    const twin = /\.js$/.test(base) ? [base.replace(/\.js$/, ".ts")] : []; // « ./x.js » peut désigner x.ts
    for (const f of [base, ...twin, ...[".ts", ".tsx", ".js", ".jsx", ".vue", ".json", "/index.ts", "/index.tsx", "/index.js", "/index.jsx"].map(e => base + e)]) {
      if (!fs.existsSync(f)) continue;
      const real = fs.realpathSync(f);
      if (!this.allows(real)) return undefined;
      if (fs.statSync(real).isFile()) return real;
    }
    return undefined;
  }

  /** Valeur d'un import : composant, ressource, donnée JSON ou module TS statique. */
  importValue(spec: string, name: string, from: string): unknown {
    const lib = this.library?.(spec, name);
    if (lib !== undefined) return lib;
    const file = this.resolve(spec, from);
    if (!file) return new NotStatic(`import « ${spec} » non analysable (bibliothèque externe ou fichier introuvable)`);
    if (/\.(vue|svelte)$/.test(file)) return name === "default" ? new ComponentRef(file) : new NotStatic(`« ${name} » : seul l'export par défaut d'un composant est pris en charge`);
    if (/\.module\.(css|s[ac]ss)$/.test(file) && this.cssModule) { const m = this.cssModule(file); return name === "default" || name === "*" ? m : m[name]; }
    if (ASSET_EXT.test(file)) return ASSET + file;
    if (file.endsWith(".json")) { const j = JSON.parse(fs.readFileSync(file, "utf8")); return name === "default" || name === "*" ? j : j[name]; }
    if (/\.[tj]sx?$/.test(file)) {
      const m = this.module(file).exports;
      if (name === "*") return Object.fromEntries(Object.entries(m).filter(([, v]) => !(v instanceof NotStatic)));
      return Object.hasOwn(m, name) ? m[name] : new NotStatic(`« ${name} » n'est pas exporté par ${spec}`);
    }
    return new NotStatic(`type de fichier non pris en charge : ${spec}`);
  }

  bindImports(st: t.ImportDeclaration, scope: Scope, from: string) {
    if (st.importKind === "type") return;
    for (const sp of st.specifiers) {
      if (st.source.value === "vue") continue; // ref, computed… gérés par l'évaluateur
      const name = sp.type === "ImportSpecifier" ? (sp.imported.type === "Identifier" ? sp.imported.name : sp.imported.value) : "default";
      if (sp.type === "ImportNamespaceSpecifier") scope.set(sp.local.name, this.importValue(st.source.value, "*", from));
      else if (sp.type !== "ImportSpecifier" || sp.importKind !== "type") scope.set(sp.local.name, this.importValue(st.source.value, name, from));
    }
  }

  /** Évalue les déclarations d'un module, sans l'exécuter. */
  module(file: string): Module { return this.modules.get(file) ?? shared(() => this.read(file)); }

  private read(file: string): Module {
    const source = fs.readFileSync(file, "utf8");
    const scope = new Scope(undefined, {}, this.host?.(file, source));
    const out: Record<string, unknown> = {};
    const mod: Module = { exports: out, scope, body: [] };
    this.modules.set(file, mod);
    mod.body = babelParse(source, { sourceType: "module", plugins: file.endsWith(".ts") ? ["typescript"] : ["typescript", "jsx"] }).program.body;
    const safe = (f: () => unknown) => { try { return f(); } catch (e) { return new NotStatic((e as Error).message); } };
    // Les imports sont exécutés avant le reste du module, dans leur ordre d'écriture.
    for (const st of mod.body) if (st.type === "ImportDeclaration" && st.importKind !== "type") {
      if (!this.onImport?.(st.source.value, file, st.loc?.start.line) && !st.specifiers.length) {
        const f = this.library?.(st.source.value, "*") === undefined ? this.resolve(st.source.value, file) : undefined;
        if (f && /\.[tj]sx?$/.test(f)) this.module(f);
      }
      this.bindImports(st, scope, file);
    }
    hoist(mod.body, scope);
    for (const st of mod.body) {
      if (st.type === "VariableDeclaration") declare(st, scope);
      else if (st.type === "ExpressionStatement") setStatic(st.expression, scope);
      else if (st.type === "ExportNamedDeclaration") {
        const d = st.declaration;
        if (d?.type === "VariableDeclaration") {
          declare(d, scope);
          for (const v of d.declarations) if (v.id.type === "Identifier") { const n = v.id.name; out[n] = safe(() => scope.get(n)); }
        }
        if ((d?.type === "FunctionDeclaration" || d?.type === "ClassDeclaration") && d.id) { const n = d.id.name; out[n] = safe(() => scope.get(n)); }
        for (const s of st.specifiers) if (s.type === "ExportSpecifier" && s.exported.type === "Identifier")
          out[s.exported.name] = st.source ? this.importValue(st.source.value, s.local.name, file) : safe(() => scope.get(s.local.name));
      } else if (st.type === "ExportAllDeclaration") {
        const all = this.importValue(st.source.value, "*", file);
        if (all && typeof all === "object" && !(all instanceof NotStatic)) for (const [k, v] of Object.entries(all)) if (k !== "default") out[k] ??= v;
      } else if (st.type === "ExportDefaultDeclaration") {
        const d = st.declaration;
        out.default = safe(() => (d.type === "FunctionDeclaration" || d.type === "ClassDeclaration") && d.id ? scope.get(d.id.name)
          : evaluate(d.type === "FunctionDeclaration" ? { ...d, type: "FunctionExpression" } as t.FunctionExpression : d, scope));
      }
    }
    return mod;
  }
}
