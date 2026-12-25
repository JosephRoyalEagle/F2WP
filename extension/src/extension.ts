import fs from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import { Engine } from "./engine.ts";
import { Panel, type Action, type State } from "./panel.ts";
import { addRules, changeSetting, CONFIG, convertible, count, initialConfig, locate, projectOf, readSettings, RULES, summary } from "./project.ts";
import type { Report } from "./protocol.ts";

const IGNORED = "**/{node_modules,.output,.svelte-kit,dist,build}/**";
const SEVERITY = { error: vscode.DiagnosticSeverity.Error, warning: vscode.DiagnosticSeverity.Warning, info: vscode.DiagnosticSeverity.Information };
interface LastExport { time: number; forced: boolean; files: string[] }

let app: App | undefined;
export async function activate(ctx: vscode.ExtensionContext) { app = new App(ctx); await app.start(); }
export function deactivate() { app?.engine.dispose(); }

class App {
  readonly engine: Engine;
  private readonly ctx: vscode.ExtensionContext;
  private readonly panel: Panel;
  private readonly log = vscode.window.createOutputChannel("F2WP", { log: true });
  private readonly bar = vscode.window.createStatusBarItem("f2wp.status", vscode.StatusBarAlignment.Left, 10);
  /** Une collection par projet : en vérifier un n'efface pas les messages des autres. */
  private readonly problems = new Map<string, vscode.DiagnosticCollection>();
  private readonly reports = new Map<string, Report>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  /** Numéro de la dernière demande par projet : une réponse dépassée est ignorée. */
  private readonly latest = new Map<string, number>();
  private readonly busy = new Map<string, "check" | "export">();
  private roots: string[] = [];
  private current?: string;

  constructor(ctx: vscode.ExtensionContext) {
    this.ctx = ctx;
    this.engine = new Engine(ctx.asAbsolutePath("dist/worker.mjs"));
    this.panel = new Panel(vscode.Uri.joinPath(ctx.extensionUri, "media"), a => void this.guard(() => this.act(a)));
    this.bar.name = "F2WP";
    this.bar.command = "f2wp.panel.focus";
  }

  async start() {
    const { subscriptions } = this.ctx;
    const command = (id: string, run: () => unknown) => vscode.commands.registerCommand(id, () => this.guard(run));
    const watcher = vscode.workspace.createFileSystemWatcher(`**/${CONFIG}`);
    const reload = async () => { await this.refresh(); };
    subscriptions.push(
      this.log, this.bar, watcher, { dispose: () => this.problems.forEach(c => c.dispose()) }, { dispose: () => this.timers.forEach(clearTimeout) },
      vscode.window.registerWebviewViewProvider("f2wp.panel", this.panel),
      command("f2wp.check", async () => { const r = await this.need(); if (r) await this.check(r, true); }),
      command("f2wp.export", async () => { const r = await this.need(); if (r) await this.export(r); }),
      command("f2wp.init", () => this.init()),
      command("f2wp.rules", () => this.rules()),
      command("f2wp.standard", () => vscode.commands.executeCommand("markdown.showPreview", vscode.Uri.joinPath(this.ctx.extensionUri, "dist/STANDARD.md"))),
      watcher.onDidCreate(reload), watcher.onDidDelete(reload),
      watcher.onDidChange(u => { this.schedule(path.dirname(u.fsPath)); this.render(); }),
      vscode.workspace.onDidChangeWorkspaceFolders(reload),
      vscode.workspace.onDidGrantWorkspaceTrust(() => this.render()),
      vscode.workspace.onDidSaveTextDocument(d => { const r = d.uri.scheme === "file" && projectOf(d.uri.fsPath, this.roots); if (r) this.schedule(r); }),
      vscode.window.onDidChangeActiveTextEditor(e => { const r = e?.document.uri.scheme === "file" && projectOf(e.document.uri.fsPath, this.roots); if (r) this.select(r); }),
    );
    await this.refresh();
  }

  private async guard(run: () => unknown) {
    try { await run(); } catch (e) {
      this.log.error(e as Error);
      if (await vscode.window.showErrorMessage(`F2WP : ${(e as Error).message.split("\n")[0]}`, "Voir le détail")) this.log.show();
    }
  }

  private async act(a: Action) {
    switch (a.type) {
      case "ready": return this.render();
      case "select": return this.roots.includes(a.root) ? this.select(a.root) : undefined;
      case "check": case "export": case "init": case "rules": case "standard": return vscode.commands.executeCommand(`f2wp.${a.type}`);
      case "problems": return vscode.commands.executeCommand("workbench.actions.view.problems");
      case "config": return this.current && vscode.window.showTextDocument(vscode.Uri.file(path.join(this.current, CONFIG)));
      case "reveal": { const f = this.lastExport(this.current)?.files[0]; return f && vscode.commands.executeCommand("revealFileInOS", vscode.Uri.file(f)); }
      case "set": return this.set(a.key, a.value);
    }
  }

  // ---- Projets

