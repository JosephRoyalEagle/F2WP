/** Fonctions sans dépendance à VS Code, testées seules. */
import fs from "node:fs";
import path from "node:path";
import type { Diagnostic } from "../../app/src/diagnostics.ts";

export const CONFIG = "f2wp.config.json";
export const SLUG = /^[a-z][a-z0-9-]*$/;

export interface Settings { name: string; slug: string; description: string; mobileMenu: "mobile" | "never" }

export function slugify(name: string): string {
  const s = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^[^a-z]+|-+$/g, "");
  return s || "mon-site";
}

/** Le projet le plus proche du fichier, quand plusieurs sont imbriqués. */
export function projectOf(file: string, roots: string[]): string | undefined {
  return roots.filter(r => file === r || file.startsWith(r + path.sep)).sort((a, b) => b.length - a.length)[0];
}

/** Projet Vite ou SvelteKit que F2WP saurait lire. */
export function convertible(root: string): boolean {
  try {
    const p = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    const deps = { ...p.dependencies, ...p.devDependencies };
    return ["vue", "react", "svelte", "@sveltejs/kit"].some(d => d in deps);
  } catch { return false; }
}

export function initialConfig(root: string): string {
  let name = path.basename(root);
  try { name = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).name || name; } catch { /* nom du dossier */ }
  name = name.replace(/^@[^/]+\//, "").replace(/[-_]+/g, " ").trim();
  name = name.charAt(0).toUpperCase() + name.slice(1);
  return JSON.stringify({ standard: "1.0", name, slug: slugify(name), description: "" }, null, 2) + "\n";
}

export const RULES = "F2WP.md";
const MARK = `[${RULES}](${RULES})`;
const POINTER = `## Site convertible en WordPress

Ce site est converti en WordPress par F2WP. Avant d'écrire ou de modifier du code, lire ${MARK} : ces règles sont obligatoires.
Tout le contenu doit être connu dans le code : pas d'API, pas de bibliothèque de composants. Une route à paramètre (\`/services/:slug\`) est acceptée si le site contient un lien vers chaque page.
`;

/** Copie le Standard dans le projet et le signale aux assistants de code. Rien d'existant n'est remplacé. Renvoie les fichiers touchés. */
export function addRules(root: string, standard: string): string[] {
  const done: string[] = [], read = (f: string) => { try { return fs.readFileSync(path.join(root, f), "utf8"); } catch { return undefined; } };
  if (read(RULES) === undefined) { fs.writeFileSync(path.join(root, RULES), standard, { flag: "wx" }); done.push(RULES); }
  for (const f of ["AGENTS.md", "CLAUDE.md"]) {
    const text = read(f);
    if (text?.includes(MARK)) continue;
    fs.writeFileSync(path.join(root, f), text?.trim() ? `${text.trimEnd()}\n\n${POINTER}` : POINTER);
    done.push(f);
  }
  return done;
}

export function readSettings(text: string): Settings | undefined {
  try {
    const c = JSON.parse(text);
    if (!c || typeof c !== "object" || Array.isArray(c)) return undefined;
    const s = (v: unknown) => typeof v === "string" ? v : "";
    return { name: s(c.name), slug: s(c.slug), description: s(c.description), mobileMenu: c.mobileMenu === "never" ? "never" : "mobile" };
  } catch { return undefined; }
}

/** Modifie un champ sans toucher aux autres. Renvoie une phrase si la valeur est refusée. */
export function changeSetting(text: string, key: string, value: string): { text: string } | { problem: string } {
  const v = value.trim();
  if (key === "name" && !v) return { problem: "Le nom du site est obligatoire." };
  if (key === "slug" && !SLUG.test(v)) return { problem: "Commencer par une lettre, puis minuscules, chiffres et tirets." };
  if (key === "mobileMenu" ? !["mobile", "never"].includes(v) : !["name", "slug", "description"].includes(key)) return { problem: "Réglage inconnu." };
  if (!readSettings(text)) return { problem: `${CONFIG} contient une erreur de syntaxe.` };
  const indent = text.match(/^[ \t]+(?=")/m)?.[0] ?? 2;
  return { text: JSON.stringify({ ...JSON.parse(text), [key]: v }, null, indent) + "\n" };
}

/** Place un message : lignes comptées à partir de 0, sans l'indentation. Sans ligne connue, la première. */
export function locate(d: Diagnostic, lines: string[]): { line: number; start: number; end: number } {
  const line = Math.min(Math.max((d.line ?? 1) - 1, 0), Math.max(lines.length - 1, 0));
  const text = lines[line] ?? "";
  const start = text.length - text.trimStart().length, end = text.trimEnd().length;
  return { line, start: Math.min(start, end), end };
}

export const count = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
export function summary(diagnostics: Diagnostic[]): string {
  const n = (s: string) => diagnostics.filter(d => d.severity === s).length;
  const parts = [n("error") && count(n("error"), "erreur"), n("warning") && count(n("warning"), "avertissement")].filter(Boolean);
  return parts.length ? parts.join(", ") : "Conforme au Standard";
}
