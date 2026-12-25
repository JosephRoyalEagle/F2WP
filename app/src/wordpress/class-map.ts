import { createHash } from "node:crypto";
import postcss from "postcss";
import nested from "postcss-nested";
import parser from "postcss-selector-parser";

export const shortHash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 8);

/**
 * Gutenberg pose les classes sur un conteneur (figure, div.wp-block-button…) et non
 * sur l'élément d'origine. On note où chaque classe a atterri, puis on réécrit le CSS.
 */
type Kind = "link" | "image" | "image-link" | "figure-image" | "figcaption" | "menu" | "summary" | "cite" | "table";
const TARGET: Record<Kind, { tag: string; prefix: string; inner: (tagged: boolean) => string }> = {
  link: { tag: "a", prefix: "", inner: t => t ? ">:is(a,:where(div.wp-block-button__link))" : ">:where(a,.wp-block-button__link)" },
  image: { tag: "img", prefix: "", inner: () => " img" },
  "image-link": { tag: "a", prefix: "a-", inner: t => t ? ">a" : ">:where(a)" },
  "figure-image": { tag: "img", prefix: "a-", inner: () => " img" },
  figcaption: { tag: "figcaption", prefix: "a-", inner: t => t ? ">figcaption" : ">:where(figcaption)" },
  menu: { tag: "ul", prefix: "a-", inner: t => t ? " ul:where(.wp-block-navigation__container)" : " :where(.wp-block-navigation__container)" },
  summary: { tag: "summary", prefix: "a-", inner: t => t ? ">summary" : ">:where(summary)" },
  cite: { tag: "cite", prefix: "a-", inner: t => t ? ">cite" : ">:where(cite)" },
  table: { tag: "table", prefix: "", inner: t => t ? ">table" : ">:where(table)" },
};
const STRUCTURAL = /^:(first|last|only|nth)-/;
/** Balises que WordPress style par une classe : une règle sur la balise seule serait battue. */
const NATIVE: Record<string, string> = {
  hr: ".wp-block-separator", blockquote: ".wp-block-quote", pre: ":is(.wp-block-code,.wp-block-preformatted)", figure: ".f2wp-fig", figcaption: ".f2wp-fig figcaption",
  table: ".wp-block-table table", td: ".wp-block-table td", th: ".wp-block-table th", tr: ".wp-block-table tr", thead: ".wp-block-table thead", tbody: ".wp-block-table tbody", tfoot: ".wp-block-table tfoot",
};
const HOST = ":where(.f2wp-w,.f2wp-i)";
/** Équivalent de CSS.escape() pour une classe (Tailwind : « md:w-1/2 »). */
const cssClass = (c: string) => "." + c.replace(/[^\w\u0080-\uffff-]/g, "\\$&").replace(/^(-?)(\d)/, (_, d: string, n: string) => `${d}\\3${n} `);

/** Avec la classe que le script du thème posera au même endroit (voir reveal.ts). */
const withRevealed = (c = "") => c.split(/\s+/).filter(Boolean).flatMap(x => x.startsWith("f2wp-reveal-") ? [x, x.slice(12)] : [x]);

export class ClassMap {
  /** Classes générées pour <style scoped>. */
  readonly scopes = new Set<string>();
  private plains = new Set<string>();
  private aliases = new Map<string, Set<Kind>>();
  private retagged = new Set<string>();
  private items = new Set<string>(["current-menu-item"]);
  private extra = new Map<string, string>();
  private inline = new Map<string, string>();

