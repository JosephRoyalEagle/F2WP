import fs from "node:fs";
import path from "node:path";
import type * as t from "@babel/types";
import { babelParse, compileStyle, parse as parseSFC, type SFCDescriptor } from "@vue/compiler-sfc";
import { NodeTypes, type DirectiveNode, type ElementNode, type TemplateChildNode } from "@vue/compiler-dom";
import { isElement, type IRElement, type IRNode } from "../ir.ts";
import type { Diagnostics } from "../diagnostics.ts";
import { hasChannel, replacedByForm } from "../forms.ts";
import { fill, isDynamic } from "../frontend/dynamic.ts";
import { bind, Closure, declare, evaluate, Native, NotStatic, parseExpression, Scope } from "../frontend/evaluate.ts";
import { appearance } from "../frontend/observe.ts";
import { ComponentRef, type Project } from "../frontend/modules.ts";
import { camel, classes, hasSlot, kebab, resolveAssets } from "../frontend/html.ts";
import { compileSass, Styles } from "../frontend/styles.ts";

interface PropDef { boolean: boolean; fallback?: t.Node }
interface Component {
  file: string; name: string; descriptor: SFCDescriptor; body: t.Statement[];
  props: Map<string, PropDef>; propsVar?: string; scopeClass?: string;
}
type Slot = (slotProps: Record<string, unknown>) => IRNode[];
interface Ctx { comp: Component; scope: Scope; slots: Record<string, Slot> }

const PASS_THROUGH = new Set(["transition", "transition-group", "keep-alive", "teleport", "suspense", "client-only"]);

export class Renderer {
  readonly styles: Styles;
  /** Composants à isoler dans des zones partagées (rempli pendant le rendu de App.vue). */
  partsMode = false;
  private cache = new Map<string, Component>();
  readonly scopeNames = new Set<string>();
  private depth = 0;
  /** Page en cours, vue par useRoute() et $route ; absente dans la coquille. */
  route?: Record<string, unknown>;
  /** Routes nommées : nom → chemin, avec ses paramètres. */
  routes = new Map<string, string>();
  /** Directives globales : app.directive("reveal", …). */
  directives = new Map<string, unknown>();
  /** Dans un formulaire dont le thème assure l'envoi. */
  private form = false;
  private project: Project;
  private diag: Diagnostics;
  constructor(project: Project, diag: Diagnostics) { this.project = project; this.diag = diag; this.styles = new Styles(project, diag);
    const noop = new Native(() => undefined);
    const router: Record<string, unknown> = { useRoute: new Native(() => this.current()), useRouter: new Native(() => ({ push: noop, replace: noop, back: noop, go: noop })) };
    project.library = (spec, name) => spec === "vue-router" ? router[name] ?? new NotStatic(`« ${name} » (vue-router) n'a pas d'équivalent statique`) : undefined;
  }

  private current() {
    if (!this.route) throw new NotStatic("useRoute() change selon la page et ne peut pas servir dans App.vue ni dans une zone partagée ; pour le lien actif, utiliser .router-link-active");
    return this.route;
  }

