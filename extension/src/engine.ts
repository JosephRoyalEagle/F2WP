import { Worker } from "node:worker_threads";
import type { Report, Request, Response } from "./protocol.ts";

const TIMEOUT = 120_000;

/** Une demande à la fois ; le moteur reste chargé entre deux vérifications. */
export class Engine {
  private readonly file: string;
  private readonly timeout: number;
  private worker?: Worker;
  private queue: Promise<unknown> = Promise.resolve();
  private last = 0;
  private abort?: (e: Error) => void;
  constructor(file: string, timeout = TIMEOUT) { this.file = file; this.timeout = timeout; }

  run(request: Omit<Request, "id">): Promise<Report> {
    const next = this.queue.then(() => this.send({ id: ++this.last, ...request }));
    this.queue = next.catch(() => {});
    return next;
  }

  private send(request: Request): Promise<Report> {
    return new Promise<Report>((resolve, reject) => {
      const worker = this.worker ??= new Worker(this.file);
      const done = () => { clearTimeout(timer); worker.off("message", onMessage).off("error", fail).off("exit", onExit); this.abort = undefined; };
      const onMessage = (m: Response) => {
        if (m.id !== request.id) return;
        done();
        if ("error" in m) reject(new Error(m.error)); else resolve(m.report);
      };
      const fail = (e: Error) => { done(); this.stop(); reject(e); };
      const onExit = () => fail(new Error("Le moteur F2WP s'est arrêté."));
      const timer = setTimeout(() => fail(new Error(`Conversion interrompue après ${this.timeout / 1000} secondes.`)), this.timeout);
      this.abort = fail;
      worker.on("message", onMessage).on("error", fail).on("exit", onExit);
      worker.postMessage(request);
    });
  }

  private stop() { const w = this.worker; this.worker = undefined; w?.on("error", () => {}); void w?.terminate(); }
  dispose() { if (this.abort) this.abort(new Error("Arrêt de F2WP.")); else this.stop(); }
}
