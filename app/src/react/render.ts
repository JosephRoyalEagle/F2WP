/** Rend l'arbre React dans son état initial, en HTML statique (IR). */
import path from "node:path";
import type { Diagnostics } from "../diagnostics.ts";
import { visit } from "../frontend/browser.ts";
import { hasChannel, replacedByForm } from "../forms.ts";
import { Closure, invoke, Loaded, Native, NotStatic } from "../frontend/evaluate.ts";
import { classes, hasSlot, kebab, resolveAssets } from "../frontend/html.ts";
import { heading, isDynamic, type Params, refuse, supported } from "../frontend/dynamic.ts";
import type { Project } from "../frontend/modules.ts";
import { ActiveMarks, PartNames, splitSingle, titleFrom } from "../frontend/shell.ts";
import type { Styles } from "../frontend/styles.ts";
import { ASSET, isElement, type IRElement, type IRNode, type IRPage, type Loc } from "../ir.ts";
import { Fragment, HostComponent, JsxNode, Missing, type Props } from "./jsx.ts";
import { Context } from "./library.ts";

interface Route { path?: string; index: boolean; node?: JsxNode; title?: string; description?: string; children: Route[]; loc?: Loc }
interface Page { path: string; chain: Route[] }

const SVG_KEBAB = new Set("strokeWidth strokeLinecap strokeLinejoin strokeDasharray strokeDashoffset strokeMiterlimit strokeOpacity fillRule fillOpacity clipRule clipPath fontFamily fontSize fontWeight fontStyle textAnchor textDecoration stopColor stopOpacity floodColor floodOpacity dominantBaseline alignmentBaseline markerStart markerMid markerEnd letterSpacing wordSpacing pointerEvents vectorEffect colorInterpolationFilters shapeRendering textRendering imageRendering paintOrder".split(" "));
const UNITLESS = /^(animationIterationCount|aspectRatio|borderImage(Outset|Slice|Width)|columnCount|columns|fillOpacity|flex(Grow|Shrink)?|fontWeight|grid(Area|Row|Column)(Start|End|Span)?|lineClamp|lineHeight|opacity|order|orphans|scale|stopOpacity|stroke(Dasharray|Dashoffset|Miterlimit|Opacity|Width)|tabSize|widows|zIndex|zoom)$/;
const DROP = new Set(["suppressHydrationWarning", "suppressContentEditableWarning", "dangerouslySetInnerHTML", "key", "ref", "children"]);

export class ReactRenderer {
  /** Emplacement de l'élément en cours de rendu. */
  here: Loc = { file: "", line: 1 };
  /** Page en cours ; undefined pendant le rendu de la coquille. */
  path: string | undefined;
  params: Params = {};
  outletContext: unknown;
  readonly active = new ActiveMarks("nav-active");
  pages: Page[] | undefined;
  private common: Route[] = [];
  private routeContexts = new Map<Context, unknown>();
  private contexts = new Map<Context, unknown>();
  private outlet?: () => IRNode[];
  private parts = new PartNames();
  private head: { title?: string; description?: string } = {};
  private depth = 0;
  /** Dans un formulaire dont le thème assure l'envoi. */
  private form = false;
  private svg = false;
  private project: Project; private diag: Diagnostics; private styles: Styles;
  constructor(project: Project, diag: Diagnostics, styles: Styles) { this.project = project; this.diag = diag; this.styles = styles; }

  // ─── Rendu ───
  render(v: unknown): IRNode[] {
    if (v === null || v === undefined || typeof v === "boolean" || v === "") return [];
    if (typeof v === "string" || typeof v === "number") return [{ type: "text", value: String(v) }];
    if (Array.isArray(v)) return v.flatMap(x => this.render(x));
    if (v instanceof JsxNode) return this.node(v);
    this.diag.add("error", "NOT_STATIC", v instanceof Closure ? "Une fonction ne peut pas être affichée." : "Un objet ne peut pas être affiché : choisir une de ses propriétés.", this.here);
    return [];
  }

