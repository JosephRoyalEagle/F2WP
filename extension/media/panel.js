const vscode = acquireVsCodeApi();
const $ = id => document.getElementById(id);
const form = $("form");

document.addEventListener("click", e => {
  const b = e.target.closest("[data-action]");
  if (b) vscode.postMessage({ type: b.dataset.action });
});
$("select").addEventListener("change", e => vscode.postMessage({ type: "select", root: e.target.value }));
form.addEventListener("submit", e => { e.preventDefault(); document.activeElement?.blur(); });
form.addEventListener("change", e => { refused(); vscode.postMessage({ type: "set", key: e.target.name, value: e.target.value }); });

function refused(key, text = "") {
  for (const f of form.elements) f.setAttribute("aria-invalid", String(f.name === key));
  if (key) form.elements[key].closest("label").after($("problem"));
  $("problem").textContent = text;
  $("problem").hidden = !text;
}

let shown;
function render(s) {
  $("empty").hidden = s.projects.length > 0;
  $("project").hidden = !s.projects.length;
  if (!s.projects.length) return;
  $("chooser").hidden = s.projects.length < 2;
  $("select").replaceChildren(...s.projects.map(p => new Option(p.label, p.root, false, p.root === s.current)));

  const status = $("status");
  status.textContent = s.busy === "export" ? "Export en cours…" : s.busy ? "Vérification…" : s.status?.text ?? "Pas encore vérifié";
  status.dataset.level = s.busy ? "" : s.status?.level ?? "";
  status.disabled = !!s.busy || !s.status || s.status.level === "ok";
  $("detail").textContent = s.detail ?? "";
  $("detail").hidden = !s.detail;
  $("export").disabled = s.busy === "export" || !s.trusted;
  $("untrusted").hidden = s.trusted;
  $("rules").hidden = s.rules;

  form.hidden = !s.settings;
  $("broken").hidden = !!s.settings;
  // Ne pas écraser la saisie en cours ; après un changement de projet, tout relire.
  const other = shown !== s.current;
  if (other) refused();
  shown = s.current;
  if (s.settings) for (const f of form.elements) if (other || (f !== document.activeElement && f.getAttribute("aria-invalid") !== "true")) f.value = s.settings[f.name];

  $("last").hidden = !s.last;
  if (!s.last) return;
  $("when").textContent = s.last.date + (s.last.forced ? ", malgré des erreurs : contenu peut-être incomplet" : "");
  $("files").replaceChildren(...s.last.files.map(f => {
    const li = document.createElement("li"), info = document.createElement("span");
    info.textContent = `${f.role}, ${f.size}`;
    li.append(f.name, info);
    return li;
  }));
}

addEventListener("message", ({ data }) => {
  if (data.type === "state") render(data.state);
  if (data.type === "refused") refused(data.key, data.text);
});
vscode.postMessage({ type: "ready" });
