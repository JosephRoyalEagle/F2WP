import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { crc32 } from "node:zlib";
import { compile } from "../src/build.ts";
import { evaluate, parseExpression, Scope } from "../src/frontend/evaluate.ts";
import postcss from "postcss";
import { ClassMap, flattenLayers } from "../src/wordpress/class-map.ts";

const dir = import.meta.dirname;
const codes = (r: Awaited<ReturnType<typeof compile>>) => new Set(r.diagnostics.items.filter(d => d.severity === "error").map(d => d.code));

function project(home: string, extra: Record<string, string> = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "f2wp-"));
  const files = { "f2wp.config.json": '{"standard":"1.0","name":"T","slug":"t"}', "src/pages/Home.vue": home, ...extra };
  for (const [f, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), c); }
  return root;
}

test("le site de démonstration compile sans erreur ni HTML brut", async () => {
  const r = await compile(path.join(dir, "../examples/vitrine"));
  assert.equal(r.diagnostics.count("error"), 0);
  assert.equal(r.blocks.html ?? 0, 0);
  assert.deepEqual(r.site!.pages.map(p => p.path), ["/", "/services", "/contact"]);
  assert.match(r.pages!.get("/")!, /<h1 class="wp-block-heading s-hero">Des intérieurs qui respirent<\/h1>/);
});

test("l'archive .wpress est lisible et ses sommes de contrôle sont justes", async () => {
  const b = (await compile(path.join(dir, "../examples/vitrine"))).wpress!;
  const str = (o: number, n: number) => b.subarray(o, o + n).toString().replace(/\0.*$/s, "");
  const names: string[] = [];
  let o = 0;
  for (; o < b.length - 4377;) {
    const size = Number(str(o + 255, 14));
    names.push(path.posix.join(str(o + 281, 4088), str(o, 255)));
    assert.equal(str(o + 4369, 8), crc32(b.subarray(o + 4377, o + 4377 + size)).toString(16).padStart(8, "0"));
    o += 4377 + size;
  }
  assert.equal(o, b.length - 4377);
  assert.equal(Number(str(o + 255, 14)), o);
  assert.equal(str(o + 4369, 8), crc32(b.subarray(0, o)).toString(16).padStart(8, "0"));
  assert.equal(names[0], "package.json");
  assert.ok(names.includes("database.sql") && names.includes("themes/atelier-lumen/theme.json") && names.includes("uploads/atelier-lumen/salon.png"));
});

test("la base ne modifie jamais les utilisateurs et tient une requête par ligne", async () => {
  const sql = (await compile(path.join(dir, "fixtures/stress"))).database!;
  assert.doesNotMatch(sql, /(INSERT INTO|DELETE FROM|UPDATE|DROP TABLE|TRUNCATE)[^;]*?`SERVMASK_PREFIX_user(s|meta)`(?!\))/);
  for (const l of sql.trim().split("\n").slice(1)) assert.match(l, /^(INSERT INTO|DELETE FROM|UPDATE) .*;$/);
  assert.doesNotMatch(sql, /%F2WP_/);
});

test("un projet non conforme est refusé avec des erreurs localisées", async () => {
  const r = await compile(path.join(dir, "fixtures/invalid"));
  for (const c of ["DYNAMIC_ROUTE", "CSS_PREPROCESSOR", "UNKNOWN_COMPONENT", "NOT_STATIC", "ASSET_MISSING"]) assert.ok(codes(r).has(c), c);
  assert.equal(r.wpress, undefined);
  assert.ok(r.diagnostics.items.every(d => d.file && d.line));
});

test("l'évaluateur n'atteint ni prototype ni objet global", async () => {
  for (const code of ["''.constructor", "[].constructor", "({}).__proto__", "Math.constructor"]) {
    let v: unknown; try { v = evaluate(parseExpression(code), new Scope()); } catch { v = undefined; }
    assert.equal(v, undefined, code);
  }
  for (const code of ["process.exit()", "fetch('/x')", "''.constructor.constructor('return 1')()", "globalThis"])
    assert.throws(() => evaluate(parseExpression(code), new Scope()), code);
});

test("une ressource hors du projet est refusée", async () => {
  const r = await compile(project(`<template><main><img src="../../../../../../../../etc/hosts" alt="x" /></main></template>`));
  assert.ok(codes(r).has("ASSET_MISSING"));
});

