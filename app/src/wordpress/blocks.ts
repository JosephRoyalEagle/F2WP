/** IR → blocs Gutenberg natifs. Le balisage doit être exactement celui que produit l'éditeur. */
import { hasChannel } from "../forms.ts";
import { ASSET, isElement, type IRElement, type IRNode } from "../ir.ts";
import { BURGER_NAV } from "../burger.ts";
import type { Diagnostics } from "../diagnostics.ts";
import type { Config } from "../config.ts";
import type { MediaRegistry } from "./media.ts";
import { ClassMap, shortHash } from "./class-map.ts";

const INLINE = new Set(["span", "strong", "b", "em", "i", "u", "s", "small", "mark", "code", "kbd", "sub", "sup", "br", "a", "abbr", "time", "cite", "q", "del", "ins", "var", "samp", "bdi", "wbr"]);
const VOID = new Set(["br", "img", "hr", "input", "source", "track", "wbr", "area", "embed", "col"]);
const RAW = new Set(["svg", "form", "input", "select", "textarea", "iframe", "video", "audio", "picture", "canvas", "object", "math", "label", "fieldset", "dl", "map", "progress", "meter"]);
/** Balises dont le conteneur WordPress remplace la balise d'origine. */
export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escAttr = (s: string) => esc(s).replace(/"/g, "&quot;");

interface NavItem { a: IRElement; li?: IRElement; sub?: NavItem[] }
type Attrs = Record<string, unknown>;
const json = (a: Attrs) => {
  const clean = Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined && v !== ""));
  if (!Object.keys(clean).length) return "";
  // Même échappement que serializeAttributes() de Gutenberg.
  return JSON.stringify(clean).replace(/--/g, "\\u002d\\u002d").replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\\"/g, "\\u0022") + " ";
};
export const block = (name: string, attrs: Attrs, inner?: string) =>
  inner === undefined ? `<!-- wp:${name} ${json(attrs)}/-->` : `<!-- wp:${name} ${json(attrs)}-->\n${inner}\n<!-- /wp:${name} -->`;
const cls = (...c: (string | undefined)[]) => c.filter(Boolean).join(" ");

const blank = (n: IRNode) => n.type === "text" && !n.value.trim();
const solid = (nodes: IRNode[]) => nodes.filter(n => !blank(n));
const isInline = (n: IRNode): boolean => n.type === "text" || (isElement(n) && INLINE.has(n.tag) && n.children.every(isInline));
const inlineOnly = (nodes: IRNode[]) => nodes.every(isInline);
const contains = (n: IRNode, f: (e: IRElement) => boolean): boolean => isElement(n) && (f(n) || n.children.some(c => contains(c, f)));

export class BlockMapper {
  readonly classes: ClassMap;
  readonly parts = new Map<string, IRNode[]>();
  private diag: Diagnostics; private media: MediaRegistry; private cfg: Config;
  /** true : contenu stocké en base (images liées à la médiathèque) ; false : fichiers du thème. */
  library = true;
  /** Un menu WordPress est relié au bouton de menu du site (voir burger.ts). */
  burger = false;
  private inNav = false;
  private inFooter = false;
  /** Le bouton de menu sert au menu principal ; les liens d'un pied de page restent visibles. */
  private get overlay() { return this.inFooter ? "never" : this.cfg.mobileMenu; }
  slot = "";
  constructor(cfg: Config, diag: Diagnostics, media: MediaRegistry, classes: ClassMap) { this.cfg = cfg; this.diag = diag; this.media = media; this.classes = classes; }

  map(nodes: IRNode[]): string {
    const out: string[] = [];
    let run: IRNode[] = [], buttons: IRElement[] = [];
    const flush = () => {
      if (solid(run).length) out.push(this.paragraph(run, { class: "f2wp-c" }));
      run = [];
      if (buttons.length) out.push(block("buttons", { className: "f2wp-c" }, `<div class="wp-block-buttons f2wp-c">${buttons.map(b => this.button(b)).join("\n\n")}</div>`));
      buttons = [];
    };
    const mixed = nodes.some(n => n.type === "text" && n.value.trim());
    for (const n of nodes) {
      if (mixed && isInline(n)) { if (buttons.length) flush(); run.push(n); continue; }
      if (blank(n)) continue;
      if (isElement(n) && isButton(n)) { if (run.length) flush(); buttons.push(n); continue; }
      flush();
      const b = this.node(n);
      if (b) out.push(b);
    }
    flush();
    return out.join("\n\n");
  }

