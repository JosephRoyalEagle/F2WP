import { Link } from "react-router-dom";
import { faq, services } from "@/data/services";
import styles from "./Services.module.css";

export default function Services() {
  return (
    <main className="section">
      <title>Services | Maison Lin</title>
      <meta name="description" content="Draps, rideaux et nappes sur mesure." />
      <div className="container">
        <h1>Services</h1>
        <p>Tout est fait à la commande. <strong>Devis gratuit</strong>, <Link to="/contact">écrivez-nous</Link>.</p>
        <ul className={styles.checks}>{services.map(s => <li key={s.title}>{s.title}, dès {s.price} €</li>)}</ul>
        <Link to="/contact" className={styles.tile}><h3>Un projet ?</h3><p>Parlons-en autour d'un café.</p></Link>
        <h2 id="faq">Questions fréquentes</h2>
        {faq.map(f => (
          <details key={f.q} className={styles.faq}><summary className={styles.question}>{f.q}</summary><p>{f.a}</p></details>
        ))}
        <table className={styles.rates}>
          <thead><tr><th>Pièce</th><th>Délai</th></tr></thead>
          <tbody><tr><td>Draps</td><td>2 semaines</td></tr><tr><td>Rideaux</td><td>3 semaines</td></tr></tbody>
        </table>
      </div>
    </main>
  );
}