  private node(n: JsxNode): IRNode[] {
    const before = this.here;
    this.here = n.loc;
    if (++this.depth > 200) { this.depth--; this.diag.add("error", "RECURSION", "Composant récursif ou imbrication trop profonde.", n.loc); return []; }
    try {
      if (n.type === Fragment) return this.render(n.props.children);
      if (typeof n.type === "string") return n.type.startsWith(ASSET) ? this.unknown(n, "un SVG importé est une image, pas un composant", "Écrire <img src={logo} alt=\"\" />.") : this.html(n.type, n.props, n.props.children, n);
      if (n.type instanceof HostComponent) return n.type.render(n.props, n);
      if (n.type instanceof Context) return n.type.Provider.render(n.props, n);
      if (n.type instanceof Closure) return this.component(n, n.type);
      return this.unknown(n, n.type instanceof Missing ? n.type.why : "type de composant non analysable");
    } catch (e) {
      const at = e instanceof NotStatic ? e.at : undefined;
      this.diag.add("error", "NOT_STATIC", `<${n.name}> : ${(e as Error).message}.`, at ?? n.loc, "Le contenu doit être connu à la compilation : constante, fichier de données local ou prop.");
      return [];
    } finally { this.depth--; this.here = before; }
  }

  private unknown(n: JsxNode, why: string, hint = "Écrire ce composant dans le projet. Pour une icône : un fichier SVG et <img>."): IRNode[] {
    this.diag.add("error", "UNKNOWN_COMPONENT", `Composant <${n.name}> non converti : ${why}.`, n.loc, hint);
    return [];
  }

  private component(n: JsxNode, f: Closure): IRNode[] {
    const nodes = this.render(invoke(f, [n.props]));
    // Coquille du site : chaque composant y devient une zone partagée, sauf s'il contient la page.
    if (this.path !== undefined || !nodes.length || hasSlot(nodes)) return nodes;
    return [this.parts.wrap(n.name.split(".").pop()!, nodes)];
  }

  html(tag: string, props: Props, children: unknown, n: JsxNode): IRNode[] {
    const before = this.form;
    if (tag === "form") this.form = hasChannel(Object.keys(props));
    try { return this.tag(tag, props, children, n); } finally { this.form = before; }
  }

