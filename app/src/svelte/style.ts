/** Isole le <style> d'un composant Svelte, comme son compilateur, mais par une classe lisible. */
import postcss from "postcss";
import nested from "postcss-nested";
import parser from "postcss-selector-parser";

export function scopeCss(css: string, scope: string): string {
  const root = postcss([nested()]).process(css, { from: undefined }).root as postcss.Root;
  const frames = new Set<string>();
  root.walkAtRules(/keyframes$/, r => {
    if (r.params.startsWith("-global-")) { r.params = r.params.slice(8); return; }
    frames.add(r.params); r.params = `${scope}-${r.params}`;
  });
  root.walkDecls(/^(-webkit-)?animation(-name)?$/, d => { d.value = d.value.replace(/[\w-]+/g, w => frames.has(w) ? `${scope}-${w}` : w); });
  root.walkRules(r => {
    if (r.parent?.type === "atrule" && /keyframes$/.test((r.parent as postcss.AtRule).name)) return;
    r.selector = parser(list => list.each(s => { scopeSelector(s, scope); })).processSync(r.selector);
  });
  return root.toString();
}

/** « .a .b » → « .a .b.portée » : la portée va sur le dernier élément qui n'est pas :global. */
function scopeSelector(s: parser.Selector, scope: string) {
  let last: parser.Node | undefined, compound: parser.Node | undefined, rest = false;
  for (const n of [...s.nodes]) {
    if (n.type === "combinator") { compound = undefined; continue; }
    if (n.type === "comment") continue;
    if (n.type === "pseudo" && n.value === ":global") {
      if (!n.nodes.length) { rest = true; const next = n.next(); if (next?.type === "combinator" && !n.prev()) next.remove(); n.remove(); continue; }
      n.replaceWith(...n.nodes.flatMap(x => x.nodes) as never[]);
      continue;
    }
    if (rest || (n.type === "pseudo" && /^:(root|host)$/.test(n.value))) continue;
    if (n.type === "pseudo") n.walkPseudos(p => { if (p.value === ":global" && p.nodes.length) p.replaceWith(...p.nodes.flatMap(x => x.nodes) as never[]); });
    if (n.type !== "pseudo") compound = last = n;
    else if (!compound) compound = last = n;
  }
  if (!last) return;
  const c = parser.className({ value: scope });
  if (last.type === "pseudo") s.insertBefore(last as never, c as never); else s.insertAfter(last as never, c as never);
}
