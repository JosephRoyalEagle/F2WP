/** Compile l'extension et le moteur (../app/src) dans dist/, sans dépendance à installer. */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { build } from "esbuild";

const here = import.meta.dirname, app = path.join(here, "../app"), dist = path.join(here, "dist");
const req = createRequire(path.join(app, "package.json"));
const pkg = name => path.dirname(req.resolve(`${name}/package.json`));
const minify = process.argv.includes("--minify");
const common = { bundle: true, platform: "node", target: "node22", minify, logLevel: "warning", legalComments: "none", metafile: true };

// Vue prévoit d'anciens moteurs de templates facultatifs (Twig, Handlebars…), que F2WP n'appelle jamais.
const optionalTemplates = {
  name: "optional-templates",
  setup(b) { b.onResolve({ filter: /^[^./]/ }, a => /@vue[\\/]compiler-sfc[\\/]/.test(a.importer) && a.kind === "require-call" && !/^(node:|@vue\/|@babel\/)/.test(a.path) && !resolvable(a.path) ? { path: a.path, external: true } : undefined); },
};
const resolvable = name => { try { req.resolve(name); return true; } catch { return false; } };

fs.rmSync(dist, { recursive: true, force: true });
const libs = path.join(dist, "node_modules"), tw3 = pkg("tailwindcss3"), tw4 = pkg("tailwindcss");

const results = await Promise.all([
  build({ ...common, entryPoints: [path.join(here, "src/extension.ts")], outfile: path.join(dist, "extension.cjs"), format: "cjs", external: ["vscode"] }),
  // Le moteur garde import.meta.url ; ses dépendances CommonJS attendent require et __dirname.
  build({
    ...common, entryPoints: [path.join(here, "src/worker.ts")], outfile: path.join(dist, "worker.mjs"), format: "esm",
    external: ["@parcel/watcher", "fsevents"], plugins: [optionalTemplates],
    banner: { js: 'import { createRequire as __cr } from "node:module"; import { fileURLToPath as __fu } from "node:url"; import { dirname as __dn } from "node:path"; const require = __cr(import.meta.url), __filename = __fu(import.meta.url), __dirname = __dn(__filename);' },
  }),
  // Fichiers de Tailwind que le moteur retrouve par leur nom (voir frontend/tailwind.ts).
  build({ ...common, entryPoints: ["colors", "defaultTheme"].map(f => path.join(tw3, `${f}.js`)), outdir: path.join(libs, "tailwindcss3"), format: "cjs" }),
  build({ ...common, entryPoints: ["colors", "default-theme"].map(f => path.join(tw4, `dist/${f}.js`)), outdir: path.join(libs, "tailwindcss/dist"), format: "cjs" }),
]);

const copy = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); };
for (const [name, dir] of [["tailwindcss3", tw3], ["tailwindcss", tw4]]) fs.writeFileSync(path.join(libs, name, "package.json"), JSON.stringify({ name, version: JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")).version }));
for (const f of fs.readdirSync(tw4)) if (f.endsWith(".css")) copy(path.join(tw4, f), path.join(libs, "tailwindcss", f));
copy(path.join(tw3, "lib/css/preflight.css"), path.join(dist, "css/preflight.css"));
copy(path.join(app, "docs/STANDARD.md"), path.join(dist, "STANDARD.md"));

// Licences des bibliothèques intégrées, à joindre à toute copie.
const packages = new Map();
for (const f of results.flatMap(r => Object.keys(r.metafile.inputs))) {
  const dir = path.resolve(f).match(/^.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+/)?.[0];
  if (!dir || packages.has(dir)) continue;
  const p = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")), file = fs.readdirSync(dir).find(x => /^licen[sc]e/i.test(x));
  packages.set(dir, `${p.name} ${p.version} (${p.license})\n\n${file ? fs.readFileSync(path.join(dir, file), "utf8").trim() : "Texte de licence non fourni par le paquet."}`);
}
fs.writeFileSync(path.join(dist, "THIRD-PARTY-LICENSES.txt"), [...packages.values()].sort().join(`\n\n${"-".repeat(72)}\n\n`) + "\n");
