import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { compile } from "../src/build.ts";
import { scopeCss } from "../src/svelte/style.ts";

type Result = Awaited<ReturnType<typeof compile>>;
const errors = (r: Result) => r.diagnostics.items.filter(d => d.severity === "error").map(d => `${d.code} ${d.file}:${d.line} ${d.message}`);
const has = (r: Result, code: string) => r.diagnostics.items.find(d => d.code === code);
const page = (r: Result, p = "/") => r.pages!.get(p)!;
const css = (r: Result) => String(r.theme!.get("assets/css/site.css"));
const part = (r: Result, name: string) => String(r.theme!.get(`patterns/hidden-${name}.php`) ?? r.theme!.get(`parts/${name}.html`));

/** Projet SvelteKit minimal. */
function kit(files: Record<string, string>): Promise<Result> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "f2wp-svelte-"));
  const all = { "package.json": '{"devDependencies":{"svelte":"^5.0.0"}}', "f2wp.config.json": '{"standard":"1.0","name":"T","slug":"t"}', ...files };
  for (const [f, c] of Object.entries(all)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), c); }
  return compile(root);
}

test("l'exemple SvelteKit compile sans avertissement ni HTML brut", async () => {
  const r = await compile(path.join(import.meta.dirname, "../examples/svelte"));
  assert.deepEqual(r.diagnostics.items, []);
  assert.equal(r.blocks.html ?? 0, 0);
  assert.deepEqual(r.site!.pages.map(p => [p.path, p.title]), [["/", "Accueil"], ["/contact", "Contact"], ["/services", "Services"]]);
  assert.match(part(r, "site-header"), /wp:navigation /);
  assert.match(page(r, "/services"), /1400 €[\s\S]*Quel bois/); // données de load()
  assert.match(css(r), /\.nav-item-active\.current-menu-item\.s-site-header:where\(\.f2wp-w,\.f2wp-i\)>/);
});

test("Svelte 5 : runes, snippets, blocs et directives", async () => {
  const r = await kit({
    "src/lib/Box.svelte": `<script lang="ts" module>const TAG = "h3";</script>
<script lang="ts">
  import type { Snippet } from "svelte";
  let { title, tone = "clair", class: klass = "", children, row, value = $bindable(3), ...rest }: { title: string; tone?: string; class?: string; children?: Snippet; row?: Snippet<[number, string]>; value?: number } & Record<string, unknown> = $props();
  const loud = $derived.by(() => { if (tone === "fort") return title.toUpperCase(); return title; });
</script>
<div class={["box", klass, { fort: tone === "fort" }]} {...rest}><svelte:element this={TAG}>{loud}</svelte:element>{@render row?.(value, "x")}{#if children}{@render children()}{:else}<p>vide</p>{/if}</div>`,
    "src/lib/state.svelte.js": "export const cart = $state({ total: 12 });",
    "src/routes/+page.svelte": `<script lang="ts">
  import Box from "$lib/Box.svelte"; import { cart } from "$lib/state.svelte.js"; import { onMount } from "svelte"; import { base, resolve } from "$app/paths";
  let count = $state(2), open = $state(false); const double = $derived(count * 2);
  const list = [{ n: "a", v: 1 }, { n: "b", v: 2 }] as const;
  function hello(x: string) { return "salut " + x; }
  onMount(() => { document.title = "x"; }); $effect(() => { console.log(count); });
</script>
{#snippet badge(t: string, { big = false } = {})}<b class:big>{t}</b>{/snippet}
<main style="margin: 0;" style:color="red" style:--gap={count}>
  <p>{double} {cart.total} {hello("toi")} {@render badge("neuf", { big: true })}</p>
  {#each list as { n, v }, i (n)}{@const k = v * 10}<p>{i}:{n}:{k}</p>{:else}<p>rien</p>{/each}
  {#each { length: 2 } as _, i}<hr data-i={i} />{/each}{#each [] as x}{x}{:else}<p>liste vide</p>{/each}
  {#if open}<p>secret</p>{:else if count > 1}<p>suite</p>{/if}
  <Box title="un" tone="fort" id="b1" class="k">contenu {#snippet row(n, s)}<p>{n}{s}</p>{/snippet}</Box><Box title="deux" onclick={() => open = true} />
  <a href="{base}/" onclick={() => count++}>A</a><a href={resolve("/")}>B</a>{@html "<i>brut</i>"}<!-- commentaire -->
  <input bind:value={count} disabled={false} aria-hidden={false} />
</main>`,
  });
  assert.deepEqual(errors(r), []);
  const h = page(r);
  for (const x of ["4 12 salut toi", '<b class="big">neuf</b>', "0:a:10", "1:b:20", "liste vide", "suite", ">UN</h3>", "3x", "contenu", ">deux</h3>", "vide", 'id="b1"', "box k fort", "<i>brut</i>", 'aria-hidden="false"']) assert.ok(h.includes(x), x + "\n" + h);
  assert.doesNotMatch(h, /secret|commentaire|disabled|rien/);
  assert.equal(r.blocks.separator, 2);
  assert.match(css(r), /margin: 0;color:red;--gap:2/);
  assert.ok(has(r, "INTERACTION") && has(r, "HIDDEN_CONTENT"));
});

