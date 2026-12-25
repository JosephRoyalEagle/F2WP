/** Lance vscode-suite.cjs dans le VS Code installé, avec un profil vide et un projet temporaire. Argument facultatif : dossier de l'extension à tester. */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const here = import.meta.dirname, ext = path.resolve(process.argv[2] ?? path.join(here, ".."));
const exe = process.env.VSCODE_PATH ?? { darwin: "/Applications/Visual Studio Code.app/Contents/MacOS/Code", win32: path.join(process.env.LOCALAPPDATA ?? "", "Programs/Microsoft VS Code/Code.exe") }[process.platform] ?? "/usr/share/code/code";
if (!fs.existsSync(exe)) { console.error(`VS Code introuvable : ${exe}. Indiquer son chemin dans VSCODE_PATH.`); process.exit(2); }
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "f2wp-vsc-")));
for (const name of ["react", "svelte"]) fs.cpSync(path.join(here, "../../app/examples", name), path.join(tmp, "w", name), { recursive: true, filter: f => !/[\\/](node_modules|dist|build|\.svelte-kit|\.output)$/.test(f) });
fs.rmSync(path.join(tmp, "w/svelte/f2wp.config.json"));
const env = { ...process.env, F2WP_TEST_ROOT: path.join(tmp, "w") };
for (const k of Object.keys(env)) if (/^(VSCODE_(?!PATH)|ELECTRON_)/.test(k)) delete env[k];
const r = spawnSync(exe, [path.join(tmp, "w"), `--extensionDevelopmentPath=${ext}`, `--extensionTestsPath=${path.join(here, "vscode-suite.cjs")}`, `--user-data-dir=${path.join(tmp, "u")}`, `--extensions-dir=${path.join(tmp, "e")}`, "--disable-workspace-trust", "--skip-welcome", "--skip-release-notes", "--disable-gpu"], { env, encoding: "utf8", timeout: 90_000 });
const out = r.stdout + r.stderr;
console.log(out.split("\n").filter(l => /^(✔|✖|  \|)/.test(l)).join("\n") || out);
fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
process.exit(r.status ?? 1);
