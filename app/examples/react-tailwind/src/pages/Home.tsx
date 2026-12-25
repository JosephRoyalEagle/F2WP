import { useState } from "react";
import { Link } from "react-router";
import salon from "../assets/salon.png";
import { Card } from "../components/Card";

const coffees = [
  { name: "Éthiopie", note: "Floral et léger", price: 9.5 },
  { name: "Colombie", note: "Rond, notes de cacao", price: 8 },
  { name: "Pérou", note: "Doux et équilibré", price: 8.5 },
];

export function Home() {
  const [favorite] = useState(1);
  return (
    <main className="flex-1">
      <section className="mx-auto grid max-w-5xl items-center gap-10 px-6 py-16 md:grid-cols-2">
        <div className="space-y-5">
          <span className="inline-block rounded-full bg-white px-3 py-1 text-xs font-semibold tracking-wide text-brand uppercase">Torréfié ici</span>
          <h1 className="text-4xl leading-tight font-bold md:text-5xl">Un café <em className="text-brand">franc</em>, sans détour</h1>
          <p className="text-lg text-slate-600">Trois origines, une torréfaction par semaine.</p>
          <div className="flex gap-3">
            <Link to="/about" className="btn bg-brand text-white hover:opacity-90">Nous découvrir</Link>
            <a href="#cafes" className="btn border border-brand text-brand">Voir les cafés</a>
          </div>
        </div>
        <img src={salon} alt="Le comptoir" className="h-72 w-full rounded-2xl object-cover" />
      </section>
      <section id="cafes" className="mx-auto max-w-5xl px-6 pb-16">
        <h2 className="mb-6 text-2xl font-bold">Nos cafés</h2>
        <div className="grid gap-6 md:grid-cols-3">
          {coffees.map((c, i) => (
            <Card key={c.name} title={c.name} tone={i === favorite ? "dark" : "light"}>
              <p>{c.note}</p>
              <p className="mt-3 font-semibold">{c.price.toFixed(2)} €</p>
            </Card>
          ))}
        </div>
      </section>
    </main>
  );
}
