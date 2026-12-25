/**
 * Évaluateur statique d'un sous-ensemble de JavaScript.
 * Il interprète l'arbre syntaxique ; aucun code du projet n'est exécuté par Node.
 */
import type * as t from "@babel/types";
import { babelParse } from "@vue/compiler-sfc";
import { Browser, browserGlobal } from "./browser.ts";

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
  /** Asynchrone : peut être transmise (gestionnaire de clic), mais pas appelée pendant le rendu. */
  readonly later: boolean;
  constructor(params: t.Node[], body: t.Node, scope: Scope, later = false) { this.params = params; this.body = body; this.scope = scope; this.later = later; }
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
  /** Copie pour un tour de boucle : une fonction créée dans la boucle garde ses propres valeurs. */
  fork(): Scope { const s = new Scope(this.parent, {}, this.host); for (const [k, v] of this.vars) s.vars.set(k, v); return s; }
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

const GLOBALS = new Set(["Math", "Object", "String", "Number", "Boolean", "Array", "JSON", "encodeURIComponent", "encodeURI", "decodeURIComponent", "parseInt", "parseFloat", "isNaN"]);
/** Sans effet sur le premier affichage : leurs arguments ne sont même pas lus. */
const LATER = new Set(["setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame", "queueMicrotask"]);
const VUE_LATER = new Set(["onBeforeMount", "onMounted", "onBeforeUpdate", "onUpdated", "onBeforeUnmount", "onUnmounted", "onActivated", "onDeactivated", "onErrorCaptured", "watch", "watchEffect", "watchPostEffect", "watchSyncEffect", "nextTick", "defineEmits", "defineExpose", "defineOptions"]);
const WRAPPERS = new Set(["ref", "shallowRef", "reactive", "shallowReactive", "readonly", "computed", "markRaw", "toRef", "unref"]);
const ARRAY = new Set(["map", "filter", "find", "some", "every", "slice", "concat", "join", "includes", "indexOf", "flat", "flatMap", "at", "toReversed", "toSorted", "reduce", "findIndex", "sort", "reverse", "fill", "forEach", "lastIndexOf", "push", "pop", "shift", "unshift", "splice"]);
/** Méthodes qui appellent leur argument ; les autres le rangent ou le comparent tel quel. */
const CALLBACK = new Set(["map", "filter", "find", "some", "every", "flatMap", "toSorted", "reduce", "findIndex", "sort", "forEach"]);
const STRING = new Set(["toUpperCase", "toLowerCase", "trim", "slice", "substring", "split", "includes", "startsWith", "endsWith", "padStart", "padEnd", "repeat", "charAt", "indexOf", "at", "concat", "replaceAll", "trimStart", "trimEnd", "lastIndexOf", "charCodeAt", "normalize", "localeCompare"]);
const WITH_REGEXP = new Set(["replace", "replaceAll", "split", "match", "matchAll", "search"]);
const NUMBER = new Set(["toFixed", "toString", "toLocaleString"]);
const STATICS: Record<string, Set<string>> = {
  Math: new Set(["round", "floor", "ceil", "min", "max", "abs", "sin", "cos", "tan", "asin", "acos", "atan", "atan2", "sqrt", "cbrt", "pow", "hypot", "exp", "log", "log2", "log10", "trunc", "sign"]),
  Object: new Set(["keys", "values", "entries", "fromEntries"]),
  Array: new Set(["isArray", "from"]),
  JSON: new Set(["parse", "stringify"]),
};
const DATE = new Set(["getFullYear", "getMonth", "getDate", "getDay", "getHours", "getMinutes", "getTime", "toISOString", "toLocaleDateString", "toLocaleTimeString", "toLocaleString"]);
/** Dates du jour : seule l'année est reprise, le reste serait figé au moment de l'export. */
const today = new WeakSet<object>();
const notToday = (v: unknown) => { if (v === undefined || today.has(v as object)) throw new NotStatic("la date du jour serait figée au moment de l'export (seule l'année est reprise)"); };
const CONSTANTS: Record<string, number> = { PI: Math.PI, E: Math.E, SQRT2: Math.SQRT2 };
/** Valeurs de Vite dans un site construit ; les variables VITE_* du projet ne sont pas lues. */
const ENV = { BASE_URL: "/", MODE: "production", PROD: true, DEV: false, SSR: false };
let steps = 0;
const MAX_STEPS = 5_000_000, MAX_TEXT = 5_000_000, MAX_ITEMS = 200_000;

