/** Le moteur embarqué doit produire exactement la même chose que app/src, sans aucun node_modules du dépôt. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { Worker } from "node:worker_threads";
import { compile, writeResult } from "../../app/src/build.ts";
import type { Report, Request, Response } from "../src/protocol.ts";

const examples = path.join(import.meta.dirname, "../../app/examples");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "f2wp-ext-"));
fs.cpSync(path.join(import.meta.dirname, "../dist"), path.join(tmp, "dist"), { recursive: true });
const worker = new Worker(path.join(tmp, "dist/worker.mjs"));
after(async () => { await worker.terminate(); fs.rmSync(tmp, { recursive: true, force: true }); });

/** Contenu d'une archive .wpress sans l'heure de l'export ni les CRC, qui en dépendent. */
function undated(b: Buffer): string {
  let at = 0;
  for (; at < b.length - 4377; at += 4377 + Number(b.toString("latin1", at + 255, at + 269).replace(/\0/g, ""))) b.fill(0, at + 269, at + 281).fill(0, at + 4369, at + 4377);
  assert.equal(at, b.length - 4377);
  return b.toString("latin1", 0, at).replace(/'\d{4}-\d\d-\d\d \d\d:\d\d:\d\d'/g, "DATE");
}

let id = 0;
const ask = (r: Omit<Request, "id">) => new Promise<Report>((ok, ko) => {
  const mine = ++id;
  const on = (m: Response) => { if (m.id !== mine) return; worker.off("message", on); if ("error" in m) ko(new Error(m.error)); else ok(m.report); };
  worker.on("message", on); worker.once("error", ko);
  worker.postMessage({ id: mine, ...r });
});

for (const name of fs.readdirSync(examples).filter(d => fs.existsSync(path.join(examples, d, "f2wp.config.json")))) {
  // Bootstrap est lu dans le node_modules de l'exemple, à installer à part.
  const skip = name === "bootstrap" && !fs.existsSync(path.join(examples, name, "node_modules/bootstrap")) && "npm install requis dans l'exemple";
  test(`moteur embarqué identique : ${name}`, { skip }, async () => {
    const root = path.join(examples, name), a = path.join(tmp, name, "a"), b = path.join(tmp, name, "b");
    const expected = await compile(root);
    writeResult(expected, a);
    const got = await ask({ root, out: b });
    assert.deepEqual(got.diagnostics, expected.diagnostics.items);
    assert.equal(got.files.length, 3);
    assert.deepEqual(fs.readdirSync(b), fs.readdirSync(a));
    const read = (d: string, ext: string) => fs.readFileSync(path.join(d, fs.readdirSync(d).find(f => f.endsWith(ext))!));
    assert.ok(read(b, "report.json").equals(read(a, "report.json")));
    assert.ok(undated(read(b, ".wpress")) === undated(read(a, ".wpress")), "archives différentes");
  });
}

test("une vérification n'écrit rien et signale les erreurs", async () => {
  const root = path.join(tmp, "vide");
  fs.mkdirSync(root);
  const r = await ask({ root });
  assert.deepEqual([r.files, r.diagnostics[0]!.code], [[], "CONFIG_INVALID"]);
  assert.deepEqual(fs.readdirSync(root), []);
});