  load(file: string): Component {
    const hit = this.cache.get(file);
    if (hit) return hit;
    const { descriptor, errors } = parseSFC(fs.readFileSync(file, "utf8"), { filename: file });
    for (const e of errors) this.diag.add("error", "VUE_SYNTAX", e.message, { file, line: "loc" in e ? e.loc?.start.line : undefined });
    const name = path.basename(file, ".vue");
    const comp: Component = { file, name, descriptor, body: [], props: new Map() };
    this.cache.set(file, comp);

    if (descriptor.script && !descriptor.scriptSetup)
      this.diag.add("error", "SCRIPT_SETUP_REQUIRED", `${name} n'utilise pas <script setup>.`, { file, line: descriptor.script.loc.start.line }, "Remplacer « export default { … } » par <script setup lang=\"ts\">.");
    if (!descriptor.template) this.diag.add("error", "TEMPLATE_MISSING", `${name} n'a pas de <template>.`, { file });
    else if (descriptor.template.lang) this.diag.add("error", "TEMPLATE_LANG", `Langage de template « ${descriptor.template.lang} » non pris en charge.`, { file });
    if (descriptor.scriptSetup) {
      try { comp.body = babelParse(descriptor.scriptSetup.content, { sourceType: "module", plugins: ["typescript", "topLevelAwait"] }).program.body; }
      catch (e) { this.diag.add("error", "SCRIPT_SYNTAX", (e as Error).message, { file, line: descriptor.scriptSetup.loc.start.line }); }
      this.readProps(comp);
    }
    // Même ordre que Vite : le CSS des composants importés précède celui du parent.
    for (const st of comp.body) if (st.type === "ImportDeclaration") {
      const f = this.project.resolve(st.source.value, file);
      if (f?.endsWith(".vue")) this.load(f);
      else this.styles.addImport(st.source.value, file, st.loc?.start.line);
    }
    if (descriptor.styles.some(s => s.scoped)) {
      let c = "s-" + kebab(name);
      for (let i = 2; this.scopeNames.has(c); i++) c = `s-${kebab(name)}-${i}`;
      this.scopeNames.add(c); comp.scopeClass = c;
    }
    for (const s of descriptor.styles) {
      const at = { file, line: s.loc.start.line };
      if (s.lang && !["css", "postcss", "pcss", "scss", "sass"].includes(s.lang)) { this.diag.add("error", "CSS_PREPROCESSOR", `<style lang="${s.lang}"> n'est pas pris en charge.`, at, "Utiliser CSS, Sass ou Tailwind."); continue; }
      if (s.module) { this.diag.add("error", "CSS_MODULES", "<style module> n'est pas pris en charge.", at, "Utiliser <style scoped>."); continue; }
      let css = s.src ? fs.readFileSync(this.project.resolve(s.src, file) ?? file, "utf8") : s.content;
      let dirs: string[] = [];
      if (s.lang === "scss" || s.lang === "sass") ({ css, dirs } = compileSass(css, file, s.lang, this.styles, s.loc.start.line));
      if (s.scoped) {
        const r = compileStyle({ source: css, filename: file, id: `data-v-${comp.scopeClass}`, scoped: true });
        for (const e of r.errors) this.diag.add("error", "CSS_SYNTAX", e.message, at);
        // Les blocs Gutenberg n'acceptent pas d'attribut data-v : on isole par classe (spécificité identique).
        css = r.code.replaceAll(`[data-v-${comp.scopeClass}-s]`, "").replaceAll(`[data-v-${comp.scopeClass}]`, `.${comp.scopeClass}`);
      }
      this.styles.add(css, file, dirs);
    }
    return comp;
  }