/** Arrête une valeur qui doublerait à chaque tour de boucle. */
function sized<T>(v: T): T {
  if (typeof v === "string" ? v.length > MAX_TEXT : Array.isArray(v) && v.length > MAX_ITEMS) throw new NotStatic("valeur trop longue pour être calculée à la compilation");
  return v;
}

/** Éléments parcourus par « ... », for…of et Array.from. */
function items(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  if (typeof v === "string" || v instanceof Set || v instanceof Map) return [...v];
  throw new NotStatic("parcours d'une valeur non analysable");
}

/** Une répétition dans une répétition, comme (a+)+, peut bloquer la recherche : refusée. */
function regexp(source: string, flags: string): RegExp {
  const text = source.replace(/\\./g, "x").replace(/\[[^\]]*\]/g, "x"), open: boolean[] = [];
  let inner = false;
  for (let i = 0; i < text.length; i++) {
    const repeats = (j: number) => /^([*+]|\{\d*,\d*\})/.test(text.slice(j, j + 12));
    if (text[i] === "(") { open.push(inner); inner = false; }
    else if (text[i] === ")") {
      const again = repeats(i + 1);
      if (again && inner) throw new NotStatic("expression régulière trop complexe");
      inner = !!open.pop() || inner || again;
    } else if (repeats(i) || (text[i] === "|" && open.length)) inner = true;
  }
  return new RegExp(source, flags);
}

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
  if (o instanceof Browser) return o.read(k);
  if ((o instanceof Set || o instanceof Map) && k === "size") return o.size;
  // Propriétés propres uniquement : ni prototype, ni constructeur.
  return Object.hasOwn(Object(o), k) ? (o as Record<string, unknown>)[k] : undefined;
}

const callable = (v: unknown) => v instanceof Closure || v instanceof Native || isBuiltin(v);

export function invoke(f: unknown, args: unknown[]): unknown {
  if (f instanceof Closure) {
    if (f.later) throw new NotStatic("fonction asynchrone");
    const s = new Scope(f.scope);
    f.params.forEach((p, i) => p.type === "RestElement" ? bind(p.argument, args.slice(i), s) : bind(p, args[i], s));
    if (f.body.type !== "BlockStatement") return evaluate(f.body, s);
    const end = run(f.body.body, s);
    return end && "value" in end ? end.value : undefined;
  }
  if (f instanceof Native) return f.run(...args);
  if (isBuiltin(f)) {
    if (f.builtin === "String") return String(args[0] ?? "");
    if (f.builtin === "Number") return Number(args[0]);
    if (f.builtin === "Boolean") return Boolean(args[0]);
    if (f.builtin === "parseInt") return parseInt(String(args[0]), args[1] as number | undefined);
    if (f.builtin === "parseFloat") return parseFloat(String(args[0]));
    if (f.builtin === "isNaN") return isNaN(args[0] as number);
    if (/^(en|de)codeURI(Component)?$/.test(f.builtin)) try { return { encodeURIComponent, encodeURI, decodeURIComponent }[f.builtin as "encodeURI"](String(args[0])); } catch { throw new NotStatic("adresse mal encodée"); }
    if (f.builtin === "Array" && args.length === 1 && Number(args[0]) <= 10_000) return Array.from({ length: Number(args[0]) });
  }
  throw new NotStatic("appel de fonction non analysable");
}

