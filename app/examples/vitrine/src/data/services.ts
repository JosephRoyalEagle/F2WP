import living from "@/assets/images/salon.png";
import office from "@/assets/images/bureau.png";
export interface Service { title: string; text: string; price: number; image: string }
export const services: Service[] = [
  { title: "Conseil", text: "Un regard d'expert sur vos espaces.", price: 290, image: living },
  { title: "Conception", text: "Plans, matières et mobilier sur mesure.", price: 1800, image: office },
  { title: "Suivi de chantier", text: "Nous coordonnons les artisans.", price: 2400, image: living },
];
export const faq = [
  { q: "Travaillez-vous partout en France ?", a: "Oui, avec des artisans locaux." },
  { q: "Quels sont vos délais ?", a: "Comptez six à dix semaines." },
];