  private readProps(comp: Component) {
    const types = new Map<string, t.TSTypeElement[]>();
    for (const st of comp.body) {
      const d = st.type === "ExportNamedDeclaration" ? st.declaration : st;
      if (d?.type === "TSInterfaceDeclaration") types.set(d.id.name, d.body.body);
      if (d?.type === "TSTypeAliasDeclaration" && d.typeAnnotation.type === "TSTypeLiteral") types.set(d.id.name, d.typeAnnotation.members);
    }
    const line = (n: t.Node) => ({ file: comp.file, line: (n.loc?.start.line ?? 1) + comp.descriptor.scriptSetup!.loc.start.line - 1 });
    const name = (k: t.Node) => k.type === "Identifier" ? k.name : k.type === "StringLiteral" ? k.value : "";
    const read = (call: t.CallExpression, defaults?: t.Node) => {
      const type = (call.typeParameters as t.TSTypeParameterInstantiation | undefined)?.params[0];
      if (type) {
        const members = type.type === "TSTypeLiteral" ? type.members
          : type.type === "TSTypeReference" && type.typeName.type === "Identifier" ? types.get(type.typeName.name) : undefined;
        if (!members) this.diag.add("error", "PROPS_TYPE", "Type de props non analysable.", line(call), "Déclarer le type dans le même fichier (interface ou type littéral).");
        for (const m of members ?? []) if (m.type === "TSPropertySignature")
          comp.props.set(name(m.key), { boolean: m.typeAnnotation?.typeAnnotation.type === "TSBooleanKeyword" });
      }
      const arg = call.arguments[0];
      if (arg?.type === "ArrayExpression") for (const e of arg.elements) if (e?.type === "StringLiteral") comp.props.set(e.value, { boolean: false });
      if (arg?.type === "ObjectExpression") for (const p of arg.properties) if (p.type === "ObjectProperty") {
        const opts = p.value.type === "ObjectExpression" ? p.value.properties : [];
        const opt = (k: string) => opts.find((o): o is t.ObjectProperty => o.type === "ObjectProperty" && name(o.key) === k)?.value;
        const ty = p.value.type === "ObjectExpression" ? opt("type") : p.value;
        comp.props.set(name(p.key), { boolean: ty?.type === "Identifier" && ty.name === "Boolean", fallback: opt("default") });
      }
      if (defaults?.type === "ObjectExpression") for (const p of defaults.properties) if (p.type === "ObjectProperty") {
        const def = comp.props.get(name(p.key));
        if (def) def.fallback = p.value;
      }
    };
    const visit = (n: t.Node | null | undefined): boolean => {
      if (n?.type !== "CallExpression" || n.callee.type !== "Identifier") return false;
      if (n.callee.name === "defineProps") { read(n); return true; }
      if (n.callee.name === "withDefaults" && n.arguments[0]?.type === "CallExpression") { read(n.arguments[0], n.arguments[1]); return true; }
      return false;
    };
    for (const st of comp.body) {
      if (st.type === "ExpressionStatement") visit(st.expression);
      if (st.type === "VariableDeclaration") for (const d of st.declarations) {
        if (!visit(d.init)) continue;
        if (d.id.type === "Identifier") comp.propsVar = d.id.name;
        if (d.id.type === "ObjectPattern") for (const p of d.id.properties)
          if (p.type === "ObjectProperty" && p.value.type === "AssignmentPattern") { const def = comp.props.get(name(p.key)); if (def) def.fallback = p.value.right; }
      }
    }
  }