  private tag(tag: string, props: Props, children: unknown, n: JsxNode): IRNode[] {
    const loc = n.loc;
    if (!this.svg) {
      if (tag === "title") { this.head.title = text(this.render(children)); return []; }
      if (tag === "meta") { if (props.name === "description") this.head.description = String(props.content ?? ""); return []; }
      if (tag === "link") { if (props.rel === "stylesheet") this.diag.add("error", "CSS_IMPORT", "Feuille de style chargée par <link>.", loc, "L'importer dans le script."); return []; }
      if (tag === "style") { this.styles.add(text(this.render(children)), loc.file); return []; }
      if (tag === "script") { this.diag.add("warning", "INTERACTION", "<script> n'est pas exporté.", loc); return []; }
    }
    const el: IRElement = { type: "element", tag, attrs: {}, children: [], loc };
    const wasSvg = this.svg;
    this.svg = wasSvg || tag === "svg";
    try {
      for (const [k, v] of Object.entries(props)) this.attr(el, k, v, props);
      resolveAssets(el, v => this.project.resolve(v.startsWith("/") ? v : "/" + v.replace(/^\.\//, ""), loc.file), this.diag, "Importer l'image dans le script, ou la placer dans public/ et écrire son chemin depuis « / ».");
      const raw = props.dangerouslySetInnerHTML as { __html?: unknown } | undefined;
      if (raw) el.children = [{ type: "raw", html: String(raw.__html ?? ""), loc }];
      else if (tag === "textarea") el.children = this.render(props.defaultValue ?? props.value);
      else el.children = this.render(children);
    } finally { this.svg = wasSvg; }
    return [el];
  }

  private attr(el: IRElement, k: string, v: unknown, props: Props) {
    if (v === undefined || v === null || DROP.has(k)) return;
    if (/^on[A-Z]/.test(k)) { if (!this.form || !replacedByForm(k.slice(2).toLowerCase(), Object.keys(props))) this.diag.add("warning", "INTERACTION", `L'interaction ${k} n'est pas convertie.`, el.loc, "Menu mobile : <nav>. FAQ : <details>. Le reste : CSS, ou bloc WordPress ajouté après import."); return; }
    if (v instanceof Closure || v instanceof Native) return;
    if (k === "className" || k === "class") { const c = classes(v); if (c) el.attrs.class = c; return; }
    if (k === "style") { const s = styleText(v); if (s) el.attrs.style = s; return; }
    if ((k === "value" || k === "defaultValue") && /^(textarea|select)$/.test(el.tag)) return;
    if (/^(aria|data)-/.test(k)) { el.attrs[k] = String(v); return; }
    if (v === false) return;
    const name = k === "htmlFor" ? "for" : k === "acceptCharset" ? "accept-charset" : k === "httpEquiv" ? "http-equiv"
      : k === "defaultValue" ? "value" : k === "defaultChecked" ? "checked" : k === "xlinkHref" ? "xlink:href"
      : this.svg ? (SVG_KEBAB.has(k) ? kebab(k) : k) : k.toLowerCase();
    el.attrs[name] = v === true ? "" : String(v);
  }

  href(to: unknown): string {
    if (to && typeof to === "object") { const o = to as { pathname?: string; search?: string; hash?: string }; return (o.pathname ? this.href(o.pathname) : "") + (o.search ?? "") + (o.hash ?? ""); }
    const s = String(to ?? "");
    if (!s || /^([a-z][a-z\d+.-]*:|\/|#|\?)/i.test(s)) return s;
    const [, p = "", rest = ""] = s.match(/^([^?#]*)(.*)$/) ?? [];
    return path.posix.resolve(this.path ?? "/", p) + rest;
  }

  lazy(f: unknown): unknown {
    const m = invoke(f, []);
    const c = m instanceof Loaded ? m.exports.default : (m as { default?: unknown } | undefined)?.default;
    if (c instanceof NotStatic || c === undefined) throw new NotStatic("lazy() : le module n'a pas d'export par défaut analysable");
    return c;
  }

  // ─── Contextes ───
  context(c: unknown): unknown {
    if (!(c instanceof Context)) throw new NotStatic("contexte non analysable");
    return this.contexts.has(c) ? this.contexts.get(c) : c.fallback;
  }
  provide(c: Context, value: unknown, body: () => IRNode[]): IRNode[] {
    const before = this.contexts;
    this.contexts = new Map(before).set(c, value);
    try { return body(); } finally { this.contexts = before; }
  }

  // ─── Routes ───
  routeElements(v: unknown): Route[] {
    if (Array.isArray(v)) return v.flatMap(x => this.routeElements(x));
    if (!(v instanceof JsxNode)) return [];
    if (v.type === Fragment) return this.routeElements(v.props.children);
    if (v.name.split(".").pop() !== "Route") { this.diag.add("error", "ROUTER", `<${v.name}> n'est pas une <Route>.`, v.loc); return []; }
    return [this.route(v.props, this.routeElements(v.props.children), v.loc)];
  }
  routeObjects(v: unknown): Route[] {
    if (!Array.isArray(v)) throw new NotStatic("tableau de routes introuvable");
    return v.map(o => "index" in o && "loc" in o ? o as Route : this.route(o as Props, o.children ? this.routeObjects(o.children) : []));
  }
  private route(p: Props, children: Route[], loc?: Loc): Route {
    let node = p.element instanceof JsxNode ? p.element : undefined;
    let component = p.Component;
    if (p.lazy) { const m = invoke(p.lazy, []); const x = (m instanceof Loaded ? m.exports : m) as Props; component = x.Component ?? x.default; if (x.element instanceof JsxNode) node = x.element; }
    const at = loc ?? node?.loc ?? this.here;
    if (component && !node) node = new JsxNode(component, "Page", {}, at);
    const handle = (p.handle ?? {}) as Props;
    const str = (x: unknown) => typeof x === "string" ? x : undefined;
    return { path: str(p.path), index: p.index === true, node, title: str(handle.title), description: str(handle.description), children, loc: at };
  }

  /** <Routes>, RouterProvider ou useRoutes : retient les pages et rend les mises en page qui leur sont communes. */
  routes(defs: Route[], loc: Loc): IRNode[] {
    if (this.pages || this.path !== undefined) { this.diag.add("error", "ROUTER", "Un seul groupe de routes est pris en charge.", loc, "Réunir toutes les routes dans un même <Routes>."); return []; }
    const pages: Page[] = this.pages = [];
    const walk = (list: Route[], base: string, chain: Route[]) => {
      for (const r of list) {
        const full = `${r.path?.startsWith("/") ? "" : base + "/"}${r.path ?? ""}`.replace(/\/+/g, "/").replace(/(.)\/$/, "$1") || "/";
        if (r.path?.includes("*")) { this.diag.add("info", "ROUTE_404", `Route ${full} ignorée : WordPress gère la page 404.`, r.loc); continue; }
        if (!supported(full)) { refuse(this.diag, full, r.loc); continue; }
        if (r.children.length) { walk(r.children, full, r.node ? [...chain, r] : chain); continue; }
        if (r.node?.name === "Navigate") { this.diag.add("warning", "REDIRECT", `Redirection ignorée : ${full}`, r.loc); continue; }
        if (!r.node) { this.diag.add("error", "ROUTER", `La route ${full} n'a pas d'élément.`, r.loc); continue; }
        if (pages.some(p => p.path === full)) { this.diag.add("warning", "ROUTER", `Route ${full} déclarée deux fois : la première est gardée.`, r.loc); continue; }
        pages.push({ path: full, chain: [...chain, r] });
      }
    };
    walk(defs, "", []);
    const first = pages[0]?.chain.slice(0, -1) ?? [];
    let n = 0;
    while (n < first.length && pages.every(p => p.chain.length - 1 > n && p.chain[n] === first[n])) n++;
    this.common = first.slice(0, n);
    if (!n && pages.some(p => p.chain.length > 1))
      this.diag.add("warning", "LAYOUT", "Toutes les pages n'ont pas la même mise en page : l'en-tête et le pied de page sont recopiés dans chaque page.", loc, "Placer toutes les routes dans la même mise en page pour les modifier une seule fois dans WordPress.");
    this.routeContexts = this.contexts;
    return this.chain(this.common, () => [{ type: "page-slot" }]);
  }

  private chain(list: Route[], end: () => IRNode[]): IRNode[] {
    if (!list.length) return end();
    const before = this.outlet;
    this.outlet = () => this.chain(list.slice(1), end);
    try { return this.render(list[0]!.node); } finally { this.outlet = before; }
  }

  outletAt(p: Props, n: JsxNode): IRNode[] {
    if (!this.outlet) { this.diag.add("error", "ROUTER", "<Outlet /> hors d'une mise en page.", n.loc); return []; }
    const before = this.outletContext, outlet = this.outlet;
    if ("context" in p) this.outletContext = p.context;
    try { return outlet(); } finally { this.outletContext = before; this.outlet = outlet; }
  }

  page(p: Page, at = p.path, params: Params = {}): IRPage {
    const leaf = p.chain.at(-1)!;
    visit(at);
    this.path = at; this.params = params; this.head = {}; this.contexts = this.routeContexts;
    const nodes = this.chain(p.chain.slice(this.common.length), () => []);
    return { path: at, title: (isDynamic(p.path) ? this.head.title ?? heading(nodes) : leaf.title ?? this.head.title) ?? titleFrom(at), description: leaf.description ?? this.head.description, nodes };
  }

  /** Site d'une seule page, sans routeur. */
  single(nodes: IRNode[]): { shell: IRNode[]; page: IRPage } {
    const { shell, body } = splitSingle(nodes);
    return { shell, page: { path: "/", title: this.head.title ?? "Accueil", description: this.head.description, nodes: body } };
  }
}

const text = (nodes: IRNode[]): string => nodes.map(n => n.type === "text" ? n.value : isElement(n) ? text(n.children) : "").join("");

function styleText(v: unknown): string {
  if (!v || typeof v !== "object") return "";
  return Object.entries(v).filter(([, x]) => x !== null && x !== undefined && x !== "" && typeof x !== "boolean")
    .map(([k, x]) => `${k.startsWith("--") ? k : kebab(k).replace(/^(webkit|moz)-/, "-$1-")}:${typeof x === "number" && x !== 0 && !k.startsWith("--") && !UNITLESS.test(k) ? x + "px" : x}`).join(";");
}
