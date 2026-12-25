import clsx from "clsx";
import { Link, NavLink, Outlet } from "react-router";
import { useShop } from "../shop";

const links = [{ to: "/", label: "Accueil" }, { to: "/about", label: "La maison" }];

function Header() {
  const { name } = useShop();
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
        <Link to="/" className="text-xl font-bold text-brand">{name}</Link>
        <nav className="flex items-center gap-6 text-sm">
          {links.map(l => (
            <NavLink key={l.to} to={l.to} end className={({ isActive }) => clsx("py-1 hover:text-brand", isActive ? "font-semibold text-brand" : "text-slate-600")}>{l.label}</NavLink>
          ))}
        </nav>
      </div>
    </header>
  );
}

function Footer() {
  const { name, city } = useShop();
  return <footer className="bg-brand py-8 text-center text-sm text-white">© {new Date().getFullYear()} {name}, {city}</footer>;
}

export const Layout = () => (
  <div className="flex min-h-screen flex-col bg-sand text-slate-800">
    <Header />
    <Outlet />
    <Footer />
  </div>
);
