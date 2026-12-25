/** Équivalents statiques des runes, des stores et des modules de SvelteKit. */
import { Closure, invoke, Native, NotStatic, type Scope } from "../frontend/evaluate.ts";
import type { SvelteRenderer } from "./component.ts";

export class Store { value: unknown; constructor(value: unknown) { this.value = value; } }

const native = (f: (...a: never[]) => unknown, statics: Record<string, unknown> = {}) => new Native(f as (...a: unknown[]) => unknown, statics);
export const noop = native(() => undefined);
const same = (v: unknown) => v;

/** Runes : reconnues seulement si aucune variable du même nom n'existe. */
const RUNES: Record<string, unknown> = {
  $state: native(same, { raw: native(same), snapshot: native(same), eager: native(same) }),
  $derived: native(same, { by: native((f: unknown) => invoke(f, [])) }),
  $bindable: native(same), $inspect: noop,
  $effect: native(() => undefined, { pre: noop, root: noop, tracking: native(() => false) }),
};
/** Fonctions sans effet sur le rendu initial. */
export const EFFECTS = /^(\$effect|\$inspect|onMount|onDestroy|beforeUpdate|afterUpdate|onNavigate|beforeNavigate|afterNavigate|console)\b/;

/** Nom absent de la portée : rune, ou « $store » pour lire un store. */
export function special(name: string, scope: Scope): unknown {
  if (Object.hasOwn(RUNES, name)) return RUNES[name];
  if (name.length > 1 && name.startsWith("$") && scope.has(name.slice(1))) {
    const s = scope.get(name.slice(1));
    if (s instanceof Store) return s.value;
    throw new NotStatic(`« ${name.slice(1)} » n'est pas un store analysable`);
  }
  return undefined;
}

export function libraries(r: SvelteRenderer): (spec: string, name: string) => unknown {
  const read = (v: unknown) => v instanceof Store ? v.value : v;
  const context = (key: unknown) => { if (!r.contexts.has(key)) throw new NotStatic(`getContext(${JSON.stringify(key)}) : aucun composant parent ne fournit cette valeur`); return r.contexts.get(key); };
  const provide = (key: unknown, v: unknown) => { r.contexts.set(key, v); return v; };
  const table: Record<string, Record<string, unknown>> = {
    svelte: {
      onMount: noop, onDestroy: noop, beforeUpdate: noop, afterUpdate: noop, tick: noop, flushSync: noop, mount: noop, hydrate: noop,
      createEventDispatcher: native(() => noop), untrack: native((f: unknown) => invoke(f, [])),
      setContext: native(provide), getContext: native(context), hasContext: native((k: unknown) => r.contexts.has(k)),
      createContext: native(() => { const key = {}; return [native(() => context(key)), native((v: unknown) => provide(key, v))]; }),
    },
    "svelte/store": {
      writable: native((v: unknown) => new Store(v)), readable: native((v: unknown) => new Store(v)), readonly: native(same), get: native(read),
      derived: native((from: unknown, f: unknown, first: unknown) => {
        if (f instanceof Closure && f.params.length > 1) return new Store(first);
        return new Store(invoke(f, [Array.isArray(from) ? from.map(read) : read(from)]));
      }),
    },
    "svelte/motion": { Spring: native((v: unknown) => ({ current: v, target: v })), Tween: native((v: unknown) => ({ current: v, target: v })), tweened: native((v: unknown) => new Store(v)), spring: native((v: unknown) => new Store(v)), prefersReducedMotion: { current: false } },
    "$app/environment": { browser: false, dev: false, building: true, version: "" },
    "$app/navigation": { goto: noop, invalidate: noop, invalidateAll: noop, afterNavigate: noop, beforeNavigate: noop, onNavigate: noop, preloadData: noop, preloadCode: noop, pushState: noop, replaceState: noop, disableScrollHandling: noop },
    "$app/forms": { enhance: noop, applyAction: noop, deserialize: noop },
  };
  const paths: Record<string, unknown> = { base: "", assets: "", resolve: native(same), resolveRoute: native(same), asset: native((p: string) => p.startsWith("/") ? p : "/" + p) };
  return (spec, name) => {
    if (/^svelte\/(transition|animate|easing|elements|action)$/.test(spec)) return name === "*" ? {} : noop;
    const lib = spec === "$app/state" ? { page: r.pageState, navigating: null, updated: { current: false } }
      : spec === "$app/stores" ? { page: new Store(r.pageState), navigating: new Store(null), updated: new Store(false) }
      : spec === "$app/paths" ? paths : table[spec];
    if (!lib) return /^\$(env|app)\//.test(spec) ? new NotStatic(`« ${spec} » dépend de l'exécution`) : undefined;
    if (name === "*") return lib;
    return Object.hasOwn(lib, name) ? (lib as Record<string, unknown>)[name] : new NotStatic(`« ${name} » (${spec}) n'a pas d'équivalent statique`);
  };
}
