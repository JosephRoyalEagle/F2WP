/**
 * Contenu qui apparaît au défilement. Le CSS le masque (opacity: 0) et le JavaScript du projet, non exporté,
 * ajoutait la classe qui l'affiche. L'attribut data-f2wp-reveal nomme cette classe : le script du thème la pose.
 * Il devient une classe repère, seule information qu'un bloc Gutenberg conserve.
 */
import postcss from "postcss";
import parser from "postcss-selector-parser";
import { isElement, type IRNode, type IRSite } from "./ir.ts";
import type { Diagnostics } from "./diagnostics.ts";

const ATTR = "data-f2wp-reveal";

export function prepareReveal(site: IRSite, diag: Diagnostics): boolean {
  let used = false;
  const hidden = hiddenClasses(site);
  const walk = (list: IRNode[]) => {
    for (const n of list) if ("children" in n) {
      if (isElement(n)) {
        const value = n.attrs[ATTR]?.trim(), classes = (n.attrs.class ?? "").split(/\s+/).filter(Boolean);
        delete n.attrs[ATTR];
        if (value !== undefined && !/^[A-Za-z_][\w-]*$/.test(value)) diag.add("error", "REVEAL", `${ATTR} attend le nom d'une classe : « ${value} ».`, n.loc, `Exemple : ${ATTR}="is-visible", avec la règle .reveal.is-visible { opacity: 1; }.`);
        else if (value) {
          used = true;
          n.attrs.class = [...classes.filter(c => c !== value), `f2wp-reveal-${value}`].join(" ");
        } else for (const c of classes) {
          const shown = hidden.get(c);
          if (shown?.length && !shown.some(x => classes.includes(x)))
            diag.add("warning", "HIDDEN_BY_CSS", `Contenu invisible dans WordPress : « .${c} » le masque, et la classe « ${shown[0]} » qui l'affiche est posée par du JavaScript non exporté.`, n.loc, `Apparition au défilement : ajouter ${ATTR}="${shown[0]}" à cet élément. Sinon, l'afficher par défaut dans le CSS.`);
        }
      }
      walk(n.children);
    }
  };
  walk(site.shell); site.pages.forEach(p => walk(p.nodes));
  return used;
}

/** Classes masquées par défaut (« .x { opacity: 0 } ») → classes qui les affichent (« .x.y { opacity: 1 } »). */
function hiddenClasses(site: IRSite): Map<string, string[]> {
  const hidden = new Set<string>(), shown = new Map<string, string[]>(), hover = new Set<string>();
  for (const s of site.styles) postcss.parse(s.css).walkRules(r => {
    if (r.parent?.type === "atrule" && (r.parent as postcss.AtRule).name !== "layer") return;
    let state: "hidden" | "shown" | undefined;
    r.each(d => {
      if (d.type !== "decl") return;
      if (d.prop === "opacity") state = Number(d.value) === 0 ? "hidden" : "shown";
      if (d.prop === "visibility") state = d.value === "hidden" ? "hidden" : "shown";
    });
    if (!state) return;
    parser(list => list.each(sel => {
      const text = sel.toString();
      if (/:(hover|focus)/.test(text)) { sel.walkClasses(c => { hover.add(c.value); }); return; }
      if (sel.nodes.some(n => n.type !== "class" && !(n.type === "pseudo" && n.value === ":where"))) return;
      const own = sel.nodes.flatMap(n => n.type === "class" && !site.scopeClasses.includes(n.value) ? [n.value] : []);
      if (state === "hidden" && own.length === 1) hidden.add(own[0]!);
      if (state === "shown" && own.length === 2) for (const [a, b] of [own, [...own].reverse()]) shown.set(a!, [...shown.get(a!) ?? [], b!]);
    })).processSync(r.selector);
  });
  return new Map([...hidden].filter(c => !hover.has(c)).map(c => [c, shown.get(c) ?? []]));
}
