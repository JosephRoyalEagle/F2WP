/** Moteur F2WP dans un fil séparé : l'éditeur reste fluide pendant une conversion. */
import { parentPort } from "node:worker_threads";
import { compile, writeResult } from "../../app/src/build.ts";
import type { Request, Response } from "./protocol.ts";

const send = (r: Response) => parentPort!.postMessage(r);
parentPort!.on("message", async ({ id, root, out, force }: Request) => {
  try {
    const r = await compile(root, { force, checkOnly: !out });
    send({ id, report: {
      name: r.config?.name, framework: r.config?.framework,
      pages: r.site?.pages.length ?? 0,
      blocks: Object.values(r.blocks).reduce((a, b) => a + b, 0),
      diagnostics: r.diagnostics.items,
      files: out && r.wpress ? writeResult(r, out) : [],
    } });
  } catch (e) { send({ id, error: (e as Error).stack ?? String(e) }); }
});
