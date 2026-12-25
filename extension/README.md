# F2WP

Convertit un site **Vue 3**, **React** ou **Svelte** sans backend en site **WordPress** aux blocs Gutenberg natifs, importable avec All-in-One WP Migration.

## Installation

1. Télécharger `f2wp.vsix` depuis les [Releases](https://github.com/JosephRoyalEagle/F2WP/releases).
2. Dans VS Code, ouvrir la vue **Extensions** (`Ctrl+Maj+X`, ou `Cmd+Maj+X` sur Mac).
3. Menu **…** en haut de la vue → **Installer à partir d'un VSIX…**, puis choisir le fichier.

Refaire ces étapes pour réinstaller l'extension ou la mettre à jour. Désinstaller l'extension ne supprime ni les projets ni les exports.

## Utilisation

1. Ouvrir le dossier du projet dans VS Code.
2. Cliquer sur l'icône F2WP de la barre latérale, puis sur **Préparer ce projet**. Cela crée `f2wp.config.json` et ajoute les règles au projet.
3. Corriger les erreurs soulignées dans le code. Le projet est revérifié à chaque enregistrement.
4. Cliquer sur **Exporter vers WordPress**.

Le dossier `.output` du projet contient alors :

- le site complet (`.wpress`), à importer avec All-in-One WP Migration ;
- le thème seul (`.zip`) ;
- le rapport de conversion.

> **L'import remplace les pages, articles, médias et commentaires du WordPress.** Les comptes utilisateurs sont conservés. À faire sur un site neuf, ou après une sauvegarde.

Le code du projet est lu, jamais exécuté. Rien n'est envoyé sur Internet.

## Règles à suivre

Le projet doit respecter le Standard F2WP. Pour le lire : bouton **Comment coder mon site ?** du panneau.

**Préparer ce projet** en copie le texte dans `F2WP.md` et le signale dans `AGENTS.md` et `CLAUDE.md`, lus par les assistants de code. Le contenu existant de ces fichiers est conservé. Pour un projet déjà préparé : bouton **Ajouter les règles au projet**. Après une mise à jour du Standard, supprimer `F2WP.md` et cliquer à nouveau sur ce bouton.

## Réglages

| Réglage | Par défaut | Effet |
|---|---|---|
| `f2wp.checkOnSave` | `true` | Vérifie le projet à chaque enregistrement |
| `f2wp.outputFolder` | `.output` | Dossier de l'export, relatif au projet ou absolu |
