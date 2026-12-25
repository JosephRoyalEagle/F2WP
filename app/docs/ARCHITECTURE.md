# Architecture et décisions

```
Projet Vue    ─► src/vue    ─┐
Projet React  ─► src/react  ─┼─► src/ir.ts ─► src/wordpress ─┬─► site.wpress
Projet Svelte ─► src/svelte ─┘                               └─► thème.zip
```

`compile()` dans `src/build.ts` est le seul point d'entrée : pas d'affichage, pas d'écriture. La ligne de commande et l'extension VS Code l'utilisent.

## Décisions

1. **Le `.wpress` est la sortie principale.** Un thème ne contient ni pages, ni médias, ni réglage de page d'accueil. Le thème ZIP sort du même moteur ; ses pages y sont proposées comme compositions.
2. **Blocs natifs, sans extension.** Le site reste modifiable même si F2WP disparaît. Des blocs sur mesure ne se justifieront que pour des interactions sans équivalent natif.
3. **Le CSS d'origine est conservé.** Gutenberg ajoute des conteneurs et déplace les classes : `class-map.ts` note où chaque classe a atterri et réécrit les sélecteurs, à spécificité égale autant que possible. `front.css` retire ces conteneurs de la mise en page. Sur le site public, le CSS des blocs WordPress est placé dans une couche (`@layer wp-blocks`), donc celui du site l'emporte toujours. Les `@layer` du site sont aplatis dans leur ordre.
4. **Aucun code du projet n'est exécuté.** `evaluate.ts` interprète un sous-ensemble de JavaScript.
5. **L'import garde les comptes.** `database.sql` remplace pages, articles, médias et commentaires, et quelques réglages. Il ne touche pas aux utilisateurs.
6. **URLs en jetons** (`%F2WP_URL:…%`) jusqu'à l'écriture : adresse fictive en base, remplacée par All-in-One WP Migration ; PHP dans le thème.

7. **Sass et Tailwind sont compilés par F2WP** (`src/frontend/styles.ts`, `src/frontend/tailwind.ts`) avec les compilateurs officiels. Tailwind reçoit les classes réellement rendues, et sa configuration est lue de façon statique.
8. **Bootstrap est adapté sur l'IR** (`src/bootstrap.ts`), donc pour tous les futurs frameworks : ses composants JavaScript deviennent leurs équivalents HTML avant la conversion en blocs.
9. **React part du fichier d'entrée.** Le composant passé à `createRoot().render()` est interprété comme une fonction : routeur, contextes et mises en page sont trouvés où qu'ils soient. `library.ts` fournit l'équivalent statique des hooks et de React Router.
10. **La coquille React est la mise en page commune à toutes les routes.** Les mises en page plus profondes sont intégrées au contenu de leurs pages.
11. **Style actif de `NavLink`** : le lien reçoit une classe repère et les règles de ses classes actives sont doublées avec `[aria-current=page]`, que WordPress pose lui-même.
12. **Les réglages par défaut du navigateur sont rétablis** (`theme.ts`) là où WordPress les modifie : `box-sizing`, soulignement et couleur des liens, aspect des boutons.
13. **Svelte est lu par son compilateur officiel**, qui fournit seulement l'arbre du template. Scripts et styles en sont retirés avant l'analyse, puis lus par F2WP.
14. **Lien actif avec SvelteKit** : l'état actif est une expression libre. La mise en page est donc rendue sans page, puis pour chaque page ; les classes qui diffèrent sur le lien de cette page donnent son style actif.
15. **WordPress ne remplace pas les guillemets ni les apostrophes** (`run_wptexturize`) : le texte garde sa largeur et ses retours à la ligne d'origine.
16. **L'interface est une extension VS Code**, pas une application séparée : ses utilisateurs sont des développeurs, et les écarts au Standard se corrigent dans le code.
17. **L'extension embarque le moteur compilé** (`extension/build.mjs`), sans dépendance à installer. Il tourne dans un fil séparé, remplacé s'il se bloque. Un test compare ses exports à ceux de `app/src`.

18. **Les formulaires WhatsApp et e-mail sont déclarés, pas devinés.** Reconnaître l'envoi dans le code du projet demanderait de l'exécuter. Un attribut donne le destinataire ; `src/forms.ts` le vérifie sur l'IR et le thème fournit son propre script (`wordpress/form-script.ts`), ajouté seulement si un formulaire l'utilise.

19. **Les pages d'une route à paramètre viennent des liens** (`src/frontend/dynamic.ts`), comme le ferait un moteur de recherche : aucune liste à déclarer, et une page inaccessible n'est pas exportée. Un parent sans page devient un brouillon, car WordPress construit l'adresse à partir des pages parentes.
20. **`data-f2wp-reveal` devient une classe repère** : un bloc Gutenberg ne garde pas les attributs `data-`. `ClassMap` traite la classe posée par le script comme si elle était déjà présente.
21. **L'état du navigateur est celui d'un nouveau visiteur** (`frontend/browser.ts`) : ce qui varie d'un visiteur à l'autre est refusé, pas deviné. Un `catch` du projet n'attrape pas une limite de F2WP, qui reste signalée.
22. **Le bouton burger du site ouvre le menu WordPress** (`burger.ts`) : le CSS du site cache déjà son menu à la bonne largeur, un second bouton ferait doublon. Un menu que l'on ne sait pas convertir en entier est signalé, jamais converti en partie.

## Ajouter un framework

Écrire un adaptateur qui renvoie un `IRSite` (HTML statique résolu, styles, pages), en réutilisant `src/frontend`. Étapes dans [AGENTS.md](../../AGENTS.md).

## Format `.wpress`

Relevé dans le code d'All-in-One WP Migration 7.115. Par fichier : nom (255 octets), taille (14), date (12), dossier (4088), CRC32 (8), puis le contenu. Bloc final : taille et CRC32 de l'archive. `package.json` est toujours en premier. Dans le SQL, le préfixe des tables est `SERVMASK_PREFIX_`.
