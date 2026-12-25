/**
 * Évaluateur statique d'un sous-ensemble de JavaScript.
 * Il interprète l'arbre syntaxique ; aucun code du projet n'est exécuté par Node.
 */
import type * as t from "@babel/types";
import { babelParse } from "@vue/compiler-sfc";

export class NotStatic extends Error { at?: { file: string; line?: number } }

/** Ce qu'un adaptateur ajoute au langage : JSX, runes, import() dynamique. Absent pour Vue. */
export interface Host {
  file: string;
  jsx?(n: t.JSXElement | t.JSXFragment, scope: Scope): unknown;
  /** Nom absent de la portée (runes et « $store » de Svelte). */
  resolve?(name: string, scope: Scope): unknown;
  load(spec: string): Record<string, unknown>;
  /** Instruction sans effet sur le rendu initial (useEffect…) : true si elle est ignorée. */
  skips(n: t.Expression): boolean;
}

/** Équivalent fourni par F2WP pour une fonction de bibliothèque (useState, clsx…). */
export class Native {
  readonly run: (...args: unknown[]) => unknown; readonly statics: Record<string, unknown>;
  constructor(run: (...args: unknown[]) => unknown, statics: Record<string, unknown> = {}) { this.run = run; this.statics = statics; }
}
/** Résultat de import() : ses exports, sans promesse. */
export class Loaded { readonly exports: Record<string, unknown>; constructor(exports: Record<string, unknown>) { this.exports = exports; } }

/** Fonction du projet, interprétée et non exécutée. */
export class Closure {
  /** Propriétés posées sur la fonction (Card.Title = …). */
  readonly statics: Record<string, unknown> = {};
  readonly params: t.Node[]; readonly body: t.Node; readonly scope: Scope;
  constructor(params: t.Node[], body: t.Node, scope: Scope) { this.params = params; this.body = body; this.scope = scope; }
}
export function hasClosure(v: unknown): boolean {
  return v instanceof Closure || v instanceof Native || (!!v && typeof v === "object" && Object.values(v).some(hasClosure));
}
type Builtin = { builtin: string };
const isBuiltin = (v: unknown): v is Builtin => !!v && typeof v === "object" && Object.hasOwn(v, "builtin");

export class Scope {
  private vars = new Map<string, unknown>();
  readonly parent?: Scope;
  readonly host?: Host;
  constructor(parent?: Scope, init: Record<string, unknown> = {}, host = parent?.host) {
    this.parent = parent; this.host = host;
    for (const [k, v] of Object.entries(init)) this.vars.set(k, v);
  }
  set(k: string, v: unknown) { this.vars.set(k, v); }
  /** Affecte la variable là où elle est déclarée. */
  assign(k: string, v: unknown): void { if (this.vars.has(k)) this.vars.set(k, v); else if (this.parent) this.parent.assign(k, v); else throw new NotStatic(`« ${k} » n'est pas déclarée`); }
  has(k: string): boolean { return this.vars.has(k) || !!this.parent?.has(k); }
  get(k: string): unknown {
    if (this.vars.has(k)) {
      const v = this.vars.get(k);
      // Déclaration non statique : l'erreur n'est levée que si la valeur est utilisée.
      if (v instanceof NotStatic) throw v;
      return v;
    }
    if (this.parent) return this.parent.get(k);
    throw new NotStatic(`« ${k} » n'a pas de valeur connue à la compilation`);
  }
}