  private node(n: IRNode): string {
    switch (n.type) {
      case "text": return this.paragraph([n], { class: "f2wp-c" });
      case "raw": this.diag.add("warning", "RAW_HTML", "HTML brut conservé dans un bloc « HTML personnalisé ».", n.loc); return block("html", {}, n.html);
      case "page-slot": return this.slot;
      case "part":
        this.parts.set(n.name, n.children);
        return block("template-part", { slug: n.name, tagName: "div", className: "f2wp-c" });
      case "element": return this.element(n);
    }
  }

  private element(e: IRElement): string {
    const { tag, children } = e;
    if (["script", "style", "noscript", "link", "meta"].includes(tag)) { this.diag.add("warning", "TAG_IGNORED", `<${tag}> ignoré dans un template.`, e.loc); return ""; }
    if (/^h[1-6]$/.test(tag)) {
      if (!inlineOnly(children)) return this.group(e, tag);
      const { className, id } = this.common(e);
      return block("heading", { level: tag === "h2" ? undefined : Number(tag[1]), className },
        `<${tag}${id} class="${escAttr(cls("wp-block-heading", className))}">${this.inline(children)}</${tag}>`);
    }
    if (tag === "p") return inlineOnly(children) || children.every(c => isInline(c) || (isElement(c) && c.tag === "img")) ? this.paragraph(children, this.attrsOf(e)) : this.group(e, "div");
    if (tag === "img") return this.image(e);
    if (tag === "figure") {
      const kids = solid(children).filter(isElement);
      const img = kids.find(k => k.tag === "img"), cap = kids.find(k => k.tag === "figcaption");
      if (img && kids.length === (cap ? 2 : 1) && (!cap || inlineOnly(cap.children))) return this.figure(e, img, cap);
      return this.group(e, "figure");
    }
    if (tag === "a") return this.link(e);
    if (tag === "button") return inlineOnly(children) ? this.map([e]) : this.raw(e, "Bouton contenant une icône ou une structure complexe");
    if (tag === "hr") {
      const { className } = this.common(e);
      return block("separator", { className }, `<hr class="${escAttr(cls("wp-block-separator has-alpha-channel-opacity", className))}"/>`);
    }
    if ((tag === "ul" || tag === "ol") && this.isSimpleList(e) && !(this.inNav && this.navItems(e))) return this.list(e);
    if (tag === "blockquote") return this.quote(e);
    if (tag === "details") return this.details(e);
    if (tag === "table") return this.table(e);
    if (tag === "pre") {
      const { className, id } = this.common(e);
      const only = solid(children);
      if (only.length === 1 && isElement(only[0]!) && only[0].tag === "code" && !Object.keys(only[0].attrs).length)
        return block("code", { className }, `<pre${id} class="${escAttr(cls("wp-block-code", className))}"><code>${this.inline(only[0].children, true)}</code></pre>`);
      return block("preformatted", { className }, `<pre${id} class="${escAttr(cls("wp-block-preformatted", className))}">${this.inline(children, true)}</pre>`);
    }
    if (tag === "form" && hasChannel(Object.keys(e.attrs))) return block("html", {}, this.html(e)); // signalé par forms.ts
    if (RAW.has(tag)) return this.raw(e, tag === "canvas" ? "<canvas> vide, car son dessin vient de JavaScript non exporté (utiliser une image, un SVG ou une animation CSS)" : tag === "form" ? "Formulaire sans envoi (voir « Formulaires » dans le Standard)" : `<${tag}>`);

    const nav = tag === "nav" || this.inNav ? this.navItems(e) : undefined;
    if (nav) return this.navigation(e, nav);

    // Un conteneur purement textuel devient un paragraphe directement modifiable.
    const kids = solid(children);
    const onlyLinks = kids.length > 0 && kids.every(k => isElement(k) && k.tag === "a");
    if (["div", "span", "figcaption", "address"].includes(tag) && kids.length && inlineOnly(children) && !onlyLinks) {
      const a = this.attrsOf(e);
      a.class = cls(a.class, "f2wp-t", "t-" + tag);
      this.classes.retag(tag);
      return this.paragraph(children, a);
    }
    if (INLINE.has(tag) && inlineOnly(children)) return this.paragraph([e], { class: "f2wp-c" });
    return this.group(e, tag);
  }

