import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { loadConfig } from "../../app/src/config.ts";
import { Diagnostics } from "../../app/src/diagnostics.ts";
import { Engine } from "../src/engine.ts";
import { addRules, changeSetting, initialConfig, locate, projectOf, slugify, summary } from "../src/project.ts";

test("identifiant tiré d'un nom", () => {
  assert.equal(slugify("Atelier Lumière & Fils"), "atelier-lumiere-fils");
  assert.equal(slugify("3 petits sites"), "petits-sites");
  assert.equal(slugify("東京"), "mon-site");
});

test("la configuration créée est acceptée par le moteur", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "f2wp-init-"));
  fs.writeFileSync(path.join(root, "package.json"), '{"name":"@studio/mon-site_web","dependencies":{"react":"19"}}');
  fs.writeFileSync(path.join(root, "f2wp.config.json"), initialConfig(root));
  const diag = new Diagnostics(root), c = loadConfig(root, diag);
  assert.deepEqual(diag.items, []);
  assert.deepEqual([c!.name, c!.slug, c!.framework], ["Mon site web", "mon-site-web", "react"]);
  fs.rmSync(root, { recursive: true });
});

test("les règles s'ajoutent sans rien remplacer, une seule fois", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "f2wp-regles-")), read = (f: string) => fs.readFileSync(path.join(root, f), "utf8");
  fs.writeFileSync(path.join(root, "CLAUDE.md"), "# Mon projet\n");
  assert.deepEqual(addRules(root, "# Standard\n"), ["F2WP.md", "AGENTS.md", "CLAUDE.md"]);
  assert.equal(read("F2WP.md"), "# Standard\n");
  assert.match(read("CLAUDE.md"), /^# Mon projet\n\n## Site convertible[^]*F2WP\.md/);
  assert.match(read("AGENTS.md"), /^## Site convertible/);
  const before = read("CLAUDE.md");
  assert.deepEqual(addRules(root, "autre"), []);
  assert.equal(read("F2WP.md") + read("CLAUDE.md"), "# Standard\n" + before);
  fs.rmSync(root, { recursive: true });
});

test("modifier un réglage garde les autres champs et l'indentation", () => {
  const text = '{\n\t"standard": "1.0",\n\t"name": "A",\n\t"slug": "a",\n\t"entry": "src/x.ts"\n}\n';
  assert.deepEqual(changeSetting(text, "name", " B "), { text: text.replace('"A"', '"B"') });
  for (const [k, v] of [["slug", "Pas Bon"], ["name", " "], ["entry", "x"], ["mobileMenu", "x"]]) assert.ok("problem" in changeSetting(text, k!, v!));
  assert.ok("problem" in changeSetting("{", "name", "B"));
});

test("projet le plus proche d'un fichier", () => {
  const roots = ["/w/a", "/w/a/b", "/w/ab"].map(r => path.normalize(r));
  assert.equal(projectOf(path.normalize("/w/a/b/src/x.vue"), roots), roots[1]);
  assert.equal(projectOf(path.normalize("/w/ab/x.vue"), roots), roots[2]);
  assert.equal(projectOf(path.normalize("/w/x.vue"), roots), undefined);
});

test("position et résumé des messages", () => {
  const d = { code: "X", severity: "error" as const, message: "m" };
  assert.deepEqual(locate({ ...d, line: 2 }, ["a", "  bc  "]), { line: 1, start: 2, end: 4 });
  assert.deepEqual(locate({ ...d, line: 99 }, ["a", "b"]), { line: 1, start: 0, end: 1 });
  assert.deepEqual(locate(d, []), { line: 0, start: 0, end: 0 });
  assert.equal(summary([d, d, { ...d, severity: "warning" }]), "2 erreurs, 1 avertissement");
  assert.equal(summary([{ ...d, severity: "info" }]), "Conforme au Standard");
});

test("un moteur bloqué ou en panne est remplacé", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "f2wp-moteur-")), file = path.join(dir, "w.mjs");
  fs.writeFileSync(file, `import { parentPort as p } from "node:worker_threads";
p.on("message", m => { if (m.root === "boucle") for (;;); if (m.root === "panne") throw new Error("panne"); p.postMessage({ id: m.id, report: { files: [m.root] } }); });`);
  const e = new Engine(file, 1500);
  const all = await Promise.allSettled(["boucle", "a", "panne", "b"].map(root => e.run({ root })));
  assert.deepEqual(all.map(r => r.status === "fulfilled" ? r.value.files[0] : r.reason.message), ["Conversion interrompue après 1.5 secondes.", "a", "panne", "b"]);
  e.dispose();
  fs.rmSync(dir, { recursive: true });
});
