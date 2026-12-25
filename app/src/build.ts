import fs from "node:fs";
import path from "node:path";
import { zipSync, strToU8 } from "fflate";
import { loadConfig, type Config } from "./config.ts";
import { Diagnostics } from "./diagnostics.ts";
import type { IRSite } from "./ir.ts";
import { adaptBootstrap } from "./bootstrap.ts";
import { prepareForms } from "./forms.ts";
import { prepareBurgers, reportBurgers } from "./burger.ts";
import { removeDialogs } from "./dialogs.ts";
import { prepareReveal } from "./reveal.ts";
import { analyzeReact } from "./react/adapter.ts";
import { analyzeSvelte } from "./svelte/adapter.ts";
import { analyzeVue } from "./vue/adapter.ts";
import { BlockMapper } from "./wordpress/blocks.ts";
import { ClassMap } from "./wordpress/class-map.ts";
import { buildDatabase, SITE_URL } from "./wordpress/database.ts";
import { MediaRegistry } from "./wordpress/media.ts";
import { buildTheme, type Files } from "./wordpress/theme.ts";
import { writeWpress } from "./wordpress/wpress.ts";

export interface Result { config?: Config; site?: IRSite; diagnostics: Diagnostics; theme?: Files; database?: string; pages?: Map<string, string>; wpress?: Buffer; zip?: Uint8Array; blocks: Record<string, number> }

/** Point d'entrée unique du moteur : ni affichage, ni écriture. La ligne de commande et l'extension VS Code l'appellent telle quelle. */
export async function compile(root: string, opts: { force?: boolean; checkOnly?: boolean } = {}): Promise<Result> {
  const diagnostics = new Diagnostics(fs.existsSync(root) ? fs.realpathSync(root) : root);
  const res: Result = { diagnostics, blocks: {} };
  const config = res.config = loadConfig(root, diagnostics);
  if (!config) return res;
  const site = res.site = await { vue: analyzeVue, react: analyzeReact, svelte: analyzeSvelte }[config.framework](root, config, diagnostics);
  site.shell = removeDialogs(adaptBootstrap(site.shell, diagnostics, config.mobileMenu), diagnostics);
  for (const p of site.pages) p.nodes = removeDialogs(adaptBootstrap(p.nodes, diagnostics, config.mobileMenu), diagnostics);

  const forms = [site.shell, ...site.pages.map(p => p.nodes)].map(n => prepareForms(n, diagnostics)).some(Boolean);
  const reveal = prepareReveal(site, diagnostics);
  const burgers = [site.shell, ...site.pages.map(p => p.nodes)].flatMap(prepareBurgers);

  const media = new MediaRegistry(), classes = new ClassMap();
  site.scopeClasses.forEach(c => classes.scopes.add(c));
  const mapper = new BlockMapper(config, diagnostics, media, classes);
  const map = (library: boolean) => { mapper.library = library; return new Map(site.pages.map(p => [p.path, mapper.map(p.nodes)])); };
  const pages = res.pages = map(true), patterns = map(false);
  const theme = buildTheme(config, site, mapper, media, patterns, { forms, reveal });
  reportBurgers(burgers, mapper.burger, config.mobileMenu === "never", diagnostics);
  addScreenshot(theme, root, media);
  for (const m of [...pages.values()].join("\n").matchAll(/<!-- wp:([\w-]+)/g)) res.blocks[m[1]!] = (res.blocks[m[1]!] ?? 0) + 1;
  for (const f of media.files) if (f.mime === "image/svg+xml" && /<script|\son\w+=/i.test(fs.readFileSync(f.source, "utf8"))) diagnostics.add("error", "UNSAFE_SVG", "SVG contenant du script.", { file: f.source });
  if (opts.checkOnly || (diagnostics.count("error") && !opts.force)) return res;

  res.theme = theme;
  res.database = buildDatabase(config, site, media, pages);
  const archive: Files = new Map<string, Buffer | string>([["package.json", JSON.stringify({
    SiteURL: SITE_URL, HomeURL: SITE_URL, InternalSiteURL: SITE_URL, InternalHomeURL: SITE_URL,
    Plugin: { Version: "7.115" }, WordPress: { Version: "7.2", UploadsURL: `${SITE_URL}/wp-content/uploads` },
    Database: { Prefix: "wp_" }, Plugins: [], Template: config.slug, Stylesheet: config.slug,
  })]]);
  for (const [f, d] of theme) archive.set(`themes/${config.slug}/${f}`, d);
  for (const f of media.files) if (f.inLibrary) archive.set(`uploads/${config.slug}/${f.name}`, fs.readFileSync(f.source));
  archive.set("database.sql", res.database);
  res.wpress = writeWpress(archive);
  res.zip = zipSync(Object.fromEntries([...theme].map(([f, d]) => [`${config.slug}/${f}`, typeof d === "string" ? strToU8(d) : new Uint8Array(d)])));
  return res;
}

/** Aperçu affiché dans Apparence > Thèmes : capture fournie à la racine du projet, sinon première grande photo du site. */
function addScreenshot(theme: Files, root: string, media: MediaRegistry) {
  const own = ["png", "jpg", "jpeg", "webp"].map(e => path.join(root, `screenshot.${e}`)).find(f => fs.lstatSync(f, { throwIfNoEntry: false })?.isFile());
  const source = own ?? media.files.find(f => /^image\/(png|jpeg|webp)$/.test(f.mime) && (f.width ?? 0) >= 600)?.source;
  if (source) theme.set(`screenshot${path.extname(source).toLowerCase()}`, fs.readFileSync(source));
}

export function writeResult(r: Result, out: string): string[] {
  fs.mkdirSync(out, { recursive: true });
  const slug = r.config!.slug, written: string[] = [];
  const save = (name: string, d: string | Uint8Array) => { fs.writeFileSync(path.join(out, name), d); written.push(path.join(out, name)); };
  if (r.wpress) save(`${slug}.wpress`, r.wpress);
  if (r.zip) save(`${slug}-theme.zip`, r.zip);
  save("f2wp-report.json", JSON.stringify({ f2wp: "0.3.1", standard: "1.0", site: r.config!.name, pages: r.site?.pages.map(p => ({ path: p.path, title: p.title })), blocks: r.blocks, diagnostics: r.diagnostics.items }, null, 2));
  return written;
}
