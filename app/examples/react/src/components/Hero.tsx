import type { ReactNode } from "react";
import styles from "./Hero.module.css";

interface Props { title: string; image: string; eyebrow?: string; actions?: ReactNode; children: ReactNode }

export default function Hero({ title, image, eyebrow = "Atelier", actions, children }: Props) {
  return (
    <section className={styles.hero}>
      <div className={`container ${styles.grid}`}>
        <div>
          <span className={styles.eyebrow}>{eyebrow}</span>
          <h1>{title}</h1>
          <p className={styles.lead}>{children}</p>
          {actions && <div className={styles.actions}>{actions}</div>}
        </div>
        <img className={styles.visual} src={image} alt="Salon lumineux" />
      </div>
    </section>
  );
}