const GLOBALS = new Set(["Math", "Object", "String", "Number", "Boolean", "Array", "JSON"]);
const WRAPPERS = new Set(["ref", "shallowRef", "reactive", "shallowReactive", "readonly", "computed", "markRaw", "toRef", "unref"]);
const ARRAY = new Set(["map", "filter", "find", "some", "every", "slice", "concat", "join", "includes", "indexOf", "flat", "flatMap", "at", "toReversed", "toSorted", "reduce", "findIndex", "sort", "reverse", "fill"]);
const STRING = new Set(["toUpperCase", "toLowerCase", "trim", "slice", "substring", "split", "includes", "startsWith", "endsWith", "padStart", "padEnd", "repeat", "charAt", "indexOf", "at", "concat", "replaceAll"]);
const NUMBER = new Set(["toFixed", "toString", "toLocaleString"]);
const STATICS: Record<string, Set<string>> = {
  Math: new Set(["round", "floor", "ceil", "min", "max", "abs"]),
  Object: new Set(["keys", "values", "entries", "fromEntries"]),
  Array: new Set(["isArray", "from"]),
};
let steps = 0;
const MAX_STEPS = 500_000;

export const resetBudget = () => { steps = 0; };

export function parseExpression(code: string): t.Expression {
  const ast = babelParse(`(${code}\n)`, { sourceType: "module", plugins: ["typescript"] });
  const s = ast.program.body[0];
  if (s?.type !== "ExpressionStatement" || ast.program.body.length !== 1) throw new NotStatic("expression invalide");
  return s.expression;
}

export function bind(p: t.Node, v: unknown, scope: Scope): void {
  switch (p.type) {
    case "Identifier": scope.set(p.name, v); return;
    case "AssignmentPattern": bind(p.left, v === undefined ? evaluate(p.right, p.right && scope) : v, scope); return;
    case "ObjectPattern": {
      const used: string[] = [];
      for (const q of p.properties) {
        if (q.type === "RestElement") {
          bind(q.argument, Object.fromEntries(Object.entries(v as object).filter(([k]) => !used.includes(k))), scope);
        } else {
          const k = q.key.type === "Identifier" && !q.computed ? q.key.name : String(evaluate(q.key, scope));
          used.push(k); bind(q.value, member(v, k), scope);
        }
      }
      return;
    }
    case "ArrayPattern":
      p.elements.forEach((q, i) => {
        if (q?.type === "RestElement") bind(q.argument, (v as unknown[]).slice(i), scope);
        else if (q) bind(q, (v as unknown[])[i], scope);
      });
      return;
    default: throw new NotStatic(`motif ${p.type} non pris en charge`);
  }
}

export function member(o: unknown, k: string): unknown {
  if (o === null || o === undefined) throw new NotStatic(`lecture de « ${k} » sur une valeur vide`);
  if ((typeof o === "string" || Array.isArray(o)) && k === "length") return o.length;
  if ((o instanceof Closure || o instanceof Native) && Object.hasOwn(o.statics, k)) return o.statics[k];
  if (o instanceof Closure || o instanceof Native || isBuiltin(o)) throw new NotStatic(`accès à « ${k} » non pris en charge`);
  // Propriétés propres uniquement : ni prototype, ni constructeur.
  return Object.hasOwn(Object(o), k) ? (o as Record<string, unknown>)[k] : undefined;
}

const callable = (v: unknown) => v instanceof Closure || v instanceof Native || isBuiltin(v);

export function invoke(f: unknown, args: unknown[]): unknown {
  if (f instanceof Closure) {
    const s = new Scope(f.scope);
    f.params.forEach((p, i) => p.type === "RestElement" ? bind(p.argument, args.slice(i), s) : bind(p, args[i], s));
    if (f.body.type !== "BlockStatement") return evaluate(f.body, s);
    return run(f.body.body, s)?.value;
  }
  if (f instanceof Native) return f.run(...args);
  if (isBuiltin(f)) {
    if (f.builtin === "String") return String(args[0] ?? "");
    if (f.builtin === "Number") return Number(args[0]);
    if (f.builtin === "Boolean") return Boolean(args[0]);
    if (f.builtin === "Array" && args.length === 1 && Number(args[0]) <= 10_000) return Array.from({ length: Number(args[0]) });
  }
  throw new NotStatic("appel de fonction non analysable");
}

