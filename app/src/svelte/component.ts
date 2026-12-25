/** Rend un composant Svelte dans son état initial, en HTML statique (IR). */
import fs from "node:fs";
import path from "node:path";
import type * as t from "@babel/types";
import { babelParse } from "@vue/compiler-sfc";
import { parse, type AST } from "svelte/compiler";
import type { Diagnostics } from "../diagnostics.ts";
import { hasChannel, replacedByForm } from "../forms.ts";
import { visit } from "../frontend/browser.ts";
import type { Params } from "../frontend/dynamic.ts";
import { bind, Closure, declare, evaluate, execute, hoist, Native, NotStatic, parseExpression, Scope, type Host } from "../frontend/evaluate.ts";
import { classes, hasSlot, kebab, resolveAssets } from "../frontend/html.ts";
import { ComponentRef, type Project } from "../frontend/modules.ts";
import { appearance } from "../frontend/observe.ts";
import { PartNames } from "../frontend/shell.ts";
import { compileSass, type Styles } from "../frontend/styles.ts";
import type { IRElement, IRNode, Loc } from "../ir.ts";
import { EFFECTS, noop, special } from "./library.ts";
import { scopeCss } from "./style.ts";

type Fragment = AST.Fragment;
type Node = Fragment["nodes"][number];
type Attr = AST.Attribute | AST.SpreadAttribute | AST.Directive | AST.AttachTag;
interface Range { start: number; end: number }
interface Component { file: string; name: string; source: string; body: t.Statement[]; module: t.Statement[]; line: number; moduleLine: number; fragment: Fragment; scopeClass?: string }
type Slot = (props: Record<string, unknown>) => IRNode[];
interface Ctx { comp: Component; slots: Record<string, Slot> }
/** Résultat d'un snippet, prêt à afficher par {@render}. */
class Rendered { readonly nodes: IRNode[]; constructor(nodes: IRNode[]) { this.nodes = nodes; } }

/** Chemin utilisé quand la page affichée n'est pas connue : aucune page ne lui est égale. */
export const NO_PATH = "/\u0000";

export class SvelteRenderer {
  readonly styles: Styles;
  readonly scopeNames = new Set<string>();
  /** true pendant le rendu de la coquille : chaque composant y devient une zone partagée. */
  shell = false;
  head: { title?: string; description?: string } = {};
  contexts = new Map<unknown, unknown>();
  readonly pageState: { url: Record<string, unknown>; route: { id: string }; params: Params; data: unknown; status: number; error: null; form: null; state: object } =
    { url: {}, route: { id: "" }, params: {}, data: {}, status: 200, error: null, form: null, state: {} };
  private parts = new PartNames();
  private cache = new Map<string, Component>();
  private depth = 0;
  /** Dans un formulaire dont le thème assure l'envoi. */
  private form = false;
  private ids = 0;
  private project: Project; private diag: Diagnostics;
  constructor(project: Project, diag: Diagnostics, styles: Styles) { this.project = project; this.diag = diag; this.styles = styles; this.visit(NO_PATH); }

  /** Change la page vue par $app/state et $app/stores. */
  visit(p: string, data: unknown = {}, params: Params = {}) {
    this.pageState.params = params; visit(p === NO_PATH ? undefined : p);
    Object.assign(this.pageState.url, { pathname: p, href: p, search: "", hash: "", origin: "", searchParams: {} });
    this.pageState.route.id = p; this.pageState.data = data;
    this.parts = new PartNames(); this.ids = 0;
  }

  /** Règles propres à Svelte pour l'évaluateur. */
  host(file: string): Host {
    return {
      file,
      load: spec => this.project.importValue(spec, "*", file) as Record<string, unknown>,
      resolve: special,
      skips: n => n.type === "CallExpression" && EFFECTS.test(calleeName(n.callee)),
    };
  }

