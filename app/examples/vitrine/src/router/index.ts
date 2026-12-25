import { createRouter, createWebHistory } from "vue-router";
import Home from "../pages/Home.vue";
export default createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", name: "home", component: Home, meta: { title: "Accueil", description: "Architecture intérieure sur mesure." } },
    { path: "/services", name: "services", component: () => import("../pages/Services.vue"), meta: { title: "Services" } },
    { path: "/contact", name: "contact", component: () => import("../pages/Contact.vue"), meta: { title: "Contact" } },
  ],
});
