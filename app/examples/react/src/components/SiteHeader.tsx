import { Link, NavLink } from "react-router-dom";
import logo from "@/assets/images/logo.svg";
import styles from "./SiteHeader.module.css";

export default function SiteHeader() {
  return (
    <header className={styles.header}>
      <div className={`container ${styles.bar}`}>
        <Link to="/"><img src={logo} alt="Maison Lin" width={150} height={36} /></Link>
        <nav className={styles.links} aria-label="Menu principal">
          <NavLink to="/" end>Accueil</NavLink>
          <NavLink to="/services">Services</NavLink>
          <NavLink to="/contact" className={({ isActive }) => (isActive ? `${styles.cta} ${styles.current}` : styles.cta)}>Contact</NavLink>
        </nav>
      </div>
    </header>
  );
}
