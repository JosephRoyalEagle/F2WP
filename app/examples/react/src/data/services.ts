import living from "@/assets/images/salon.png";
import office from "@/assets/images/bureau.png";
export interface Service { title: string; text: string; price: number; image: string }
export const services: Service[] = [
  { title: "Draps", text: "Lin lavé, doux dès la première nuit.", price: 120, image: living },
  { title: "Rideaux", text: "Coupés et cousus à vos mesures.", price: 180, image: office },
  { title: "Nappes", text: "Teintes naturelles, tissage serré.", price: 60, image: living },
];
export const faq = [
  { q: "D'où vient le lin ?", a: "De Normandie, à moins de 200 km de l'atelier." },
  { q: "Quels sont vos délais ?", a: "Comptez deux à trois semaines." },
];
