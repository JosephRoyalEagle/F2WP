/** JSX → arbre d'éléments React, évalué de façon statique. */
import type * as t from "@babel/types";
import type { Diagnostics } from "../diagnostics.ts";
import { evaluate, member, Native, NotStatic, type Host, type Scope } from "../frontend/evaluate.ts";
import type { IRNode, Loc } from "../ir.ts";

/** Composant fourni par F2WP à la place de celui d'une bibliothèque (Link, Routes…). */
export class HostComponent { readonly render: (props: Props, node: JsxNode) => IRNode[]; constructor(render: (props: Props, node: JsxNode) => IRNode[]) { this.render = render; } }
/** Composant introuvable : signalé seulement s'il est affiché. */
export class Missing { readonly why: string; constructor(why: string) { this.why = why; } }
export type Props = Record<string, unknown>;
export class JsxNode {
  readonly type: unknown; readonly name: string; readonly props: Props; readonly loc: Loc;
  constructor(type: unknown, name: string, props: Props, loc: Loc) { this.type = type; this.name = name; this.props = props; this.loc = loc; }
}
export const Fragment = new HostComponent(() => []); // traité directement par le moteur de rendu
export const noop = new Native(() => undefined);

export function jsxHost(file: string, source: string, diag: Diagnostics, load: Host["load"]): Host {
  const loc = (n: t.Node): Loc => ({ file, line: n.loc?.start.line ?? 1 });
  const code = (n: t.Node) => source.slice(n.start ?? 0, n.end ?? 0).replace(/\s+/g, " ");

  /** Une expression non statique est signalée à sa ligne, puis le rendu continue. */
  const safe = (n: t.Node, s: Scope): unknown => {
    try {
      const v = evaluate(n, s);
      const test = n.type === "ConditionalExpression" ? n.test : n.type === "LogicalExpression" && n.operator === "&&" ? n.left : undefined;
      if (test && (v === false || v === null) && /\bis[A-Z]|open|show|visible/i.test(code(test)))
        diag.add("info", "HIDDEN_CONTENT", `Contenu masqué à l'état initial, non exporté : ${code(test).slice(0, 80)}.`, loc(n));
      return v;
    } catch (e) {
      diag.add("error", "NOT_STATIC", `« ${code(n).slice(0, 80)} » : ${(e as Error).message}.`, loc(n), "Le contenu doit être connu à la compilation : constante, fichier de données local ou prop.");
      return undefined;
    }
  };

  const tag = (n: t.JSXElement["openingElement"]["name"], s: Scope): unknown => {
    if (n.type === "JSXNamespacedName") return `${n.namespace.name}:${n.name.name}`;
    if (n.type === "JSXIdentifier") return /^[a-z]/.test(n.name) ? n.name : s.get(n.name);
    const o = n.object.type === "JSXIdentifier" ? s.get(n.object.name) : tag(n.object, s);
    const v = member(o, n.property.name);
    if (v === undefined) throw new NotStatic(`« ${n.property.name} » est introuvable`);
    return v;
  };

  const children = (list: t.JSXElement["children"], s: Scope): unknown[] => list.flatMap((c): unknown[] => {
    if (c.type === "JSXText") { const v = jsxText(c.value); return v ? [v] : []; }
    if (c.type === "JSXExpressionContainer") return c.expression.type === "JSXEmptyExpression" ? [] : [safe(c.expression, s)];
    if (c.type === "JSXSpreadChild") return [safe(c.expression, s)];
    return [jsx(c, s)];
  });

  const jsx = (n: t.JSXElement | t.JSXFragment, s: Scope): JsxNode => {
    const props: Props = {};
    let type: unknown = Fragment, name = "Fragment";
    if (n.type === "JSXElement") {
      const open = n.openingElement;
      name = code(open.name);
      try { type = tag(open.name, s); } catch (e) { type = new Missing((e as Error).message); }
      if (!(type instanceof Missing)) for (const a of open.attributes) {
        if (a.type === "JSXSpreadAttribute") { const v = safe(a.argument, s); if (v && typeof v === "object") Object.assign(props, v); continue; }
        const k = a.name.type === "JSXIdentifier" ? a.name.name : `${a.name.namespace.name}:${a.name.name.name}`;
        if (k === "key" || k === "ref") continue;
        const v = a.value;
        if (!v) props[k] = true;
        else if (v.type === "StringLiteral") props[k] = v.value;
        else if (v.type !== "JSXExpressionContainer") props[k] = jsx(v as t.JSXElement, s);
        else if (/^on[A-Z]/.test(k)) { try { props[k] = evaluate(v.expression, s); } catch { props[k] = noop; } } // gestionnaire : jamais appelé
        else props[k] = safe(v.expression, s);
      }
    }
    const kids = children(n.children, s);
    if (kids.length) props.children = kids.length === 1 ? kids[0] : kids;
    return new JsxNode(type, name, props, loc(n));
  };

  return {
    file, load, jsx,
    skips(e) {
      if (e.type === "AwaitExpression" || e.type !== "CallExpression") return false;
      const c = e.callee, name = c.type === "Identifier" ? c.name : c.type === "MemberExpression" && c.property.type === "Identifier" ? c.property.name : "";
      if (c.type === "MemberExpression" && c.object.type === "Identifier" && c.object.name === "console") return true;
      if (!/^use[A-Z]/.test(name)) return false;
      if (/\b(fetch|axios|XMLHttpRequest)\b/.test(code(e)))
        diag.add("warning", "DATA_FETCH", "Des données sont chargées après l'affichage : elles ne sont pas exportées.", loc(e), "Placer les données dans un fichier local (src/data).");
      return true;
    },
  };
}

/** Règle de React : les retours à la ligne et leur indentation disparaissent, les espaces sur une ligne restent. */
export function jsxText(v: string): string {
  const lines = v.split(/\r\n|\n|\r/);
  return lines.map((l, i) => {
    let x = l.replace(/\t/g, " ");
    if (i) x = x.replace(/^ +/, "");
    if (i < lines.length - 1) x = x.replace(/ +$/, "");
    return x;
  }).filter(Boolean).join(" ");
}
