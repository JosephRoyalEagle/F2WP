import path from "node:path";

export type Severity = "error" | "warning" | "info";
export interface Diagnostic { code: string; severity: Severity; message: string; hint?: string; file?: string; line?: number }

/** Collecte dédupliquée : un composant utilisé dix fois ne produit qu'un message. */
export class Diagnostics {
  readonly items: Diagnostic[] = [];
  private seen = new Set<string>();
  readonly root: string;
  constructor(root = "") { this.root = root; }

  add(severity: Severity, code: string, message: string, at?: { file: string; line?: number }, hint?: string) {
    const file = at ? path.relative(this.root, at.file) : undefined;
    const key = [code, message, file, at?.line].join("|");
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.items.push({ code, severity, message, hint, file, line: at?.line });
  }
  /** Retire un avertissement qu'une étape suivante a résolu. */
  drop(code: string, at?: { file: string; line?: number }) {
    const file = at && path.relative(this.root, at.file);
    for (let i = this.items.length; i--;) { const d = this.items[i]!; if (d.code === code && d.file === file && d.line === at?.line) this.items.splice(i, 1); }
  }
  count(s: Severity) { return this.items.filter(d => d.severity === s).length; }
}
