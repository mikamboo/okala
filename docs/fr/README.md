<div class="start-hero">

# Okala SDLC

Des issues GitHub en entrée, des pull requests fusionnées en sortie.

```bash
npx okala install                  # 1. prépare la machine
cd ~/your-project && okala init    # 2. prépare le projet
okala run                          # 3. transforme les issues en pull requests
okala watch --web                  # 4. suis les agents en direct, dans ton navigateur
```

</div>

Lance les commandes une par une, sans `sudo`, sur Linux ou WSL. Entre la 2 et la 3, pousse sur ta branche de base les fichiers écrits par `okala init`, et pose le label `okala` sur une issue. Lance la 4 dans un second terminal, pendant que la 3 travaille.

La [prise en main](getting-started.md) explique chaque étape. Tu préfères laisser Claude Code préparer le projet ? [Donne-lui ce prompt](getting-started.md#with-claude-code).

<video controls preload="none" poster="/video/okala-fr-poster.jpg" width="1600" height="900" aria-label="Présentation d'okala en 1 minute 47">
  <source src="/video/okala-fr.mp4" type="video/mp4">
  <track kind="captions" src="/video/okala-fr.vtt" srclang="fr" label="Français">
</video>

| Page | Ce qu'elle explique |
|---|---|
| [Feuille de route](roadmap.md) | Les phases et les lots, avec leur état |
| [Décisions de conception](../decisions.md) (en anglais) | Pourquoi okala est construit ainsi, de la plus récente à la plus ancienne |
| [Architecture](architecture.md) | Les composants, la frontière sudo, l'évolution du lanceur |
| [Concepts](concepts.md) | La chaîne, les étapes, les portes, le routage par risque, les agents, qui décide quoi |
| [Configuration](configuration.md) | Les dépôts sur lesquels okala travaille ; chaque clé de `.okala/config.yml`, ses valeurs par défaut, sa validation |
| [Commandes et labels](commands.md) | Les commandes à écrire sur les issues et les PR, les labels qu'okala utilise |
| [Contrat de sortie des agents](agent-output.md) | Le fichier que chaque agent doit écrire, et pourquoi okala refuse ceux qui sont mal formés |
| [Quel utilisateur système exécute okala](os-users.md) | Un utilisateur `okala` dédié, jamais le tien ; installation sur Linux, WSL et macOS |
| [Token GitHub](github-token.md) | `OKALA_GITHUB_TOKEN` : qui le lit, les permissions minimales, comment le définir, les précautions |
| [Prise en main](getting-started.md) | Tutoriel : installer okala, préparer un dépôt, le vérifier et confier une première issue |
| [Mettre à jour okala](upgrade.md) | Prendre une nouvelle version : ce qui est conservé, les étapes, le retour en arrière |
| [Partir d'un WSL neuf](wsl.md) | D'une machine Windows vide à un `okala doctor` au vert, dans une distribution dédiée |
| [Cycle de vie d'un job](job-lifecycle.md) | Schéma interactif des étapes, des commandes qui en font sortir et des portes |
| [Modèle de sécurité](security.md) | Frontières de confiance, tokens, injection de prompt, ce qu'okala ne fera jamais |

## Lire cette documentation {#reading-these-docs}

Elle est publiée sur [okala-sdlc.vercel.app](https://okala-sdlc.vercel.app), ouverte à tous et reconstruite à chaque fusion sur `main`. En local : `pnpm docs:dev`. Chaque page du guide existe aussi [en anglais](../README.md).

## Tenir cette documentation à jour {#keeping-these-docs-current}

La documentation change dans la même pull request que le code, en anglais et en français. `test/docs/` échoue quand une clé de configuration, une commande ou un agent n'est pas documenté, ou quand une page française n'a plus la même structure que la page anglaise. La CI échoue quand un comportement change sans entrée dans le [changelog](https://github.com/mikamboo/okala/blob/main/CHANGELOG.md).

## État du projet {#project-status}

okala est au début de son développement (v0.x). Chaque page indique si une fonction est **disponible** ou **prévue**. Utilisable aujourd'hui, sur un dépôt bac à sable : l'installation, le spine et les agents (commence par le [tutoriel de prise en main](getting-started.md)). La suite est dans la [feuille de route](roadmap.md).
