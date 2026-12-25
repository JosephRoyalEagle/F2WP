#!/usr/bin/env node
import path from "node:path";
import { parseArgs } from "node:util";
import { compile, writeResult } from "./build.ts";

const HELP = `F2WP — d'un site Vue, React ou Svelte à un site WordPress

  f2wp check <projet>                 Vérifie la conformité au Standard F2WP
  f2wp build <projet> [--out dossier] Produit le .wpress et le thème .zip

  --force   Exporte malgré les erreurs (contenu incomplet)`;

const { positionals: [cmd, dir], values } = parseArgs({ allowPositionals: true, options: { out: { type: "string" }, force: { type: "boolean" }, help: { type: "boolean" } } });
if (values.help || !cmd || !dir || !["check", "build"].includes(cmd)) { console.log(HELP); process.exit(values.help ? 0 : 2); }

const root = path.resolve(dir);
const r = await compile(root, { force: values.force, checkOnly: cmd === "check" });
const label = { error: "ERREUR", warning: "ATTENTION", info: "INFO" } as const;
for (const sev of ["error", "warning", "info"] as const) for (const d of r.diagnostics.items.filter(x => x.severity === sev)) {
  console.log(`${label[sev]} ${d.code}${d.file ? `  ${d.file}${d.line ? ":" + d.line : ""}` : ""}\n  ${d.message}${d.hint ? `\n  → ${d.hint}` : ""}`);
}
const errors = r.diagnostics.count("error");
if (r.site) console.log(`\n${r.site.pages.length} page(s), ${Object.values(r.blocks).reduce((a, b) => a + b, 0)} blocs, dont ${r.blocks.html ?? 0} en HTML brut.`);
console.log(`${errors} erreur(s), ${r.diagnostics.count("warning")} avertissement(s).`);
if (cmd === "build" && r.wpress) { console.log("\nFichiers créés :"); for (const f of writeResult(r, path.resolve(values.out ?? path.join(root, ".output")))) console.log("  " + f); }
else if (cmd === "build") console.log("\nExport annulé : corriger les erreurs, ou relancer avec --force.");
process.exit(errors && !values.force ? 1 : 0);
