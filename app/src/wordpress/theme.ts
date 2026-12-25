import fs from "node:fs";
import postcss from "postcss";
import type { Config } from "../config.ts";
import { ASSET, type IRSite } from "../ir.ts";
import { block, type BlockMapper } from "./blocks.ts";
import { FORM_SCRIPT } from "./form-script.ts";
import { BURGER_SCRIPT } from "./burger-script.ts";
import { REVEAL_SCRIPT } from "./reveal-script.ts";
import type { MediaRegistry } from "./media.ts";

export type Files = Map<string, Buffer | string>;
const php = (s: string) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
const comment = (s: string) => s.replace(/\*\/|\?>|[\r\n]+/g, " ");

/** Résout les jetons en PHP : le thème fonctionne quelle que soit l'adresse du site. */
function toPhp(markup: string, media: MediaRegistry): string {
  return markup.replace(/<\?/g, "<?php echo '<?'; ?>")
    .replace(/"%F2WP_PAGE_ID:([^%]*)%"/g, (_, p: string) => `<?php echo (int) f2wp_page_id( ${php(p)} ); ?>`)
    .replace(/%F2WP_URL:([^%]*)%/g, (_, p: string) => `<?php echo esc_url( home_url( ${php(p)} ) ); ?>`)
    .replace(/%F2WP_FILE:(\d+)%/g, (_, i: string) => `<?php echo esc_url( get_theme_file_uri( ${php("assets/media/" + media.files[+i]!.name)} ) ); ?>`);
}

const wpSlug = (s: string) => s.replace(/^-+/, "").replace(/([a-z])(\d)/gi, "$1-$2").replace(/(\d)([a-z])/gi, "$1-$2").replace(/([a-z])([A-Z])/g, "$1-$2").replace(/[^a-z0-9]+/gi, "-").toLowerCase();

