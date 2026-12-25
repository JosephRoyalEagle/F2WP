import { Link } from "react-router-dom";
import styles from "./SiteFooter.module.css";

export default function SiteFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className={styles.footer}>
      <div className={`container ${styles.foot}`}>
        <p>© {year} Maison Lin</p>
        <ul className={styles.links}>
          <li><Link to="/services">Services</Link></li>
          <li><a href="https://example.com" target="_blank" rel="noopener">Instagram</a></li>
        </ul>
      </div>
    </footer>
  );
}
