/**
 * Fenêtre ouverte au chargement (bannière cookies, annonce) : c'est du JavaScript, non exporté, qui la ferme.
 * Exportée, elle resterait affichée sur toutes les pages. Travaille sur l'IR : valable pour tous les frameworks.
 */
import { isElement, type IRElement, type IRNode } from "./ir.ts";
import type { Diagnostics } from "./diagnostics.ts";

const has = (nodes: IRNode[], tag: string): boolean => nodes.some(n => "children" in n && ((isElement(n) && n.tag === tag) || has(n.children, tag)));
const names = (e: IRElement) => `${e.attrs.id ?? ""} ${e.attrs.class ?? ""}`;

export function removeDialogs(nodes: IRNode[], diag: Diagnostics): IRNode[] {
  return nodes.flatMap((n): IRNode[] => {
    if (!("children" in n)) return [n];
    if (isElement(n)) {
      const cookies = /(^|[\s_-])(cookies?|consent)([\s_-]|$)/i.test(names(n)) && has(n.children, "button");
      if (cookies || /^(alert)?dialog$/.test(n.attrs.role ?? "") || (n.tag === "dialog" && "open" in n.attrs)) {
        diag.add("warning", "DIALOG", cookies ? "Bannière cookies non exportée : ses boutons ne fonctionneraient pas." : "Fenêtre ouverte au chargement non exportée : rien ne permettrait de la fermer.", n.loc,
          cookies ? "Dans WordPress, installer une extension de consentement (Complianz, CookieYes…)." : "En faire une section de la page, ou utiliser une extension WordPress de fenêtres.");
        return [];
      }
    }
    n.children = removeDialogs(n.children, diag);
    return [n];
  });
}
