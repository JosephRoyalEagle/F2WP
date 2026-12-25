import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { compile } from "../src/build.ts";
import { jsxText } from "../src/react/jsx.ts";

type Result = Awaited<ReturnType<typeof compile>>;
const errors = (r: Result) => r.diagnostics.items.filter(d => d.severity === "error").map(d => `${d.code} ${d.file}:${d.line} ${d.message}`);
const has = (r: Result, code: string) => r.diagnostics.items.find(d => d.code === code);
const home = (r: Result) => r.pages!.get("/")!;
const css = (r: Result) => String(r.theme!.get("assets/css/site.css"));
const part = (r: Result, name: string) => String(r.theme!.get(`patterns/hidden-${name}.php`) ?? r.theme!.get(`parts/${name}.html`));

/** Projet React minimal : App.tsx est rendu par main.tsx. */
function react(app: string, extra: Record<string, string> = {}): Promise<Result> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "f2wp-react-"));
  const files = {
    "package.json": '{"dependencies":{"react":"^19.0.0"}}', "f2wp.config.json": '{"standard":"1.0","name":"T","slug":"t"}',
    "src/main.tsx": 'import { createRoot } from "react-dom/client";\nimport App from "./App";\nconst root = createRoot(document.getElementById("root")!);\nroot.render(<App />);',
    "src/App.tsx": app, ...extra,
  };
  for (const [f, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), c); }
  return compile(root);
}

for (const [name, paths] of [["react", ["/", "/services", "/contact"]], ["react-tailwind", ["/", "/about"]]] as const)
  test(`l'exemple ${name} compile sans erreur, ni avertissement, ni HTML brut`, async () => {
    const r = await compile(path.join(import.meta.dirname, "../examples", name));
    assert.deepEqual(r.diagnostics.items.filter(d => d.severity !== "info"), []);
    assert.equal(r.blocks.html ?? 0, 0);
    assert.deepEqual(r.site!.pages.map(p => p.path), paths);
    assert.ok(r.wpress);
  });

test("mise en page : en-tête et pied de page partagés, contenu séparé, titres et descriptions", async () => {
  const r = await compile(path.join(import.meta.dirname, "../examples/react"));
  assert.match(part(r, "site-header"), /wp:navigation /);
  assert.doesNotMatch(home(r), /Menu principal|Instagram/);
  assert.deepEqual(r.site!.pages.map(p => p.title), ["Accueil", "Services", "Contact"]);
  assert.equal(r.site!.pages[1]!.description, "Draps, rideaux et nappes sur mesure.");
});