test("Svelte 4 : export let, slots, $:, stores et contexte", async () => {
  const r = await kit({
    "src/lib/stores.js": 'import { writable, derived } from "svelte/store"; export const n = writable(4); export const carre = derived(n, $n => $n * $n);',
    "src/lib/Carte.svelte": `<script>import { getContext } from "svelte"; export let titre = "sans titre"; let c = ""; export { c as class }; const t = getContext("theme"); $: long = titre.length; $: if (long > 100) titre = "trop long";</script>
<div class="carte {c}" {...$$restProps}><h2>{titre} {long} {t}</h2><slot name="haut" num={7}>défaut</slot><slot /></div>{#if $$slots.bas}<slot name="bas" />{/if}`,
    "src/routes/+page.svelte": `<script>import Carte from "$lib/Carte.svelte"; import { n, carre } from "$lib/stores"; import { setContext } from "svelte"; import { fade } from "svelte/transition"; setContext("theme", "nuit"); let actif = true;</script>
<main><Carte titre="Lin" class="z" data-x="1"><p slot="haut" let:num>num {num}</p><p class:actif transition:fade on:click={() => 0}>{$n} {$carre}</p><svelte:fragment slot="bas"><p>bas</p></svelte:fragment></Carte><Carte /></main>`,
  });
  assert.deepEqual(errors(r), []);
  const h = page(r);
  for (const x of ["Lin 3 nuit", "num 7", "4 16", "carte z", "actif", "<p>bas</p>", "sans titre 10 nuit", "défaut"]) assert.ok(h.includes(x), x + "\n" + h);
});

