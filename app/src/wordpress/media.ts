import fs from "node:fs";
import path from "node:path";
import { imageSize } from "image-size";

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml", ico: "image/x-icon", mp4: "video/mp4", webm: "video/webm", mp3: "audio/mpeg", pdf: "application/pdf", woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf" };
export interface MediaFile { index: number; source: string; name: string; mime: string; width?: number; height?: number; inLibrary: boolean }

/** Attribue un nom unique à chaque ressource. Les URLs restent des jetons jusqu'à l'écriture. */
export class MediaRegistry {
  readonly files: MediaFile[] = [];
  private bySource = new Map<string, MediaFile>();
  add(source: string): MediaFile {
    const hit = this.bySource.get(source);
    if (hit) return hit;
    const ext = path.extname(source).slice(1).toLowerCase();
    const base = path.basename(source, path.extname(source)).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "media";
    let name = `${base}.${ext}`;
    for (let i = 2; this.files.some(f => f.name === name); i++) name = `${base}-${i}.${ext}`;
    const f: MediaFile = { index: this.files.length, source, name, mime: MIME[ext] ?? "application/octet-stream", inLibrary: false };
    if (f.mime.startsWith("image/")) try { const s = imageSize(fs.readFileSync(source)); f.width = Math.round(s.width); f.height = Math.round(s.height); } catch { /* dimensions inconnues */ }
    this.files.push(f); this.bySource.set(source, f);
    return f;
  }
  token(source: string) { return `%F2WP_FILE:${this.add(source).index}%`; }
  idToken(source: string) { const f = this.add(source); f.inLibrary = true; return `%F2WP_FILE_ID:${f.index}%`; }
}