test("lien actif de NavLink : ses classes deviennent [aria-current=page]", async () => {
  const r = await compile(path.join(import.meta.dirname, "../examples/react-tailwind"));
  assert.match(css(r), /\.nav-active[^{]*\[aria-current=page\]\s*\{\s*color: var\(--color-brand\)/);
  assert.match(part(r, "header"), /text-slate-600 nav-active/);
});

test("CSS Modules : classes isolées, :global, composes et animations", async () => {
  const r = await react(`import a from "./A.module.css"; import b from "./b/A.module.scss";
    export default () => <main className={a.box}><p className={a["le-titre"]}>x</p><p className={b.box}>y</p><p className={a.absente}>z</p></main>;`, {
    "src/A.module.css": ".base{margin:0} .box{color:red;animation:tourne 1s} .box :global(.libre) .le-titre{color:blue} .le-titre{composes:base} @keyframes tourne{to{opacity:0}}",
    "src/b/A.module.scss": "$c: green; .box { color: $c; &:hover { color: black; } }",
  });
  assert.deepEqual(errors(r), []);
  assert.match(home(r), /"A_le-titre A_base"/); assert.match(home(r), /"A-2_box"/); assert.doesNotMatch(home(r), /undefined/);
  assert.match(css(r), /\.A_box \.libre \.A_le-titre/); assert.match(css(r), /animation:\s*A_tourne 1s/); assert.match(css(r), /@keyframes A_tourne/);
  assert.match(css(r), /\.A-2_box:hover/);
});

test("composants : hooks, contexte, conditions, boucles, slots et propriétés transmises", async () => {
  const r = await react(`import React, { createContext, forwardRef, memo, useContext, useEffect, useMemo, useReducer, useState } from "react";
    import { prix, type Ligne } from "./data"; import * as data from "./data"; import * as Icons from "./icons";
    const Ctx = createContext({ nom: "défaut" });
    function useNom() { const { nom } = useContext(Ctx); return nom.toUpperCase(); }
    const Button = forwardRef<HTMLAnchorElement, any>(({ className = "btn", ...rest }, ref) => <a ref={ref} className={className} {...rest} />);
    const Card = memo(function Card({ children, titre: Titre = "h3" }: any) { return <article><Titre>{React.Children.count(children)}</Titre>{children}</article>; });
    Card.Pied = ({ children }: any) => <small>{children}</small>;
    const Etat = ({ v }: { v: string }) => { switch (v) { case "a": case "b": return <i>ab</i>; default: return <i>autre</i>; } };
    const Fn = ({ children }: any) => typeof children === "function" ? children(7) : null;
    export default function App() {
      const [ouvert, setOuvert] = useState(false);
      const [n] = useReducer((s: number) => s + 1, 4);
      const lignes: Ligne[] = useMemo(() => data.lignes.filter(Boolean).sort((a, b) => a.p - b.p), []);
      const total = lignes.reduce((s, l) => s + l.p, 0);
      useEffect(() => { document.title = "x"; }, []);
      if (n > 10) return null;
      return <Ctx.Provider value={{ nom: "lin" }}><main style={{ padding: 8, lineHeight: 1.5, "--x": 2, WebkitLineClamp: 2 } as any}>
        <Nom /> {/* commentaire */}
        {ouvert && <p>secret</p>}
        {lignes.map(({ t, p }) => <React.Fragment key={t}><p>{t} : {prix(p)}</p></React.Fragment>)}
        <Card titre="h2"><p>a</p><p>b</p></Card><Card.Pied>pied</Card.Pied>
        <p><Etat v="b" /><Etat v="z" /></p><Fn>{(x: number) => <p>fonction {x}</p>}</Fn>
        <Button href="#top" onClick={() => setOuvert(true)}>Total {total}</Button>
        {[...Array(2)].map((_, i) => <hr key={i} />)}<Icons.Rond />
        <label htmlFor="c" tabIndex={0}>L</label>
      </main></Ctx.Provider>;
    }
    function Nom() { return <h1>{useNom()}</h1>; }`, {
    "src/data.ts": 'export interface Ligne { t: string; p: number }\nexport const lignes = [{ t: "B", p: 20 }, null, { t: "A", p: 5 }];\nexport function prix(p: number) { if (p > 10) { return `${p.toFixed(1)} €`; } return "petit"; }',
    "src/icons.jsx": 'export function Rond() { return <svg viewBox="0 0 4 4" strokeWidth={2}><circle r="2" /></svg>; }',
  });
  assert.deepEqual(errors(r), []);
  const h = home(r);
  for (const x of ["<h1 class=\"wp-block-heading\">LIN</h1>", "A : petit", "B : 20.0 €", ">2</h2>", "pied", "<i>ab</i><i>autre</i>", "fonction 7", "Total 25", 'stroke-width="2"', 'viewBox="0 0 4 4"', 'for="c"', 'tabindex="0"']) assert.ok(h.includes(x), x + "\n" + h);
  assert.ok(h.indexOf("A : petit") < h.indexOf("B : 20.0"));
  assert.doesNotMatch(h, /secret|commentaire/);
  assert.equal(r.blocks.separator, 2);
  assert.match(css(r), /padding:8px;line-height:1\.5;--x:2;-webkit-line-clamp:2/);
  assert.ok(has(r, "INTERACTION"));
});

test("site d'une page sans routeur : en-tête et pied de page séparés", async () => {
  const r = await react(`const Top = () => <header><nav><a href="#a">A</a><a href="#b">B</a></nav></header>;
    const Hero = () => <section id="a"><h1>Bonjour</h1></section>;
    const Bas = () => <footer><p>Fin</p></footer>;
    export default function App() { return <div className="app"><Top /><Hero /><section id="b"><p>Suite</p></section><Bas /></div>; }`);
  assert.deepEqual(errors(r), []);
  assert.match(home(r), /Bonjour[\s\S]*Suite/); assert.doesNotMatch(home(r), /Fin|wp:navigation/);
  assert.match(part(r, "top"), /wp:navigation/); assert.match(part(r, "bas"), /Fin/);
});

test("routes : useRoutes, imbrication, liens relatifs, redirection, doublon de mise en page", async () => {
  const router = 'import { BrowserRouter, Link, Navigate, Outlet, useLocation, useRoutes } from "react-router-dom";';
  const r = await react(`${router}
    const Racine = () => <><header><Link to="/">Logo</Link></header><Outlet /></>;
    const Sous = () => { const { pathname } = useLocation(); return <main><p>ici {pathname}</p><Outlet context={3} /></main>; };
    const Routes = () => useRoutes([{ element: <Racine />, children: [{ index: true, element: <main><Link to="offre/pro">Pro</Link></main> }, { path: "offre", element: <Sous />, children: [{ index: true, element: <p>liste</p> }, { path: "pro", element: <p>détail</p> }] }, { path: "vieux", element: <Navigate to="/" /> }] }]);
    export default () => <BrowserRouter><Routes /></BrowserRouter>;`);
  assert.deepEqual(errors(r), []);
  assert.deepEqual([...r.pages!.keys()], ["/", "/offre", "/offre/pro"]);
  assert.match(r.pages!.get("/offre/pro")!, /ici \/offre\/pro[\s\S]*détail/);
  assert.doesNotMatch(r.pages!.get("/offre/pro")!, /Logo/);
  assert.equal(has(r, "BROKEN_LINK"), undefined); assert.ok(has(r, "REDIRECT"));
  const two = await react(`${router} import { Routes, Route } from "react-router-dom"; const L = () => <><header>x</header><Outlet /></>;
    export default () => <BrowserRouter><Routes><Route element={<L />}><Route index element={<p>a</p>} /></Route><Route path="nu" element={<p>b</p>} /></Routes></BrowserRouter>;`);
  assert.ok(has(two, "LAYOUT"));
});

test("ce qui dépend de l'exécution est refusé, avec fichier et ligne", async () => {
  const r = await react(`import { useEffect, useState } from "react"; import { useParams, Route, Routes, BrowserRouter } from "react-router-dom";
    import { Swiper } from "swiper/react"; import styled from "styled-components";
    const Titre = styled.h1\`color:red\`;
    class Vieux extends Component { render() { return <p>x</p>; } }
    function Page() { const { id } = useParams(); const [d, setD] = useState([]); useEffect(() => { fetch("/api").then(setD); }, []);
      return <main><p>{id}</p><p>{window.innerWidth}</p><Swiper /><Titre>t</Titre><Vieux /><img src="/absente.png" alt="" /></main>; }
    export default () => <BrowserRouter><Routes><Route path="/" element={<Page />} /><Route path="/p/:id" element={<Page />} /></Routes></BrowserRouter>;`);
  assert.equal(r.wpress, undefined);
  for (const c of ["NOT_STATIC", "UNKNOWN_COMPONENT", "DYNAMIC_ROUTE", "ASSET_MISSING", "DATA_FETCH"]) assert.ok(has(r, c), c);
  assert.equal(r.diagnostics.items.filter(d => d.code === "UNKNOWN_COMPONENT").length, 3);
  assert.ok(r.diagnostics.items.every(d => d.file && d.line), JSON.stringify(r.diagnostics.items));
});

test("le code du projet n'est jamais exécuté", async () => {
  const marker = path.join(os.tmpdir(), "f2wp-react-execute-" + process.pid);
  const r = await react(`import fs from "node:fs"; fs.writeFileSync(${JSON.stringify(marker)}, "x");
    export default function App() { const p = (() => {}).constructor("return process")(); return <main><p>{p}</p><p>{[].constructor.name}</p></main>; }`);
  assert.ok(!fs.existsSync(marker)); assert.ok(errors(r).length); assert.equal(r.wpress, undefined);
});

test("récursion et boucles infinies sont arrêtées", async () => {
  const r = await react(`const A = () => <div><A /></div>; const f = (n: number): number => f(n + 1); export default () => <main><A /><p>{f(0)}</p></main>;`);
  assert.ok(has(r, "RECURSION")); assert.ok(has(r, "NOT_STATIC"));
});

test("configuration : framework détecté, méta-frameworks et champs Vue refusés", async () => {
  const app = "export default () => <main><h1>x</h1></main>;";
  assert.equal((await react(app)).config!.framework, "react");
  assert.match(has(await react(app, { "package.json": '{"dependencies":{"react":"1","next":"15"}}' }), "CONFIG_INVALID")!.message, /next/);
  assert.match(has(await react(app, { "f2wp.config.json": '{"standard":"1.0","name":"T","slug":"t","router":"src/r.ts"}' }), "CONFIG_INVALID")!.message, /router/);
});

test("espaces du JSX, comme React", () => {
  assert.equal(jsxText("\n   Bonjour\n   le monde \n "), "Bonjour le monde");
  assert.equal(jsxText(" à "), " à ");
  assert.equal(jsxText("\n  "), "");
});

test("carte cliquable : la règle « a » du site ne recolore pas son titre", async () => {
  const r = await compile(path.join(import.meta.dirname, "../examples/react"));
  assert.match(String(r.theme!.get("assets/css/base.css")), /\.f2wp-cover\{[^}]*color:inherit!important/);
});

test("menu mobile ouvert : fond et texte de la page", async () => {
  const r = await compile(path.join(import.meta.dirname, "../examples/react"));
  assert.match(String(r.theme!.get("assets/css/front.css")), /^body\{--f2wp-menu-bg:var\(--color-paper\);--f2wp-menu-text:var\(--color-ink\)\}/);
});

test("aperçu du thème : capture du projet, sinon première grande photo", async () => {
  const image = (w: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="9"/>`;
  const app = 'import a from "./a.svg"; export default () => <main><img src={a} alt="" /></main>;';
  const shot = (r: Result) => [...r.theme!.keys()].filter(f => f.startsWith("screenshot"));
  assert.deepEqual(shot(await react(app, { "src/a.svg": image(900) })), []);
  const own = await react(app, { "src/a.svg": image(900), "screenshot.png": "capture" });
  assert.deepEqual(shot(own), ["screenshot.png"]);
  assert.equal(String(own.theme!.get("screenshot.png")), "capture");

  const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"), size = Buffer.alloc(8);
  size.writeUInt32BE(1200, 0); size.writeUInt32BE(900, 4);
  const root = own.diagnostics.root;
  fs.rmSync(path.join(root, "screenshot.png"));
  fs.writeFileSync(path.join(root, "src/a.png"), Buffer.concat([png, size, Buffer.alloc(16)]));
  fs.writeFileSync(path.join(root, "src/App.tsx"), app.replace("a.svg", "a.png"));
  assert.deepEqual(shot(await compile(root)), ["screenshot.png"]);
});

test("formulaires WhatsApp et e-mail : destinataires, script d'envoi et avertissements", async () => {
  const app = (form: string) => `import { useId, useState } from "react";
    const company = { whatsapp: "+225 07 00 00 00 00", email: "contact@exemple.com" };
    function Field({ label, ...rest }) { const id = useId(); return <div><label htmlFor={id}>{label}</label><input id={id} {...rest} /></div>; }
    export default function App() { const [v, setV] = useState({ name: "" }); return <main>${form}</main>; }`;
  const ok = await react(app(`<form className="f" noValidate data-f2wp-whatsapp={company.whatsapp} onSubmit={e => e.preventDefault()}>
    <Field label="Nom" name="name" required value={v.name} onChange={e => setV({ name: e.target.value })} />
    <button type="submit">WhatsApp</button><button type="button" data-f2wp-email={company.email} onClick={() => {}}>E-mail</button></form>`));
  assert.deepEqual(ok.diagnostics.items.map(d => [d.severity, d.code]), [["info", "FORM_SENT"]]);
  assert.match(home(ok), /<form class="f" novalidate="" data-f2wp-whatsapp="2250700000000">/);
  assert.match(home(ok), /<button type="button" data-f2wp-email="contact@exemple.com">/);
  assert.match(String(ok.theme!.get("assets/js/forms.js")), /wa\.me/);
  assert.match(String(ok.theme!.get("functions.php")), /array\( 'forms' \)/);

  const plain = await react(app(`<form onSubmit={() => {}}><input name="a" /></form>`));
  assert.ok(has(plain, "INTERACTION")); assert.ok(has(plain, "RAW_HTML"));
  assert.equal(plain.theme!.has("assets/js/forms.js"), false);
  assert.doesNotMatch(String(plain.theme!.get("functions.php")), /wp_enqueue_script\(/);

  const lost = await react(app(`<form data-f2wp-email="a@b.fr"><input /><input type="file" name="cv" /><button type="button" onClick={() => {}}>Copier</button><button disabled>Envoyer</button></form>`));
  assert.equal(lost.diagnostics.items.filter(d => d.code === "FORM_FIELD").length, 3);
  assert.equal(lost.diagnostics.items.filter(d => d.code === "INTERACTION").length, 1);

  for (const bad of ['<form data-f2wp-whatsapp="07 00"></form>', '<form data-f2wp-email="a@b.fr?bcc=x@y.fr"></form>', '<form data-f2wp-email="a@b.fr" data-f2wp-whatsapp="2250700000000"></form>', '<div data-f2wp-email="a@b.fr">x</div>', '<form><button data-f2wp-email="a@b.fr">x</button></form>'])
    assert.equal(has(await react(app(bad)), "FORM_RECIPIENT")?.severity, "error", bad);
});

test("route à paramètre : une page par lien, y compris depuis une page trouvée", async () => {
  const app = (extra = "") => `import { BrowserRouter, Link, Route, Routes, useParams } from "react-router";
    const all = [{ slug: "un", title: "Premier", next: "deux" }, { slug: "deux", title: "Second", next: "un" }];
    function Item() { const { slug } = useParams(); const x = all.find(i => i.slug === slug); return <main id="haut"><h1>{x.title}</h1><Link to={"/liste/" + x.next}>Suite</Link></main>; }
    export default () => <BrowserRouter><Routes><Route path="/" element={<main><h1>Accueil</h1><Link to="/liste/un#haut">Un</Link></main>} /><Route path="/liste/:slug" element={<Item />} />${extra}</Routes></BrowserRouter>;`;
  const r = await react(app());
  assert.deepEqual(r.diagnostics.items, []);
  assert.deepEqual(r.site!.pages.map(p => [p.path, p.title]), [["/", "Accueil"], ["/liste/un", "Premier"], ["/liste/deux", "Second"]]);
  assert.match(has(await react(app('<Route path="/seul/:id" element={<Item />} />')), "DYNAMIC_ROUTE")!.message, /Aucun lien/);
  assert.match(has(await react(app('<Route path="/x/:id?" element={<Item />} />')), "DYNAMIC_ROUTE")!.message, /non prise en charge/);
  assert.ok(has(await react(app().replaceAll('"un"', '"1"').replace("/liste/un#", "/liste/1#")), "PAGE_NUMBER"));
});

test("apparition au défilement : signalée, puis assurée par le thème", async () => {
  const app = (attr: string) => `import "./a.css"; export default () => <main><section id="a" className="reveal" ${attr}><h1>x</h1></section><a className="reveal" href="/#a" ${attr}>Lien</a></main>;`;
  const css = { "src/a.css": ".reveal { opacity: 0; } .reveal.vu { opacity: 1; } .menu { opacity: 0; } .menu:hover { opacity: 1; } .menu.open { opacity: 1; }" };
  assert.match(has(await react(app(""), css), "HIDDEN_BY_CSS")!.hint!, /data-f2wp-reveal="vu"/);
  assert.equal(has(await react(app("").replaceAll("reveal", "menu"), css), "HIDDEN_BY_CSS"), undefined);
  const r = await react(app('data-f2wp-reveal="vu"'), css);
  assert.deepEqual(r.diagnostics.items, []);
  assert.match(home(r), /class="wp-block-group reveal f2wp-reveal-vu"/);
  assert.ok(r.theme!.has("assets/js/reveal.js"));
  assert.match(String(r.theme!.get("assets/css/base.css")), /f2wp-reveal-/);
  assert.doesNotMatch(String(r.theme!.get("assets/css/base-front.css")), /f2wp-reveal-/);
  assert.match(String(r.theme!.get("assets/css/site.css")), /\.reveal\.vu:where\(\.f2wp-w,\.f2wp-i\)/); // conteneur du bouton
  assert.equal(has(await react(app('data-f2wp-reveal=".vu"'), css), "REVEAL")?.severity, "error");
});

test("images : médiathèque, style en ligne et logo cliquable", async () => {
  const r = await react(`import "./a.css"; export default () => <main><h1>x</h1>
    <a href="/" className="tile"><span><img src="/un.svg" alt="" /></span><svg /></a>
    <img src="/deux.svg" alt="" style={{ width: 80 }} /><a href="/" className="logo"><img className="s" src="/deux.svg" alt="" /></a></main>;`,
    { "src/a.css": ".logo img.s { height: 52px; }", "public/un.svg": "<svg/>", "public/deux.svg": "<svg/>" });
  assert.deepEqual(errors(r), []);
  assert.ok(r.wpress!.includes("uploads/t") && r.database!.includes("t/un.svg'")); // image d'un bloc HTML
  assert.match(css(r), /\.i-\w+\.i-\w+\.i-\w+:where\(\.f2wp-w,\.f2wp-i\) img ?\{ ?width:80px/);
  assert.match(css(r), /\.a-logo\.s:where\(\.f2wp-w,\.f2wp-i\) img/);
});

test("menu du pied de page : toujours visible, sans bouton", async () => {
  const nav = '<nav><a href="/#a">A</a><a href="/#b">B</a></nav>';
  const r = await react(`export default () => <><header>${nav}</header><main><h1>x</h1></main><footer>${nav}</footer></>;`);
  const all = [...r.theme!].filter(([f]) => /^(parts|patterns|templates)/.test(f)).map(([, d]) => String(d)).join("\n");
  assert.deepEqual([...new Set(all.match(/"overlayMenu":"\w+"/g))].sort(), ['"overlayMenu":"mobile"', '"overlayMenu":"never"']);
});