  plain(c?: string) { withRevealed(c).forEach(x => this.plains.add(x)); }
  alias(c: string | undefined, kind: Kind) {
    withRevealed(c).forEach(x => { if (x) this.aliases.set(x, (this.aliases.get(x) ?? new Set()).add(kind)); });
  }
  /** Classes d'un <li> de menu : WordPress les réunit avec celles de son lien. */
  item(c?: string) { this.plain(c); c?.split(/\s+/).forEach(x => x && this.items.add(x)); }
  retag(tag: string) { this.retagged.add(tag); }
  /** Classe triplée : un style en ligne l'emporte sur les règles du site. */
  inlineStyle(style: string) { const c = "i-" + shortHash(style); this.inline.set(c, `.${c}.${c}.${c}{${style}}`); return c; }
  size(w: string, h: string) {
    const px = (v: string) => /^\d+$/.test(v) ? v + "px" : v;
    const c = "i-" + shortHash(w + "x" + h);
    this.extra.set(c, `.${c}{--f2wp-w:${px(w)};--f2wp-h:${px(h)}}`);
    return c;
  }
  /** Styles en ligne, à placer après la feuille du site. */
  extraCss() { return [...this.extra.values(), this.rewrite([...this.inline.values()].join("\n"))].join("\n"); }

  rewrite(css: string): string {
    const root = flattenLayers(postcss([nested()]).process(css, { from: undefined }).root as postcss.Root);
    root.walkRules(r => {
      if (r.parent?.type === "atrule" && /keyframes$/.test((r.parent as postcss.AtRule).name)) return;
      r.selector = parser(sel => sel.each(s => {
        const variants = this.selector(s);
        if (variants.length === 1 && variants[0] === s.toString()) return;
        s.replaceWith(...variants.map(v => parser().astSync(v).first!) as never[]);
      })).processSync(r.selector);
    });
    return root.toString();
  }

  private selector(s: parser.Selector): string[] {
    // « :where(.space-y-4 > …) », « :is(.group:hover .x) » : le sélecteur utile est à l'intérieur.
    const only = s.nodes.length === 1 ? s.nodes[0]! : undefined;
    if (only?.type === "pseudo" && /^:(where|is)$/.test(only.value) && only.nodes.length)
      return [`${only.value}(${only.nodes.flatMap(x => this.selector(x as parser.Selector)).join(",")})`];
    const parts: { comb: string; nodes: parser.Node[] }[] = [{ comb: "", nodes: [] }];
    s.each(n => { if (n.type === "combinator") parts.push({ comb: n.value.trim() || " ", nodes: [] }); else parts.at(-1)!.nodes.push(n); });
    let out = [""];
    parts.forEach((p, i) => {
      const next = parts[i + 1]?.comb;
      const sibling = next === "+" || next === "~";
      const alts = this.compound(p.nodes, sibling);
      if ([">", "~", "+"].includes(p.comb) && (!next || sibling) && parts[0]!.nodes.some(n => n.type === "class")) alts.push(...this.anyChild(p.nodes, sibling));
      const before = parts[i - 1]?.nodes ?? [];
      const merged = (p.comb === " " || p.comb === ">") && before.some(n => n.type === "class")
        && before.every(n => n.type === "class" ? this.items.has(n.value) : n.type === "tag" ? n.value === "li" : n.type === "pseudo" || n.type === "attribute");
      // « .logo img.x » : le lien et son image partagent le même bloc, donc le même conteneur.
      const shared = (prefix: string) => (p.comb === " " || p.comb === ">") ? prefix.match(/^(.*\.a-[^\s>:]+)>(?::where\(a\)|a)$/)?.[1] : undefined;
      out = out.flatMap(prefix => alts.flatMap(a => [...(shared(prefix) && a.css.startsWith(".") && a.css.includes(HOST) ? [shared(prefix) + a.css] : []), prefix + (p.comb === " " ? " " : p.comb && a.loose && p.comb === ">" ? " " : p.comb) + a.css, ...(merged && a.css.startsWith(".") && a.css.includes(HOST) ? [prefix + a.css] : [])])).slice(0, 16);
    });
    return [...new Set(out)];
  }

