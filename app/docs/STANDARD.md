# Standard F2WP 1.0

Règles à suivre pour qu'un site Vue 3, React ou Svelte devienne un site WordPress modifiable dans Gutenberg.
Vérification : l'extension VS Code, ou `npm run f2wp -- check <projet>`. Une **erreur** bloque l'export ; un **avertissement** signale un contenu moins modifiable ou une interaction perdue.

## Le principe

F2WP lit le code sans l'exécuter. **Tout le contenu doit donc être connu à la conversion** : texte du composant, constantes, props, ou fichier de données local. Rien ne vient d'une API.

## Configuration

`f2wp.config.json`, à la racine du projet :

```json
{ "standard": "1.0", "name": "Atelier Lumen", "slug": "atelier-lumen", "description": "Studio d'architecture" }
```

Champs facultatifs :

| Champ | Rôle |
|---|---|
| `framework` | `"vue"`, `"react"` ou `"svelte"` ; reconnu d'après `package.json` par défaut |
| `entry` | fichier d'entrée (`src/main.ts` avec Vue et Svelte ; `src/main.tsx`, `src/main.jsx` ou `src/index.*` avec React) |
| `mobileMenu` | `"mobile"` : bouton de menu WordPress sous 600 px, par défaut ; `"never"` : menu toujours visible |
| `app`, `router`, `pages` | Vue seulement : chemins de `App.vue`, du routeur et des pages |

## Image du thème

C'est l'image affichée dans **Apparence → Thèmes**. Placer une capture du site à la racine du projet, à côté de `package.json` :

```
mon-site/
├── f2wp.config.json
├── package.json
├── screenshot.png     l'image du thème
└── src/
```

- Nom exact, en minuscules : `screenshot.png`, `screenshot.jpg`, `screenshot.jpeg` ou `screenshot.webp`.
- Taille conseillée : 1200 × 900 pixels.
- Sans ce fichier, F2WP prend la première photo du site (PNG, JPEG ou WebP) d'au moins 600 px de large. S'il n'y en a pas, le thème n'a pas d'image.

## Règles communes