  private async refresh() {
    this.roots = (await vscode.workspace.findFiles(`**/${CONFIG}`, IGNORED)).map(u => path.dirname(u.fsPath)).sort();
    for (const [root, c] of this.problems) if (!this.roots.includes(root)) { c.dispose(); this.problems.delete(root); this.reports.delete(root); }
    const active = vscode.window.activeTextEditor?.document.uri;
    const wanted = (this.current && this.roots.includes(this.current) ? this.current : undefined) ?? (active?.scheme === "file" ? projectOf(active.fsPath, this.roots) : undefined) ?? this.roots[0];
    this.current = undefined;
    if (wanted) this.select(wanted); else this.render();
  }

  private select(root: string) {
    if (root === this.current) return;
    this.current = root;
    this.render();
    if (!this.reports.has(root) && !this.busy.has(root)) void this.guard(() => this.check(root));
  }

  private async need(): Promise<string | undefined> {
    if (this.current) return this.current;
    if (await vscode.window.showInformationMessage("Aucun projet F2WP dans ce dossier.", "Préparer ce projet")) await this.init();
    return undefined;
  }

  private async init() {
    const found = (await vscode.workspace.findFiles("**/package.json", IGNORED)).map(u => path.dirname(u.fsPath))
      .filter(r => convertible(r) && !fs.existsSync(path.join(r, CONFIG))).sort();
    if (!found.length) {
      void vscode.window.showWarningMessage(this.roots.length ? "Ce projet est déjà préparé pour F2WP." : "Aucun projet Vue, React ou Svelte trouvé : ouvrir le dossier qui contient son package.json.");
      return;
    }
    const root = found.length === 1 ? found[0]! : (await vscode.window.showQuickPick(found.map(r => ({ label: vscode.workspace.asRelativePath(r), root: r })), { placeHolder: "Projet à préparer" }))?.root;
    if (!root) return;
    const uri = vscode.Uri.file(path.join(root, CONFIG));
    await fs.promises.writeFile(uri.fsPath, initialConfig(root), { flag: "wx" });
    this.current = root;
    await this.rules();
    await this.refresh();
    await vscode.commands.executeCommand("f2wp.panel.focus");
  }

  private async rules() {
    const root = await this.need();
    if (!root) return;
    const files = addRules(root, await fs.promises.readFile(vscode.Uri.joinPath(this.ctx.extensionUri, "dist/STANDARD.md").fsPath, "utf8"));
    this.render();
    const open = "Lire les règles";
    void vscode.window.showInformationMessage(files.length ? `F2WP : règles ajoutées au projet (${files.join(", ")}).` : "F2WP : les règles sont déjà dans le projet.", open)
      .then(x => x === open && vscode.commands.executeCommand("markdown.showPreview", vscode.Uri.file(path.join(root, RULES))));
  }

  private async set(key: string, value: string) {
    const root = this.current;
    if (!root) return;
    const file = path.join(root, CONFIG);
    // Une modification non enregistrée du fichier serait perdue ou en conflit.
    if (vscode.workspace.textDocuments.some(d => d.isDirty && d.uri.fsPath === file)) return this.panel.refuse(key, `Enregistrer d'abord ${CONFIG}, ouvert dans l'éditeur.`);
    const r = changeSetting(await fs.promises.readFile(file, "utf8"), key, value);
    if ("problem" in r) return this.panel.refuse(key, r.problem);
    await fs.promises.writeFile(file, r.text);
    this.render();
    this.schedule(root);
  }

  // ---- Moteur

  private schedule(root: string) {
    if (!this.roots.includes(root) || !vscode.workspace.getConfiguration("f2wp", vscode.Uri.file(root)).get("checkOnSave", true)) return;
    clearTimeout(this.timers.get(root));
    this.timers.set(root, setTimeout(() => void this.guard(() => this.check(root)), 300));
  }

  private async run(root: string, kind: "check" | "export", options: { out?: string; force?: boolean } = {}): Promise<Report | undefined> {
    const turn = (this.latest.get(root) ?? 0) + 1;
    this.latest.set(root, turn);
    if (this.busy.get(root) !== "export") this.busy.set(root, kind);
    this.render();
    const newest = () => this.latest.get(root) === turn;
    try {
      const report = await this.engine.run({ root, ...options });
      if (newest() && this.roots.includes(root)) { this.reports.set(root, report); await this.publish(root, report); }
      return report;
    } finally {
      if (kind === "export" || (newest() && this.busy.get(root) === "check")) this.busy.delete(root);
      this.render();
    }
  }

  private async check(root: string, asked = false) {
    const r = await this.run(root, "check");
    if (!asked || !r) return;
    if (r.diagnostics.some(d => d.severity !== "info")) await vscode.commands.executeCommand("workbench.actions.view.problems");
    else void vscode.window.showInformationMessage(`F2WP : projet conforme, ${count(r.pages, "page")} et ${count(r.blocks, "bloc")}.`);
  }