function call(n: t.CallExpression | t.OptionalCallExpression, s: Scope): unknown {
  const args = () => n.arguments.flatMap(a => a.type === "SpreadElement" ? evaluate(a.argument, s) as unknown[] : [evaluate(a, s)]);
  const c = n.callee;
  if (c.type === "Identifier") {
    if (!s.host && WRAPPERS.has(c.name) && !s.has(c.name)) {
      const v = args()[0];
      return c.name === "computed" && v instanceof Closure ? invoke(v, []) : v;
    }
    const f = evaluate(c, s);
    if (f == null && n.type === "OptionalCallExpression" && n.optional) return undefined;
    return invoke(f, args());
  }
  if (c.type === "Import") {
    const spec = args()[0];
    if (!s.host || typeof spec !== "string") throw new NotStatic("import() non analysable");
    return new Loaded(s.host.load(spec));
  }
  if (c.type === "MemberExpression" || c.type === "OptionalMemberExpression") {
    const k = key(c, s);
    if (c.object.type === "NewExpression" && c.object.callee.type === "Identifier" && c.object.callee.name === "Date"
      && !c.object.arguments.length && k === "getFullYear") return new Date().getFullYear();
    const o = evaluate(c.object, s);
    if (o == null && c.type === "OptionalMemberExpression") return undefined;
    if (o instanceof Loaded && k === "then") return invoke(args()[0], [o.exports]);
    const a = args().map(v => callable(v) ? (...x: unknown[]) => invoke(v, x) : v);
    const target = o as Record<string, (...x: unknown[]) => unknown>;
    if (isBuiltin(o) && o.builtin === "Array" && k === "from" && !(Array.isArray(a[0]) || typeof a[0] === "string" || Number((a[0] as { length?: number })?.length) <= 10_000)) throw new NotStatic("Array.from trop long ou non analysable");
    if (isBuiltin(o) && STATICS[o.builtin]?.has(k)) return (globalThis as never as Record<string, typeof target>)[o.builtin]![k]!(...a);
    if (Array.isArray(o) && (k === "keys" || k === "entries")) return k === "keys" ? o.map((_, i) => i) : o.map((v, i) => [i, v]);
    if (Array.isArray(o) && ARRAY.has(k)) return target[k]!(...a);
    if (typeof o === "string" && STRING.has(k)) {
      if ((k === "repeat" || k.startsWith("pad")) && Number(a[0]) > 10_000) throw new NotStatic("chaîne trop longue");
      return target[k]!(...a);
    }
    if (typeof o === "string" && k === "replace" && a.every(x => typeof x === "string")) return target[k]!(...a);
    if (typeof o === "number" && NUMBER.has(k)) return target[k]!(...a);
    const own = member(o, k);
    if (own instanceof Closure || own instanceof Native) return invoke(own, args());
    throw new NotStatic(`méthode « ${k} » non prise en charge`);
  }
  throw new NotStatic("appel non pris en charge");
}

function key(n: t.MemberExpression | t.OptionalMemberExpression, s: Scope): string {
  if (!n.computed && n.property.type === "Identifier") return n.property.name;
  return String(evaluate(n.property, s));
}

