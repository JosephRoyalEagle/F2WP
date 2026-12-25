/**
 * Composants Bootstrap pilotés par JavaScript → équivalents HTML que WordPress gère nativement.
 * Travaille sur l'IR : valable pour tous les frameworks.
 */
import { isElement, type IRElement, type IRNode } from "./ir.ts";
import type { Diagnostics } from "./diagnostics.ts";

const has = (e: IRElement, c: string) => (e.attrs.class ?? "").split(/\s+/).includes(c);
const without = (e: IRElement, c: string) => (e.attrs.class ?? "").split(/\s+/).filter(x => x !== c).join(" ");
function find(n: IRNode, f: (e: IRElement) => boolean): IRElement | undefined {
  if (!isElement(n)) return undefined;
  if (f(n)) return n;
  for (const c of n.children) { const r = find(c, f); if (r) return r; }
  return undefined;
}

export function adaptBootstrap(nodes: IRNode[], diag: Diagnostics, mobileMenu: string): IRNode[] {
  return nodes.flatMap((n): IRNode[] => {
    if (n.type === "part") { n.children = adaptBootstrap(n.children, diag, mobileMenu); return [n]; }
    if (!isElement(n)) return [n];
    if (has(n, "navbar-toggler")) return []; // remplacé par le bouton de menu natif
    if (has(n, "navbar-collapse")) n.attrs.class = without(n, "collapse") + (mobileMenu === "mobile" ? " f2wp-collapse" : "");
    if (has(n, "dropdown-toggle") && n.tag === "a") n.attrs.class = without(n, "dropdown-toggle");

    if (has(n, "accordion-item")) {
      const button = find(n, e => has(e, "accordion-button")), body = find(n, e => has(e, "accordion-body")), panel = find(n, e => has(e, "accordion-collapse"));
      if (button && body) {
        const open = !!panel && has(panel, "show");
        return [{
          type: "element", tag: "details", loc: n.loc, attrs: { class: n.attrs.class!, ...(open ? { open: "" } : {}) },
          children: [{ type: "element", tag: "summary", loc: button.loc, attrs: { class: without(button, "collapsed") }, children: button.children }, ...adaptBootstrap([body], diag, mobileMenu)],
        }];
      }
    }
    const js = n.attrs["data-bs-toggle"] ?? n.attrs["data-bs-ride"] ?? n.attrs["data-bs-slide"];
    if (js !== undefined && js !== "dropdown")
      diag.add("warning", "BOOTSTRAP_JS", `Composant Bootstrap « ${js || "carousel"} » : son JavaScript n'est pas exporté, le contenu masqué restera invisible.`, n.loc, "Afficher le contenu directement, ou utiliser un accordéon.");
    for (const k of Object.keys(n.attrs)) if (/^data-bs-|^aria-(expanded|controls)$/.test(k)) delete n.attrs[k];
    n.children = adaptBootstrap(n.children, diag, mobileMenu);
    return [n];
  });
}
