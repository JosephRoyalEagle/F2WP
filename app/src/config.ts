import fs from "node:fs";
import path from "node:path";
import type { Diagnostics } from "./diagnostics.ts";

export interface Config {
  standard: "1.0";
  name: string;
  slug: string;
  description: string;
  framework: "vue" | "react" | "svelte";
  entry: string;
  app: string;
  router: string;
  pages: string;
  /** Menu mobile : bouton natif WordPress ("mobile") ou menu toujours visible ("never"). */
  mobileMenu: "mobile" | "never";
}

const DEFAULTS = {
  description: "", framework: "vue", entry: "src/main.ts", app: "src/App.vue",
  router: "src/router/index.ts", pages: "src/pages", mobileMenu: "mobile",
} as const;
const REACT_ENTRIES = ["src/main.tsx", "src/main.jsx", "src/index.tsx", "src/index.jsx", "src/main.js", "src/index.js"];

/** Framework d'après les dépendances du projet. */
function detect(root: string): { framework: string; blocked?: string } {
  let deps: Record<string, unknown> = {};
  try { const p = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")); deps = { ...p.dependencies, ...p.devDependencies }; } catch { /* pas de package.json */ }
  const blocked = ["next", "gatsby", "@remix-run/react", "@react-router/dev", "nuxt", "astro"].find(d => d in deps);
  return { framework: "vue" in deps ? "vue" : "react" in deps ? "react" : "svelte" in deps || "@sveltejs/kit" in deps ? "svelte" : "vue", blocked };
}

export function loadConfig(root: string, diag: Diagnostics): Config | undefined {
  const file = path.join(root, "f2wp.config.json");
  const fail = (m: string) => { diag.add("error", "CONFIG_INVALID", m, { file }); return undefined; };
  if (!fs.existsSync(file)) return fail("Fichier f2wp.config.json introuvable à la racine du projet.");
  let raw: Record<string, unknown>;
  try { raw = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { return fail(`JSON invalide : ${(e as Error).message}`); }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail("La configuration doit être un objet JSON.");

  const allowed = new Set(["$schema", "standard", "name", "slug", ...Object.keys(DEFAULTS)]);
  for (const k of Object.keys(raw)) if (!allowed.has(k)) return fail(`Champ inconnu : « ${k} ».`);
  const found = detect(root);
  if (found.blocked) return fail(`« ${found.blocked} » n'est pas pris en charge : le projet doit être un site Vue ou React créé avec Vite, ou un site Svelte.`);
  const c = { ...DEFAULTS, framework: found.framework, ...raw } as unknown as Config;
  if (c.framework !== "vue") {
    const extra = ["app", "router", "pages"].find(k => k in raw);
    if (extra) return fail(`Le champ « ${extra} » ne concerne que Vue : avec React et Svelte, les pages sont trouvées automatiquement.`);
    if (!("entry" in raw)) { const list = c.framework === "react" ? REACT_ENTRIES : ["src/main.ts", "src/main.js"]; c.entry = list.find(f => fs.existsSync(path.join(root, f))) ?? list[0]!; }
  }
  for (const k of allowed) {
    const v = (c as unknown as Record<string, unknown>)[k];
    if (v !== undefined && typeof v !== "string") return fail(`Le champ « ${k} » doit être une chaîne.`);
  }
  if (c.standard !== "1.0") return fail("Champ « standard » attendu : \"1.0\".");
  if (!c.name) return fail("Champ « name » obligatoire (nom du site).");
  if (!/^[a-z][a-z0-9-]*$/.test(c.slug ?? "")) return fail("Champ « slug » obligatoire : minuscules, chiffres et tirets.");
  if (!["vue", "react", "svelte"].includes(c.framework)) return fail("« framework » doit valoir \"vue\", \"react\" ou \"svelte\".");
  if (!["mobile", "never"].includes(c.mobileMenu)) return fail("« mobileMenu » doit valoir \"mobile\" ou \"never\".");
  for (const k of ["entry", "app", "router", "pages"] as const)
    if (path.relative(root, path.resolve(root, c[k])).startsWith("..")) return fail(`« ${k} » sort du dossier du projet.`);
  return c;
}