  load(file: string): Component {
    const hit = this.cache.get(file);
    if (hit) return hit;
    const source = fs.readFileSync(file, "utf8"), name = path.basename(file, ".svelte").replace(/^\+/, "");
    const comp: Component = { file, name, source, body: [], module: [], line: 1, moduleLine: 1, fragment: { type: "Fragment", nodes: [] } as unknown as Fragment };
    this.cache.set(file, comp);
    const lineAt = (i: number) => source.slice(0, i).split("\n").length;

    // Scripts et styles sont retirés (à longueur égale) : F2WP les lit lui-même, Sass et TypeScript compris.
    const styles: { attrs: string; css: string; line: number }[] = [];
    let ts = false;
    const blank = (s: string) => s.replace(/[^\n]/g, " ");
    const template = source.replace(/<!--[\s\S]*?-->|<(script|style)\b((?:"[^"]*"|'[^']*'|[^>"'])*)>([\s\S]*?)<\/\1\s*>/g, (all, tag: string | undefined, attrs: string, code: string, at: number) => {
      if (!tag) return blank(all);
      const line = lineAt(at + all.indexOf(">", tag.length + 1 + attrs.length));
      if (tag === "style") styles.push({ attrs, css: code, line });
      else {
        ts ||= /\blang=["']?ts/.test(attrs);
        const inModule = /\bmodule\b/.test(attrs);
        try { comp[inModule ? "module" : "body"] = babelParse(code, { sourceType: "module", plugins: ["typescript", "topLevelAwait"], errorRecovery: false }).program.body; }
        catch (e) { const x = e as Error & { loc?: { line: number } }; this.diag.add("error", "SCRIPT_SYNTAX", x.message, { file, line: line + (x.loc?.line ?? 1) - 1 }); }
        comp[inModule ? "moduleLine" : "line"] = line;
      }
      return blank(all);
    });
    // « lang="ts" » autorise le TypeScript dans le template ; la balise est ajoutée à la fin pour garder les positions.
    try { comp.fragment = parse(template + (ts ? '<script lang="ts"></script>' : ""), { modern: true, filename: file }).fragment; }
    catch (e) { const x = e as Error & { start?: { line: number } }; this.diag.add("error", "SVELTE_SYNTAX", x.message.split("\n")[0]!, { file, line: x.start?.line ?? 1 }); }

    // Même ordre que Vite : le CSS des composants importés précède celui du parent.
    for (const st of [...comp.module, ...comp.body]) if (st.type === "ImportDeclaration" && st.importKind !== "type") {
      const f = this.project.resolve(st.source.value, file);
      if (f?.endsWith(".svelte")) this.load(f);
      else this.styles.addImport(st.source.value, file, (st.loc?.start.line ?? 1) + comp.line - 1);
    }
    for (const s of styles) {
      const lang = s.attrs.match(/\blang=["']?([\w-]+)/)?.[1], at = { file, line: s.line };
      if (lang && !["css", "postcss", "pcss", "scss", "sass"].includes(lang)) { this.diag.add("error", "CSS_PREPROCESSOR", `<style lang="${lang}"> n'est pas pris en charge.`, at, "Utiliser CSS, Sass ou Tailwind."); continue; }
      const { css, dirs } = lang === "scss" || lang === "sass" ? compileSass(s.css, file, lang, this.styles, s.line) : { css: s.css, dirs: [] };
      if (!css.trim()) continue;
      const base = "s-" + (kebab(name) === "page" || kebab(name) === "layout" ? `${kebab(path.basename(path.dirname(file)).replace(/[^\w-]/g, "") || "racine")}-${kebab(name)}` : kebab(name));
      let c = base;
      for (let i = 2; this.scopeNames.has(c); i++) c = `${base}-${i}`;
      this.scopeNames.add(c); comp.scopeClass = c;
      try { this.styles.add(scopeCss(css, c), file, dirs); }
      catch (e) { const x = e as Error & { reason?: string; line?: number }; this.diag.add("error", "CSS_SYNTAX", x.reason ?? x.message, { file, line: s.line + (x.line ?? 1) - 1 }); }
    }
    return comp;
  }

  // ─── Script ───
  private script(comp: Component, attrs: Record<string, unknown>, slots: Record<string, Slot>): Scope {
    const { file } = comp;
    const outer = new Scope(undefined, {}, this.host(file));
    for (const st of [...comp.module, ...comp.body]) if (st.type === "ImportDeclaration") this.project.bindImports(st, outer, file);
    this.statements(comp, comp.module, comp.moduleLine, outer);

    const props = { ...attrs };
    const scope = new Scope(outer);
    const declared = new Set<string>();
    scope.set("$props", new Native(() => props, { id: new Native(() => `f2wp-id-${++this.ids}`) }));
    scope.set("$$props", props);
    scope.set("$$slots", Object.fromEntries(Object.keys(slots).map(k => [k, true])));
    // Svelte 4 : « export let titre = … » et « export { classe as class } ».
    const renamed = new Map<string, string>();
    for (const st of comp.body) if (st.type === "ExportNamedDeclaration" && !st.source)
      for (const s of st.specifiers) if (s.type === "ExportSpecifier") renamed.set(s.local.name, s.exported.type === "Identifier" ? s.exported.name : s.exported.value);
    const body = comp.body.map(st => st.type === "ExportNamedDeclaration" && st.declaration ? st.declaration : st);
    for (const st of comp.body) if (st.type === "ExportNamedDeclaration" && st.declaration?.type === "VariableDeclaration" && st.declaration.kind === "let")
      for (const d of st.declaration.declarations) if (d.id.type === "Identifier") renamed.set(d.id.name, d.id.name);
    for (const n of renamed.values()) declared.add(n);
    scope.set("$$restProps", Object.fromEntries(Object.entries(props).filter(([k]) => !declared.has(k))));
    this.statements(comp, body, comp.line, scope, (name) => { const p = renamed.get(name); return p !== undefined && props[p] !== undefined ? { value: props[p] } : undefined; });
    return scope;
  }

  private statements(comp: Component, body: t.Statement[], line: number, scope: Scope, given: (name: string) => { value: unknown } | undefined = () => undefined) {
    const at = (n: t.Node) => ({ file: comp.file, line: (n.loc?.start.line ?? 1) + line - 1 });
    const ignored = (n: t.Node, e: unknown) => this.diag.add("warning", "INTERACTION", `Instruction ignorée à la conversion : ${(e as Error).message}.`, at(n), "Calculer la valeur directement dans sa déclaration.");
    const reactive: t.LabeledStatement[] = [];
    hoist(body, scope);
    for (const st of body) switch (st.type) {
      case "VariableDeclaration":
        for (const d of st.declarations) {
          const v = d.id.type === "Identifier" ? given(d.id.name) : undefined;
          if (v) scope.set((d.id as t.Identifier).name, v.value); else declare({ ...st, declarations: [d] }, scope);
        }
        break;
      case "ExpressionStatement": {
        const e = st.expression;
        if (e.type === "CallExpression" && EFFECTS.test(calleeName(e.callee))) { this.fetches(comp, e, line, at(st)); break; }
        try { if (e.type === "CallExpression") evaluate(e, scope); else execute(st, scope); } catch (x) { ignored(st, x); }
        break;
      }
      case "LabeledStatement": if (st.label.name === "$") reactive.push(st); break;
      case "IfStatement": case "BlockStatement": case "SwitchStatement": try { execute(st, scope); } catch (x) { ignored(st, x); } break;
      case "ForStatement": case "ForOfStatement": case "ForInStatement": case "WhileStatement": case "TryStatement": ignored(st, new Error("boucle ou bloc non analysable")); break;
    }
    // Svelte 4 : « $: double = n * 2 », évalué après les déclarations.
    for (const { body: b } of reactive) {
      if (b.type === "ExpressionStatement" && b.expression.type === "AssignmentExpression" && b.expression.operator === "=" && /Identifier|Pattern/.test(b.expression.left.type)) {
        const { left, right } = b.expression;
        declare({ type: "VariableDeclaration", kind: "let", declarations: [{ type: "VariableDeclarator", id: left, init: right }] } as unknown as t.VariableDeclaration, scope);
      } else if (!(b.type === "ExpressionStatement" && b.expression.type === "CallExpression")) try { execute(b, scope); } catch (x) { ignored(b, x); }
    }
  }

  private fetches(comp: Component, n: t.Node, line: number, at: Loc) {
    const code = comp.source.split("\n").slice(line + (n.loc?.start.line ?? 1) - 2, line + (n.loc?.end.line ?? 1) - 1).join("\n");
    if (/\b(fetch|axios|XMLHttpRequest)\b/.test(code)) this.diag.add("warning", "DATA_FETCH", "Des données sont chargées après l'affichage : elles ne sont pas exportées.", at, "Placer les données dans un fichier local (src/lib/data.ts).");
  }

  // ─── Rendu ───
  render(file: string, attrs: Record<string, unknown> = {}, slots: Record<string, Slot> = {}): IRNode[] {
    if (this.depth > 60) { this.diag.add("error", "RECURSION", "Composant récursif ou imbrication trop profonde.", { file, line: 1 }); return []; }
    const comp = this.load(file), before = this.contexts;
    this.contexts = new Map(before);
    this.depth++;
    try { return this.fragment(comp.fragment, { comp, slots }, this.script(comp, attrs, slots)); }
    finally { this.depth--; this.contexts = before; }
  }

  private at(ctx: Ctx, n: Range): Loc { return { file: ctx.comp.file, line: ctx.comp.source.slice(0, n.start).split("\n").length }; }
  private code(ctx: Ctx, n: Range) { return ctx.comp.source.slice(n.start, n.end); }

  private eval(ctx: Ctx, n: unknown, scope: Scope): unknown {
    const r = n as Range, code = this.code(ctx, r);
    try { return evaluate(parseExpression(code), scope); }
    catch (e) {
      const x = e as NotStatic;
      this.diag.add("error", "NOT_STATIC", `« ${code.trim().replace(/\s+/g, " ").slice(0, 80)} » : ${x.message}.`, this.at(ctx, r), "Le contenu doit être connu à la compilation : constante, fichier de données local ou prop.");
      return undefined;
    }
  }
  private bindAt(ctx: Ctx, n: unknown, v: unknown, scope: Scope) {
    const fn = parseExpression(`(${this.code(ctx, n as Range)}) => 0`) as t.ArrowFunctionExpression;
    bind(fn.params[0]!, v, scope);
  }

  private fragment(f: Fragment | null | undefined, ctx: Ctx, parent: Scope, pre = false): IRNode[] {
    if (!f) return [];
    const scope = new Scope(parent), out: IRNode[] = [];
    const nodes = f.nodes.filter(n => n.type !== "Comment");
    for (const n of nodes) if (n.type === "SnippetBlock") this.snippet(n, ctx, scope);
    nodes.forEach((n, i) => {
      if (n.type !== "Text") { out.push(...this.node(n, ctx, scope, pre)); return; }
      let v = n.data;
      if (!pre) {
        v = v.replace(/[ \t\r\n]+/g, " ");
        // Svelte retire les espaces au début et à la fin d'un élément ou d'un bloc.
        if (i === 0) v = v.trimStart();
        if (i === nodes.length - 1) v = v.trimEnd();
      }
      if (v) out.push({ type: "text", value: v });
    });
    return out;
  }

  private snippet(n: AST.SnippetBlock, ctx: Ctx, scope: Scope) {
    scope.set(n.expression.name, new Native((...args) => {
      const s = new Scope(scope);
      n.parameters.forEach((p, i) => this.bindAt(ctx, p, args[i], s));
      return new Rendered(this.fragment(n.body, ctx, s));
    }));
  }

  private node(n: Node, ctx: Ctx, scope: Scope, pre: boolean): IRNode[] {
    const at = this.at(ctx, n);
    switch (n.type) {
      case "ExpressionTag": {
        const v = this.eval(ctx, n.expression, scope);
        if (v === null || v === undefined || v === "") return [];
        if (typeof v === "object") { this.diag.add("error", "NOT_STATIC", "Un objet ne peut pas être affiché : choisir une de ses propriétés.", at); return []; }
        return [{ type: "text", value: String(v) }];
      }
      case "HtmlTag": return [{ type: "raw", html: String(this.eval(ctx, n.expression, scope) ?? ""), loc: at }];
      case "ConstTag": {
        for (const d of (n.declaration as unknown as { declarations: { id: Range; init: Range }[] }).declarations) this.bindAt(ctx, d.id, this.eval(ctx, d.init, scope), scope);
        return [];
      }
      case "RenderTag": {
        const v = this.eval(ctx, n.expression, scope);
        if (v instanceof Rendered) return v.nodes;
        if (v !== undefined && v !== null) this.diag.add("error", "NOT_STATIC", "{@render} attend un snippet.", at);
        return [];
      }
      case "IfBlock": {
        const v = this.eval(ctx, n.test, scope);
        const test = this.code(ctx, n.test as unknown as Range);
        if (!v && /\bis[A-Z]|open|show|visible/i.test(test)) this.diag.add("info", "HIDDEN_CONTENT", `Contenu masqué à l'état initial, non exporté : ${test.slice(0, 80)}.`, at);
        return this.fragment(v ? n.consequent : n.alternate, ctx, scope, pre);
      }
      case "EachBlock": {
        const src = this.eval(ctx, n.expression, scope) as { length?: number } | unknown[] | null | undefined;
        const list = Array.isArray(src) ? src : typeof src === "string" ? [...src] : src && typeof src === "object" && "length" in src ? Array.from({ length: Math.min(Number(src.length), 1000) }) : [];
        if (!list.length) return this.fragment(n.fallback, ctx, scope, pre);
        return list.flatMap((v, i) => {
          const s = new Scope(scope);
          if (n.context) this.bindAt(ctx, n.context, v, s);
          if (n.index) s.set(n.index, i);
          return this.fragment(n.body, ctx, s, pre);
        });
      }
      case "AwaitBlock": {
        this.diag.add("warning", "DATA_FETCH", "{#await} : seul le contenu d'attente est exporté.", at, "Placer les données dans un fichier local (src/lib/data.ts).");
        return this.fragment(n.pending, ctx, scope, pre);
      }
      case "KeyBlock": return this.fragment(n.fragment, ctx, scope, pre);
      case "SvelteBoundary": case "SvelteFragment": return this.fragment(n.fragment, ctx, scope, pre);
      case "SvelteHead": this.readHead(n.fragment, ctx, scope); return [];
      case "SlotElement": {
        const { name = "default", ...props } = this.attributes(n.attributes, ctx, scope, false);
        const s = ctx.slots[String(name)];
        return s ? s(props) : this.fragment(n.fragment, ctx, scope, pre);
      }
      case "Component": case "SvelteComponent": case "SvelteSelf": return this.component(n, ctx, scope);
      case "SvelteElement": {
        const tag = this.eval(ctx, n.tag, scope);
        return tag ? this.element(String(tag), n, ctx, scope, pre) : [];
      }
      case "RegularElement": return this.element(n.name, n, ctx, scope, pre);
      // Écouteurs de la fenêtre, options et débogage : rien à afficher.
      case "SvelteWindow": case "SvelteDocument": case "SvelteBody": case "SvelteOptions": case "SnippetBlock": case "DebugTag": case "Comment": return [];
      default: this.diag.add("error", "UNKNOWN_SYNTAX", `Syntaxe Svelte non prise en charge : ${(n as { type: string }).type}.`, at); return [];
    }
  }

  private readHead(f: Fragment, ctx: Ctx, scope: Scope) {
    const text = (nodes: IRNode[]): string => nodes.map(n => n.type === "text" ? n.value : "").join("");
    const inner = new Scope(scope);
    for (const n of f.nodes) {
      if (n.type === "TitleElement") this.head.title = text(this.fragment(n.fragment, ctx, inner));
      else if (n.type === "IfBlock") this.readHead((this.eval(ctx, n.test, inner) ? n.consequent : n.alternate) ?? ({ nodes: [] } as unknown as Fragment), ctx, inner);
      else if (n.type === "RegularElement") {
        const a = this.attributes(n.attributes, ctx, inner, true);
        if (n.name === "meta" && a.name === "description") this.head.description = String(a.content ?? "");
        if (n.name === "link" && a.rel === "stylesheet") {
          if (/^(https?:)?\/\//.test(String(a.href))) this.styles.external.push(String(a.href));
          else this.diag.add("error", "CSS_IMPORT", "Feuille de style chargée par <link>.", this.at(ctx, n), "L'importer dans le script.");
        }
      }
    }
  }

  private value(v: AST.Attribute["value"], ctx: Ctx, scope: Scope): unknown {
    if (v === true) return true;
    if (!Array.isArray(v)) return this.eval(ctx, v.expression, scope);
    if (v.length === 1 && v[0]!.type === "ExpressionTag") return this.eval(ctx, v[0]!.expression, scope);
    return v.map(p => p.type === "Text" ? p.data : String(this.eval(ctx, p.expression, scope) ?? "")).join("");
  }

  private attributes(list: Attr[], ctx: Ctx, scope: Scope, element: boolean): Record<string, unknown> {
    const names = list.map(a => a.type === "Attribute" ? a.name : "");
    const out: Record<string, unknown> = {}, on: unknown[] = [], style: string[] = [];
    const lost = (what: string, n: Range, event: string) => this.form && replacedByForm(event, names) ? undefined : this.diag.add("warning", "INTERACTION", `L'interaction ${what} n'est pas convertie.`, this.at(ctx, n), "Menu mobile : <nav>. FAQ : <details>. Le reste : CSS, ou bloc WordPress ajouté après import.");
    for (const a of list) switch (a.type) {
      case "Attribute":
        if (/^on[a-z]/.test(a.name)) { // gestionnaire : jamais appelé
          if (element) lost(a.name, a, a.name.slice(2)); else out[a.name] = noop;
        } else out[a.name] = this.value(a.value, ctx, scope);
        break;
      case "SpreadAttribute": { const v = this.eval(ctx, a.expression, scope); if (v && typeof v === "object") Object.assign(out, v); break; }
      case "ClassDirective": if (this.eval(ctx, a.expression, scope)) on.push(a.name); break;
      case "StyleDirective": {
        const v = a.value === true ? this.eval(ctx, { start: a.end - a.name.length, end: a.end }, scope) : this.value(a.value, ctx, scope);
        if (v !== null && v !== undefined && v !== "" && v !== false) style.push(`${a.name}:${String(v)}${a.modifiers.includes("important") ? "!important" : ""}`);
        break;
      }
      case "OnDirective": if (element) lost(`on:${a.name}`, a, a.name); break;
      case "BindDirective":
        if (!element) { try { out[a.name] = evaluate(parseExpression(this.code(ctx, a.expression as unknown as Range)), scope); } catch { /* valeur initiale inconnue : la prop garde son défaut */ } }
        else if (/^(value|checked|group|open)$/.test(a.name)) lost(`bind:${a.name}`, a, "model");
        break;
      case "UseDirective": {
        // Une action qui n'affiche rien au défilement est sans effet sur le rendu initial.
        let action: unknown;
        try { action = scope.get(a.name); } catch { /* bibliothèque externe */ }
        const found = element && action instanceof Closure ? appearance(action, a.expression ? this.eval(ctx, a.expression, scope) : undefined) : undefined;
        if (found) { on.push(...found.classes); if (found.style) style.push(found.style.slice(0, -1)); out["data-f2wp-reveal"] = found.reveal; }
        break;
      }
      default: break; // transition:, animate:, let:, {@attach} : sans effet sur le rendu initial
    }
    if (on.length) out.class = [out.class, on];
    if (style.length) out.style = [out.style, ...style].filter(x => typeof x === "string" && x).map(x => (x as string).trim().replace(/;$/, "")).join(";");
    return out;
  }

  private component(n: AST.Component | AST.SvelteComponent | AST.SvelteSelf, ctx: Ctx, scope: Scope): IRNode[] {
    const at = this.at(ctx, n);
    let ref: unknown, why = "ce n'est pas un composant du projet";
    if (n.type === "SvelteSelf") ref = new ComponentRef(ctx.comp.file);
    else if (n.type === "SvelteComponent") { ref = this.eval(ctx, n.expression, scope); if (!ref) return []; }
    else try { ref = evaluate(parseExpression(n.name), scope); if (ref === undefined || ref === null) return []; } catch (e) { why = (e as Error).message; }
    if (!(ref instanceof ComponentRef)) {
      this.diag.add("error", "UNKNOWN_COMPONENT", `Composant <${n.name}> non converti : ${why}.`, at, "Écrire ce composant dans le projet. Pour une icône : un fichier SVG et <img>.");
      return [];
    }
    const props = this.attributes(n.attributes, ctx, scope, false);
    const inner = new Scope(scope), slots: Record<string, Slot> = {};
    const rest: Node[] = [];
    const slotOf = (c: Node) => "attributes" in c ? (c.attributes as Attr[]).find((a): a is AST.Attribute => a.type === "Attribute" && a.name === "slot") : undefined;
    const make = (nodes: Node[], lets: Attr[]): Slot => p => {
      const s = new Scope(inner);
      for (const l of lets) if (l.type === "LetDirective") { if (l.expression) this.bindAt(ctx, l.expression, p[l.name], s); else s.set(l.name, p[l.name]); }
      return this.fragment({ type: "Fragment", nodes } as unknown as Fragment, ctx, s);
    };
    for (const c of n.fragment.nodes) {
      if (c.type === "SnippetBlock") { this.snippet(c, ctx, inner); const s = inner.get(c.expression.name) as Native; props[c.expression.name] = s; slots[c.expression.name] = () => (s.run() as Rendered).nodes; continue; }
      const slot = slotOf(c);
      if (slot) {
        const name = String(this.value(slot.value, ctx, scope)), attrs = (c as AST.RegularElement).attributes;
        const bare = { ...c, attributes: attrs.filter(a => a !== slot) } as Node;
        slots[name] = make([bare], attrs);
      } else rest.push(c);
    }
    if (rest.some(c => c.type !== "Comment" && !(c.type === "Text" && !c.data.trim()))) {
      const body = slots.default ??= make(rest, n.attributes);
      props.children ??= new Native(() => new Rendered(body({})));
    }
    const nodes = this.render(ref.file, props, slots);
    return this.shell && nodes.length && !hasSlot(nodes) ? [this.parts.wrap(path.basename(ref.file, ".svelte"), nodes)] : nodes;
  }

  private element(tag: string, n: AST.RegularElement | AST.SvelteElement, ctx: Ctx, scope: Scope, pre: boolean): IRNode[] {
    const before = this.form;
    if (tag === "form") this.form = hasChannel(n.attributes.map(a => a.type === "Attribute" ? a.name : ""));
    try { return this.tag(tag, n, ctx, scope, pre); } finally { this.form = before; }
  }

  private tag(tag: string, n: AST.RegularElement | AST.SvelteElement, ctx: Ctx, scope: Scope, pre: boolean): IRNode[] {
    const loc = this.at(ctx, n), enhanced = tag === "enhanced:img";
    if (tag === "script") { this.diag.add("warning", "INTERACTION", "<script> n'est pas exporté.", loc); return []; }
    const el: IRElement = { type: "element", tag: enhanced ? "img" : tag, attrs: {}, children: [], loc };
    for (const [k, v] of Object.entries(this.attributes(n.attributes, ctx, scope, true))) {
      if (k === "class") { const c = classes(v); if (c) el.attrs.class = c; continue; }
      if (v === undefined || v === null || v instanceof Closure || v instanceof Native) continue;
      if (k.startsWith("data-sveltekit-") || (k === "value" && /^(textarea|select)$/.test(tag))) continue;
      if (v === false && !/^(aria|data)-/.test(k)) continue;
      el.attrs[k] = v === true && !/^(aria|data)-/.test(k) ? "" : String(v);
    }
    if (ctx.comp.scopeClass) el.attrs.class = [el.attrs.class, ctx.comp.scopeClass].filter(Boolean).join(" ");
    resolveAssets(el, v => this.project.resolve(v.startsWith("/") || enhanced ? v : "/" + v.replace(/^\.\//, ""), loc.file), this.diag, "Importer l'image dans le script, ou la placer dans static/ (public/ sans SvelteKit) et écrire son chemin depuis « / ».");
    el.children = this.fragment(n.fragment, ctx, scope, pre || tag === "pre" || tag === "textarea");
    return [el];
  }

  /** Affiche une page dans une mise en page : {@render children()} ou <slot />. */
  layout(file: string, data: unknown, content: () => IRNode[]): IRNode[] {
    return this.render(file, { data, children: new Native(() => new Rendered(content())) }, { default: content });
  }
}

const calleeName = (n: t.Node): string => n.type === "Identifier" ? n.name : n.type === "MemberExpression" ? calleeName(n.object) : "";