  /** Classes, ancre et style en ligne (converti en classe, car Gutenberg refuse un attribut style inconnu). */
  private attrsOf(e: IRElement): Record<string, string> {
    const a = { ...e.attrs };
    if (a.style) { a.class = cls(a.class, this.classes.inlineStyle(a.style)); delete a.style; }
    for (const k of Object.keys(a)) {
      if (["class", "id", "href", "src", "alt", "target", "rel", "width", "height", "loading", "decoding", "fetchpriority", "open", "type", "start", "reversed", "title", "to"].includes(k)) continue;
      if (k === "aria-label" || k === "aria-hidden" || k === "role") continue;
      this.diag.add("info", "ATTRIBUTE_DROPPED", `Attribut « ${k} » retiré de <${e.tag}> (non géré par le bloc natif).`, e.loc);
    }
    return a;
  }
  private common(e: IRElement, extra = "") {
    const a = this.attrsOf(e);
    this.classes.plain(a.class);
    return { className: cls(a.class, extra) || undefined, id: a.id ? ` id="${escAttr(a.id)}"` : "" };
  }

  private paragraph(children: IRNode[], a: Record<string, string>): string {
    this.classes.plain(a.class);
    return block("paragraph", { className: a.class }, `<p${a.id ? ` id="${escAttr(a.id)}"` : ""}${a.class ? ` class="${escAttr(a.class)}"` : ""}>${this.inline(children)}</p>`);
  }

  private group(e: IRElement, tag: string): string {
    let out = tag;
    const was = this.inNav;
    const footer = this.inFooter;
    if (tag === "nav") this.inNav = true;
    if (tag === "footer") this.inFooter = true;
    const inner = this.map(e.children);
    this.inNav = was; this.inFooter = footer;
    let extra = "";
    if ((tag === "nav" && inner.includes("<!-- wp:navigation ")) || tag === "button") out = "div";
    if (out !== e.tag) { extra = `f2wp-t t-${e.tag}`; this.classes.retag(e.tag); }
    const { className, id } = this.common(e, extra);
    const label = e.attrs["aria-label"];
    return block("group", { tagName: out === "div" ? undefined : out, className, ariaLabel: label },
      `<${out}${id}${label ? ` aria-label="${escAttr(label)}"` : ""} class="${escAttr(cls("wp-block-group", className))}">${inner}</${out}>`);
  }

