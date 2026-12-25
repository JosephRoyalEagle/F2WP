import crypto from "node:crypto";
import * as vscode from "vscode";
import type { Settings } from "./project.ts";

export interface State {
  projects: { root: string; label: string }[];
  current?: string;
  settings?: Settings;
  busy?: "check" | "export";
  /** Phrase d'état ; absente tant que rien n'a été vérifié. */
  status?: { text: string; level: "ok" | "warning" | "error" };
  detail?: string;
  /** Les règles sont-elles copiées dans le projet ? */
  rules: boolean;
  trusted: boolean;
  last?: { date: string; forced: boolean; files: { name: string; size: string; role: string }[] };
}
export type Action =
  | { type: "ready" | "check" | "export" | "init" | "rules" | "standard" | "problems" | "reveal" | "config" }
  | { type: "select"; root: string }
  | { type: "set"; key: string; value: string };

export class Panel implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView;
  private readonly media: vscode.Uri;
  private readonly onAction: (a: Action) => void;
  constructor(media: vscode.Uri, onAction: (a: Action) => void) { this.media = media; this.onAction = onAction; }

  resolveWebviewView(view: vscode.WebviewView) {
    this.view = view;
    const { webview } = view;
    webview.options = { enableScripts: true, localResourceRoots: [this.media] };
    webview.onDidReceiveMessage(this.onAction);
    view.onDidDispose(() => { this.view = undefined; });
    const nonce = crypto.randomBytes(16).toString("hex");
    const uri = (f: string) => webview.asWebviewUri(vscode.Uri.joinPath(this.media, f));
    webview.html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}'">
<meta name="viewport" content="width=device-width"><link rel="stylesheet" href="${uri("panel.css")}"><title>F2WP</title></head>
<body>
<section id="empty" hidden>
  <p>Aucun projet F2WP dans ce dossier. F2WP convertit un site Vue, React ou Svelte sans backend en site WordPress.</p>
  <button data-action="init">Préparer ce projet</button>
  <button class="secondary" data-action="standard">Comment coder mon site ?</button>
</section>
<section id="project" hidden>
  <label id="chooser" hidden>Projet<select id="select"></select></label>
  <button id="status" class="status" data-action="problems" aria-live="polite"></button>
  <p id="detail" class="muted"></p>
  <button id="export" data-action="export">Exporter vers WordPress</button>
  <p id="untrusted" class="muted" hidden>L'export demande un espace de travail approuvé.</p>
  <button class="secondary" data-action="standard">Comment coder mon site ?</button>
  <button id="rules" class="secondary" data-action="rules" title="Copie le guide dans le projet (F2WP.md) et le signale aux assistants de code">Ajouter les règles au projet</button>
  <h2>Réglages du site</h2>
  <p id="broken" hidden>Le fichier de configuration est illisible. <button class="link" data-action="config">Ouvrir f2wp.config.json</button></p>
  <form id="form">
    <label>Nom<input name="name" autocomplete="off"></label>
    <label>Identifiant<input name="slug" autocomplete="off" spellcheck="false"></label>
    <label>Description<input name="description" autocomplete="off"></label>
    <label>Menu sur téléphone<select name="mobileMenu"><option value="mobile">Bouton WordPress</option><option value="never">Toujours visible</option></select></label>
    <p id="problem" class="problem" role="alert" hidden></p>
  </form>
  <div id="last" hidden>
    <h2>Dernier export</h2>
    <p id="when" class="muted"></p>
    <ul id="files"></ul>
    <button class="secondary" data-action="reveal">Afficher dans le dossier</button>
    <p class="muted">Dans WordPress : All-in-One WP Migration → Importer. L'import remplace les pages, articles, médias et commentaires du site ; les comptes sont conservés.</p>
  </div>
</section>
<script nonce="${nonce}" src="${uri("panel.js")}"></script>
</body></html>`;
  }

  update(state: State) { void this.view?.webview.postMessage({ type: "state", state }); }
  refuse(key: string, text: string) { void this.view?.webview.postMessage({ type: "refused", key, text }); }
}
