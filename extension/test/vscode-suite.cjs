const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vscode = require("vscode");

const root = fs.realpathSync(process.env.F2WP_TEST_ROOT), react = path.join(root, "react"), svelte = path.join(root, "svelte");
const until = async (what, f) => { for (const end = Date.now() + 15_000; Date.now() < end; await new Promise(r => setTimeout(r, 50))) { const v = await f(); if (v) return v; } throw new Error(`Délai dépassé : ${what}`); };
const problems = f => vscode.languages.getDiagnostics(vscode.Uri.file(f)).filter(d => d.source === "F2WP");
const wpress = dir => fs.existsSync(dir) && fs.readdirSync(dir).find(f => f.endsWith(".wpress"));

const tests = {
  "s'active et enregistre ses commandes": async () => {
    const e = vscode.extensions.getExtension("JosephRoyalEagle.f2wp");
    await e.activate();
    const all = await vscode.commands.getCommands(true);
    for (const c of ["export", "check", "init", "rules", "standard"]) assert.ok(all.includes(`f2wp.${c}`), c);
  },
  "souligne une erreur à l'enregistrement, puis l'efface": async () => {
    const doc = await vscode.workspace.openTextDocument(path.join(react, "f2wp.config.json"));
    const editor = await vscode.window.showTextDocument(doc);
    const text = doc.getText(), replace = t => editor.edit(b => b.replace(new vscode.Range(0, 0, doc.lineCount, 0), t));
    await replace(text.replace(/"slug": "[^"]+"/, '"slug": "Pas Bon"')); await doc.save();
    const [d] = await until("diagnostic", () => { const p = problems(doc.uri.fsPath).filter(x => x.code === "CONFIG_INVALID"); return p.length && p; });
    assert.equal(d.severity, vscode.DiagnosticSeverity.Error);
    await replace(text); await doc.save();
    await until("diagnostic effacé", () => !problems(doc.uri.fsPath).length);
  },
  "place l'erreur sur la bonne ligne du code": async () => {
    const pages = await vscode.workspace.findFiles("react/src/**/*.css"), file = pages[0].fsPath;
    const before = fs.readFileSync(file, "utf8"), doc = await vscode.workspace.openTextDocument(file), editor = await vscode.window.showTextDocument(doc);
    const n = doc.lineCount;
    await editor.edit(b => b.insert(new vscode.Position(n, 0), "\n.f2wp-test {\n  background: url(./absente.png);\n}\n")); await doc.save();
    const p = await until("ressource absente", () => problems(file).find(x => x.code === "ASSET_MISSING"));
    assert.equal(doc.getText(p.range), "background: url(./absente.png);");
    fs.writeFileSync(file, before);
    await vscode.commands.executeCommand("workbench.action.files.revert");
  },
  "exporte le site": async () => {
    void vscode.commands.executeCommand("f2wp.export");
    await until("fichier .wpress", () => wpress(path.join(react, ".output")));
    await until("thème et rapport, écrits après le .wpress", () => fs.readdirSync(path.join(react, ".output")).length === 3);
  },
  "prépare un projet sans configuration": async () => {
    void vscode.commands.executeCommand("f2wp.init");
    const c = await until("configuration", () => fs.existsSync(path.join(svelte, "f2wp.config.json")) && fs.readFileSync(path.join(svelte, "f2wp.config.json"), "utf8"));
    assert.equal(JSON.parse(c).standard, "1.0");
    await until("règles", () => ["F2WP.md", "AGENTS.md", "CLAUDE.md"].every(f => fs.existsSync(path.join(svelte, f))));
    await new Promise(r => setTimeout(r, 1000)); // ouverture du panneau et vérification
    void vscode.commands.executeCommand("f2wp.export");
    await until("export du nouveau projet", () => wpress(path.join(svelte, ".output")));
  },
};

exports.run = async () => {
  let failed = 0;
  for (const [name, f] of Object.entries(tests)) try { await f(); console.log(`✔ ${name}`); } catch (e) { failed++; console.log(`✖ ${name}\n  | ${String(e.stack).replace(/\n/g, "\n  | ")}`); }
  if (failed) throw new Error(`F2WP : ${failed} test(s) en échec`);
};
