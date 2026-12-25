/**
 * Directive Vue (v-reveal) ou action Svelte (use:reveal) qui affiche un élément quand il entre à l'écran.
 * On lit ce qu'elle ferait à l'élément, sans l'exécuter ; le script du thème prend ensuite le relais.
 */
import type * as t from "@babel/types";
import { Closure, declare, evaluate, NotStatic, Scope } from "./evaluate.ts";

export interface Appearance { classes: string[]; style: string; reveal: string }

const isNode = (v: unknown): v is t.Node => !!v && typeof v === "object" && typeof (v as t.Node).type === "string";
function* walk(n: t.Node): Generator<t.Node> {
  yield n;
  for (const [k, v] of Object.entries(n)) if (k !== "loc") for (const x of Array.isArray(v) ? v : [v]) if (isNode(x)) yield* walk(x);
}
const named = (n: t.Node, name: string) => (n.type === "MemberExpression" || n.type === "OptionalMemberExpression") && !n.computed && n.property.type === "Identifier" && n.property.name === name;
const quiet = <T>(f: () => T): T | undefined => { try { return f(); } catch (e) { if (e instanceof NotStatic) return undefined; throw e; } };

/** Arguments de « ….classList.add(…) ». */
const added = (n: t.Node, s: Scope): string[] => n.type !== "CallExpression" || !named(n.callee, "add") || !named((n.callee as t.MemberExpression).object, "classList") ? []
  : n.arguments.flatMap(a => { const v = quiet(() => evaluate(a, s)); return typeof v === "string" && v ? [v] : []; });

export function appearance(action: unknown, value: unknown): Appearance | undefined {
  if (!(action instanceof Closure) || action.body.type !== "BlockStatement" || action.params[0]?.type !== "Identifier") return;
  const el = action.params[0].name, s = new Scope(action.scope), out: Appearance = { classes: [], style: "", reveal: "" };
  const p = action.params[1];
  if (p) declare({ type: "VariableDeclaration", kind: "const", declarations: [{ type: "VariableDeclarator", id: p, init: null }] } as unknown as t.VariableDeclaration, s);
  if (p?.type === "Identifier") s.set(p.name, value);
  else if (p?.type === "AssignmentPattern" && p.left.type === "Identifier") s.set(p.left.name, value === undefined ? quiet(() => evaluate(p.right, s)) : value);
  const style = (name: string, v: unknown) => { if (v !== undefined && v !== "") out.style += `${name.startsWith("--") ? name : name.replace(/[A-Z]/g, c => "-" + c.toLowerCase())}:${v};`; };

  const observer = (n: t.Node) => {
    for (const x of walk(n)) {
      if (x.type !== "NewExpression" || x.callee.type !== "Identifier" || x.callee.name !== "IntersectionObserver") continue;
      const f = x.arguments[0], callback = f?.type === "Identifier" ? quiet(() => evaluate(f, s)) : undefined;
      for (const y of walk(callback instanceof Closure ? callback.body : x)) out.reveal ||= added(y, s)[0] ?? "";
    }
  };
  const read = (body: t.Statement[]): boolean => {
    for (const st of body) {
      if (st.type === "ReturnStatement") { observer(st); return true; }
      if (st.type === "BlockStatement") { if (read(st.body)) return true; continue; }
      if (st.type === "IfStatement") {
        const test = quiet(() => ({ v: evaluate(st.test, s) }));
        const next = test && (test.v ? st.consequent : st.alternate);
        if (next && read([next])) return true;
        continue;
      }
      if (st.type === "VariableDeclaration") declare(st, s);
      if (st.type === "ExpressionStatement") {
        const n = st.expression;
        if (n.type === "CallExpression" && n.callee.type === "MemberExpression" && n.callee.object.type === "MemberExpression" && n.callee.object.object.type === "Identifier" && n.callee.object.object.name === el) {
          out.classes.push(...added(n, s));
          if (named(n.callee, "setProperty") && named(n.callee.object, "style")) { const [k, v] = n.arguments.map(a => quiet(() => evaluate(a, s))); if (typeof k === "string") style(k, v); }
        }
        if (n.type === "AssignmentExpression" && n.left.type === "MemberExpression" && !n.left.computed && n.left.property.type === "Identifier"
          && named(n.left.object, "style") && (n.left.object as t.MemberExpression).object.type === "Identifier" && ((n.left.object as t.MemberExpression).object as t.Identifier).name === el)
          style(n.left.property.name, quiet(() => evaluate(n.right, s)));
      }
      observer(st);
    }
    return false;
  };
  read(action.body.body);
  return out.reveal ? out : undefined;
}
