# F2WP

Convertit un site **Vue 3**, **React** ou **Svelte** sans backend en site **WordPress** aux blocs Gutenberg natifs, importable avec All-in-One WP Migration.

## Utilisation

1. Ouvrir le dossier du projet dans VS Code.
2. Cliquer sur l'icône F2WP de la barre latérale, puis sur **Préparer ce projet**. Cela crée `f2wp.config.json`.
3. Corriger les erreurs soulignées dans le code. Le projet est revérifié à chaque enregistrement.
4. Cliquer sur **Exporter vers WordPress**.

Le dossier `.output` du projet contient alors :

- le site complet (`.wpress`), à importer avec All-in-One WP Migration ;
- le thème seul (`.zip`) ;
- le rapport de conversion.

> **L'import remplace les pages, articles, médias et commentaires du WordPress.** Les comptes utilisateurs sont conservés. À faire sur un site neuf, ou après une sauvegarde.

Le code du projet est lu, jamais exécuté. Rien n'est envoyé sur Internet.

## Règles à suivre

Le projet doit respecter le Standard F2WP. Pour le lire : commande **F2WP : Ouvrir le Standard F2WP**.

## Réglages

| Réglage | Par défaut | Effet |
|---|---|---|
| `f2wp.checkOnSave` | `true` | Vérifie le projet à chaque enregistrement |
| `f2wp.outputFolder` | `.output` | Dossier de l'export, relatif au projet ou absolu |