  private href(h: string | undefined): string {
    if (!h) return "";
    if (h.startsWith(ASSET)) {
      const file = h.slice(ASSET.length);
      // Le contenu d'une page pointe vers la médiathèque : le fichier doit y être copié.
      if (this.library) this.media.add(file).inLibrary = true;
      return this.media.token(file);
    }
    if (h.startsWith("/") && !h.startsWith("//")) {
      const [, p, rest] = h.match(/^([^?#]*)(.*)$/)!;
      return `%F2WP_URL:${p === "/" ? "/" : p!.replace(/\/?$/, "/")}%${rest}`;
    }
    if (/^\s*(javascript|data|vbscript):/i.test(h)) return "#";
    return h;
  }

  private button(e: IRElement): string {
    const a = this.attrsOf(e);
    this.classes.alias(a.class, "link");
    const className = cls(a.class, "f2wp-w");
    const isBtn = e.tag === "button";
    const type = a.type ?? "submit";
    const attr = isBtn ? ` type="${escAttr(type)}"` : a.href !== undefined ? ` href="${escAttr(this.href(a.href))}"` : "";
    const more = (a.target ? ` target="${escAttr(a.target)}"` : "") + (a.rel ? ` rel="${escAttr(a.rel)}"` : "");
    return block("button", { tagName: isBtn ? "button" : undefined, type: isBtn && type !== "button" ? type : undefined, className },
      `<div${a.id ? ` id="${escAttr(a.id)}"` : ""} class="${escAttr(cls("wp-block-button", className))}"><${e.tag}${attr.startsWith(" type") ? attr : ""} class="wp-block-button__link wp-element-button"${attr.startsWith(" href") ? attr : ""}${isBtn ? "" : more}>${this.inline(e.children)}</${e.tag}></div>`);
  }

  private link(e: IRElement): string {
    const kids = solid(e.children);
    if (kids.length === 1 && isElement(kids[0]!) && kids[0].tag === "img") {
      this.classes.alias(e.attrs.class, "image-link");
      return this.image(kids[0], e);
    }
    if (contains(e, x => x.tag === "svg")) return this.raw(e, "Lien contenant une icône SVG");
    if (kids.every(k => isInline(k) || (isElement(k) && k.tag === "img"))) return this.paragraph([e], { class: "f2wp-c" });
    // Carte cliquable : WordPress n'a pas de groupe-lien. Le lien va sur le premier texte et couvre la carte.
    const copy = structuredClone(e);
    const target = firstText(copy);
    if (!target) return this.raw(e, "Lien sans texte");
    target.children = [{ type: "element", tag: "a", attrs: { ...pick(e.attrs, ["href", "target", "rel"]), class: "f2wp-cover" }, children: target.children }];
    this.classes.plain("f2wp-cover");
    for (const k of ["href", "target", "rel"]) delete copy.attrs[k];
    copy.attrs.class = cls(copy.attrs.class, "f2wp-card");
    return this.group(copy, "div");
  }

  private image(e: IRElement, link?: IRElement): string {
    const a = this.attrsOf(e);
    this.classes.alias(a.class, "image");
    const sized = a.width && a.height ? this.classes.size(a.width, a.height) : "";
    const lc = link ? this.attrsOf(link).class : undefined;
    return this.imageBlock(a, cls(a.class, lc?.split(" ").map(c => "a-" + c).join(" "), sized, "f2wp-w"), "", link, "");
  }
  private figure(e: IRElement, img: IRElement, cap?: IRElement): string {
    const a = this.attrsOf(img), f = this.attrsOf(e);
    this.classes.plain(f.class); this.classes.alias(a.class, "figure-image"); this.classes.alias(cap?.attrs.class, "figcaption");
    const marks = cls(a.class?.split(" ").map(c => "a-" + c).join(" "), cap?.attrs.class?.split(" ").map(c => "a-" + c).join(" "));
    return this.imageBlock(a, cls(f.class, marks, "f2wp-fig"), cap ? `<figcaption class="wp-element-caption">${this.inline(cap.children)}</figcaption>` : "", undefined, f.id ? ` id="${escAttr(f.id)}"` : "");
  }
  private imageBlock(a: Record<string, string>, className: string, caption: string, link: IRElement | undefined, id: string): string {
    const src = a.src ?? "";
    const local = src.startsWith(ASSET) ? src.slice(ASSET.length) : undefined;
    const mediaId = local && this.library ? this.media.idToken(local) : undefined;
    if (a.alt === undefined) this.diag.add("warning", "IMAGE_ALT", "Image sans attribut alt.", undefined);
    const img = `<img src="${escAttr(local ? this.media.token(local) : src)}" alt="${escAttr(a.alt ?? "")}"${mediaId ? ` class="wp-image-${mediaId}"` : ""}/>`;
    const href = link && this.href(link.attrs.href);
    const more = link ? (link.attrs.target ? ` target="${escAttr(link.attrs.target)}"` : "") + (link.attrs.rel ? ` rel="${escAttr(link.attrs.rel)}"` : "") : "";
    return block("image", { id: mediaId, sizeSlug: "full", linkDestination: link ? "custom" : "none", className },
      `<figure${id} class="${escAttr(cls("wp-block-image size-full", className))}">${href ? `<a href="${escAttr(href)}"${more}>${img}</a>` : img}${caption}</figure>`);
  }

  private isSimpleList(e: IRElement): boolean {
    return solid(e.children).length > 0 && solid(e.children).every(li => isElement(li) && li.tag === "li" && solid(li.children).length > 0 && li.children.every(c => isInline(c) || (isElement(c) && /^[uo]l$/.test(c.tag) && this.isSimpleList(c))));
  }
  private list(e: IRElement): string {
    const { className, id } = this.common(e);
    const items = solid(e.children).map(li => {
      const l = li as IRElement, c = this.common(l);
      const nested = l.children.filter((x): x is IRElement => isElement(x) && /^[uo]l$/.test(x.tag));
      return block("list-item", { className: c.className }, `<li${c.id}${c.className ? ` class="${escAttr(c.className)}"` : ""}>${this.inline(l.children.filter(x => !nested.includes(x as IRElement)))}${nested.map(n => this.list(n)).join("")}</li>`);
    }).join("\n\n");
    return block("list", { ordered: e.tag === "ol" ? true : undefined, className }, `<${e.tag}${id} class="${escAttr(cls("wp-block-list", className))}">${items}</${e.tag}>`);
  }

  private quote(e: IRElement): string {
    const { className, id } = this.common(e);
    const kids = solid(e.children);
    const last = kids.at(-1);
    const cite = last && isElement(last) && (last.tag === "cite" || last.tag === "footer") && inlineOnly(last.children) ? last : undefined;
    let marks = "";
    if (cite) { this.classes.alias(cite.attrs.class, "cite"); marks = cite.attrs.class?.split(" ").map(c => "a-" + c).join(" ") ?? ""; }
    const inner = this.map(cite ? e.children.filter(c => c !== cite) : e.children);
    const c = cls(className, marks) || undefined;
    return block("quote", { className: c }, `<blockquote${id} class="${escAttr(cls("wp-block-quote", c))}">${inner}${cite ? `<cite>${this.inline(cite.children)}</cite>` : ""}</blockquote>`);
  }

  private details(e: IRElement): string {
    const { className, id } = this.common(e);
    const sum = e.children.find((c): c is IRElement => isElement(c) && c.tag === "summary");
    if (!sum || !inlineOnly(sum.children)) return this.raw(e, "<details> sans <summary> textuel");
    this.classes.alias(sum.attrs.class, "summary");
    const c = cls(className, sum.attrs.class?.split(" ").map(x => "a-" + x).join(" ")) || undefined;
    const open = e.attrs.open !== undefined;
    return block("details", { showContent: open || undefined, className: c },
      `<details${id} class="${escAttr(cls("wp-block-details", c))}"${open ? " open" : ""}><summary>${this.inline(sum.children)}</summary>${this.map(e.children.filter(x => x !== sum))}</details>`);
  }

  private table(e: IRElement): string {
    const rows = (n: IRElement) => solid(n.children).filter(isElement);
    const sections = rows(e);
    // core/table n'accepte aucune classe sur ses lignes et cellules, hormis celles de portée que le CSS réécrit.
    const bare = (n: IRElement) => Object.entries(n.attrs).every(([k, v]) => k === "class" && v.split(" ").every(c => this.classes.scopes.has(c)));
    const ok = sections.every(s => ["thead", "tbody", "tfoot"].includes(s.tag) && bare(s) && rows(s).every(r => r.tag === "tr" && bare(r) && rows(r).every(c => /^t[hd]$/.test(c.tag) && bare(c) && inlineOnly(c.children))));
    if (!ok) return this.raw(e, "Tableau complexe");
    const a = this.attrsOf(e);
    this.classes.alias(a.class, "table");
    const c = cls(a.class, "f2wp-w");
    const html = sections.map(s => `<${s.tag}>${rows(s).map(r => `<tr>${rows(r).map(x => `<${x.tag}>${this.inline(x.children)}</${x.tag}>`).join("")}</tr>`).join("")}</${s.tag}>`).join("");
    return block("table", { hasFixedLayout: false, className: c }, `<figure class="${escAttr(cls("wp-block-table", c))}"><table>${html}</table></figure>`);
  }

  /** Liens d'un menu simple : <nav><a/>…</nav>, <ul><li><a/></li>…</ul>. */
  private navItems(e: IRElement, nested = false): { ul?: IRElement; items: NavItem[] } | undefined {
    let kids = solid(e.children), ul: IRElement | undefined = e.tag === "ul" ? e : undefined;
    if (!ul && kids.length === 1 && isElement(kids[0]!) && kids[0].tag === "ul") { ul = kids[0]; kids = solid(ul.children); }
    const items = kids.map(k => {
      if (!isElement(k)) return undefined;
      if (ul) { const c = solid(k.children); 
        const a = c[0], subUl = c[1];
        if (k.tag !== "li" || c.length > 2 || !a || !isElement(a) || a.tag !== "a" || !inlineOnly(a.children)) return undefined;
        if (!subUl) return { a, li: k };
        const sub = isElement(subUl) && subUl.tag === "ul" ? this.navItems(subUl, true) : undefined;
        return sub ? { a, li: k, sub: sub.items } : undefined;
      }
      return k.tag === "a" && inlineOnly(k.children) ? { a: k } : undefined;
    });
    const min = e.tag === "nav" || nested ? 1 : 2;
    return items.length >= min && items.every(Boolean) ? { ul, items: items as NavItem[] } : undefined;
  }

  private navigation(e: IRElement, nav: NonNullable<ReturnType<BlockMapper["navItems"]>>): string {
    const link = ({ a, li, sub }: NavItem, top = true): string => {
      const at = this.attrsOf(a), l = li ? this.attrsOf(li) : {} as Record<string, string>;
      this.classes.alias(at.class, "link"); this.classes.item(l.class);
      const href = at.href ?? "", page = href.startsWith("/") && !href.includes("#");
      const attrs = {
        label: this.inline(a.children), ...(page ? { type: "page", id: `%F2WP_PAGE_ID:${href}%` } : {}),
        url: this.href(href), kind: page ? "post-type" : "custom", opensInNewTab: at.target === "_blank" || undefined, rel: at.rel,
        className: cls(at.class, l.class, "f2wp-i"), isTopLevelLink: top,
      };
      return sub ? block("navigation-submenu", { ...attrs, isTopLevelItem: top, isTopLevelLink: undefined }, sub.map(s => link(s, false)).join("\n")) : block("navigation-link", attrs);
    };
    const links = nav.items.map(i => link(i)).join("\n");
    let className: string | undefined;
    const own = this.attrsOf(e);
    // « hidden md:flex » cachait le menu au profit d'un burger en JavaScript : WordPress fournit le sien.
    const burger = own.class?.split(" ").includes(BURGER_NAV) && this.overlay === "mobile";
    if (burger) this.burger = true;
    else if (this.overlay === "mobile") for (const x of [own, nav.ul?.attrs]) if (x?.class) x.class = x.class.split(/\s+/).filter(c => c !== "hidden").join(" ");
    if (nav.ul) {
      const u = this.attrsOf(nav.ul);
      this.classes.alias(u.class, "menu");
      const marks = u.class?.split(" ").map(c => "a-" + c).join(" ");
      if (e === nav.ul) className = cls(marks, burger ? BURGER_NAV : "", "f2wp-nav f2wp-c");
      else { this.classes.plain(own.class); className = cls(own.class, marks, "f2wp-nav"); }
    } else {
      this.classes.plain(own.class);
      className = cls(own.class, "f2wp-nav f2wp-flat", e.tag === "nav" ? "" : `f2wp-t t-${e.tag}`);
      if (e.tag !== "nav") this.classes.retag(e.tag);
    }
    const label = own["aria-label"];
    return block("navigation", { overlayMenu: this.overlay, className, ariaLabel: label }, links);
  }

  private raw(e: IRElement, what: string): string {
    this.diag.add("warning", "RAW_HTML", `${what} : conservé dans un bloc « HTML personnalisé », modifiable uniquement en HTML.`, e.loc);
    return block("html", {}, this.html(e));
  }
  private html(n: IRNode): string {
    if (n.type === "text") return esc(n.value);
    if (n.type === "raw") return n.html;
    if (!isElement(n)) return "";
    if (n.tag === "script") return "";
    this.classes.plain(n.attrs.class);
    const at = Object.entries(n.attrs).map(([k, v]) => /^on/i.test(k) ? "" : ` ${k}="${escAttr(["src", "href", "poster"].includes(k) ? (v.startsWith("#") ? v : this.href(v)) : v)}"`).join("");
    return VOID.has(n.tag) ? `<${n.tag}${at}/>` : `<${n.tag}${at}>${n.children.map(c => this.html(c)).join("")}</${n.tag}>`;
  }

  /** Texte enrichi d'un bloc : espaces normalisés comme le ferait le navigateur. */
  private inline(nodes: IRNode[], pre = false): string {
    const go = (n: IRNode): string => {
      if (n.type === "text") return esc(pre ? n.value : n.value.replace(/\s+/g, " "));
      if (!isElement(n)) return "";
      this.classes.plain(n.attrs.class);
      const at = Object.entries(n.attrs).map(([k, v]) => /^on/i.test(k) ? "" : ` ${k}="${escAttr(k === "href" || k === "src" ? this.href(v) : v)}"`).join("");
      return VOID.has(n.tag) ? `<${n.tag}${at}>` : `<${n.tag}${at}>${n.children.map(go).join("")}</${n.tag}>`;
    };
    const s = nodes.map(go).join("");
    return pre ? s : s.replace(/ {2,}/g, " ").trim();
  }
}

const pick = (o: Record<string, string>, keys: string[]) => Object.fromEntries(keys.filter(k => k in o).map(k => [k, o[k]!]));
const isButton = (e: IRElement) => (e.tag === "a" || e.tag === "button") && solid(e.children).length > 0 && inlineOnly(e.children);
function firstText(e: IRElement): IRElement | undefined {
  const all: IRElement[] = [];
  const walk = (n: IRNode) => { if (isElement(n)) { if (n !== e && solid(n.children).length && inlineOnly(n.children) && !contains(n, x => x.tag === "a")) all.push(n); else n.children.forEach(walk); } };
  walk(e);
  return all.find(x => /^h[1-6]$/.test(x.tag)) ?? all[0];
}
export { shortHash };
