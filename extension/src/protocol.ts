import type { Diagnostic } from "../../app/src/diagnostics.ts";

/** Messages échangés avec le processus qui fait tourner le moteur. */
export interface Request { id: number; root: string; out?: string; force?: boolean }
export interface Report {
  name?: string;
  framework?: string;
  pages: number;
  blocks: number;
  diagnostics: Diagnostic[];
  /** Fichiers écrits ; vide si l'export a été refusé ou n'était pas demandé. */
  files: string[];
}
export type Response = { id: number; report: Report } | { id: number; error: string };
