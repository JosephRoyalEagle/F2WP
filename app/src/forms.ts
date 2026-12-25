/**
 * Formulaires envoyés par WhatsApp ou par e-mail, sans serveur : le projet indique le destinataire
 * dans un attribut, et le thème fournit le script d'envoi (wordpress/form-script.ts).
 * Travaille sur l'IR : valable pour tous les frameworks.
 */
import { isElement, type IRElement, type IRNode } from "./ir.ts";
import type { Diagnostics } from "./diagnostics.ts";

export const WHATSAPP = "data-f2wp-whatsapp", EMAIL = "data-f2wp-email";
export const hasChannel = (names: Iterable<string>) => [...names].some(n => n === WHATSAPP || n === EMAIL);

/** Dans un tel formulaire, le script du thème remplace la saisie, la vérification et l'envoi. Le reste est perdu et doit être signalé. */
export const replacedByForm = (event: string, names: Iterable<string>) =>
  /^(submit|change|input|beforeinput|focus|blur|invalid|model)$/.test(event) || (event === "click" && hasChannel(names));

/** Vérifie les destinataires et les champs. Renvoie vrai si le thème doit contenir le script d'envoi. */
export function prepareForms(nodes: IRNode[], diag: Diagnostics): boolean {
  let used = false;
  const recipient = (e: IRElement) => {
    const number = e.attrs[WHATSAPP], email = e.attrs[EMAIL];
    if (number !== undefined) {
      const digits = number.replace(/^\s*(\+|00)/, "").replace(/[\s().-]/g, "");
      if (/^[1-9]\d{7,14}$/.test(digits)) e.attrs[WHATSAPP] = digits;
      else diag.add("error", "FORM_RECIPIENT", `Numéro WhatsApp invalide : « ${number} ».`, e.loc, `Écrire le numéro avec l'indicatif du pays : ${WHATSAPP}="2250700000000".`);
    }
    if (email !== undefined) {
      if (/^[^\s@?&,;:<>"]+@[^\s@?&,;:<>"]+\.[^\s@?&,;:<>".]+$/.test(email.trim())) e.attrs[EMAIL] = email.trim();
      else diag.add("error", "FORM_RECIPIENT", `Adresse e-mail invalide : « ${email} ».`, e.loc, `Écrire une seule adresse : ${EMAIL}="contact@exemple.com".`);
    }
    if (number !== undefined && email !== undefined) diag.add("error", "FORM_RECIPIENT", "Deux destinataires sur le même élément.", e.loc, "En garder un sur <form> et mettre l'autre sur un second <button type=\"button\">.");
  };
  const labels = new Set<string>();
  const collect = (list: IRNode[]) => { for (const n of list) if ("children" in n) { if (isElement(n) && n.tag === "label" && n.attrs.for) labels.add(n.attrs.for); collect(n.children); } };
  const walk = (list: IRNode[], form: boolean, label: boolean) => {
    for (const n of list) {
      if (!("children" in n)) continue;
      if (!isElement(n)) { walk(n.children, form, label); continue; }
      const { tag, attrs } = n, own = hasChannel(Object.keys(attrs));
      if (tag === "form") {
        if (own) {
          used = true; recipient(n);
          diag.add("info", "FORM_SENT", `Formulaire envoyé par ${WHATSAPP in attrs ? "WhatsApp" : "e-mail"} : les champs sont vérifiés par le navigateur (required, type, maxlength), pas par le code du projet.`, n.loc);
        }
        walk(n.children, own, false);
        continue;
      }
      if (own) {
        if (form && tag === "button") recipient(n);
        else diag.add("error", "FORM_RECIPIENT", `${WHATSAPP in attrs ? WHATSAPP : EMAIL} n'a pas d'effet sur ce <${tag}>.`, n.loc, "Le placer sur <form>, puis au besoin sur un <button> de ce formulaire.");
      }
      if (form && /^(input|select|textarea|button)$/.test(tag)) {
        const type = (attrs.type ?? "").toLowerCase(), sends = (tag === "button" && !/^(button|reset)$/.test(type)) || /^(submit|image)$/.test(type);
        if ("disabled" in attrs && (sends || own)) diag.add("warning", "FORM_FIELD", "Le bouton d'envoi est désactivé à l'état initial : il le restera dans WordPress.", n.loc, "Retirer disabled : les champs obligatoires sont vérifiés à l'envoi.");
        if (tag === "input" && /^(file|password|hidden)$/.test(type)) diag.add("warning", "FORM_FIELD", `Un champ de type « ${type} » n'est pas transmis.`, n.loc);
        else if (tag !== "button" && !/^(submit|image|button|reset)$/.test(type) && !label && !labels.has(attrs.id ?? "") && !attrs["aria-label"] && !attrs.placeholder && !attrs.name)
          diag.add("warning", "FORM_FIELD", "Champ sans étiquette ni nom : sa valeur n'est pas transmise.", n.loc, "Ajouter un <label> ou un attribut name.");
      }
      walk(n.children, form, label || tag === "label");
    }
  };
  collect(nodes);
  walk(nodes, false, false);
  return used;
}