test("le texte ne peut injecter ni PHP, ni bloc, ni SQL", async () => {
  const r = await compile(project(`<script setup>const x = "<?php evil(); ?> <!-- wp:html --> '); DROP TABLE a; --";</script><template><main><p>{{ x }}</p><div v-html="'<?php evil(); ?>'"></div></main></template>`));
  const pattern = String(r.theme!.get("patterns/page-home.php"));
  assert.doesNotMatch(pattern, /<\?php evil/);
  assert.equal((r.pages!.get("/")!.match(/<!-- wp:html/g) ?? []).length, 1);
  assert.match(r.database!, /\\'\); DROP TABLE a;/);
});

test("le CSS suit les classes déplacées par Gutenberg", async () => {
  const m = new ClassMap();
  m.alias("btn", "link"); m.alias("pic", "image"); m.plain("card"); m.retag("div");
  const css = (s: string) => m.rewrite(`${s}{color:red}`);
  assert.match(css(".btn:hover"), /^\.btn:where\(\.f2wp-w,\.f2wp-i\)>:where\(a,\.wp-block-button__link\):hover\{/);
  assert.match(css(".btn:last-child"), /\.btn:where\(\.f2wp-w,\.f2wp-i\):last-child>/);
  assert.match(css(".card > .pic"), /\.card \.pic:where\(\.f2wp-w,\.f2wp-i\) img/);
  assert.match(css(".card div"), /:where\(\.t-div\)/);
  assert.equal(css(".card"), ".card{color:red}");
  assert.equal(m.rewrite("@keyframes x{from{top:0}}"), "@keyframes x{from{top:0}}");
});

const site = (r: Awaited<ReturnType<typeof compile>>) => String(r.theme!.get("assets/css/site.css"));

test("Sass : partiels, alias @, imbrication et erreurs localisées", async () => {
  const r = await compile(project(`<template><main class="a"><p class="b">x</p></main></template>\n<style scoped lang="scss">\n@use "@/styles/vars" as *;\n.a { .b { color: $c; } }\n</style>`, { "src/styles/_vars.scss": "$c: #123456;" }));
  assert.equal(r.diagnostics.count("error"), 0);
  assert.match(site(r), /\.a \.b\.s-home\s*\{\s*color: #123456/);
  const ko = await compile(project(`<template><main>x</main></template>\n<style lang="scss">\n.a { color: $absent; }\n</style>`));
  assert.deepEqual(ko.diagnostics.items.filter(d => d.code === "SASS").map(d => d.line), [3]);
});

test("Tailwind 4 : classes utilisées seulement, sans @layer, palette dans WordPress", async () => {
  const r = await compile(project(`<template><main><a href="/" class="bg-brand md:w-1/2 hover:underline">x</a></main></template>\n<style>@import "tailwindcss"; @theme { --color-brand: #0f766e; }</style>`, { "package.json": '{"devDependencies":{"tailwindcss":"^4.1.0"}}' }));
  assert.equal(r.diagnostics.count("error"), 0);
  assert.doesNotMatch(site(r), /@layer|@theme|\.p-4/);
  assert.match(site(r), /\.md\\:w-1\\\/2:where\(\.f2wp-w/);
  assert.match(String(r.theme!.get("theme.json")), /"slug": "brand",\s*"name": "Brand",\s*"color": "#0f766e"/);
});

test("Tailwind 3 : configuration lue sans être exécutée, plugins refusés", async () => {
  const files = (cfg: string) => ({ "package.json": '{"devDependencies":{"tailwindcss":"^3.4.0"}}', "tailwind.config.js": cfg });
  const page = `<template><main class="text-brand">x</main></template>\n<style>@tailwind utilities;</style>`;
  const marker = path.join(os.tmpdir(), "f2wp-execute-" + process.pid);
  const ok = await compile(project(page, files(`const colors = require("tailwindcss/colors"); require("fs").writeFileSync(${JSON.stringify(marker)}, "x"); module.exports = { content: [], theme: { extend: { colors: { brand: colors.teal[700] } } } };`)));
  assert.equal(ok.diagnostics.count("error"), 0);
  assert.match(site(ok), /rgb\(15 118 110/);
  assert.ok(!fs.existsSync(marker), "la configuration ne doit pas être exécutée");
  const ko = await compile(project(page, files(`export default { plugins: [require("@tailwindcss/forms")] };`)));
  assert.ok(codes(ko).has("TAILWIND_CONFIG"));
});

test("Bootstrap : accordéon et menu deviennent natifs, le reste est signalé", async () => {
  const r = await compile(project(`<template><main><nav class="navbar"><button class="navbar-toggler" data-bs-toggle="collapse">m</button><div class="collapse navbar-collapse"><ul class="navbar-nav"><li><a href="/">A</a></li><li class="dropdown"><a href="#" class="dropdown-toggle">B</a><ul class="dropdown-menu"><li><a href="/">C</a></li></ul></li></ul></div></nav>
    <div class="accordion-item"><h2><button class="accordion-button collapsed" data-bs-toggle="collapse">Q</button></h2><div class="accordion-collapse collapse"><div class="accordion-body">R</div></div></div>
    <button data-bs-toggle="modal">Ouvrir</button></main></template>`));
  assert.equal(r.blocks.details, 1); assert.equal(r.blocks["navigation-submenu"], 1);
  assert.doesNotMatch(r.pages!.get("/")!, /navbar-toggler/);
  assert.deepEqual(r.diagnostics.items.filter(d => d.code === "BOOTSTRAP_JS").length, 1);
});

test("les couches CSS sont aplaties dans leur ordre déclaré", () => {
  const css = flattenLayers(postcss.parse("@layer a, b; .x{c:1} @layer b{.b{c:1}} @layer a{.a{c:1}}")).toString().replace(/\s+/g, "");
  assert.equal(css, ".a{c:1}.b{c:1}.x{c:1}");
});

test("formulaire WhatsApp : v-model et @submit remplacés par le script du thème", async () => {
  const r = await compile(project(`<script setup>import { ref } from "vue"; const name = ref(""), to = "+33 6 00 00 00 00";</script>
<template><main><form :data-f2wp-whatsapp="to" @submit.prevent="send"><label>Nom<input v-model="name" name="name" required></label><button @click="copy" type="button">Copier</button><button>Envoyer</button></form></main></template>`));
  assert.deepEqual(r.diagnostics.items.map(d => d.code).sort(), ["FORM_SENT", "INTERACTION"]);
  assert.match(r.pages!.get("/")!, /data-f2wp-whatsapp="33600000000"/);
});
