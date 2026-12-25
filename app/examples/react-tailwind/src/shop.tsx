import { createContext, useContext, type ReactNode } from "react";
const shop = { name: "Café Nord", city: "Lille", hours: ["Mardi au samedi", "8 h à 18 h"] };
const ShopContext = createContext(shop);
export const ShopProvider = ({ children }: { children: ReactNode }) => <ShopContext.Provider value={shop}>{children}</ShopContext.Provider>;
export const useShop = () => useContext(ShopContext);
