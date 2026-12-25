# AGENTS.md

Guide pour travailler sur le code de F2WP. Présentation du produit : [README.md](README.md).

## Repères

- Le moteur est dans `app/`, l'extension VS Code dans `extension/`.
- TypeScript exécuté directement par Node (≥ 22.18), sans étape de build.
- L'interface, les messages, les commentaires et la documentation sont en français.

## Commandes

À lancer depuis `app/` :

```bash
npm install
npm test                      # tous les tests
npm run typecheck             # tsc, sans émission
node --test --test-name-pattern="CSS Modules" test/react.test.ts   # un seul test
npm run f2wp -- check <projet>
npm run f2wp -- build <projet> --out .output/<nom>
```

`npm test` et `npm run typecheck` doivent passer avant de considérer une modification comme terminée.

Extension, à lancer depuis `extension/` (après `npm install` dans `app/` aussi) :

```bash
npm install
npm test                      # moteur embarqué comparé à app/src, fonctions pures
npm run typecheck
npm run test:vscode           # ouvre une fenêtre du VS Code installé, avec un profil vide
npm run package               # dist/f2wp.vsix
```

Publier une version : changer la version dans `extension/package.json`, `app/package.json`, leurs `package-lock.json` et le rapport de `app/src/build.ts`, committer, puis pousser le tag `vX.Y.Z` correspondant. `.github/workflows/release.yml` teste, construit et publie `f2wp.vsix`.

## Structure

```
app/src/
  cli.ts, build.ts        commande ; compile(), point d'entrée unique du moteur
  config.ts               f2wp.config.json et détection du framework
  ir.ts                   IRSite : contrat entre adaptateurs et générateur
  forms.ts reveal.ts      formulaires WhatsApp et e-mail, apparition au défilement, sur l'IR
  burger.ts dialogs.ts    bouton de menu relié à WordPress, fenêtres ouvertes retirées, sur l'IR
  bootstrap.ts            composants Bootstrap → HTML natif, sur l'IR
  frontend/               commun aux adaptateurs
    evaluate.ts           interpréteur statique de JavaScript
    browser.ts observe.ts état initial du navigateur ; directives et actions d'apparition
    modules.ts            résolution des fichiers et des imports
    styles.ts tailwind.ts CSS, CSS Modules, Sass, Tailwind
    dynamic.ts            routes à paramètre : une page par lien trouvé
    site.ts html.ts       liens, classes actives, ressources
    shell.ts              zones partagées, site d'une page
  vue/                    adaptateur Vue
  svelte/                 adaptateur Svelte et SvelteKit
    component.ts          rendu des composants, snippets, slots
    library.ts            équivalents des runes, des stores et de $app/*
    style.ts              isolation des <style>
  react/                  adaptateur React
    jsx.ts                JSX → arbre d'éléments
    library.ts            équivalents de React, React Router et clsx
    render.ts             rendu, contextes, routes, mises en page
  wordpress/              IR → blocs, thème, base de données, .wpress
app/test/                 engine.test.ts (moteur, Vue), react.test.ts, svelte.test.ts, fixtures/
app/examples/             sites de démonstration, utilisés par les tests
extension/
  build.mjs               compile l'extension et le moteur dans dist/
  src/extension.ts        commandes, diagnostics, export
  src/engine.ts worker.ts moteur dans un fil séparé ; messages dans protocol.ts
  src/panel.ts media/     panneau latéral
  src/project.ts          fonctions sans VS Code, testées seules
```

## Règles à ne pas casser

1. **Ne jamais exécuter le code du projet converti** : ni `import()`, ni `eval`, ni lancement de Vite, ni chargement de sa configuration. Tout passe par `evaluate.ts`, qui n'expose ni prototype ni objet global.
2. **Ne rien perdre en silence.** Un contenu non convertible produit un diagnostic avec code, fichier, ligne et, si possible, une solution. `error` bloque l'export ; `warning` signale une perte ; `info` renseigne.
3. **Rester dans la racine du projet.** Toute lecture passe par `Project.resolve` ou `Project.packagePath`.
4. **Blocs natifs seulement**, au format exact que Gutenberg enregistre. Un écart affiche « contenu invalide » dans l'éditeur.
5. **Le générateur WordPress ignore les frameworks.** Ce qui est propre à Vue, React ou Svelte reste dans son adaptateur.
6. **Ne jamais toucher aux utilisateurs** dans le SQL. Préfixe des tables : `SERVMASK_PREFIX_`, une requête par ligne.
7. **Échapper selon la destination** : HTML, JSON de bloc, PHP et SQL ont chacun leur fonction.

## Conventions

- Imports avec extension `.ts`. Pas d'`enum`, de `namespace` ni de propriétés de constructeur (`erasableSyntaxOnly`).
- Pas de nouvelle dépendance sans nécessité claire.
- Commentaires courts, pour expliquer une raison et non décrire le code.
- Une règle qui change pour les développeurs de sites se répercute dans `app/docs/STANDARD.md` ; une décision interne, dans `app/docs/ARCHITECTURE.md`.

## Pièges connus

- **Gutenberg déplace les classes** sur un conteneur (`figure`, `div.wp-block-button`, `li`). Tout nouveau bloc doit déclarer où elles vont dans `ClassMap` (`plain`, `alias`, `retag`), sinon le CSS ne s'applique plus.
- **Ordre du CSS sur le site public** : `@layer wp-blocks`, puis `@layer f2wp-base`, puis le CSS du site hors couche. Dans l'éditeur, rien n'est en couche.
- **React** : les composants sont interprétés comme des fonctions. Un hook ou un composant de bibliothèque absent de `library.ts` est refusé si l'affichage en dépend.
- **Svelte** : le lien actif est trouvé en rendant la mise en page une fois par page et en comparant les classes (`compare` dans `svelte/adapter.ts`).
- **Menus** : WordPress réunit sur un même `<li>` ses classes et celles du lien. Les classes du `<li>` se déclarent avec `ClassMap.item()`.
- **Zones partagées** : dans la coquille du site, chaque composant devient un élément de modèle, sauf s'il contient la page.
- L'évaluateur est partagé : les comportements propres à React et Svelte passent par `scope.host`. Relancer les tests de tous les adaptateurs.
- **Extension** : si le moteur lit un nouveau fichier d'une dépendance, `extension/build.mjs` doit le copier. Un champ ajouté à `f2wp.config.json` se déclare aussi dans `extension/media/config.schema.json`.

## Vérifier dans WordPress

Les tests ne lancent pas WordPress. Après un changement dans `wordpress/`, `ClassMap` ou le CSS généré :

1. convertir les exemples concernés et importer le `.wpress` dans un **WordPress de test**, car l'import écrase le contenu ;
2. ouvrir une page dans l'éditeur : aucun bloc invalide ;
3. modifier un titre, enregistrer, vérifier la page publique ;
4. comparer avec le site d'origine (`npx vite build` dans l'exemple), à 1280 px et 390 px de large.

## Ajouter un framework

1. Écrire `src/<framework>/adapter.ts`, qui renvoie un `IRSite` et termine par `finishSite()`.
2. Le déclarer dans `config.ts` (détection, valeurs par défaut) et `build.ts`.
3. Ajouter un exemple, des tests (cas acceptés et refusés) et la section correspondante du Standard.
