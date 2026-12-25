import type { Config } from "../config.ts";
import type { IRSite } from "../ir.ts";
import type { MediaRegistry } from "./media.ts";

/** Adresse fictive : All-in-One WP Migration la remplace par celle du site de destination. */
export const SITE_URL = "http://f2wp-site.invalid";
const PREFIX = "SERVMASK_PREFIX_";

const q = (v: string | number) => typeof v === "number" ? String(v)
  : "'" + v.replace(/[\\'"\0\n\r\x1a]/g, c => ({ "\\": "\\\\", "'": "\\'", '"': '\\"', "\0": "\\0", "\n": "\\n", "\r": "\\r", "\x1a": "\\Z" })[c]!) + "'";
const insert = (table: string, row: Record<string, string | number>) =>
  `INSERT INTO \`${PREFIX}${table}\` (${Object.keys(row).map(k => `\`${k}\``).join(",")}) VALUES (${Object.values(row).map(q).join(",")});`;

/**
 * Le script remplace les contenus mais ne touche ni aux utilisateurs ni aux autres
 * réglages : le client garde son compte administrateur et son mot de passe.
 */
export function buildDatabase(cfg: Config, site: IRSite, media: MediaRegistry, pageMarkup: Map<string, string>, now = new Date()): string {
  const date = now.toISOString().slice(0, 19).replace("T", " ");
  const sql = ["-- F2WP", ...["posts", "postmeta", "comments", "commentmeta", "term_relationships"].map(t => `DELETE FROM \`${PREFIX}${t}\`;`)];
  let next = 1;
  const missing: string[] = [];
  const pageId = new Map(site.pages.map(p => [p.path, ++next]));
  const lib = media.files.filter(f => f.inLibrary);
  const fileId = new Map(lib.map(f => [f.index, ++next]));
  const url = (i: number) => `${SITE_URL}/wp-content/uploads/${cfg.slug}/${media.files[i]!.name}`;
  const resolve = (m: string) => m
    .replace(/"%F2WP_PAGE_ID:([^%]*)%"/g, (_, p: string) => String(pageId.get(p.replace(/(.)\/$/, "$1")) ?? 0))
    .replace(/"%F2WP_FILE_ID:(\d+)%"/g, (_, i: string) => String(fileId.get(+i)))
    .replace(/%F2WP_FILE_ID:(\d+)%/g, (_, i: string) => String(fileId.get(+i)))
    .replace(/%F2WP_URL:([^%]*)%/g, (_, p: string) => SITE_URL + p)
    .replace(/%F2WP_FILE:(\d+)%/g, (_, i: string) => url(+i));

  const post = (id: number, o: Record<string, string | number>) => sql.push(insert("posts", {
    ID: id, post_author: 1, post_date: date, post_date_gmt: date, post_content: "", post_title: "", post_excerpt: "", post_status: "publish",
    comment_status: "closed", ping_status: "closed", post_password: "", post_name: "", to_ping: "", pinged: "", post_modified: date, post_modified_gmt: date,
    post_content_filtered: "", post_parent: 0, guid: `${SITE_URL}/?p=${id}`, menu_order: 0, post_type: "page", post_mime_type: "", comment_count: 0, ...o,
  }));
  const meta = (id: number, k: string, v: string) => sql.push(insert("postmeta", { post_id: id, meta_key: k, meta_value: v }));

  // « /services/web » sans page « /services » : un parent en brouillon porte le début de l'adresse, sans être visible.
  for (const p of site.pages) for (let at = p.path; (at = at.slice(0, at.lastIndexOf("/")));) if (!pageId.has(at)) {
    pageId.set(at, ++next);
    missing.push(at);
  }
  for (const at of missing.sort()) {
    const slash = at.lastIndexOf("/"), name = at.slice(slash + 1);
    post(pageId.get(at)!, { post_title: `${name.charAt(0).toUpperCase() + name.slice(1)} (dossier d'adresses, à garder)`, post_name: name, post_status: "draft", post_parent: slash > 0 ? pageId.get(at.slice(0, slash))! : 0 });
  }
  site.pages.forEach((p, i) => {
    const slash = p.path.lastIndexOf("/");
    post(pageId.get(p.path)!, {
      post_title: p.title, post_excerpt: p.description ?? "", post_name: p.path === "/" ? "home" : p.path.slice(slash + 1), menu_order: i,
      post_parent: slash > 0 ? pageId.get(p.path.slice(0, slash)) ?? 0 : 0, post_content: resolve(pageMarkup.get(p.path)!),
    });
  });
  for (const f of lib) {
    const id = fileId.get(f.index)!, file = `${cfg.slug}/${f.name}`;
    post(id, { post_title: f.name.replace(/\.\w+$/, ""), post_name: "media-" + f.name.replace(/\W+/g, "-"), post_status: "inherit", post_type: "attachment", post_mime_type: f.mime, guid: url(f.index) });
    meta(id, "_wp_attached_file", file);
    if (f.width && f.height) meta(id, "_wp_attachment_metadata", `a:4:{s:5:"width";i:${f.width};s:6:"height";i:${f.height};s:4:"file";s:${Buffer.byteLength(file)}:"${file}";s:5:"sizes";a:0:{}}`);
  }
  sql.push(`UPDATE \`${PREFIX}posts\` SET \`post_author\` = (SELECT MIN(\`ID\`) FROM \`${PREFIX}users\`);`);

  const options: Record<string, string> = {
    blogname: cfg.name, blogdescription: cfg.description, show_on_front: "page", page_on_front: String(pageId.get("/") ?? 0), page_for_posts: "0",
    permalink_structure: "/%postname%/", wp_page_for_privacy_policy: "0", site_icon: "0", site_logo: "0", sticky_posts: "a:0:{}",
  };
  sql.push(`DELETE FROM \`${PREFIX}options\` WHERE \`option_name\` IN (${[...Object.keys(options), "rewrite_rules", `theme_mods_${cfg.slug}`].map(q).join(",")});`);
  for (const [k, v] of Object.entries(options)) sql.push(insert("options", { option_name: k, option_value: v, autoload: "yes" }));
  return sql.join("\n") + "\n";
}