/** Les variables CSS de :root deviennent la palette et les polices de l'éditeur de site. */
function extractTokens(root: postcss.Root) {
  const palette: object[] = [], fontFamilies: object[] = [], used = new Set<string>();
  for (const r of root.nodes) if (r.type === "rule" && r.selectors.includes(":root")) r.each(d => {
    if (d.type !== "decl" || !d.prop.startsWith("--")) return;
    if (d.prop.startsWith("--bs-") && !/^--bs-(primary|secondary|success|info|warning|danger|light|dark|font-sans-serif|font-monospace)$/.test(d.prop)) return;
    const slug = wpSlug(d.prop.replace(/^--bs-/, "--").replace(/^--(color|clr|c|font|ff)-/, "--")), name = slug.replace(/-/g, " ").replace(/^./, c => c.toUpperCase());
    if (!slug || used.has(d.prop)) return;
    if (/^(#[0-9a-f]{3,8}|(rgb|hsl|oklch)a?\([^()]*\))$/i.test(d.value)) { palette.push({ slug, name, color: d.value }); d.value = `var(--wp--preset--color--${slug})`; used.add(d.prop); }
    else if (/font|^--ff/i.test(d.prop) && d.value.includes(",") && !d.value.includes("var(")) { fontFamilies.push({ slug, name, fontFamily: d.value }); d.value = `var(--wp--preset--font-family--${slug})`; used.add(d.prop); }
  });
  return { palette, fontFamilies };
}

const base = (reset: { padding: boolean; border: boolean }) => `/* Neutralise les styles par défaut des blocs, avant la feuille du site. */
:where(.f2wp-t){margin:0}
:where(p.t-span){display:inline}
:where(.f2wp-w.wp-block-button) .wp-block-button__link{display:inline;width:auto;height:auto;text-align:inherit;word-break:normal}
:where(.f2wp-w,.f2wp-fig).wp-block-image img{width:var(--f2wp-w,auto);height:var(--f2wp-h,auto);vertical-align:baseline}
:where(.f2wp-w).wp-block-image>a{display:inline}
:where(.f2wp-nav).wp-block-navigation{display:block;gap:0}
:where(.f2wp-nav) .wp-block-navigation__container{display:block;gap:0;align-items:normal}
:where(.f2wp-nav) .wp-block-navigation-item{background-color:transparent}
.f2wp-nav .wp-block-navigation__container{flex-grow:0}
:where(.f2wp-nav) .wp-block-navigation-item:not(.has-child){display:list-item;list-style:none}
:where(.f2wp-nav) .wp-block-navigation-item__content{display:inline}
.wp-block-quote cite{display:inline}
:where(.f2wp-w).wp-block-table :is(td,th){border:0;padding:${reset.padding ? 0 : "1px"}}
:where(.f2wp-fig)>figcaption{margin:0}
.wp-block-separator{border:${reset.border ? "0 solid" : "1px inset"}}
:where(.f2wp-w).wp-block-table :is(thead,tfoot){border:0}
:where(.wp-block-group,.wp-block-buttons,a.wp-block-button__link,.wp-block-quote,.wp-block-code,.wp-block-details,.wp-block-image img,ol,ul){box-sizing:content-box}
:where(.f2wp-nav .wp-block-navigation-item__content[href]){color:LinkText;text-decoration:underline}
.f2wp-card{position:relative}
/* Ce lien n'existe pas dans le projet : les règles du site pour « a » visent la carte, pas lui. */
.f2wp-card .f2wp-cover{display:inline!important;margin:0!important;padding:0!important;border:0!important;background:none!important;color:inherit!important;font:inherit!important;letter-spacing:inherit!important;text-decoration:none!important}
.f2wp-card .f2wp-cover::after{content:"";position:absolute;inset:0}
`;
/** L'éditeur n'exécute pas le script d'apparition : tout y est affiché. */
const EDITOR_REVEAL = `[class*="f2wp-reveal-"],.wp-block-button[class*="f2wp-reveal-"]>a,.wp-block-image[class*="f2wp-reveal-"] img{opacity:1!important;visibility:visible!important;transform:none!important}
`;
/** Aspect par défaut du navigateur, retiré aux boutons par theme.json : le site d'origine partait de là. */
const NATIVE_LINKS = `:where(.f2wp-w)>.wp-block-button__link:where(a[href]){color:LinkText;text-decoration:underline}
:where(.f2wp-w)>.wp-block-button__link:where(button){color:ButtonText;background:ButtonFace;border:2px outset ButtonBorder;padding:1px 6px;font:400 13.3333px Arial;text-align:center}
`;
/** Le bouton de menu du site remplace celui de WordPress : c'est le CSS du site qui décide quand cacher le menu. */
const BURGER_CSS = `.f2wp-burger-nav .wp-block-navigation__responsive-container-open{display:none!important}
.f2wp-burger-nav.f2wp-c,.f2wp-burger-nav .wp-block-navigation__responsive-container:not(.is-menu-open),.f2wp-burger-nav .wp-block-navigation__responsive-container:not(.is-menu-open) :is(.wp-block-navigation__responsive-close,.wp-block-navigation__responsive-dialog,.wp-block-navigation__responsive-container-content),.f2wp-burger-nav.f2wp-flat .wp-block-navigation__responsive-container:not(.is-menu-open) :is(.wp-block-navigation__container,.wp-block-navigation-item){display:contents}
.f2wp-burger-nav .wp-block-navigation__responsive-container:not(.is-menu-open) .wp-block-navigation__responsive-container-close{display:none}
:is(.f2wp-burger-nav,.f2wp-burger-wrap):has(.is-menu-open){display:contents!important;visibility:visible!important}
`;
const FRONT = `/* Site public : les conteneurs ajoutés par Gutenberg disparaissent de la mise en page. */
.f2wp-c:not(.wp-block-navigation),.f2wp-w:not(.wp-block-table){display:contents}
/* Menu toujours visible : ses conteneurs s'effacent à toutes les largeurs. */
.f2wp-nav.f2wp-c:has(>.wp-block-navigation__container),.f2wp-flat>.wp-block-navigation__container,.f2wp-flat>.wp-block-navigation__container>.wp-block-navigation-item{display:contents}
.f2wp-w.wp-block-table{margin:0;overflow:visible}
@media (min-width:600px){
.f2wp-nav.f2wp-c,.f2wp-nav .wp-block-navigation__responsive-container:not(.is-menu-open),.f2wp-nav .wp-block-navigation__responsive-container:not(.is-menu-open) :is(.wp-block-navigation__responsive-close,.wp-block-navigation__responsive-dialog,.wp-block-navigation__responsive-container-content),.f2wp-flat .wp-block-navigation__responsive-container:not(.is-menu-open) .wp-block-navigation__container,.f2wp-flat>.wp-block-navigation__container,.f2wp-flat .wp-block-navigation__responsive-container:not(.is-menu-open) .wp-block-navigation-item,.f2wp-flat>.wp-block-navigation__container>.wp-block-navigation-item{display:contents}
}
/* Un effet sur un parent (flou d'en-tête, translation) limiterait le menu ouvert à la taille de ce parent. */
:has(.f2wp-nav .is-menu-open){backdrop-filter:none!important;-webkit-backdrop-filter:none!important;filter:none!important;transform:none!important;will-change:auto!important}
.f2wp-nav .wp-block-navigation__responsive-container.is-menu-open{background:var(--f2wp-menu-bg,Canvas);color:var(--f2wp-menu-text,CanvasText);padding:1.5rem}
.f2wp-nav .is-menu-open .wp-block-navigation__responsive-container-content{align-items:center;padding-top:4rem}
.f2wp-nav .is-menu-open ul{display:flex;flex-direction:column;align-items:center;gap:1.25rem;width:100%;height:auto;margin:0!important;padding:0!important;list-style:none}
.f2wp-nav .is-menu-open .has-child{flex-direction:column;align-items:center!important;gap:1rem}
.f2wp-nav .wp-block-navigation__submenu-icon{display:flex;align-items:center}
.f2wp-nav .wp-block-navigation__submenu-icon svg{margin:0}
.f2wp-nav .is-menu-open .wp-block-navigation__submenu-icon{display:none}
.f2wp-nav .is-menu-open li>a{margin:0!important}
.f2wp-nav .is-menu-open li:not([class*=bg-],[class*=btn],[class*=button],[class*=cta])>a{color:inherit!important}
@media (min-width:600px){
.f2wp-nav .has-child{position:relative}
.f2wp-nav .wp-block-navigation__responsive-container:not(.is-menu-open) .has-child>ul,.f2wp-nav>ul>.has-child>ul{position:absolute;top:100%;left:0;margin:0;padding:.25rem 0;list-style:none;min-width:12rem}
.f2wp-nav .has-child:last-child>ul{left:auto!important;right:0}
.f2wp-nav .has-child>ul a{display:block;padding:.5em 1em}
}
.a-accordion-button>summary{line-height:1.2}
@media (max-width:599px){.f2wp-collapse.navbar-collapse{flex-basis:auto;flex-grow:0}}
@media (min-width:600px) and (max-width:991px){.f2wp-collapse.navbar-collapse{flex-basis:auto}.f2wp-collapse .a-navbar-nav .wp-block-navigation__container{flex-direction:row;gap:1rem}}
`;

/** Le menu mobile ouvert couvre la page : il reprend le fond et le texte de <body>, si le fond est une couleur unie. */
function menuColors(root: postcss.Root): string {
  let bg: string | undefined, text: string | undefined;
  for (const tag of ["html", "body"]) root.each(r => {
    if (r.type !== "rule" || !r.selectors.includes(tag)) return;
    r.each(d => {
      if (d.type !== "decl") return;
      if (d.prop === "background" || d.prop === "background-color") bg = d.value;
      if (d.prop === "color") text = d.value;
    });
  });
  if (bg && (/url\(|gradient\(|^(transparent|none|inherit)$/.test(bg) || /\s/.test(bg.replace(/\(.*\)/, "")))) return "";
  const vars = [bg && `--f2wp-menu-bg:${bg}`, text && `--f2wp-menu-text:${text}`].filter(Boolean);
  return vars.length ? `body{${vars.join(";")}}\n` : "";
}

export function buildTheme(cfg: Config, site: IRSite, mapper: BlockMapper, media: MediaRegistry, pageMarkup: Map<string, string>, use: { forms: boolean; reveal: boolean }): Files {
  const files: Files = new Map();
  const wrap = (slot: string) => { mapper.slot = slot; return mapper.map(site.shell); };
  const content = block("post-content", { className: "f2wp-c" });
  const main = (inner: string) => block("group", { tagName: "main", className: "f2wp-page", layout: { type: "constrained", contentSize: "720px" } }, `<main class="wp-block-group f2wp-page">${inner}</main>`);
  mapper.library = false;

  const templates: Record<string, string> = {
    page: wrap(content),
    index: wrap(main(block("query", { query: { perPage: 10, postType: "post", inherit: true } }, `<div class="wp-block-query">${block("post-template", {}, block("post-title", { isLink: true }) + "\n\n" + block("post-excerpt", {}))}\n\n${block("query-pagination", {}, block("query-pagination-previous", {}) + "\n\n" + block("query-pagination-next", {}))}</div>`))),
    single: wrap(main(block("post-title", { level: 1 }) + "\n\n" + block("post-content", {}))),
    "404": wrap(main(block("heading", { level: 1 }, `<h1 class="wp-block-heading">Page introuvable</h1>`) + "\n\n" + block("paragraph", {}, `<p>Cette page n’existe pas ou a été déplacée.</p>`))),
  };
  const pattern = (slug: string, title: string, markup: string, headers: string[]) =>
    files.set(`patterns/${slug}.php`, `<?php\n/**\n * Title: ${comment(title)}\n * Slug: ${cfg.slug}/${slug}\n${headers.map(h => ` * ${h}\n`).join("")} */\n?>\n${toPhp(markup, media)}\n`);
  const delegate = (file: string, slug: string, title: string, markup: string) => {
    if (!/%F2WP_|<\?/.test(markup)) { files.set(file, markup + "\n"); return; }
    pattern(slug, title, markup, ["Inserter: no"]);
    files.set(file, block("pattern", { slug: `${cfg.slug}/${slug}` }) + "\n");
  };
  for (const [name, m] of Object.entries(templates)) delegate(`templates/${name}.html`, `hidden-${name}`, name, m);
  const parts = [...mapper.parts];
  for (const [name, nodes] of parts) delegate(`parts/${name}.html`, `hidden-${name}`, name, mapper.map(nodes));
  for (const p of site.pages) {
    const slug = p.path === "/" ? "home" : p.path.slice(1).replaceAll("/", "-");
    pattern(`page-${slug}`, p.title, pageMarkup.get(p.path)!, [`Categories: ${cfg.slug}`, "Block Types: core/post-content", "Post Types: page", "Viewport width: 1280"]);
  }

  const root = postcss.parse(mapper.classes.rewrite(site.styles.map(s => s.css).join("\n")));
  const { palette, fontFamilies } = extractTokens(root);
  const css = root.toString().replace(new RegExp(`${ASSET}([^"]+)`, "g"), (_, f: string) => `../media/${media.add(f).name}`);
  const reset = { padding: false, border: false };
  root.walkRules(r => { if (r.selectors.includes("*")) r.walkDecls(d => {
    if (d.prop === "padding" && /^0\w*$/.test(d.value)) reset.padding = true;
    if (/^border(-width)?$/.test(d.prop) && /^0/.test(d.value)) reset.border = true;
  }); });
  files.set("assets/css/base.css", base(reset) + (use.reveal ? EDITOR_REVEAL : "")); // éditeur
  files.set("assets/css/base-front.css", `@layer wp-blocks,f2wp-base;\n@layer f2wp-base{\n${base(reset)}}\n${NATIVE_LINKS}`);
  files.set("assets/css/site.css", css + "\n" + mapper.classes.extraCss() + "\n");
  files.set("assets/css/front.css", menuColors(root) + FRONT + (mapper.burger ? BURGER_CSS : ""));
  if (mapper.burger) files.set("assets/js/menu.js", BURGER_SCRIPT);
  const scripts = [...(mapper.burger ? ["menu"] : []), ...(use.forms ? ["forms"] : []), ...(use.reveal ? ["reveal"] : [])];
  if (use.forms) files.set("assets/js/forms.js", FORM_SCRIPT);
  if (use.reveal) files.set("assets/js/reveal.js", REVEAL_SCRIPT);
  for (const f of media.files) files.set(`assets/media/${f.name}`, fs.readFileSync(f.source));

  files.set("theme.json", JSON.stringify({
    $schema: "https://schemas.wp.org/trunk/theme.json", version: 3,
    settings: {
      appearanceTools: true, useRootPaddingAwareAlignments: false,
      color: { palette, defaultPalette: false, defaultGradients: false },
      typography: { fontFamilies }, spacing: { blockGap: null, defaultSpacingSizes: true, units: ["px", "em", "rem", "vh", "vw", "%"] },
    },
    styles: {
      elements: { button: { color: { background: "transparent", text: "inherit" }, border: { width: "0", radius: "0" }, spacing: { padding: { top: "0", right: "0", bottom: "0", left: "0" } }, typography: { fontSize: "inherit", fontFamily: "inherit", lineHeight: "inherit" } } },
    },
    templateParts: parts.map(([name]) => ({ name, title: name, area: /header|nav|top/.test(name) ? "header" : /footer/.test(name) ? "footer" : "uncategorized" })),
  }, null, 2));
  files.set("style.css", `/*\nTheme Name: ${comment(cfg.name)}\nDescription: ${comment(cfg.description || "Thème généré par F2WP.")}\nVersion: 1.0.0\nRequires at least: 6.6\nRequires PHP: 7.4\nText Domain: ${cfg.slug}\n*/\n`);
  files.set("functions.php", `<?php
/**
 * Thème généré par F2WP.
 */
defined( 'ABSPATH' ) || exit;

if ( ! function_exists( 'f2wp_page_id' ) ) {
	/** Identifiant de la page correspondant à une route du site d'origine. */
	function f2wp_page_id( $path ) {
		if ( '/' === $path ) {
			return (int) get_option( 'page_on_front' );
		}
		$page = get_page_by_path( trim( $path, '/' ) );
		return $page ? $page->ID : 0;
	}
}

add_action( 'after_setup_theme', function () {
	add_editor_style( array( ${[...site.externalStyles.map(php), "'assets/css/base.css'", "'assets/css/site.css'"].join(", ")} ) );
} );

add_action( 'init', function () {
	register_block_pattern_category( ${php(cfg.slug)}, array( 'label' => ${php(cfg.name)} ) );
} );

// Site public : le CSS natif des blocs passe dans une couche basse, pour que celui du site l'emporte toujours.
add_action( 'wp_enqueue_scripts', function () {
	foreach ( wp_styles()->registered as $handle => $style ) {
		$name = 0 === strpos( $handle, 'wp-block-' ) ? substr( $handle, 9 ) : '';
		if ( 'library' === $name ) {
			$file = wp_should_load_separate_core_block_assets() ? 'css/dist/block-library/common.min.css' : 'css/dist/block-library/style.min.css';
		} elseif ( preg_match( '/^[a-z-]+$/', $name ) ) {
			$file = "blocks/$name/style.min.css";
		} else {
			continue;
		}
		$file = ABSPATH . WPINC . '/' . $file;
		if ( ! is_readable( $file ) || false === strpos( (string) $style->src, WPINC ) ) {
			continue;
		}
		$style->src = false;
		unset( $style->extra['path'], $style->extra['rtl'] );
		$after                  = isset( $style->extra['after'] ) ? $style->extra['after'] : array();
		$style->extra['after'] = array_merge( array( '@layer wp-blocks,f2wp-base;@layer wp-blocks{' . preg_replace( '/^@charset[^;]*;/', '', file_get_contents( $file ) ) . '}' ), $after );
	}
}, 5 );

add_action( 'wp_enqueue_scripts', function () {
	$deps = array( 'wp-block-library', 'global-styles' );
${site.externalStyles.map((u, i) => `	wp_enqueue_style( ${php(`${cfg.slug}-ext-${i}`)}, ${php(u)}, array(), null );\n`).join("")}	foreach ( array( 'base-front', 'site', 'front' ) as $name ) {
		$file = "assets/css/$name.css";
		wp_enqueue_style( ${php(cfg.slug + "-")} . $name, get_theme_file_uri( $file ), $deps, (string) filemtime( get_theme_file_path( $file ) ) );
	}
${scripts.length ? `	foreach ( array( ${scripts.map(php).join(", ")} ) as $name ) {
		$file = "assets/js/$name.js";
		wp_enqueue_script( ${php(cfg.slug + "-")} . $name, get_theme_file_uri( $file ), array(), (string) filemtime( get_theme_file_path( $file ) ), array( 'strategy' => 'defer' ) );
	}
` : ""}}, 20 );

// WordPress recopie les classes du menu sur sa liste interne : les styles s'appliqueraient deux fois.
add_filter( 'render_block_core/navigation', function ( $html ) {
	$tags = new WP_HTML_Tag_Processor( $html );
	if ( $tags->next_tag( 'nav' ) ) {
		$tags->remove_class( 'is-layout-flex' );
		$tags->remove_class( 'wp-block-navigation-is-layout-flex' );
	}
	while ( $tags->next_tag( array( 'class_name' => 'wp-block-navigation__container' ) ) ) {
		foreach ( iterator_to_array( $tags->class_list() ) as $class ) {
			if ( ! preg_match( '/^(wp-block-navigation__|is-|has-)/', $class ) ) {
				$tags->remove_class( $class );
			}
		}
	}
	return $tags->get_updated_html();
} );

// Le texte s'affiche tel qu'il est écrit, sans guillemets ni apostrophes remplacés.
add_filter( 'run_wptexturize', '__return_false' );

add_action( 'wp_head', function () {
	if ( is_page() && has_excerpt() ) {
		printf( '<meta name="description" content="%s">' . "\\n", esc_attr( wp_strip_all_tags( get_the_excerpt() ) ) );
	}
} );
`);
  return files;
}
