import { Link } from "react-router-dom";
import salon from "@/assets/images/salon.png";
import Hero from "@/components/Hero";
import { ServiceCard } from "@/components/ServiceCard";
import { services } from "@/data/services";
import styles from "./Home.module.css";

export default function Home() {
  return (
    <main>
      <Hero
        title="Le lin, simplement"
        image={salon}
        actions={
          <>
            <Link to="/contact" className="btn">Nous écrire</Link>
            <Link to="/services" className="btn btn--ghost">Nos créations</Link>
          </>
        }
      >
        Du linge de maison durable, tissé et cousu en France.
      </Hero>
      <section className="section">
        <div className="container">
          <h2>Nos <em>créations</em></h2>
          <div className={styles.cards}>
            {services.map((s, i) => <ServiceCard key={s.title} service={s} highlighted={i === 1} />)}
          </div>
        </div>
      </section>
      <section className={`section ${styles.band}`}>
        <div className="container">
          <blockquote className={styles.quote}><p>Des draps qui s'améliorent à chaque lavage.</p><cite className={styles.author}>Claire M.</cite></blockquote>
        </div>
      </section>
    </main>
  );
}