| Sujet | Règle |
|---|---|
| Données | constantes ou fichiers `.ts` / `.js` / `.json` locaux |
| Pages | une route par page, dont `/`. Pas de route dynamique (`:id`) |
| Styles | CSS, Sass, Tailwind 3 ou 4, Bootstrap 5 ([détails](#sass-tailwind-et-bootstrap)). Ni Less, ni Stylus |
| Images | importées depuis `src/assets`, ou placées dans `public` (`static` avec SvelteKit) |
| Alias | `@/` et `~/` désignent `src/`. Avec Svelte : `$lib` et `#lib` |
| Bibliothèques | aucun composant d'interface externe (Vuetify, MUI, React-Bootstrap, icônes en composants…) |

## Vue

```
index.html                langue du site, Google Fonts
src/main.ts               imports des CSS globaux
src/App.vue               en-tête, <RouterView />, pied de page
src/router/index.ts       routes (sinon : un fichier de src/pages = une page)
src/pages/  src/components/  src/data/  src/assets/  public/
```

- Composants en `<script setup>`, avec `defineProps` typé dans le même fichier.
- Tableau `routes` statique. Titre dans `meta.title`, description dans `meta.description`.
- Une seule mise en page, `App.vue`.
- `<style scoped>` accepté ; pas de `<style module>` ni de `v-bind()` dans le CSS.
- `v-for`, `v-if`, `v-show`, slots, `:class`, `:style` et `computed` sont résolus à la conversion.

## React

```
index.html                langue du site, Google Fonts
src/main.tsx              createRoot(…).render(<App />), imports des CSS globaux
src/components/Layout.tsx en-tête, <Outlet />, pied de page
src/pages/  src/components/  src/data/  src/assets/  public/
```

L'organisation des dossiers est libre : F2WP part du fichier d'entrée et suit les imports.

```tsx
<Routes>
  <Route element={<Layout />}>
    <Route index element={<Home />} handle={{ title: "Accueil", description: "…" }} />
    <Route path="services" element={<Services />} />
  </Route>
</Routes>
```

| Sujet | Accepté | Refusé |
|---|---|---|
| Composants | fonctions, `memo`, `forwardRef`, `lazy` | classes |
| Routes | React Router 6.4 et 7 : `<Routes>`, `createBrowserRouter`, `useRoutes`, un seul groupe de routes | `loader`, `useParams`, `useSearchParams` |
| Titre de page | `handle.title` sur la route, ou `<title>` dans la page (de même pour la description) | `document.title` : ignoré |
| Hooks | `useState`, `useReducer`, `useMemo`, `useRef`, `useContext`, `useId`, hooks du projet | données chargées dans `useEffect` |
| Styles | CSS global, **CSS Modules**, attribut `style`, `clsx`, `classnames` | styled-components, Emotion, `tailwind-merge` |
| Icônes | fichier SVG et `<img>` | `react-icons`, `lucide-react`, SVG importé comme composant |

- **Placer toutes les pages dans la même mise en page.** Sinon l'en-tête et le pied de page sont recopiés dans chaque page (avertissement `LAYOUT`).
- **Utiliser `<NavLink>` pour le menu** : son style actif, par `.active` ou par fonction, est conservé dans WordPress.
- Sans routeur, le site devient une page unique ; l'en-tête et le pied de page sont séparés s'ils utilisent `<header>`, `<nav>` et `<footer>`.
- Next.js, Gatsby, Remix et React Router en mode framework ne sont pas pris en charge.

## Svelte

Svelte 5 (runes, snippets) et la syntaxe de Svelte 4 sont acceptés. Pour un site de plusieurs pages, utiliser **SvelteKit** :

```
src/app.html                    langue du site, Google Fonts
src/routes/+layout.svelte       en-tête, {@render children()}, pied de page, imports des CSS globaux
src/routes/+page.svelte         accueil
src/routes/services/+page.svelte
src/lib/  static/
```

| Sujet | Accepté | Refusé |
|---|---|---|
| Pages | un dossier par page, groupes `(nom)`, mises en page imbriquées | `[slug]`, `+page@.svelte`, `+server.ts` (ignoré) |
| Données | `load()` qui renvoie des données locales | `load()` avec `async` ou `fetch` |
| Titre de page | `<title>` et `<meta name="description">` dans `<svelte:head>` | `document.title` : ignoré |
| Composants | props, snippets, slots, stores, contextes, `<svelte:element>` | bibliothèques d'interface ou d'icônes |
| Styles | `<style>` isolé avec `:global`, CSS global, Sass, `class:` et `style:` | Less, Stylus |

- **Lien actif du menu** : `class:active={page.url.pathname === "/services"}` ou `aria-current`, sur le lien ou son `<li>`. Il est conservé dans WordPress.
- Le reste de la mise en page doit être le même sur toutes les pages (avertissement `LAYOUT_PATH`).
- `{#await}` n'exporte que son contenu d'attente. Transitions et actions `use:` sont ignorées.
- Sans SvelteKit, le site devient une page unique, à partir du composant importé par `src/main.ts`. Les routeurs tiers ne sont pas pris en charge.

## Sass, Tailwind et Bootstrap

Les installer avec npm, jamais par CDN. F2WP compile lui-même les styles : pas besoin de lancer le build du projet.

| Outil | Accepté | Refusé ou ignoré |
|---|---|---|
| Sass | `<style lang="scss">`, `lang="sass"`, fichiers importés, `@use`, variables et mixins | `additionalData` de Vite n'est pas lu : écrire `@use` dans chaque style qui en a besoin |
| Tailwind 4 | `@import "tailwindcss"`, `@theme`, `@apply`, `@utility` | plugins (`@plugin`) |
| Tailwind 3 | `@tailwind`, `@apply`, `tailwind.config.js` ou `.ts` | plugins, `presets` externes, fonctions dans la configuration |
| Bootstrap 5 | CSS ou Sass, grille, utilitaires, cartes, boutons, Bootstrap Icons | le JavaScript de Bootstrap, sauf les équivalents ci-dessous |

La configuration Tailwind est lue sans être exécutée : elle doit exporter un objet écrit directement.

| Composant Bootstrap | Dans WordPress |
|---|---|
| `navbar`, `navbar-toggler` | Navigation ; le bouton burger est celui de WordPress |
| `dropdown` dans un menu | Sous-menu |
| `accordion` | Détails |
| Modale, carrousel, onglets, `collapse`, offcanvas… | Non exportés (avertissement `BOOTSTRAP_JS`) |

## Ce que devient chaque élément

| Dans le projet | Dans WordPress |
|---|---|
| Page (route) | Page, avec son contenu en blocs |
| Composant de la mise en page (`App.vue`, `Layout`, `+layout.svelte`) | Élément de modèle (en-tête, pied de page) |
| `h1`–`h6`, `p`, texte | Titre, Paragraphe |
| `section`, `div`, `article`… | Groupe |
| `a`, `RouterLink`, `Link`, `button` | Bouton |
| `nav` contenant des liens | Navigation, avec menu mobile |
| `img`, `figure` | Image, liée à la médiathèque |
| `ul`, `ol`, `blockquote`, `details`, `table`, `pre`, `hr` | Liste, Citation, Détails, Tableau, Code, Séparateur |
| `a` entourant une carte | Groupe dont le lien couvre toute la surface |
| `form` avec `data-f2wp-whatsapp` ou `data-f2wp-email` | HTML personnalisé, avec le script d'envoi du thème |
| `svg` en ligne, autre `form`, `video`, `iframe` | HTML personnalisé (avertissement) |
| Variables de couleur et de police dans `:root` | Palette et polices de l'éditeur de site |

## Recommandé

- Déclarer couleurs et polices en variables : `--color-accent`, `--font-title`. Le client pourra les changer dans WordPress.
- Mettre `*, *::before, *::after { box-sizing: border-box; }` dans le CSS global.
- **Ne pas coder de menu burger** : écrire un `<nav>` simple (ou une `navbar` Bootstrap).
- Accordéon ou FAQ : `<details>` et `<summary>`, ou l'`accordion` Bootstrap.
- Icônes : `<img>` ou fond CSS plutôt que `<svg>` en ligne.
- Espacer les éléments avec `gap` ou des marges : WordPress peut ajouter une espace entre deux images ou boutons en ligne.
- Styler par classes ; éviter les sélecteurs qui dépendent d'une imbrication exacte (`a > b > c`).

## Formulaires

Sans serveur, un formulaire peut ouvrir WhatsApp ou la messagerie du visiteur avec le message déjà rédigé. Indiquer le destinataire sur `<form>`, de la même façon avec React, Vue et Svelte :

```jsx
<form data-f2wp-whatsapp="2250700000000" onSubmit={envoyer}>
  <label htmlFor="nom">Votre nom</label>
  <input id="nom" name="nom" required minLength={2} />
  <label htmlFor="email">E-mail</label>
  <input id="email" name="email" type="email" required />
  <label htmlFor="message">Message</label>
  <textarea id="message" name="message" required maxLength={1200} />

  <button type="submit">Envoyer par WhatsApp</button>
  <button type="button" data-f2wp-email="contact@exemple.com" onClick={envoyerParEmail}>Par e-mail</button>
</form>
```

Le code du projet (`onSubmit`, `v-model`, `bind:value`…) sert au site d'origine. Dans WordPress, un script du thème le remplace : il vérifie les champs, réunit les réponses et ouvre le message. Le visiteur appuie lui-même sur Envoyer.

| Sujet | Règle |
|---|---|
| `data-f2wp-whatsapp` | numéro avec l'indicatif du pays ; espaces et `+` acceptés |
| `data-f2wp-email` | une seule adresse |
| Deux envois possibles | un destinataire sur `<form>`, l'autre sur un `<button type="button">` du même formulaire |
| Message | une ligne « étiquette : réponse » par champ rempli. L'étiquette vient de `<label>`, sinon de `aria-label`, `placeholder` ou `name` |
| Objet de l'e-mail | champ nommé `objet`, `sujet` ou `subject`, sinon le titre de la page |
| Vérification | attributs HTML seulement : `required`, `type`, `minLength`, `maxLength`, `pattern`. Les règles et messages d'erreur écrits en JavaScript ne sont pas repris |
| Bouton d'envoi | ne pas le désactiver au chargement (`disabled`) |
| Non transmis | champs `file`, `password` et `hidden` ; écran de confirmation du projet |

Si `<form>` est dans un composant, l'attribut doit arriver jusqu'à la balise `<form>`. Un formulaire sans destinataire garde son apparence mais n'envoie rien (avertissement) : le remplacer dans WordPress par une extension de formulaire.

## Interactions

`@click`, `onClick`, `onclick`, `v-model`, `bind:` et les changements d'état ne sont pas convertis. Le site est exporté **dans son état initial** : ce qui est masqué au chargement n'est pas exporté. Exception : les [formulaires](#formulaires) envoyés par WhatsApp ou par e-mail.
