# F2WP

F2WP transforme un site **Vue 3**, **React** ou **Svelte** sans backend en site **WordPress** complet, que le client modifie ensuite dans Gutenberg.

```
Projet Vue, React ou Svelte  ──►  F2WP  ─┬─►  site.wpress   (site complet, All-in-One WP Migration)
                                         └─►  theme.zip     (thème seul)
```

- **Blocs natifs** : titres, images, boutons, menus et listes sont de vrais blocs WordPress, sans extension à installer.
- **Rendu conservé** : le CSS d'origine est gardé et adapté aux blocs.
- **Styles acceptés** : CSS, CSS Modules, Sass, Tailwind 3 et 4, Bootstrap 5.
- **Sans risque** : le code du projet est lu, jamais exécuté.

En contrepartie, le projet doit suivre le [Standard F2WP](app/docs/STANDARD.md). F2WP signale chaque écart avec le fichier et la ligne.

## Extension VS Code

L'extension vérifie le projet à chaque enregistrement, souligne les écarts dans le code et exporte le site en un clic.

1. Télécharger `f2wp.vsix` depuis les [Releases](https://github.com/JosephRoyalEagle/F2WP/releases).
2. Dans VS Code, ouvrir la vue **Extensions** (`Ctrl+Maj+X`, ou `Cmd+Maj+X` sur Mac).
3. Menu **…** en haut de la vue → **Installer à partir d'un VSIX…**, puis choisir le fichier.

Refaire ces étapes pour réinstaller l'extension ou la mettre à jour. Désinstaller l'extension ne supprime ni les projets ni les exports.

Ouvrir ensuite son projet dans VS Code et cliquer sur l'icône F2WP. **Comment coder mon site ?** affiche les règles à suivre. Détails : [extension/README.md](extension/README.md).

Pour construire le fichier soi-même (Node.js 22.18 ou plus récent) :

```bash
(cd app && npm install)
cd extension
npm install
npm run package
code --install-extension dist/f2wp.vsix
```

## Ligne de commande

Il faut Node.js 22.18 ou plus récent.

```bash
cd app
npm install
npm run f2wp -- check examples/react                       # vérifier
npm run f2wp -- build examples/react --out .output/react   # convertir
```

Le dossier de sortie contient le `.wpress`, le thème `.zip` et `f2wp-report.json`, le rapport de conversion.

## Importer dans WordPress

1. Installer l'extension **All-in-One WP Migration**.
2. Ouvrir **All-in-One WP Migration → Importer** et choisir le fichier `.wpress`.

> **L'import remplace les pages, articles, médias et commentaires du site.** Les comptes utilisateurs sont conservés. À faire sur un WordPress neuf, ou après une sauvegarde.

Le thème `.zip` s'installe seul depuis **Apparence → Thèmes**. Il ne crée pas les pages : elles y sont proposées comme compositions.

## Convertir son projet

L'extension crée ce fichier avec **Préparer ce projet**. En ligne de commande, ajouter `f2wp.config.json` à la racine du projet :

```json
{ "standard": "1.0", "name": "Atelier Lumen", "slug": "atelier-lumen", "description": "Studio d'architecture" }
```

Le framework est reconnu d'après `package.json`. Lancer ensuite `check` sur le dossier du projet et corriger les erreurs affichées.

| Option de `build` | Effet |
|---|---|
| `--out <dossier>` | Dossier de sortie (par défaut : `.output` dans le projet) |
| `--force` | Exporte malgré les erreurs ; le contenu peut être incomplet |

## Ce qui n'est pas converti

- Les données d'une API, les pages sans aucun lien d'une route à paramètre et le code serveur.
- Les interactions JavaScript. Le site est exporté dans son état initial ; menus et accordéons ont un équivalent natif.
- Next.js, Nuxt, Gatsby, Remix et Astro. SvelteKit est pris en charge, sauf ses routes serveur.
- L'envoi des formulaires vers un serveur, à remplacer par une extension WordPress. Les [formulaires WhatsApp et e-mail](app/docs/STANDARD.md#formulaires) fonctionnent.

## Exemples

| Dossier de `app/examples` | Contenu |
|---|---|
| `vitrine` | Vue, CSS |
| `tailwind`, `tailwind3-sass` | Vue, Tailwind 4 ; Vue, Tailwind 3 et Sass |
| `bootstrap` | Vue, Bootstrap 5 |
| `react` | React, CSS Modules, `<Routes>` |
| `react-tailwind` | React, Tailwind 4, `createBrowserRouter` |
| `svelte` | Svelte 5, SvelteKit |

`bootstrap` demande un `npm install` dans son dossier avant la conversion.

## Documentation

- [Standard F2WP](app/docs/STANDARD.md) : les règles à suivre pour écrire un site convertible.
- [Architecture](app/docs/ARCHITECTURE.md) : le fonctionnement interne et les décisions.
- [AGENTS.md](AGENTS.md) : le guide pour modifier F2WP, agents de code compris.

## Licence

[MIT](LICENSE).
