import { lazy, Suspense } from "react";
import { createBrowserRouter } from "react-router";
import { Layout } from "./components/Layout";
import { Home } from "./pages/Home";
const About = lazy(() => import("./pages/About"));

export const router = createBrowserRouter([
  {
    path: "/",
    element: <Layout />,
    children: [
      { index: true, Component: Home, handle: { title: "Accueil" } },
      { path: "about", element: <Suspense fallback={null}><About /></Suspense>, handle: { title: "La maison", description: "Une torréfaction artisanale." } },
    ],
  },
]);
