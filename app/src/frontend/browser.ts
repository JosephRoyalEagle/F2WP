/**
 * Ce que le code du projet peut lire du navigateur : son état chez un nouveau visiteur, avant toute action.
 * Ce qui dépend du visiteur (taille d'écran, navigateur…) est refusé plutôt que deviné.
 */
import { Native, NotStatic } from "./evaluate.ts";

export class Browser {
  readonly name: string; readonly known: Record<string, unknown>;
  constructor(name: string, known: Record<string, unknown> = {}) { this.name = name; this.known = known; }
  read(k: string): unknown {
    if (this.name === "location" && k === "pathname") {
      if (path === undefined) throw new NotStatic("« location.pathname » change selon la page et ne peut pas servir dans une zone commune à toutes les pages ; pour le lien actif, utiliser le lien du routeur");
      return path;
    }
    if (!Object.hasOwn(this.known, k)) throw new NotStatic(`« ${this.name}.${k} » dépend du navigateur du visiteur`);
    return this.known[k];
  }
}

let path: string | undefined, only = false, globals: Record<string, unknown> | undefined;

/** Adresse de la page en cours de rendu ; undefined dans ce qui est commun à toutes les pages. */
export const visit = (at: string | undefined): void => { path = at; };
/** Un module n'est évalué qu'une fois : il ne doit pas retenir l'adresse de la première page qui l'importe. */
export function shared<T>(f: () => T): T {
  const before = path;
  path = only ? "/" : undefined;
  try { return f(); } finally { path = before; }
}
/** Site d'une seule page : l'adresse est « / » partout. */
export const singlePage = (yes: boolean): void => { only = yes; path = yes ? "/" : undefined; };

export function browserGlobal(name: string): unknown {
  if (!globals) {
    const storage = (n: string) => new Browser(n, { length: 0, getItem: new Native(() => null), setItem: new Native(() => undefined), removeItem: new Native(() => undefined) });
    const matchMedia = new Native(q => {
      if (!/^\s*\(\s*prefers-[\w-]+\s*(:[^()]*)?\)\s*$/.test(String(q))) throw new NotStatic(`matchMedia("${q}") dépend de l'écran du visiteur : utiliser @media dans le CSS`);
      return { matches: false, media: q };
    });
    globals = { location: new Browser("location", { hash: "", search: "" }), localStorage: storage("localStorage"), sessionStorage: storage("sessionStorage"), document: new Browser("document"), navigator: new Browser("navigator"), matchMedia };
    globals.window = new Browser("window", { ...globals, scrollX: 0, scrollY: 0, pageYOffset: 0 });
  }
  return Object.hasOwn(globals, name) ? globals[name] : undefined;
}
