export default function Contact() {
  return (
    <main className="section">
      <title>Contact | Maison Lin</title>
      <div className="container" style={{ maxWidth: 640 }}>
        <h1>Contact</h1>
        <p>12 rue des Tilleuls, Rouen<br />du lundi au vendredi</p>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}><a href="mailto:bonjour@example.com">bonjour@example.com</a><a href="tel:+33200000000">02 00 00 00 00</a></div>
      </div>
    </main>
  );
}