export function evaluate(n: t.Node | null | undefined, s: Scope): unknown {
  if (!n) return undefined;
  if (++steps > MAX_STEPS) throw new NotStatic("calcul trop long pour être évalué à la compilation");
  switch (n.type) {
    case "StringLiteral": case "NumericLiteral": case "BooleanLiteral": return n.value;
    case "NullLiteral": return null;
    case "TemplateLiteral": return n.quasis.map((q, i) => (q.value.cooked ?? "") + (i < n.expressions.length ? String(evaluate(n.expressions[i], s)) : "")).join("");
    case "Identifier":
      if (n.name === "undefined") return undefined;
      if (!s.has(n.name) && GLOBALS.has(n.name)) return { builtin: n.name };
      if (s.host?.resolve && !s.has(n.name)) { const v = s.host.resolve(n.name, s); if (v !== undefined) return v; }
      return s.get(n.name);
    case "TSAsExpression": case "TSSatisfiesExpression": case "TSNonNullExpression": case "ParenthesizedExpression":
      return evaluate(n.expression, s);
    case "ArrayExpression":
      return n.elements.flatMap(e => !e ? [undefined] : e.type === "SpreadElement" ? evaluate(e.argument, s) as unknown[] : [evaluate(e, s)]);
    case "ObjectExpression": {
      const o: Record<string, unknown> = {};
      for (const p of n.properties) {
        if (p.type === "SpreadElement") { Object.assign(o, evaluate(p.argument, s)); continue; }
        const k = !p.computed && p.key.type === "Identifier" ? p.key.name : String(evaluate(p.key, s));
        const v = p.type === "ObjectMethod" ? new Closure(p.params, p.body, s) : evaluate(p.value, s);
        Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
      }
      return o;
    }
    case "MemberExpression": case "OptionalMemberExpression": {
      const o = evaluate(n.object, s);
      if (o == null && n.type === "OptionalMemberExpression") return undefined;
      const k = key(n, s);
      // ref().value : les refs sont représentées par leur valeur initiale.
      if (k === "value" && !s.host && !(o && typeof o === "object" && Object.hasOwn(o, "value"))) return o;
      return member(o, k);
    }
    case "ConditionalExpression": return evaluate(evaluate(n.test, s) ? n.consequent : n.alternate, s);
    case "LogicalExpression": {
      const l = evaluate(n.left, s);
      if (n.operator === "&&") return l && evaluate(n.right, s);
      if (n.operator === "||") return l || evaluate(n.right, s);
      return l ?? evaluate(n.right, s);
    }
    case "UnaryExpression": {
      const v = evaluate(n.argument, s) as never;
      if (n.operator === "!") return !v;
      if (n.operator === "-") return -v;
      if (n.operator === "+") return +v;
      if (n.operator === "typeof") return callable(v) ? "function" : typeof v;
      break;
    }
    case "BinaryExpression": {
      const l = evaluate(n.left, s) as never, r = evaluate(n.right, s) as never;
      switch (n.operator) {
        case "+": return (l as number) + (r as number);
        case "-": return l - r; case "*": return l * r; case "/": return l / r; case "%": return l % r;
        case "===": return l === r; case "!==": return l !== r; case "==": return l == r; case "!=": return l != r;
        case "<": return l < r; case ">": return l > r; case "<=": return l <= r; case ">=": return l >= r;
      }
      break;
    }
    case "NewExpression": {
      // Classes fournies par F2WP (Spring, Tween…) ; aucune autre n'est instanciée.
      const f = n.callee.type === "Identifier" && s.has(n.callee.name) ? s.get(n.callee.name) : undefined;
      if (f instanceof Native) return f.run(...n.arguments.map(a => evaluate(a, s)));
      break;
    }
    case "ArrowFunctionExpression": case "FunctionExpression":
      if (n.async || n.generator) throw new NotStatic("fonction asynchrone");
      return new Closure(n.params, n.body, s);
    case "CallExpression": case "OptionalCallExpression": return call(n, s);
    case "JSXElement": case "JSXFragment": if (s.host?.jsx) return s.host.jsx(n, s);
  }
  throw new NotStatic(`syntaxe ${n.type} non prise en charge`);
}

/** Les fonctions sont utilisables avant leur déclaration. */
export function hoist(body: t.Statement[], scope: Scope): void {
  for (const st of body) {
    const d = st.type === "ExportNamedDeclaration" || st.type === "ExportDefaultDeclaration" ? st.declaration : st;
    if (d?.type === "ClassDeclaration" && d.id) scope.set(d.id.name, new NotStatic(`« ${d.id.name} » est une classe : écrire une fonction`));
    if (d?.type !== "FunctionDeclaration" || !d.id) continue;
    scope.set(d.id.name, d.async || d.generator ? new NotStatic("fonction asynchrone") : new Closure(d.params, d.body, scope));
  }
}

