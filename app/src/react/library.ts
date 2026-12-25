/** Équivalents statiques de React, React Router et clsx. Une fonction absente d'ici est refusée si le rendu en dépend. */
import { Closure, invoke, member, Native, NotStatic } from "../frontend/evaluate.ts";
import { classes } from "../frontend/html.ts";
import { Fragment, HostComponent, JsxNode, noop, type Props } from "./jsx.ts";
import type { ReactRenderer } from "./render.ts";

/** createContext() : la valeur courante est tenue par le moteur de rendu. */
export class Context {
  readonly fallback: unknown; readonly Provider: HostComponent; readonly Consumer: HostComponent;
  constructor(fallback: unknown, r: ReactRenderer) {
    this.fallback = fallback;
    this.Provider = new HostComponent(p => r.provide(this, p.value, () => r.render(p.children)));
    this.Consumer = new HostComponent(p => r.render(invoke(p.children, [r.context(this)])));
  }
}

const native = (f: (...a: never[]) => unknown) => new Native(f as (...a: unknown[]) => unknown);
const initial = (v: unknown) => v instanceof Closure || v instanceof Native ? invoke(v, []) : v;
const flat = (v: unknown): unknown[] => Array.isArray(v) ? v.flatMap(flat) : v === null || v === undefined || typeof v === "boolean" ? [] : [v];

