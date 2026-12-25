/**
 * Bouton de menu du projet (« burger »). Son JavaScript n'est pas exporté, alors que le CSS du site cache le menu
 * sur téléphone : il ne resterait aucun menu. On garde le bouton, et le script du thème lui fait ouvrir le menu WordPress.
 * Travaille sur l'IR : valable pour tous les frameworks.
 */
import { isElement, type IRElement, type IRNode } from "./ir.ts";
import type { Diagnostics } from "./diagnostics.ts";

export const BURGER = "f2wp-burger", BURGER_NAV = "f2wp-burger-nav", BURGER_WRAP = "f2wp-burger-wrap";

const mark = (e: IRElement, c: string) => { if (!e.attrs.class?.split(" ").includes(c)) e.attrs.class = [e.attrs.class, c].filter(Boolean).join(" "); };
const all = (e: IRNode, f: (e: IRElement) => boolean): IRElement[] => "children" in e ? [...(isElement(e) && f(e) ? [e] : []), ...e.children.flatMap(c => all(c, f))] : [];
const links = (e: IRElement) => all(e, x => x.tag === "a").length;

function isBurger(e: IRElement): boolean {
  if (e.tag !== "button") return false;
  const { class: c = "", id = "", "aria-label": label = "" } = e.attrs;
  return /(^|[\s_-])(burger|hamburger|(menu|nav)-?(toggle|btn|button)|toggle-?(menu|nav))/i.test(`${c} ${id}`.replace(/([a-z])([A-Z])/g, "$1-$2"))
    || (/\b(menu|navigation)\b/i.test(label) && ("aria-expanded" in e.attrs || "aria-controls" in e.attrs));
}

/** Associe chaque bouton de menu au menu le plus proche. Renvoie les boutons trouvés. */
export function prepareBurgers(nodes: IRNode[]): IRElement[] {
  const found: IRElement[] = [];
  const visit = (n: IRNode, above: IRNode[]): void => {
    if (!("children" in n) || (isElement(n) && n.tag === "footer")) return;
    if (isElement(n) && isBurger(n)) {
      found.push(n); mark(n, BURGER);
      for (const scope of [...above].reverse()) {
        const menus = all(scope, e => (e.tag === "nav" || e.tag === "ul") && links(e) > 1 && !all(e, x => x === n).length);
        const menu = menus.find(e => e.tag === "nav") ?? menus[0];
        if (!menu) continue;
        link(scope, menu);
        break;
      }
      return;
    }
    n.children.forEach(c => visit(c, [...above, n]));
  };
  const root: IRNode = { type: "element", tag: "body", attrs: {}, children: nodes };
  visit(root, []);
  return found;
}

/** Marque le menu, et les éléments qui l'entourent : ils peuvent être cachés eux aussi. */
function link(scope: IRNode, menu: IRElement): void {
  const kids = menu.children.filter(c => c.type !== "text" || c.value.trim());
  const inner = menu.tag === "nav" && !kids.every(c => isElement(c) && c.tag === "a") && !(kids.length === 1 && isElement(kids[0]!) && kids[0].tag === "ul")
    ? all(menu, e => e.tag === "ul" && links(e) > 1 && links(menu) - links(e) <= 2)[0] : undefined; // logo et bouton d'appel à part ; sinon le menu serait incomplet
  const target = inner ?? menu;
  mark(target, BURGER_NAV);
  const wrap = (n: IRNode): boolean => {
    if (n === target) return true;
    if (!("children" in n) || !n.children.some(wrap)) return false;
    if (n !== scope && isElement(n)) mark(n, BURGER_WRAP);
    return true;
  };
  wrap(scope);
}

/** Le bouton fonctionne : l'avertissement sur son « clic » n'a plus lieu d'être. Sinon, dire pourquoi. */
export function reportBurgers(burgers: IRElement[], ready: boolean, never: boolean, diag: Diagnostics): void {
  for (const b of burgers) {
    if (ready) { diag.drop("INTERACTION", b.loc); continue; }
    diag.add("warning", "MENU_BUTTON", never ? "Bouton de menu sans effet : « mobileMenu » vaut \"never\"." : "Bouton de menu sans effet dans WordPress : aucun menu simple à ouvrir à côté de lui.", b.loc,
      never ? "Retirer ce champ de f2wp.config.json, ou supprimer le bouton et laisser le menu visible à toutes les largeurs." : "Écrire dans l'en-tête un <nav> ne contenant que des liens, ou une liste de liens (sous-menus : listes imbriquées).");
  }
}
