import { works } from "$lib/data";
export function load() {
  return { rows: works.map(w => ({ name: w.title, price: `${w.price} €` })), faq: [{ q: "Quel bois utilisez-vous ?", a: "Du chêne et du frêne français." }, { q: "Livrez-vous ?", a: "Oui, dans toute la région." }] };
}
