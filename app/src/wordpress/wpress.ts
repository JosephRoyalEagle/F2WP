import { crc32 } from "node:zlib";
import path from "node:path";
import type { Files } from "./theme.ts";

const field = (v: string, size: number) => {
  const b = Buffer.alloc(size), s = Buffer.from(v);
  if (s.length > size) throw new Error(`Nom trop long pour une archive .wpress : ${v}`);
  s.copy(b); return b;
};
const hex = (b: Buffer, seed = 0) => crc32(b, seed);

/** Format All-in-One WP Migration v2 : en-tête de 4377 octets par fichier, puis bloc final avec CRC. */
export function writeWpress(files: Files, now = new Date()): Buffer {
  if (files.keys().next().value !== "package.json") throw new Error("package.json doit être le premier fichier de l'archive.");
  const mtime = String(Math.floor(now.getTime() / 1000));
  const chunks: Buffer[] = [];
  let crc = 0, size = 0;
  const push = (b: Buffer) => { chunks.push(b); crc = hex(b, crc); size += b.length; };
  for (const [name, data] of files) {
    const body = Buffer.from(data as string);
    push(Buffer.concat([field(path.posix.basename(name), 255), field(String(body.length), 14), field(mtime, 12), field(path.posix.dirname(name), 4088), field(hex(body).toString(16).padStart(8, "0"), 8)]));
    push(body);
  }
  chunks.push(Buffer.concat([field("", 255), field(String(size), 14), field("", 4100), field(crc.toString(16).padStart(8, "0"), 8)]));
  return Buffer.concat(chunks);
}
