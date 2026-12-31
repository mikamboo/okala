<div class="start-hero">

# Okala SDLC

Des issues GitHub en entrée, des pull requests fusionnées en sortie.

<video controls preload="none" poster="/video/okala-fr-poster.jpg" width="1600" height="900" aria-label="Présentation d'okala en 1 minute 47">
  <source src="/video/okala-fr.mp4" type="video/mp4">
  <track kind="captions" src="/video/okala-fr.vtt" srclang="fr" label="Français">
</video>

```bash
npx okala install                  # 1. prépare la machine
cd ~/your-project && okala init    # 2. prépare le projet
okala run                          # 3. transforme les issues en pull requests
okala watch --web                  # 4. suis les agents en direct, dans ton navigateur
```

</div>

**Il te faut** Linux ou WSL, Node.js 22.12 à 24 installé pour tout le système, un abonnement Claude, et un dépôt GitHub **bac à sable** : okala est encore jeune, ne commence pas par un projet important. Compte environ 30 minutes.

Lance les commandes une par une, sans `sudo`. Entre la 2 et la 3, pousse sur ta branche de base les fichiers écrits par `okala init`, et pose le label `okala` sur une issue. Lance la 4 dans un second terminal, pendant que la 3 travaille.

La [prise en main](getting-started.md) explique chaque étape. Tu préfères laisser Claude Code préparer le projet ? [Donne-lui ce prompt](getting-started.md#with-claude-code).

## Pourquoi tu peux le laisser fusionner {#why-you-can-let-it-merge}

- **Les agents n'ont jamais ton token GitHub.** Ils tournent dans un compte séparé sur ta machine. Seul le programme d'okala, aux règles fixes, pousse et fusionne.
- **Tes vérifications décident, pas un agent.** Ton lint, tes tests et ton build passent avant la relecture, puis de nouveau avant la fusion, depuis un script de ta branche de base que les agents ne peuvent pas changer.
- **Le travail risqué t'attend.** Chaque issue reçoit un niveau de risque. Si le risque est élevé, ou moyen pour une nouvelle fonctionnalité, okala s'arrête et demande ton accord sur GitHub avant d'écrire du code.

En savoir plus : [Modèle de sécurité](security.md).

## Pour continuer {#where-next}

- **Essayer :** la [prise en main](getting-started.md) te mène de l'installation à une première issue fusionnée. Sur Windows, [pars d'un WSL neuf](wsl.md).
- **Voir comment ça marche :** [suis un job pas à pas](job-lifecycle.md#walk-a-job-step-by-step), de l'issue à la fusion.
- **L'adapter à ton projet :** la [configuration](configuration.md) règle les budgets, les modèles, les fichiers protégés et qui approuve quoi.
- **L'utiliser au quotidien :** les [commandes](commands.md) à taper dans le terminal et sur tes issues.

## Lire cette documentation {#reading-these-docs}

Elle est publiée sur [okala-sdlc.vercel.app](https://okala-sdlc.vercel.app), ouverte à tous et reconstruite à chaque fusion sur `main`. En local : `pnpm docs:dev`. Chaque page du guide existe aussi [en anglais](../README.md).

## Tenir cette documentation à jour {#keeping-these-docs-current}

La documentation change dans la même pull request que le code, en anglais et en français. `test/docs/` échoue quand une clé de configuration, une commande ou un agent n'est pas documenté, ou quand une page française n'a plus la même structure que la page anglaise. La CI échoue quand un comportement change sans entrée dans le [changelog](https://github.com/mikamboo/okala/blob/main/CHANGELOG.md).

## État du projet {#project-status}

okala est au début de son développement (v0.x). Chaque page indique si une fonction est **disponible** ou **prévue**. Utilisable aujourd'hui, sur un dépôt bac à sable : l'installation, le spine et les agents (commence par le [tutoriel de prise en main](getting-started.md)). La suite est dans la [feuille de route](roadmap.md).