  render(file: string, attrs: Record<string, unknown> = {}, slots: Record<string, Slot> = {}): IRNode[] {
    if (this.depth > 40) { this.diag.add("error", "RECURSION", "Composant récursif ou imbrication trop profonde.", { file }); return []; }
    const comp = this.load(file);
    const scope = new Scope();
    for (const st of comp.body) if (st.type === "ImportDeclaration") this.project.bindImports(st, scope, file);
    const props: Record<string, unknown> = {};
    const extra: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(attrs)) (comp.props.has(camel(k)) ? props : extra)[comp.props.has(camel(k)) ? camel(k) : k] = v;
    for (const [k, d] of comp.props) {
      if (d.boolean && props[k] === "") props[k] = true;
      if (props[k] === undefined && d.fallback) {
        const v = d.fallback;
        try { props[k] = evaluate(v.type === "ArrowFunctionExpression" && v.body.type !== "BlockStatement" ? v.body : v, scope); }
        catch (e) { this.diag.add("error", "PROP_DEFAULT", `Valeur par défaut de « ${k} » : ${(e as Error).message}.`, { file }); }
      }
      if (props[k] === undefined && d.boolean) props[k] = false;
      scope.set(k, props[k]);
    }
    scope.set(comp.propsVar ?? "$props", props);
    if (this.route) scope.set("$route", this.route);
    scope.set("$slots", Object.fromEntries(Object.keys(slots).map(k => [k, true])));
    for (const st of comp.body) {
      if (st.type === "FunctionDeclaration" && st.id)
        try { bind(st.id, evaluate({ ...st, type: "FunctionExpression" } as t.FunctionExpression, scope), scope); } catch { /* fonction d'interaction */ }
      if (st.type === "VariableDeclaration" && !st.declarations.some(d => d.init?.type === "CallExpression" && d.init.callee.type === "Identifier" && ["defineProps", "withDefaults"].includes(d.init.callee.name)))
        declare(st, scope);
    }
    this.depth++;
    const nodes = this.children((comp.descriptor.template?.ast?.children ?? []) as TemplateChildNode[], { comp, scope, slots });
    this.depth--;
    const roots = nodes.filter(isElement);
    if (roots.length === 1) {
      const el = roots[0]!;
      this.applyAttrs(el, extra);
    }
    return nodes;
  }

  private applyAttrs(el: IRElement, attrs: Record<string, unknown>) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === "class") el.attrs.class = [el.attrs.class, classes(v)].filter(Boolean).join(" ");
      else if (k === "style") el.attrs.style = [el.attrs.style, styleText(v)].filter(Boolean).join(";");
      else el.attrs[k] = v === true ? "" : String(v);
    }
  }

  private at(ctx: Ctx, n: { loc: { start: { line: number } } }) { return { file: ctx.comp.file, line: n.loc.start.line }; }

  private eval(code: string, ctx: Ctx, scope: Scope, n: { loc: { start: { line: number } } }): unknown {
    try { return evaluate(parseExpression(code), scope); }
    catch (e) {
      this.diag.add("error", "NOT_STATIC", `« ${code.trim().slice(0, 80)} » : ${(e as Error).message}.`, this.at(ctx, n),
        "Le contenu doit être connu à la compilation : constante, fichier de données local ou prop.");
      return undefined;
    }
  }

  private children(nodes: TemplateChildNode[], ctx: Ctx, scope = ctx.scope): IRNode[] {
    const out: IRNode[] = [];
    let chain: "none" | "open" | "done" = "none";
    for (const n of nodes) {
      if (n.type === NodeTypes.TEXT) { out.push({ type: "text", value: n.content }); continue; }
      if (n.type === NodeTypes.INTERPOLATION) {
        const v = this.eval((n.content as { content: string }).content, ctx, scope, n);
        out.push({ type: "text", value: v == null ? "" : typeof v === "object" ? JSON.stringify(v, null, 2) : String(v) });
        continue;
      }
      if (n.type !== NodeTypes.ELEMENT) continue;
      const cond = n.props.find((p): p is DirectiveNode => p.type === NodeTypes.DIRECTIVE && ["if", "else-if", "else"].includes(p.name));
      if (cond) {
        if (cond.name === "if") chain = "open";
        const pass = chain === "open" && (cond.name === "else" || !!this.eval(exp(cond), ctx, scope, n));
        if (!pass) {
          if (/\bis[A-Z]|open|show|visible/i.test(exp(cond)) && chain === "open")
            this.diag.add("info", "HIDDEN_CONTENT", `Contenu masqué à l'état initial, non exporté : v-${cond.name}="${exp(cond)}".`, this.at(ctx, n));
          continue;
        }
        chain = "done";
      } else chain = "none";
      const loop = n.props.find((p): p is DirectiveNode => p.type === NodeTypes.DIRECTIVE && p.name === "for");
      if (loop?.forParseResult) {
        const r = loop.forParseResult;
        const src = this.eval((r.source as { content: string }).content, ctx, scope, n);
        const list: [unknown, unknown, unknown?][] = typeof src === "number" ? Array.from({ length: Math.min(src, 1000) }, (_, i) => [i + 1, i])
          : Array.isArray(src) ? src.map((v, i) => [v, i]) : src && typeof src === "object" ? Object.entries(src).map(([k, v], i) => [v, k, i]) : [];
        for (const item of list) {
          const s = new Scope(scope);
          [r.value, r.key, r.index].forEach((p, i) => { if (p) this.bindPattern((p as { content: string }).content, item[i], s); });
          out.push(...this.element(n, ctx, s));
        }
      } else out.push(...this.element(n, ctx, scope));
    }
    return out;
  }

  private bindPattern(code: string, v: unknown, scope: Scope) {
    const fn = parseExpression(`(${code.replace(/^\(|\)$/g, "")}) => 0`) as t.ArrowFunctionExpression;
    if (fn.params[0]) bind(fn.params[0], v, scope);
  }

  private element(n: ElementNode, ctx: Ctx, scope: Scope): IRNode[] {
    const before = this.form, names = n.props.map(p => p.type === NodeTypes.ATTRIBUTE ? p.name : p.name === "bind" && p.arg ? arg(p) : "");
    if (n.tag === "form") this.form = hasChannel(names);
    try { return this.node(n, ctx, scope, names); } finally { this.form = before; }
  }

  private node(n: ElementNode, ctx: Ctx, scope: Scope, names: string[]): IRNode[] {
    const at = this.at(ctx, n);
    const attrs: Record<string, unknown> = {};
    let hidden = false, html: unknown, text: unknown;
    const add = (k: string, v: unknown) => {
      if (k === "class" && attrs.class) attrs.class = [attrs.class, v];
      else if (k === "style" && attrs.style) attrs.style = [attrs.style, v];
      else attrs[k] = v;
    };
    for (const p of n.props) {
      if (p.type === NodeTypes.ATTRIBUTE) { add(p.name, p.value?.content ?? ""); continue; }
      switch (p.name) {
        case "bind": {
          const v = this.eval(p.exp ? exp(p) : camel(arg(p)), ctx, scope, n);
          if (p.arg) add(arg(p), v); else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) add(k, x);
          break;
        }
        case "show": hidden = !this.eval(exp(p), ctx, scope, n); break;
        case "html": html = this.eval(exp(p), ctx, scope, n); break;
        case "text": text = this.eval(exp(p), ctx, scope, n); break;
        case "on": if (!this.form || !replacedByForm(arg(p), names)) this.diag.add("warning", "INTERACTION", `L'interaction @${arg(p)} n'est pas convertie.`, at, "Menu mobile : <nav>. FAQ : <details>. Le reste : CSS, ou bloc WordPress ajouté après import."); break;
        case "model": if (!this.form) this.diag.add("warning", "INTERACTION", "v-model n'est pas converti.", at); break;
        case "if": case "else-if": case "else": case "for": case "slot": case "once": case "memo": case "cloak": case "pre": break;
        default: {
          const found = this.appears(p, ctx, scope, n);
          if (found) { add("class", found.classes); if (found.style) add("style", found.style.slice(0, -1)); add("data-f2wp-reveal", found.reveal); break; }
          this.diag.add("warning", "DIRECTIVE", `La directive v-${p.name} est ignorée.`, at, "Apparition au défilement : utiliser une classe et l'attribut data-f2wp-reveal (voir le Standard).");
        }
      }
    }
    delete attrs.key; delete attrs.ref;
    if (hidden) { this.diag.add("info", "HIDDEN_CONTENT", `<${n.tag}> est masqué à l'état initial (v-show) : non exporté.`, at); return []; }

    const tag = kebab(n.tag);
    if (tag === "router-view") return [{ type: "page-slot" }];
    if (tag === "template") return this.children(n.children, ctx, scope);
    if (tag === "slot") {
      const name = String(attrs.name ?? "default"); delete attrs.name;
      const s = ctx.slots[name];
      return s ? s(attrs) : this.children(n.children, ctx, scope);
    }
    if (PASS_THROUGH.has(tag)) return this.children(n.children, ctx, scope);

    let ref: unknown;
    if (tag === "component") { ref = attrs.is; delete attrs.is; if (typeof ref === "string") return this.html(ref, attrs, n, ctx, scope, html, text); }
    else for (const k of [n.tag, camel(n.tag), camel("-" + n.tag)]) if (!ref && scope.has(k)) try { ref = scope.get(k); } catch { /* composant externe */ }
    if (ref instanceof ComponentRef) {
      const slots = this.slots(n, ctx, scope);
      if (this.partsMode) {
        this.partsMode = false;
        const children = this.render(ref.file, attrs, slots);
        this.partsMode = true;
        // Un composant qui contient RouterView est une coquille, pas une zone partagée.
        return hasSlot(children) ? children : [{ type: "part", name: kebab(path.basename(ref.file, ".vue")), children }];
      }
      return this.render(ref.file, attrs, slots).map(x => this.scoped(x, ctx.comp));
    }
    if (tag === "router-link") {
      const { to, activeClass: _a, replace: _r, ...rest } = attrs as Record<string, unknown>;
      let href = to;
      if (to && typeof to === "object") {
        const o = to as { name?: string; path?: string; hash?: string; params?: Record<string, unknown> };
        const pattern = o.name ? this.routes.get(o.name) : undefined;
        href = o.path ?? (pattern && isDynamic(pattern) ? fill(pattern, { ...this.route?.params as object, ...o.params }) : undefined) ?? (o.name ? `route:${o.name}` : ""); if (o.hash) href = String(href) + o.hash;
      }
      return this.html("a", { ...rest, href: String(href ?? "") }, n, ctx, scope);
    }
    if (n.tagType === 1 || tag === "component") {
      this.diag.add("error", "UNKNOWN_COMPONENT", `Composant <${n.tag}> introuvable ou issu d'une bibliothèque externe.`, at, "Importer un composant .vue du projet.");
      return [];
    }
    return this.html(n.tag, attrs, n, ctx, scope, html, text);
  }

  /** Directive d'apparition au défilement, déclarée dans le composant (vReveal) ou pour tout le site. */
  private appears(p: DirectiveNode, ctx: Ctx, scope: Scope, n: ElementNode) {
    const local = camel("v-" + p.name);
    let d: unknown = this.directives.get(p.name);
    try { if (scope.has(local)) d = scope.get(local); } catch { return undefined; }
    if (d && typeof d === "object" && !(d instanceof Closure)) d = ["mounted", "beforeMount", "created"].map(k => (d as Record<string, unknown>)[k]).find(f => f && appearance(f, {}));
    if (!d || !appearance(d, {})) return undefined;
    return appearance(d, { value: p.exp ? this.eval(exp(p), ctx, scope, n) : undefined, arg: p.arg ? arg(p) : undefined, modifiers: Object.fromEntries(p.modifiers.map(m => [m.content, true])) });
  }

  private html(tag: string, attrs: Record<string, unknown>, n: ElementNode, ctx: Ctx, scope: Scope, html?: unknown, text?: unknown): IRNode[] {
    const loc = this.at(ctx, n);
    const el: IRElement = { type: "element", tag, attrs: {}, children: [], loc };
    this.applyAttrs(el, attrs);
    this.scoped(el, ctx.comp);
    resolveAssets(el, v => this.project.resolve(v, ctx.comp.file), this.diag, "Pour un chemin dynamique, importer l'image dans le script.");
    if (html !== undefined) el.children = [{ type: "raw", html: String(html), loc }];
    else if (text !== undefined) el.children = [{ type: "text", value: String(text) }];
    else el.children = this.children(n.children, ctx, scope);
    return [el];
  }

  private scoped(n: IRNode, comp: Component): IRNode {
    if (comp.scopeClass && isElement(n) && !n.attrs.class?.split(" ").includes(comp.scopeClass))
      n.attrs.class = [n.attrs.class, comp.scopeClass].filter(Boolean).join(" ");
    return n;
  }

  private slots(n: ElementNode, ctx: Ctx, scope: Scope): Record<string, Slot> {
    const out: Record<string, Slot> = {};
    const make = (nodes: TemplateChildNode[], d?: DirectiveNode): Slot => p => {
      const s = new Scope(scope);
      if (d?.exp) this.bindPattern(d.exp.loc.source, p, s);
      return this.children(nodes, ctx, s);
    };
    const dir = (e: ElementNode) => e.props.find((p): p is DirectiveNode => p.type === NodeTypes.DIRECTIVE && p.name === "slot");
    const rest: TemplateChildNode[] = [];
    for (const c of n.children) {
      const d = c.type === NodeTypes.ELEMENT && c.tag === "template" ? dir(c) : undefined;
      if (d) out[d.arg ? arg(d) : "default"] = make((c as ElementNode).children, d);
      else rest.push(c);
    }
    if (rest.some(c => c.type !== NodeTypes.COMMENT && !(c.type === NodeTypes.TEXT && !c.content.trim()))) out.default ??= make(rest, dir(n));
    return out;
  }
}

const exp = (d: DirectiveNode) => d.exp?.loc.source ?? "";
const arg = (d: DirectiveNode) => (d.arg as { content?: string } | undefined)?.content ?? "";

function styleText(v: unknown): string {
  if (typeof v === "string") return v.trim().replace(/;$/, "");
  if (Array.isArray(v)) return v.map(styleText).filter(Boolean).join(";");
  if (v && typeof v === "object") return Object.entries(v).filter(([, x]) => x != null && x !== "").map(([k, x]) => `${k.startsWith("--") ? k : kebab(k)}:${x}`).join(";");
  return "";
}
