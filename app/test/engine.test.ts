import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { crc32 } from "node:zlib";
import { compile } from "../src/build.ts";
import { visit } from "../src/frontend/browser.ts";
import { evaluate, parseExpression, resetBudget, Scope } from "../src/frontend/evaluate.ts";
import postcss from "postcss";
import { ClassMap, flattenLayers } from "../src/wordpress/class-map.ts";

const dir = import.meta.dirname;
const codes = (r: Awaited<ReturnType<typeof compile>>) => new Set(r.diagnostics.items.filter(d => d.severity === "error").map(d => d.code));

function project(home: string, extra: Record<string, string> = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "f2wp-"));
  const files = { "f2wp.config.json": '{"standard":"1.0","name":"T","slug":"t"}', "src/main.ts": "", "src/pages/Home.vue": home, ...extra };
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

/** Résultat d'une fonction du projet, interprétée. */
const value = (body: string, args = "") => {
  resetBudget();
  const s = new Scope();
  s.set("f", evaluate(parseExpression(`(${args}) => { ${body} }`), s));
  return evaluate(parseExpression("f()"), s);
};

test("calculs : boucles, affectations, expressions régulières, Math et encodage", () => {
  assert.equal(value("let d = ''; for (let i = 0; i < 5; i++) { if (i === 1) continue; if (i === 4) break; d += i; } return d;"), "023");
  assert.equal(value("let n = 0; for (const [a, b] of [[1, 2], [3, 4]]) n += a * b; for (const k in { x: 1, y: 2 }) n += k.length; return n;"), 16);
  assert.equal(value("let n = 5, t = 1; while (n > 1) { t *= n--; } do { t++; } while (false); return t;"), 121);
  assert.deepEqual(value("const out = []; for (let i = 0; i < 3; i++) out.push(() => i); return out.map(f => f());"), [0, 1, 2]);
  assert.deepEqual(value("const o = { n: 1 }, a = [1, 2]; o.n += 2; a[0] = 9; o.z ??= 4; return [o.n, a[0], o.z];"), [3, 9, 4]);
  assert.equal(value("for (const x of [1, 2, 3]) { switch (x) { case 2: return 'deux'; default: break; } } return 'rien';"), "deux");
  assert.equal(value("return `https://wa.me/${'+225 07 00'.replace(/\\D/g, '')}?text=${encodeURIComponent('é & b')}`;"), "https://wa.me/2250700?text=%C3%A9%20%26%20b");
  assert.equal(value("return /^a.c$/i.test('ABC') && 'a1b2'.split(/\\d/).length;"), 3);
  assert.equal(value("return Math.round(Math.cos(Math.PI) * 10);"), -10);
  assert.equal(value("return import.meta.env.BASE_URL + 'logo.png';"), "/logo.png");
});

test("calculs dangereux ou inconnus refusés", () => {
  const no = (body: string, why: RegExp) => assert.throws(() => value(body), why, body);
  no("while (true) {}", /trop long/);
  no("let s = 'ab'; for (;;) s += s;", /trop longue/);
  no("let a = [1]; for (;;) a = [...a, ...a];", /trop longue/);
  no("return /^(a+)+$/.test('aaaa');", /trop complexe/);
  no("return import.meta.env.VITE_CLE;", /VITE_CLE/);
  no("document.title = 'x';", /document/);
  no("const o = {}; o.__proto__.x = 1;", /modifiée/);
  no("const f = () => 1; f.constructor = 2;", /modifiée/);
  assert.equal(({} as Record<string, unknown>).x, undefined);
});

test("Vue sans routeur : une page, en-tête et pied de page séparés malgré un lien d'évitement", async () => {
  const c = (tag: string, text: string) => `<template><${tag}><p>${text}</p></${tag}></template>`;
  const root = project("", {
    "src/App.vue": `<script setup>import Haut from "./Haut.vue"; import Bas from "./Bas.vue";</script><template><a href="#contenu">Aller au contenu</a><Haut /><main id="contenu"><h1>Bonjour</h1></main><Bas /></template>`,
    "src/Haut.vue": c("header", "Haut"), "src/Bas.vue": c("footer", "Bas"),
  });
  fs.rmSync(path.join(root, "src/pages"), { recursive: true });
  const r = await compile(root);
  assert.deepEqual(r.diagnostics.items.filter(d => d.severity !== "info"), []);
  assert.deepEqual(r.site!.pages.map(p => p.path), ["/"]);
  assert.match(r.pages!.get("/")!, /Bonjour/); assert.doesNotMatch(r.pages!.get("/")!, /Haut|Bas/);
  assert.ok(r.theme!.has("parts/haut.html") && r.theme!.has("parts/bas.html"));
});

