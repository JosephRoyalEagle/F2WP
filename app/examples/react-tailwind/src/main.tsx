import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
import "./index.css";
import { router } from "./router";
import { ShopProvider } from "./shop";

createRoot(document.getElementById("root")!).render(<ShopProvider><RouterProvider router={router} /></ShopProvider>);