/** « Card.Title = CardTitle » au niveau d'un module. Toute autre instruction est sans effet sur le rendu. */
export function setStatic(n: t.Expression, scope: Scope): void {
  if (n.type !== "AssignmentExpression" || n.left.type !== "MemberExpression" || n.left.object.type !== "Identifier" || n.left.property.type !== "Identifier" || n.left.computed || !scope.has(n.left.object.name)) return;
  try { const o = scope.get(n.left.object.name); if (o instanceof Closure) o.statics[n.left.property.name] = evaluate(n.right, scope); } catch { /* signalé si utilisé */ }
}

/** Interprète un corps de fonction. Renvoie { value } si un return est atteint. */
function run(body: t.Statement[], s: Scope): { value: unknown } | undefined {
  hoist(body, s);
  for (const st of body) try {
    switch (st.type) {
      case "ReturnStatement": return { value: st.argument ? evaluate(st.argument, s) : undefined };
      case "VariableDeclaration": declare(st, s); break;
      case "FunctionDeclaration": case "ClassDeclaration": case "EmptyStatement": case "TSInterfaceDeclaration": case "TSTypeAliasDeclaration": break;
      case "BlockStatement": { const r = run(st.body, new Scope(s)); if (r) return r; break; }
      case "IfStatement": {
        const next = evaluate(st.test, s) ? st.consequent : st.alternate;
        const r = next && run([next], new Scope(s));
        if (r) return r;
        break;
      }
      case "SwitchStatement": {
        const v = evaluate(st.discriminant, s), inner = new Scope(s);
        let i = st.cases.findIndex(c => c.test && evaluate(c.test, s) === v);
        if (i < 0) i = st.cases.findIndex(c => !c.test);
        for (const c of i < 0 ? [] : st.cases.slice(i)) {
          const stop = c.consequent.findIndex(x => x.type === "BreakStatement");
          const r = run(stop < 0 ? c.consequent : c.consequent.slice(0, stop), inner);
          if (r) return r;
          if (stop >= 0) break;
        }
        break;
      }
      case "ExpressionStatement": {
        const e = st.expression;
        if (e.type === "AssignmentExpression" && e.left.type === "Identifier" && ["=", "+="].includes(e.operator)) {
          const v = evaluate(e.right, s);
          s.assign(e.left.name, e.operator === "=" ? v : (s.get(e.left.name) as string) + (v as string));
          break;
        }
        if (s.host?.skips(e)) break;
        throw new NotStatic("instruction à effet de bord dans une fonction");
      }
      default: throw new NotStatic(`instruction ${st.type} dans une fonction`);
    }
  } catch (e) {
    if (e instanceof NotStatic && !e.at && s.host) e.at = { file: s.host.file, line: st.loc?.start.line };
    throw e;
  }
  return undefined;
}

/** Interprète une instruction isolée. */
export const execute = (st: t.Statement, s: Scope): void => { run([st], s); };

export function declare(st: t.VariableDeclaration, scope: Scope): void {
  for (const d of st.declarations) {
    try { bind(d.id, evaluate(d.init, scope), scope); }
    catch (e) {
      const err = e instanceof NotStatic ? e : new NotStatic((e as Error).message);
      const mark = (p: t.Node): void => {
        if (p.type === "Identifier") scope.set(p.name, err);
        else if (p.type === "ObjectPattern") p.properties.forEach(q => mark(q.type === "RestElement" ? q.argument : q.value));
        else if (p.type === "ArrayPattern") p.elements.forEach(q => q && mark(q));
        else if (p.type === "AssignmentPattern") mark(p.left);
      };
      mark(d.id);
    }
  }
}