test("SvelteKit : groupes, mises en page imbriquées, lien actif, données et alias", async () => {
  const layout = `<script>import { page } from "$app/state"; let { children } = $props();</script><header><nav><a href="/" class:on={page.url.pathname === "/"}>A</a><a href="/blog" class={page.url.pathname === "/blog" ? "on" : "off"}>B</a></nav></header>{@render children()}<style>.on{color:red}</style>`;
  const r = await kit({
    "package.json": '{"devDependencies":{"svelte":"5","@sveltejs/kit":"3"},"imports":{"#lib/*":"./src/lib/*"}}',
    "src/lib/x.ts": 'export const x = "alias";',
    "src/app.html": '<html lang="en"><head>%sveltekit.head%</head></html>',
    "src/routes/+layout.svelte": layout, "src/routes/+layout.ts": 'export const load = () => ({ site: "commun" });',
    "src/routes/(menu)/+page.svelte": '<script>import { x } from "#lib/x"; let { data } = $props();</script><p>{x} {data.site}</p>',
    "src/routes/blog/+layout.svelte": "<main><h2>Blog</h2><slot /></main>", "src/routes/blog/+page.svelte": "<p>liste</p>",
    "src/routes/blog/un/+page.svelte": '<svelte:head><title>Un</title><meta name="description" content="desc" /></svelte:head><p>article</p>',
  });
  assert.deepEqual(errors(r), []);
  assert.equal(r.site!.lang, "en");
  assert.deepEqual([...r.pages!.keys()].sort(), ["/", "/blog", "/blog/un"]);
  assert.match(page(r), /alias commun/);
  assert.match(page(r, "/blog/un"), /Blog[\s\S]*article/); assert.doesNotMatch(page(r, "/blog/un"), /wp:navigation/);
  assert.equal(r.site!.pages.find(p => p.path === "/blog/un")!.description, "desc");
  assert.match(css(r), /\.nav-active[^{]*\[aria-current=page\]/);
  assert.equal(has(r, "LAYOUT_PATH"), undefined);
});

test("sans SvelteKit : site d'une page monté par src/main", async () => {
  const r = await kit({
    "src/main.ts": 'import { mount } from "svelte"; import "./app.css"; import App from "./App.svelte"; export default mount(App, { target: document.getElementById("app")! });',
    "src/app.css": "h1{color:teal}",
    "src/App.svelte": '<script>import Top from "./Top.svelte"; import logo from "/logo.svg";</script><Top /><main><h1>Bonjour</h1><img src={logo} alt="" /></main><footer><p>Fin</p></footer>',
    "src/Top.svelte": '<header><nav><a href="#a">A</a></nav></header>', "public/logo.svg": '<svg xmlns="http://www.w3.org/2000/svg"/>',
  });
  assert.deepEqual(errors(r), []);
  assert.match(page(r), /Bonjour/); assert.doesNotMatch(page(r), /Fin|navigation/);
  assert.match(part(r, "top"), /wp:navigation/); assert.match(css(r), /teal/);
});

test("ce qui dépend de l'exécution est refusé, avec fichier et ligne", async () => {
  const r = await kit({
    "src/routes/+page.svelte": `<script>
  import Icone from "lucide-svelte"; import { onMount } from "svelte";
  let { data } = $props(); let liste = $state([]);
  onMount(async () => { liste = await fetch("/api").then(r => r.json()); });
</script>
<main><Icone /><p>{window.innerWidth}</p><img src="/absente.png" alt="" />{#await data.p}<p>attente</p>{:then v}{v}{/await}<Inconnu /></main>
<style lang="less">a{}</style>`,
    "src/routes/+page.js": 'export async function load({ fetch }) { return { p: await fetch("/x") }; }',
    "src/routes/produit/[slug]/+page.svelte": "<p>x</p>",
    "src/routes/casse/+page.svelte": "<p>\n{#if x}</p>",
  });
  assert.equal(r.wpress, undefined);
  for (const c of ["NOT_STATIC", "UNKNOWN_COMPONENT", "DYNAMIC_ROUTE", "ASSET_MISSING", "DATA_FETCH", "CSS_PREPROCESSOR", "SVELTE_SYNTAX"]) assert.ok(has(r, c), c);
  assert.ok(r.diagnostics.items.every(d => d.file && d.line), JSON.stringify(r.diagnostics.items));
  assert.deepEqual(r.diagnostics.items.filter(d => d.message.includes("innerWidth")).map(d => d.line), [6]);
});

test("le code du projet n'est jamais exécuté", async () => {
  const marker = path.join(os.tmpdir(), "f2wp-svelte-execute-" + process.pid), evil = `require("fs").writeFileSync(${JSON.stringify(marker)}, "x");`;
  await kit({ "svelte.config.js": evil, "vite.config.js": evil, "src/routes/+page.svelte": `<script>${evil} const p = (() => {}).constructor("return process")();</script><p>{p}</p>`, "src/routes/+page.js": `${evil} export const load = () => { ${evil} return {}; };` });
  assert.ok(!fs.existsSync(marker));
});

test("styles isolés : :global, imbrication, animations, pseudo-éléments", () => {
  const s = (c: string) => scopeCss(c, "s").replace(/\s+/g, " ").trim();
  assert.equal(s(".a .b:hover::before{x:1}"), ".a .b.s:hover::before{x:1}");
  assert.equal(s(".a :global(p.x){x:1}"), ".a.s p.x{x:1}");
  assert.equal(s(":global(body) .a, :root{x:1}"), "body .a.s, :root{x:1}");
  assert.equal(s(":global .x .y{x:1}"), ".x .y{x:1}");
  assert.match(s(".a{&:hover{x:1} h2{y:1}}"), /\.a\.s:hover *\{x:1\} *\.a h2\.s *\{y:1\}/);
  assert.match(s("@keyframes t{to{x:1}} @keyframes -global-u{to{x:1}} .a{animation:t 1s, u 2s}"), /@keyframes s-t.*@keyframes u.*animation:s-t 1s, u 2s/);
});

test("formulaire e-mail : bind: et onsubmit remplacés par le script du thème", async () => {
  const r = await kit({ "src/routes/+page.svelte": `<script>let name = $state("");</script>
<main><form data-f2wp-email="a@b.fr" onsubmit={() => {}}><label>Nom<input bind:value={name} name="name" /></label><button onclick={() => {}} type="button">Copier</button><button>Envoyer</button></form></main>` });
  assert.deepEqual(r.diagnostics.items.map(d => d.code).sort(), ["FORM_SENT", "INTERACTION"]);
  assert.match(page(r), /data-f2wp-email="a@b.fr"/);
  assert.ok(r.theme!.has("assets/js/forms.js"));
});

test("SvelteKit : [slug] rendu pour chaque lien, avec load() et page.params", async () => {
  const r = await kit({
    "src/lib/d.js": 'export const items = [{ slug: "a", title: "Alpha" }, { slug: "b", title: "Bêta" }];',
    "src/routes/+layout.svelte": `<script>let { children } = $props();</script><header><p>Haut</p></header>{@render children()}`,
    "src/routes/+page.svelte": `<script>import { items } from "$lib/d.js";</script><main><h1>Accueil</h1>{#each items as i}<a href="/liste/{i.slug}">{i.title}</a>{/each}</main>`,
    "src/routes/liste/[slug]/+page.js": 'import { items } from "$lib/d.js"; export function load({ params }) { return { item: items.find((i) => i.slug === params.slug) }; }',
    "src/routes/liste/[slug]/+page.svelte": `<script>import { page } from "$app/state"; let { data } = $props();</script><main><h1>{data.item.title}</h1><p>{page.params.slug}</p></main>`,
  });
  assert.deepEqual(errors(r), []);
  assert.deepEqual(r.site!.pages.map(p => [p.path, p.title]), [["/", "Accueil"], ["/liste/a", "Alpha"], ["/liste/b", "Bêta"]]);
  assert.match(page(r, "/liste/b"), />b</);
});

test("action use: d'apparition au défilement", async () => {
  const r = await kit({
    "src/main.ts": 'import { mount } from "svelte"; import App from "./App.svelte"; mount(App, { target: document.body });',
    "src/App.svelte": `<script>import { reveal } from "./reveal.js";</script><main><h1 use:reveal={80}>Bonjour</h1></main>`,
    "src/reveal.js": `export function reveal(node, delay = 0) { node.classList.add("reveal"); node.style.transitionDelay = delay + "ms"; const io = new IntersectionObserver(entries => entries.forEach(e => { if (e.isIntersecting) node.classList.add("vu"); })); io.observe(node); return { destroy() { io.disconnect(); } }; }`,
  });
  assert.equal(r.diagnostics.count("error"), 0);
  assert.match(r.pages!.get("/")!, /<h1[^>]*class="[^"]*\breveal\b[^"]*f2wp-reveal-vu/);
});
