# Documentation d'okala

<video controls preload="none" poster="/video/okala-fr-poster.jpg" width="1600" height="900" aria-label="Présentation d'okala en 1 minute 47">
  <source src="/video/okala-fr.mp4" type="video/mp4">
  <track kind="captions" src="/video/okala-fr.vtt" srclang="fr" label="Français">
</video>

> okala est au début de son développement (v0.x). Chaque page indique si une fonction est **disponible** ou **prévue**. Utilisable aujourd'hui, sur un dépôt bac à sable : l'installation, le spine et les agents (commence par le [tutoriel de prise en main](getting-started.md)). La suite est dans la [feuille de route](roadmap.md).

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

## Démarrage rapide {#quick-start}

1. Dans Claude Code, à la racine de ton projet :
   > Install okala in this project by following https://github.com/mikamboo/okala/blob/main/INSTALL.md
2. Relis et fusionne la PR d'installation que l'agent ouvre.
3. Fais les étapes manuelles qu'elle liste : créer un token GitHub à permissions fines, `sudo okala install`, `sudo okala auth github`, `sudo okala auth claude`.
4. Lance `sudo okala doctor`, puis un premier `okala run` sous tes yeux, puis `sudo okala schedule`.
5. Pose le label `okala` sur une issue. Regarde-la devenir une pull request.

## Disponible aujourd'hui {#available-today}

```bash
git clone https://github.com/mikamboo/okala.git ~/okala && cd ~/okala
git switch --detach "$(git describe --tags --abbrev=0 origin/main 2>/dev/null || echo origin/main)"    # la dernière version publiée
corepack pnpm install && corepack pnpm build
node dist/cli/index.js config validate <your project>/.okala/config.yml
```

Sur Linux et WSL, les [trois utilisateurs système](os-users.md) et les [commandes d'administration](commands.md#administration-install-auth-labels-doctor) sont aussi disponibles, ainsi que [`okala run`, `watch`, `status`, `chat` et `schedule`](commands.md#run-okala-run-watch-status-chat-schedule). [`okala watch`](commands.md#follow-a-run-okala-watch) montre un passage en direct, dans un terminal ou sur une page locale. [`okala init`](commands.md#prepare-a-project-okala-init) prépare un projet sur n'importe quel système.

`okala config validate` affiche la configuration résolue (valeurs par défaut comprises), ou sort avec le code 2 et un message qui nomme la clé fautive.

## Lire cette documentation {#reading-these-docs}

Elle est publiée sur [okala-docs.vercel.app](https://okala-docs.vercel.app), ouverte à tous et reconstruite à chaque fusion sur `main`. En local : `pnpm docs:dev`. Chaque page du guide existe aussi [en anglais](../README.md).

## Tenir cette documentation à jour {#keeping-these-docs-current}

La documentation change dans la même pull request que le code, en anglais et en français. `test/docs/` échoue quand une clé de configuration, une commande ou un agent n'est pas documenté, ou quand une page française n'a plus la même structure que la page anglaise. La CI échoue quand un comportement change sans entrée dans le [changelog](https://github.com/mikamboo/okala/blob/main/CHANGELOG.md).