export function libraries(r: ReactRenderer): (spec: string, name: string) => unknown {
  let ids = 0;
  const through = new HostComponent(p => r.render(p.children));
  const unavailable = (name: string, why: string) => native(() => { throw new NotStatic(`${name}() ${why}`); });
  const element = (type: unknown, props: unknown, ...children: unknown[]) => {
    const { key: _k, ref: _r, ...rest } = (props ?? {}) as Props;
    if (children.length) rest.children = children.length === 1 ? children[0] : children;
    return new JsxNode(type, typeof type === "string" ? type : "Component", rest, r.here);
  };

  const react: Record<string, unknown> = {
    Fragment, StrictMode: through, Suspense: through, Profiler: through,
    useState: native((v: unknown) => [initial(v), noop]),
    useReducer: native((_f: unknown, v: unknown, init: unknown) => [init ? invoke(init, [v]) : v, noop]),
    useRef: native((v: unknown) => ({ current: v })), createRef: native(() => ({ current: null })),
    useMemo: native((f: unknown) => invoke(f, [])), useCallback: native((f: unknown) => f),
    useContext: native((c: unknown) => r.context(c)), use: native((c: unknown) => r.context(c)),
    useId: native(() => `f2wp-id-${++ids}`),
    useTransition: native(() => [false, noop]), useDeferredValue: native((v: unknown) => v),
    useSyncExternalStore: native((_s: unknown, get: unknown, server: unknown) => invoke(server ?? get, [])),
    useEffect: noop, useLayoutEffect: noop, useInsertionEffect: noop, useImperativeHandle: noop, useDebugValue: noop,
    memo: native((c: unknown) => c), forwardRef: native((c: unknown) => c),
    lazy: native((f: unknown) => { let c: unknown; return new HostComponent((p, n) => { c ??= r.lazy(f); return r.render(new JsxNode(c, n.name, p, n.loc)); }); }),
    createContext: native((v: unknown) => new Context(v, r)),
    createElement: native(element as never),
    cloneElement: native((n: JsxNode, props: Props, ...children: unknown[]) => new JsxNode(n.type, n.name, { ...n.props, ...props, ...(children.length ? { children } : {}) }, n.loc)),
    isValidElement: native((v: unknown) => v instanceof JsxNode),
    Children: {
      map: native((c: unknown, f: unknown) => flat(c).map((x, i) => invoke(f, [x, i]))), toArray: native((c: unknown) => flat(c)),
      count: native((c: unknown) => flat(c).length), only: native((c: unknown) => c),
    },
  };

  const link = (p: Props, n: JsxNode, nav: boolean) => {
    const { to, className, style, children, end: _e, caseSensitive: _c, replace: _r, state: _s, reloadDocument: _d, preventScrollReset: _p, relative: _l, viewTransition: _v, prefetch: _f, ...rest } = p;
    const state = (isActive: boolean) => ({ isActive, isPending: false, isTransitioning: false });
    const at = (v: unknown, on: boolean) => v instanceof Closure || v instanceof Native ? invoke(v, [state(on)]) : v;
    let cls = classes(nav ? at(className, false) : className);
    if (nav) {
      const base = cls.split(" ");
      const on = typeof className === "string" || className === undefined ? ["active"] : classes(at(className, true)).split(" ").filter(c => c && !base.includes(c));
      if (on.length) cls = `${cls} ${r.active.mark(on)}`.trim();
    }
    return r.html("a", { ...rest, className: cls || undefined, style: nav ? at(style, false) : style, href: r.href(to) }, nav ? at(children, false) : children, n);
  };
  const router: Record<string, unknown> = {
    BrowserRouter: through, HashRouter: through, MemoryRouter: through,
    Link: new HostComponent((p, n) => link(p, n, false)), NavLink: new HostComponent((p, n) => link(p, n, true)),
    Outlet: new HostComponent((p, n) => r.outletAt(p, n)),
    Routes: new HostComponent((p, n) => r.routes(r.routeElements(p.children), n.loc)),
    Route: new HostComponent(() => { throw new NotStatic("<Route> doit être placé dans <Routes>"); }),
    RouterProvider: new HostComponent((p, n) => r.routes(r.routeObjects(member(p.router, "routes")), n.loc)),
    Navigate: new HostComponent(() => []), ScrollRestoration: new HostComponent(() => []),
    createBrowserRouter: native((routes: unknown) => ({ routes })), createHashRouter: native((routes: unknown) => ({ routes })), createMemoryRouter: native((routes: unknown) => ({ routes })),
    createRoutesFromElements: native((e: unknown) => r.routeElements(e)), createRoutesFromChildren: native((e: unknown) => r.routeElements(e)),
    useRoutes: native((routes: unknown) => new JsxNode(new HostComponent((_p, n) => r.routes(r.routeObjects(routes), n.loc)), "Routes", {}, r.here)),
    useOutlet: native(() => new JsxNode(router.Outlet, "Outlet", {}, r.here)),
    useOutletContext: native(() => r.outletContext),
    useNavigate: native(() => noop),
    useLocation: native(() => {
      if (r.path === undefined) throw new NotStatic("useLocation() change selon la page et ne peut pas servir dans une zone partagée ; pour le lien actif, utiliser <NavLink>");
      return { pathname: r.path, search: "", hash: "", state: null, key: "default" };
    }),
    useParams: native(() => { if (r.path === undefined) throw new NotStatic("useParams() change selon la page et ne peut pas servir dans une zone partagée"); return r.params; }),
    useSearchParams: unavailable("useSearchParams", "dépend de l'adresse visitée"),
    useLoaderData: unavailable("useLoaderData", "dépend d'un chargement : placer les données dans un fichier local"),
  };
  const clsx: Record<string, unknown> = { clsx: native((...a: unknown[]) => classes(a)) };
  clsx.default = clsx.clsx;
  react.default = react;

  const table: Record<string, Record<string, unknown>> = {
    react, "react-router-dom": router, "react-router": router, "react-router/dom": router, clsx, classnames: clsx,
    "react-dom/client": { createRoot: noop, hydrateRoot: noop }, "react-dom": { createPortal: native((c: unknown) => c) },
  };
  return (spec, name) => {
    const lib = table[spec];
    if (!lib) return undefined;
    if (name === "*") return lib;
    return lib[name] ?? new NotStatic(`« ${name} » (${spec}) n'a pas d'équivalent statique`);
  };
}
