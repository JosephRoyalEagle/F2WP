import { useShop } from "../shop";

export default function About() {
  const { hours } = useShop();
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-16">
      <h1 className="mb-4 text-3xl font-bold">La maison</h1>
      <p className="mb-6">Nous torréfions par petites quantités, <strong>chaque lundi</strong>.</p>
      <ul className="mb-8 list-disc pl-5">{hours.map(h => <li key={h}>{h}</li>)}</ul>
      <details className="rounded-lg bg-white p-4"><summary className="cursor-pointer font-semibold">Peut-on visiter ?</summary><p className="mt-2">Oui, sur rendez-vous.</p></details>
    </main>
  );
}