  /** « > * » et « > :not(:last-child) » : l'enfant d'origine se trouve dans un conteneur ajouté par Gutenberg. */
  private anyChild(nodes: parser.Node[], hostOnly: boolean): { css: string; loose?: boolean }[] {
    if (!nodes.every(n => n.type === "universal" || (n.type === "pseudo" && (STRUCTURAL.test(n.value) || (n.value === ":not" && /\((:|\[hidden)/.test(n.toString())))))) return [];
    const pos = nodes.filter(n => n.type === "pseudo").map(n => n.toString()).join("");
    if (hostOnly) return [{ css: `:where(.f2wp-c)>:where(.f2wp-w)${pos}` }, { css: `:where(.wp-block-navigation-item)${pos}`, loose: true }];
    return [
      { css: `:where(.f2wp-w)${pos}>:where(img,a>img,.wp-block-button__link)` },
      { css: `:where(.f2wp-c)>:where(.f2wp-w)${pos}>:where(.wp-block-button__link)` },
      { css: `:where(.f2wp-flat .wp-block-navigation-item)${pos}>:where(a)`, loose: true },
    ];
  }

  private compound(nodes: parser.Node[], hostOnly: boolean): { css: string; loose?: boolean }[] {
    const str = (n: parser.Node[]) => n.map(x => x.toString().trim()).join("");
    const tag = nodes.find(n => n.type === "tag") as parser.Tag | undefined;
    const classes = nodes.filter((n): n is parser.ClassName => n.type === "class").map(n => n.value);
    const alts: { css: string; loose?: boolean }[] = [];

    const native = nodes.map(n => {
      if (n.type === "id" && /^(app|root)$/.test(n.value)) return ":is(.wp-site-blocks)";
      if (n.type === "class" && /^router-link-(exact-)?active$/.test(n.value)) return "[aria-current=page]";
      // Classe aussi portée par un conteneur : elle ne doit pas s'y appliquer une seconde fois.
      if (n.type === "class" && ["link", "image", "table"].some(k => this.aliases.get(n.value)?.has(k as Kind)) && !this.scopes.has(n.value)) return n.toString().trim() + ":where(:not(.f2wp-w,.f2wp-i))";
      if (n.type !== "tag") return n.toString().trim();
      const name = n.value.toLowerCase();
      const self = ["p", "div"].includes(name) ? `${name}:where(:not(.f2wp-t,.f2wp-w${name === "p" ? ",.f2wp-c" : ""}))` : name === "figure" ? "figure:where(:not(.f2wp-w))" : n.value;
      // Dans l'éditeur, le texte d'un bouton est un div modifiable et non un lien.
      if (name === "a") return this.retagged.has("a") ? ":is(a,:where(.t-a,div.wp-block-button__link))" : ":is(a,:where(div.wp-block-button__link))";
      return this.retagged.has(name) ? `:is(${self},:where(.t-${name}))` : self;
    });
    // Un sélecteur de type doit rester en tête ; :is() convient partout.
    if (!classes.length || classes.some(c => this.plains.has(c) || !this.aliases.has(c))) alts.push({ css: native.join("") });

    const pseudo = nodes.filter(n => !["tag", "class"].includes(n.type));
    const structural = (n: parser.Node) => n.type === "pseudo" && (STRUCTURAL.test(n.value) || (n.value === ":not" && /:(first|last|only|nth)-/.test(n.toString())));
    const host = str(pseudo.filter(structural)), inner = pseudo.filter(n => !structural(n)).map(n => n.toString().trim()).join("");
    const active = classes.filter(c => /^router-link-/.test(c)).length ? "[aria-current=page]" : "";
    const own = classes.filter(c => !/^router-link-/.test(c));

    if (own.length) {
      const kinds = [...(this.aliases.get(own[0]!) ?? [])].filter(k => own.every(c => this.aliases.get(c)?.has(k)) && (!tag || tag.value.toLowerCase() === TARGET[k].tag || (k === "link" && tag.value === "button")));
      for (const k of kinds) {
        // Accordéon Bootstrap : « pas replié » devient l'état ouvert de <details>.
        if (k === "summary" && inner.includes(":not(.collapsed)")) {
          alts.push({ css: `${own.map(c => cssClass("a-" + c)).join("")}:where([open])>:where(summary)${inner.replace(":not(.collapsed)", ":not(.f2wp-t)")}`, loose: true });
          continue;
        }
        const t = TARGET[k], h = own.map(c => cssClass(t.prefix + c)).join("") + (t.prefix ? "" : HOST) + host;
        alts.push(hostOnly ? { css: h, loose: true } : { css: h + (tag?.value === "button" ? ">button" : t.inner(!!tag)) + active + inner, loose: true });
      }
      // Cellules de core/table : sans classe possible, la portée vient de l'ancêtre (spécificité conservée).
      if (tag && /^(t[hdr]|thead|tbody|tfoot)$/.test(tag.value) && own.every(c => this.scopes.has(c)))
        alts.push({ css: `${tag.value}:where(.wp-block-table *)${":not(.f2wp-t)".repeat(own.length)}${host}${inner}` });
    } else if (tag?.value === "a" || tag?.value === "button") {
      // Même élément, mais la feuille native des boutons (une classe) l'emporterait sur un simple « a ».
      const w = `:where(.f2wp-w)${host}`;
      alts.push(hostOnly ? { css: w, loose: true } : { css: `${w}>${tag.value}:where(.wp-block-button__link)${active}${inner}`, loose: true });
      if (!host && !hostOnly) alts.push({ css: `:where(.f2wp-w)>.wp-block-button__link${tag.value === "a" ? ":where(a,div)" : ":where(button)"}${active}${inner}`, loose: true });
      if (tag.value === "a" && !hostOnly) alts.push({ css: `:where(.f2wp-nav .wp-block-navigation-item)${host}>a${active}${inner}`, loose: true });
      if (host) alts.shift();
    } else if (tag && NATIVE[tag.value]) {
      alts.push({ css: NATIVE[tag.value]! + pseudo.map(n => n.toString().trim()).join("") });
    } else if (tag?.value === "img") {
      alts.push({ css: `.f2wp-w${host} img${inner}`, loose: true });
      if (host) alts.shift();
    }
    return alts.length ? alts : [{ css: native.join("") }];
  }
}

/**
 * Retire les @layer en conservant leur ordre. Nécessaire : le CSS de WordPress est hors
 * couche et l'emporterait sur toute règle en couche (Tailwind 4, par exemple).
 */
export function flattenLayers(root: postcss.Root): postcss.Root {
  const layers = new Map<string, postcss.ChildNode[]>();
  const free: postcss.ChildNode[] = [];
  let anonymous = 0;
  const visit = (nodes: postcss.ChildNode[], prefix: string, wrap: (n: postcss.ChildNode[]) => postcss.ChildNode[], into: postcss.ChildNode[]) => {
    for (const n of nodes) {
      if (n.type === "atrule" && n.name === "layer") {
        const names = n.params ? n.params.split(",").map(x => prefix + x.trim()) : [`${prefix}#${anonymous++}`];
        for (const name of names) if (!layers.has(name)) layers.set(name, []);
        if (n.nodes) visit([...n.nodes], names[0] + ".", wrap, layers.get(names[0]!)!);
      } else if (n.type === "atrule" && ["media", "supports", "container"].includes(n.name) && n.nodes?.some(c => c.type === "atrule" && c.name === "layer")) {
        const shell = n;
        visit([...n.nodes], prefix, x => wrap([shell.clone({ nodes: x } as never)]), into);
      } else into.push(...wrap([n]));
    }
  };
  visit([...root.nodes], "", n => n, free);
  if (!layers.size) return root;
  const out = postcss.root();
  // Une couche passe après ses sous-couches.
  const names = [...layers.keys()].filter(n => !n.includes("."));
  const emit = (name: string) => { for (const k of layers.keys()) if (k.startsWith(name + ".") && !k.slice(name.length + 1).includes(".")) emit(k); out.append(layers.get(name)!); };
  names.forEach(emit);
  out.append(free);
  return out;
}
