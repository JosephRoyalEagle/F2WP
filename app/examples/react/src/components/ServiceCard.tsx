import { Link } from "react-router-dom";
import type { Service } from "@/data/services";
import styles from "./ServiceCard.module.css";

export function ServiceCard({ service, highlighted = false }: { service: Service; highlighted?: boolean }) {
  return (
    <article className={[styles.card, highlighted && styles.highlighted].filter(Boolean).join(" ")}>
      <img src={service.image} alt={service.title} />
      <h3>{service.title}</h3>
      <p>{service.text}</p>
      <div className={styles.price}>Dès {service.price} €</div>
      <Link to="/contact" className={styles.more}>En savoir plus</Link>
    </article>
  );
}