  private async export(root: string) {
    if (!vscode.workspace.isTrusted) { void vscode.window.showWarningMessage("F2WP : l'export demande un espace de travail approuvé."); return; }
    if (this.busy.get(root) === "export") return;
    for (const d of vscode.workspace.textDocuments) if (d.isDirty && d.uri.scheme === "file" && projectOf(d.uri.fsPath, this.roots) === root && !await d.save()) throw new Error(`Enregistrement impossible : ${path.basename(d.uri.fsPath)}`);
    clearTimeout(this.timers.get(root));
    const out = path.resolve(root, vscode.workspace.getConfiguration("f2wp", vscode.Uri.file(root)).get<string>("outputFolder")?.trim() || ".output");
    const go = (force: boolean) => vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "F2WP : export vers WordPress…" }, () => this.run(root, "export", { out, force }));

    let forced = false, r = await go(false);
    if (r && !r.files.length) {
      const errors = r.diagnostics.filter(d => d.severity === "error").length;
      const force = "Exporter quand même", see = "Voir les erreurs";
      // Sans configuration valide, il n'y a rien à exporter.
      const choice = await vscode.window.showErrorMessage(`F2WP : export annulé, ${count(errors, "erreur")} à corriger.`, ...(r.name ? [see, force] : [see]));
      if (choice === see) await vscode.commands.executeCommand("workbench.actions.view.problems");
      if (choice !== force) return;
      forced = true;
      r = await go(true);
    }
    if (!r?.files.length) return;
    await this.ctx.workspaceState.update(`export:${root}`, { time: Date.now(), forced, files: r.files } satisfies LastExport);
    this.render();
    const reveal = "Afficher dans le dossier";
    if (await vscode.window.showInformationMessage(`F2WP : ${path.basename(r.files[0]!)} est prêt à importer dans WordPress.`, reveal) === reveal) await vscode.commands.executeCommand("revealFileInOS", vscode.Uri.file(r.files[0]!));
  }

  private async publish(root: string, report: Report) {
    let c = this.problems.get(root);
    if (!c) this.problems.set(root, c = vscode.languages.createDiagnosticCollection(`f2wp:${root}`));
    const byFile = new Map<string, vscode.Diagnostic[]>();
    const lines = new Map<string, string[]>();
    for (const d of report.diagnostics) {
      const file = path.resolve(root, d.file || CONFIG);
      if (!lines.has(file)) lines.set(file, await fs.promises.readFile(file, "utf8").then(t => t.split(/\r?\n/), () => []));
      const at = locate(d, lines.get(file)!);
      const x = new vscode.Diagnostic(new vscode.Range(at.line, at.start, at.line, at.end), d.hint ? `${d.message}\n→ ${d.hint}` : d.message, SEVERITY[d.severity]);
      x.source = "F2WP"; x.code = d.code;
      byFile.set(file, [...byFile.get(file) ?? [], x]);
    }
    c.clear();
    c.set([...byFile].map(([f, list]) => [vscode.Uri.file(f), list]));
  }

  // ---- Affichage

  private lastExport(root?: string): LastExport | undefined {
    const e = root && this.ctx.workspaceState.get<LastExport>(`export:${root}`);
    return e && e.files.every(f => fs.existsSync(f)) ? e : undefined;
  }

  private render() {
    const root = this.current, report = root ? this.reports.get(root) : undefined, busy = root ? this.busy.get(root) : undefined;
    const has = (s: string) => report?.diagnostics.some(d => d.severity === s);
    const level = has("error") ? "error" : has("warning") ? "warning" : "ok";
    let config: string | undefined;
    if (root) try { config = fs.readFileSync(path.join(root, CONFIG), "utf8"); } catch { /* supprimé entre-temps */ }
    const last = this.lastExport(root);
    const state: State = {
      projects: this.roots.map(r => ({ root: r, label: vscode.workspace.asRelativePath(r) === r ? path.basename(r) : vscode.workspace.asRelativePath(r) })),
      current: root, busy, rules: !!root && fs.existsSync(path.join(root, RULES)), trusted: vscode.workspace.isTrusted,
      settings: config === undefined ? undefined : readSettings(config),
      status: report && { text: summary(report.diagnostics), level },
      detail: report?.pages ? `${{ vue: "Vue", react: "React", svelte: "Svelte" }[report.framework!]}, ${count(report.pages, "page")}, ${count(report.blocks, "bloc")}` : undefined,
      last: last && {
        date: new Date(last.time).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" }), forced: last.forced,
        files: last.files.map(f => ({ name: path.basename(f), size: size(fs.statSync(f).size), role: f.endsWith(".wpress") ? "Site complet" : f.endsWith(".zip") ? "Thème seul" : "Rapport de conversion" })),
      },
    };
    this.panel.update(state);
    if (!root) { this.bar.hide(); return; }
    this.bar.text = busy ? "$(sync~spin) F2WP" : `${{ ok: "$(check)", warning: "$(warning)", error: "$(error)" }[level]} F2WP`;
    this.bar.tooltip = busy ? "F2WP : traitement en cours" : `F2WP : ${report ? summary(report.diagnostics) : "pas encore vérifié"}`;
    this.bar.show();
  }
}

const size = (n: number) => n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} Ko` : `${(n / 1e6).toFixed(1).replace(".", ",")} Mo`;
