/**
 * Représentation intermédiaire (IR). C'est le contrat entre un adaptateur
 * (Vue, React, Svelte, ou un autre demain) et le générateur WordPress.
 * Un adaptateur livre du HTML statique résolu : plus aucune notion de framework.
 */
export type IRNode = IRElement | IRText | IRRaw | IRPageSlot | IRPart;

export interface Loc { file: string; line: number }

export interface IRText { type: "text"; value: string }
/** HTML à conserver tel quel (v-html, dangerouslySetInnerHTML). */
export interface IRRaw { type: "raw"; html: string; loc?: Loc }
/** Emplacement du contenu de la page dans la coquille du site (RouterView, Outlet). */
export interface IRPageSlot { type: "page-slot" }
/** Zone partagée par toutes les pages (en-tête, pied de page). */
export interface IRPart { type: "part"; name: string; children: IRNode[] }
export interface IRElement {
  type: "element";
  tag: string;
  /** Les fichiers locaux sont notés `asset:/chemin/absolu`. */
  attrs: Record<string, string>;
  children: IRNode[];
  loc?: Loc;
}

export interface IRPage { path: string; title: string; description?: string; nodes: IRNode[] }
export interface IRStyle { file: string; css: string }

export interface IRSite {
  irVersion: "1.0";
  framework: string;
  lang: string;
  pages: IRPage[];
  shell: IRNode[];
  /** Dans l'ordre de la cascade. */
  styles: IRStyle[];
  /** Classes techniques ajoutées pour isoler les styles d'un composant. */
  scopeClasses: string[];
  /** Feuilles externes (Google Fonts…). */
  externalStyles: string[];
  publicDir: string;
}

export const ASSET = "asset:";
export const isElement = (n: IRNode): n is IRElement => n.type === "element";