test("Vue : route à paramètre, avec useRoute, $route, props et lien nommé", async () => {
  const r = await compile(project(`<script setup>import { items } from "../data";</script><template><main><h1>Accueil</h1><router-link v-for="i in items" :to="{ name: 'offre', params: { slug: i.slug } }">{{ i.title }}</router-link></main></template>`, {
    "src/data.ts": 'export const items = [{ slug: "web", title: "Sites web" }, { slug: "audit", title: "Audit" }];',
    "src/router/index.ts": 'import Home from "../pages/Home.vue"; import Offre from "../pages/Offre.vue"; export const routes = [{ path: "/", component: Home }, { path: "/offres/:slug", name: "offre", component: Offre, props: true }];',
    "src/pages/Offre.vue": `<script setup>import { computed } from "vue"; import { useRoute } from "vue-router"; import { items } from "../data"; defineProps(["slug"]); const route = useRoute(); const item = computed(() => items.find(i => i.slug === route.params.slug));</script><template><main><h1>{{ item.title }}</h1><p>{{ slug }} {{ $route.params.slug }}</p></main></template>`,
  }));
  assert.deepEqual(r.diagnostics.items.filter(d => d.severity === "error"), []);
  assert.deepEqual(r.site!.pages.map(p => [p.path, p.title]).slice(1), [["/offres/web", "Sites web"], ["/offres/audit", "Audit"]]);
  assert.match(r.pages!.get("/offres/audit")!, /audit audit/);
  // Parent sans page : brouillon qui porte le début de l'adresse.
  const parent = r.database!.match(/VALUES \((\d+),[^\n]*'draft'[^\n]*'offres'/);
  assert.ok(parent);
  assert.match(r.database!, new RegExp(`'web'[^\\n]*,${parent[1]},`));
});

test("navigateur, dates et collections : état du premier affichage, sans rien deviner", () => {
  visit(undefined);
  assert.equal(value("return window.matchMedia('(prefers-reduced-motion: reduce)').matches"), false);
  assert.equal(value("try { return JSON.parse(localStorage.getItem('x')) ?? 'vide' } catch { return 'erreur' }"), "vide");
  assert.equal(value("let n = 0; try { JSON.parse('{') } catch (e) { n = 1 } finally { n += 2 } return n"), 3);
  assert.equal(value("return new Date('2026-03-05T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })"), "5 mars");
  assert.equal(value("return new Intl.NumberFormat('en-US').format(12000)"), "12,000");
  assert.equal(value("const d = new Date(); return d.getFullYear()"), new Date().getFullYear());
  assert.deepEqual(value("const s = new Set([1, 2, 1]); return [s.size, ...s, ...new Map([['a', 1]]).keys()]"), [2, 1, 2, "a"]);
  assert.equal(value("setTimeout(() => inconnu(), 1); console.log(inconnu); const f = async () => 1; return typeof f"), "function");
  const no = (body: string, why: RegExp) => assert.throws(() => value(body), why, body);
  no("return window.innerWidth", /window\.innerWidth/);
  no("return window.matchMedia('(min-width: 800px)').matches", /écran/);
  no("return window.location.pathname", /change selon la page/);
  no("return new Date().toLocaleDateString('fr-FR')", /date du jour/);
  no("return new Date() > new Date('2020-01-01')", /date du jour/);
  no("try { return window.innerWidth } catch { return 0 }", /window\.innerWidth/); // limite de F2WP, pas du projet
  no("const f = async () => 1; return f()", /asynchrone/);
  no("return window.constructor", /window\.constructor/);
});

const REVEAL = `export const reveal = { mounted(el, binding) { el.classList.add("reveal"); if (binding.value) el.style.transitionDelay = \`\${binding.value}ms\`;
  const io = new IntersectionObserver(([e]) => { if (!e.isIntersecting) return; el.classList.add("is-visible"); io.disconnect(); }); io.observe(el); } };
export const halo = { mounted(el) { el.addEventListener("pointermove", () => {}); } };`;

test("Vue en JavaScript : CSS de main.js, directives d'apparition, cycle de vie", async () => {
  const root = project("", {
    "index.html": '<html lang="fr"><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>',
    "src/main.js": `import { createApp } from "vue"; import App from "./App.vue"; import { reveal, halo } from "./d"; import "./a.css"; createApp(App).directive("reveal", reveal).directive("halo", halo).mount("#app");`,
    "src/d.js": REVEAL, "src/a.css": ".reveal { opacity: 0; } .reveal.is-visible { opacity: 1; }",
    "src/ecran.js": `import { ref, computed, watch, onMounted } from "vue"; export function useEcran() { const a = ref(null); const open = computed(() => a.value !== null); watch(open, async () => {}); onMounted(() => window.scrollTo(0, 0)); return { open, close: async () => {} }; }`,
    "src/App.vue": `<script setup>import { useEcran } from "./ecran"; const { open } = useEcran(); const perdu = window.location.pathname !== "/";</script>
<template><main><h1 v-if="!perdu" v-reveal="120">Bonjour</h1><p v-halo>x</p><a href="#legal">Mentions</a><a href="#top">Haut</a><div v-if="open" id="legal">Non</div><div class="cookie" role="dialog"><button>Accepter</button></div></main></template>`,
  });
  fs.rmSync(path.join(root, "src/pages"), { recursive: true }); fs.rmSync(path.join(root, "src/main.ts"));
  const r = await compile(root), html = r.pages!.get("/")!;
  assert.deepEqual(r.diagnostics.items.filter(d => d.severity !== "info").map(d => d.code).sort(), ["BROKEN_ANCHOR", "DIALOG", "DIRECTIVE"]);
  assert.match(html, /<h1[^>]*class="[^"]*\breveal\b[^"]*f2wp-reveal-is-visible/);
  assert.doesNotMatch(html, /Accepter|Non/);
  assert.match(site(r), /\.reveal\b/);
  assert.ok(r.theme!.has("assets/js/reveal.js"));
});

test("page hôte : contenu et styles hors de l'application signalés", async () => {
  const html = (body: string) => ({ "index.html": `<html><head></head><body>${body}<div id="app"></div><!-- x --><script src="/src/main.ts"></script></body></html>` });
  const seen = async (body: string) => (await compile(project("<template><main><h1>x</h1></main></template>", html(body)))).diagnostics.items.some(d => d.code === "INDEX_HTML");
  assert.deepEqual([await seen(""), await seen('<div id="preloader"><p>…</p></div>')], [false, true]);
});

test("bouton burger du site : relié au menu WordPress, ou signalé", async () => {
  const app = (menu: string) => ({ "src/App.vue": `<script setup>import { ref } from "vue"; const open = ref(false);</script>
<template><div><header><div class="boite">${menu}</div>
<button class="burger" aria-label="Ouvrir le menu" :aria-expanded="open" @click="open = !open"><svg /></button></header><RouterView /></div></template>` });
  const home = "<template><main><h1 id='a'>x</h1></main></template>", list = '<a href="#a">A</a><a href="/">B</a>';
  const r = await compile(project(home, app(`<nav class="liens hidden md:flex">${list}</nav>`)));
  const codes = r.diagnostics.items.map(d => d.code), all = [...r.theme!.values()].map(String).join("\n");
  assert.ok(!codes.includes("INTERACTION") && !codes.includes("MENU_BUTTON"));
  assert.match(all, /liens hidden md:flex f2wp-burger-nav/); // le CSS du site décide quand cacher le menu
  assert.match(all, /<button[^>]*class="burger f2wp-burger"/);
  assert.match(all, /class="[^"]*boite f2wp-burger-wrap/);
  assert.ok(r.theme!.has("assets/js/menu.js"));
  const ul = await compile(project(home, app(`<nav><p>Logo</p><ul>${'<li><a href="/">B</a></li>'.repeat(2)}</ul></nav>`)));
  assert.ok(ul.theme!.has("assets/js/menu.js"));
  const lost = await compile(project(home, app(`<nav>${list}<button>Services</button></nav>`)));
  assert.ok(lost.diagnostics.items.some(d => d.code === "MENU_BUTTON"));
  assert.ok(!lost.theme!.has("assets/js/menu.js"));
  const partial = await compile(project(home, app(`<nav>${list}<a href="/">C</a><button>Services</button><div><ul>${'<li><a href="/">B</a></li>'.repeat(2)}</ul></div></nav>`)));
  assert.ok(partial.diagnostics.items.some(d => d.code === "MENU_BUTTON")); // jamais un menu partiel
});
