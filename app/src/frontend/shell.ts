/** Découpe de la coquille du site : zones partagées et contenu de page. */
import { isElement, type IRNode } from "../ir.ts";
import { kebab } from "./html.ts";

export const unpart = (nodes: IRNode[]): IRNode[] => nodes.flatMap(n => n.type === "part" ? unpart(n.children) : isElement(n) ? [{ ...n, children: unpart(n.children) }] : [n]);
/** Une zone partagée n'en contient pas d'autre. */
export const flatParts = (nodes: IRNode[]): IRNode[] => nodes.map(n => n.type === "part" ? { ...n, children: unpart(n.children) } : isElement(n) ? { ...n, children: flatParts(n.children) } : n);

/** Donne un nom à chaque zone ; le même composant rendu différemment reçoit un autre nom. */
export class PartNames {
  private known = new Map<string, string>();
  wrap(component: string, nodes: IRNode[]): IRNode {
    const body = JSON.stringify(unpart(nodes), (k, v) => k === "loc" ? undefined : v as unknown), base = kebab(component);
    let name = base;
    for (let i = 2; this.known.has(name) && this.known.get(name) !== body; i++) name = `${base}-${i}`;
    this.known.set(name, body);
    return { type: "part", name, children: nodes };
  }
}

/** Site d'une seule page, sans routeur : l'en-tête et le pied de page sont séparés du contenu. */
export function splitSingle(nodes: IRNode[]): { shell: IRNode[]; body: IRNode[] } {
  const solid = (list: IRNode[]) => list.filter(n => n.type !== "text" || n.value.trim());
  const root = (n: IRNode | undefined): string => !n ? "" : n.type === "part" ? (solid(n.children).length === 1 ? root(solid(n.children)[0]) : "") : isElement(n) ? n.tag : "";
  const split = (list: IRNode[]): [IRNode[], IRNode[]] => {
    const all = solid(list), only = all[0];
    const semantic = /^(header|nav|footer|main|section|article)$/.test(root(only));
    if (all.length === 1 && only?.type === "part" && !semantic) return split(only.children); // App lui-même
    if (all.length === 1 && only && isElement(only) && !semantic) {
      const [shell, body] = split(only.children);
      return [[{ ...only, children: shell }], body];
    }
    let a = 0, b = all.length;
    // Un lien d'évitement (« Aller au contenu ») peut précéder l'en-tête.
    const start = all.findIndex(n => root(n) !== "a");
    if (start > 0 && /^(header|nav)$/.test(root(all[start]))) a = start;
    while (a < b && /^(header|nav)$/.test(root(all[a]))) a++;
    while (b > a && root(all[b - 1]) === "footer") b--;
    return [[...all.slice(0, a), { type: "page-slot" }, ...all.slice(b)], all.slice(a, b)];
  };
  const [shell, body] = split(nodes);
  return { shell, body: unpart(body) };
}

/** Titre d'une page qui n'en déclare pas. */
export const titleFrom = (p: string) => { if (p === "/") return "Accueil"; const s = p.split("/").pop()!.replace(/-/g, " "); return s.charAt(0).toUpperCase() + s.slice(1); };

/** Classes posées sur un lien ou son <li> quand la page visée est affichée. */
export class ActiveMarks {
  readonly map = new Map<string, string[]>();
  constructor(prefix: string) { this.prefix = prefix; }
  private prefix: string;
  /** Classe repère à ajouter à l'élément. */
  mark(names: string[]): string {
    for (const [mark, list] of this.map) if (list.join(" ") === names.join(" ")) return mark;
    const mark = this.map.size ? `${this.prefix}-${this.map.size + 1}` : this.prefix;
    this.map.set(mark, names);
    return mark;
  }
}