function call(n: t.CallExpression | t.OptionalCallExpression, s: Scope): unknown {
  const args = () => n.arguments.flatMap(a => a.type === "SpreadElement" ? items(evaluate(a.argument, s)) : [evaluate(a, s)]);
  const c = n.callee;
  if (c.type === "Identifier") {
    if (!s.host && WRAPPERS.has(c.name) && !s.has(c.name)) {
      const v = args()[0];
      return c.name === "computed" && v instanceof Closure ? invoke(v, []) : v;
    }
    if (!s.has(c.name) && (LATER.has(c.name) || (!s.host && VUE_LATER.has(c.name)))) return undefined;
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
    if (c.object.type === "Identifier" && c.object.name === "console" && !s.has("console")) return undefined;
    const o = evaluate(c.object, s);
    if (o == null && c.type === "OptionalMemberExpression") return undefined;
    if (o instanceof Loaded && k === "then") return invoke(args()[0], [o.exports]);
    const raw = args(), a = raw.map(v => callable(v) ? (...x: unknown[]) => invoke(v, x) : v);
    const target = o as Record<string, (...x: unknown[]) => unknown>;
    if (isBuiltin(o) && o.builtin === "Array" && k === "from" && (a[0] instanceof Set || a[0] instanceof Map)) a[0] = items(a[0]);
    if (isBuiltin(o) && o.builtin === "JSON" && raw.some(hasClosure)) throw new NotStatic("fonction dans JSON.stringify");
    if (isBuiltin(o) && o.builtin === "Array" && k === "from" && !(Array.isArray(a[0]) || typeof a[0] === "string" || Number((a[0] as { length?: number })?.length) <= 10_000)) throw new NotStatic("Array.from trop long ou non analysable");
    if (isBuiltin(o) && STATICS[o.builtin]?.has(k)) return (globalThis as never as Record<string, typeof target>)[o.builtin]![k]!(...a);
    if (o instanceof Date && DATE.has(k)) { if (k !== "getFullYear") notToday(o); return target[k]!(...a); }
    if ((o instanceof Intl.NumberFormat || o instanceof Intl.DateTimeFormat) && k === "format") { if (o instanceof Intl.DateTimeFormat) notToday(a[0]); return o.format(a[0] as never); }
    if (o instanceof Set && (k === "has" || k === "add")) return o[k](raw[0]);
    if (o instanceof Map && (k === "has" || k === "get")) return o[k](raw[0]);
    if (o instanceof Map && k === "set") return o.set(raw[0], raw[1]);
    if ((o instanceof Set || o instanceof Map) && (k === "keys" || k === "values" || k === "entries")) return [...o[k]()];
    if (Array.isArray(o) && (k === "keys" || k === "entries")) return k === "keys" ? o.map((_, i) => i) : o.map((v, i) => [i, v]);
    if (Array.isArray(o) && ARRAY.has(k)) { const v = target[k]!(...(CALLBACK.has(k) ? a : raw)); sized(o); return sized(v); }
    if (o instanceof RegExp && (k === "test" || k === "exec")) { const v = String(a[0]); if (v.length > 20_000) throw new NotStatic("texte trop long pour une expression régulière"); return o[k](v); }
    if (typeof o === "string" && WITH_REGEXP.has(k) && a[0] instanceof RegExp) {
      if (o.length > 20_000) throw new NotStatic("texte trop long pour une expression régulière");
      const v = target[k]!(...a);
      return sized(k === "matchAll" ? [...v as Iterable<unknown>] : v);
    }
    if (typeof o === "string" && STRING.has(k)) {
      if ((k === "repeat" || k.startsWith("pad")) && Number(a[0]) > 10_000) throw new NotStatic("chaîne trop longue");
      return sized(target[k]!(...a));
    }
    if (typeof o === "string" && k === "replace" && a.every(x => typeof x === "string")) return target[k]!(...a);
    if (typeof o === "number" && NUMBER.has(k)) return target[k]!(...a);
    const own = o instanceof Browser ? o.read(k) : member(o, k);
    if (own instanceof Closure || own instanceof Native) return invoke(own, raw);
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
    case "RegExpLiteral": return regexp(n.pattern, n.flags);
    case "MetaProperty": return { env: ENV };
    case "AssignmentExpression": {
      const old = () => evaluate(n.left, s);
      if (n.operator === "=") return assign(n.left, evaluate(n.right, s), s);
      if (/^(\|\||&&|\?\?)=$/.test(n.operator)) { const v = old(); return (n.operator === "||=" ? v : n.operator === "&&=" ? !v : v !== null && v !== undefined) ? v : assign(n.left, evaluate(n.right, s), s); }
      return assign(n.left, compute(n.operator.slice(0, -1), old(), evaluate(n.right, s)), s);
    }
    case "UpdateExpression": {
      const v = Number(evaluate(n.argument, s)), next = v + (n.operator === "++" ? 1 : -1);
      assign(n.argument, next, s);
      return n.prefix ? next : v;
    }
    case "TemplateLiteral": return n.quasis.map((q, i) => (q.value.cooked ?? "") + (i < n.expressions.length ? String(evaluate(n.expressions[i], s)) : "")).join("");
    case "Identifier":
      if (n.name === "undefined") return undefined;
      if (!s.has(n.name) && GLOBALS.has(n.name)) return { builtin: n.name };
      if (s.host?.resolve && !s.has(n.name)) { const v = s.host.resolve(n.name, s); if (v !== undefined) return v; }
      if (!s.has(n.name)) { const v = browserGlobal(n.name); if (v !== undefined) return v; }
      return s.get(n.name);
    case "TSAsExpression": case "TSSatisfiesExpression": case "TSNonNullExpression": case "ParenthesizedExpression":
      return evaluate(n.expression, s);
    case "ArrayExpression":
      return sized(n.elements.flatMap(e => !e ? [undefined] : e.type === "SpreadElement" ? items(evaluate(e.argument, s)) : [evaluate(e, s)]));
    case "ObjectExpression": {
      const o: Record<string, unknown> = {};
      for (const p of n.properties) {
        if (p.type === "SpreadElement") { Object.assign(o, evaluate(p.argument, s)); continue; }
        const k = !p.computed && p.key.type === "Identifier" ? p.key.name : String(evaluate(p.key, s));
        const v = p.type === "ObjectMethod" ? new Closure(p.params, p.body, s, p.async || p.generator) : evaluate(p.value, s);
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
      if (isBuiltin(o) && o.builtin === "Math" && Object.hasOwn(CONSTANTS, k)) return CONSTANTS[k];
      if (o === ENV && !Object.hasOwn(ENV, k)) throw new NotStatic(`import.meta.env.${k} n'est pas lue : écrire la valeur dans un fichier de données`);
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
    case "BinaryExpression": return compute(n.operator, evaluate(n.left, s), evaluate(n.right, s));
    case "NewExpression": {
      // Classes fournies par F2WP (Spring, Tween…) ; aucune autre n'est instanciée.
      const f = n.callee.type === "Identifier" && s.has(n.callee.name) ? s.get(n.callee.name) : undefined;
      if (f instanceof Native) return f.run(...n.arguments.map(a => evaluate(a, s)));
      const c = n.callee, intl = c.type === "MemberExpression" && c.object.type === "Identifier" && c.object.name === "Intl" && !s.has("Intl");
      const name = intl ? `Intl.${key(c, s)}` : c.type === "Identifier" && !s.has(c.name) ? c.name : "";
      if (!["Date", "Set", "Map", "Intl.NumberFormat", "Intl.DateTimeFormat"].includes(name)) break;
      const args = n.arguments.map(a => evaluate(a, s)) as never[];
      if (name === "Set") return new Set(args[0] == null ? [] : items(args[0]));
      if (name === "Map") return new Map((args[0] == null ? [] : items(args[0])) as [unknown, unknown][]);
      if (name === "Intl.NumberFormat") return new Intl.NumberFormat(...args);
      if (name === "Intl.DateTimeFormat") return new Intl.DateTimeFormat(...args);
      const date = new Date(...args as []);
      if (!args.length || today.has(args[0]!)) today.add(date);
      if (isNaN(date.getTime())) throw new NotStatic("date invalide");
      return date;
      break;
    }
    case "ArrowFunctionExpression": case "FunctionExpression":
      return new Closure(n.params, n.body, s, !!(n.async || n.generator));
    case "CallExpression": case "OptionalCallExpression": return call(n, s);
    case "JSXElement": case "JSXFragment": if (s.host?.jsx) return s.host.jsx(n, s);
  }
  throw new NotStatic(`syntaxe ${n.type} non prise en charge`);
}

function compute(operator: string, a: unknown, b: unknown): unknown {
  const l = a as never, r = b as never;
  if (!/^[!=]=/.test(operator)) for (const v of [a, b]) if (v instanceof Date) notToday(v);
  switch (operator) {
    case "+": return sized((l as number) + (r as number));
    case "-": return l - r; case "*": return l * r; case "/": return l / r; case "%": return l % r; case "**": return l ** r;
    case "===": return l === r; case "!==": return l !== r; case "==": return l == r; case "!=": return l != r;
    case "<": return l < r; case ">": return l > r; case "<=": return l <= r; case ">=": return l >= r;
  }
  throw new NotStatic(`opérateur « ${operator} » non pris en charge`);
}

function assign(to: t.Node, v: unknown, s: Scope): unknown {
  if (to.type === "Identifier") s.assign(to.name, v);
  else if (to.type === "MemberExpression") {
    const o = evaluate(to.object, s), k = key(to, s);
    if (o instanceof Browser) throw new NotStatic(`« ${o.name}.${k} » ne peut pas être modifiée à la compilation`);
    if (!o || typeof o !== "object" || o instanceof Closure || o instanceof Native || o instanceof RegExp || o === ENV || isBuiltin(o)) throw new NotStatic(`« ${k} » ne peut pas être modifiée à la compilation`);
    if (Array.isArray(o) && !(Number(k) < MAX_ITEMS)) throw new NotStatic(`indice « ${k} » non pris en charge`);
    Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
  } else throw new NotStatic("affectation non prise en charge");
  return v;
}

/** Les fonctions sont utilisables avant leur déclaration. */
export function hoist(body: t.Statement[], scope: Scope): void {
  for (const st of body) {
    const d = st.type === "ExportNamedDeclaration" || st.type === "ExportDefaultDeclaration" ? st.declaration : st;
    if (d?.type === "ClassDeclaration" && d.id) scope.set(d.id.name, new NotStatic(`« ${d.id.name} » est une classe : écrire une fonction`));
    if (d?.type !== "FunctionDeclaration" || !d.id) continue;
    scope.set(d.id.name, new Closure(d.params, d.body, scope, !!(d.async || d.generator)));
  }
}

/** « Card.Title = CardTitle » au niveau d'un module. Toute autre instruction est sans effet sur le rendu. */
export function setStatic(n: t.Expression, scope: Scope): void {
  if (n.type !== "AssignmentExpression" || n.left.type !== "MemberExpression" || n.left.object.type !== "Identifier" || n.left.property.type !== "Identifier" || n.left.computed || !scope.has(n.left.object.name)) return;
  try { const o = scope.get(n.left.object.name); if (o instanceof Closure) o.statics[n.left.property.name] = evaluate(n.right, scope); } catch { /* signalé si utilisé */ }
}

type End = { value: unknown } | { jump: "break" | "continue" };
/** Un tour de boucle. Renvoie "stop" après un break, ou la fin de la fonction. */
function turn(body: t.Statement, s: Scope): "stop" | { value: unknown } | undefined {
  if (++steps > MAX_STEPS) throw new NotStatic("calcul trop long pour être évalué à la compilation");
  const r = run([body], new Scope(s));
  return !r ? undefined : "value" in r ? r : r.jump === "break" ? "stop" : undefined;
}

/** Interprète un corps de fonction. Renvoie { value } si un return est atteint, { jump } pour break et continue. */
function run(body: t.Statement[], s: Scope): End | undefined {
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
          const r = run(c.consequent, inner);
          if (r && "jump" in r && r.jump === "break") break;
          if (r) return r;
        }
        break;
      }
      case "BreakStatement": case "ContinueStatement":
        if (st.label) throw new NotStatic("étiquette de boucle non prise en charge");
        return { jump: st.type === "BreakStatement" ? "break" : "continue" };
      case "ForStatement": {
        let loop = new Scope(s);
        if (st.init?.type === "VariableDeclaration") { const d = st.init; for (const v of d.declarations) bind(v.id, evaluate(v.init, loop), loop); }
        else if (st.init) evaluate(st.init, loop);
        for (; !st.test || evaluate(st.test, loop);) {
          const r = turn(st.body, loop);
          if (r === "stop") break;
          if (r) return r;
          loop = loop.fork();
          if (st.update) evaluate(st.update, loop);
        }
        break;
      }
      case "ForOfStatement": case "ForInStatement": {
        const of = evaluate(st.right, s), list = st.type === "ForInStatement" ? Object.keys((of ?? {}) as object) : items(of);
        if (st.type === "ForOfStatement" && st.await) throw new NotStatic("boucle sur une valeur non analysable");
        for (const v of list) {
          const loop = new Scope(s);
          if (st.left.type === "VariableDeclaration") bind(st.left.declarations[0]!.id, v, loop); else assign(st.left, v, loop);
          const r = turn(st.body, loop);
          if (r === "stop") break;
          if (r) return r;
        }
        break;
      }
      case "WhileStatement": case "DoWhileStatement":
        for (let first = st.type === "DoWhileStatement"; first || evaluate(st.test, s); first = false) {
          const r = turn(st.body, s);
          if (r === "stop") break;
          if (r) return r;
        }
        break;
      case "TryStatement": {
        let end: End | undefined;
        try { end = run([st.block], s); }
        catch (e) {
          // Une limite de F2WP n'est pas une erreur du projet : elle reste signalée.
          if (e instanceof NotStatic || e instanceof RangeError || !st.handler) throw e;
          const inner = new Scope(s);
          if (st.handler.param) bind(st.handler.param, { name: (e as Error).name, message: (e as Error).message }, inner);
          end = run([st.handler.body], inner);
        }
        const last = st.finalizer && run([st.finalizer], s);
        if (last ?? end) return last ?? end;
        break;
      }
      case "ExpressionStatement": {
        if (!s.host?.skips(st.expression)) evaluate(st.expression, s);
        break;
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
