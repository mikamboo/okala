# Prise en main : installer okala et lui confier une issue

Installe okala, prépare un dépôt et donne-lui une première issue, en 30 minutes environ.

**Il te faut :** Linux ou WSL avec `sudo`, git, Node.js 22.12 à 24 installé pour tout le système (pas seulement avec `nvm`), un abonnement Claude, et un dépôt GitHub pour essayer (ici `your-name/your-project`). Sur Windows, [pars d'un WSL neuf](wsl.md) : cela remplace les étapes 1, 2 et 4. Pour ne créer aucun compte sur ta machine, [fais tourner okala avec Docker](docker.md) au lieu de ce tutoriel.

::: warning Version précoce
Pour l'instant, les agents n'ont travaillé que sur le bac à sable d'okala. Commence avec un dépôt bac à sable et de petites issues, et lis ce qu'ils fusionnent. Pour découvrir d'abord le processus, [suis un job pas à pas](job-lifecycle.md#walk-a-job-step-by-step).
:::

## Qui fait quoi {#who-does-what}

**Les agents jugent, le spine décide.** Les agents écrivent la spécification, le code et les relectures. Le *spine* est du simple code : lui seul change l'état d'un job, parle à GitHub et fusionne, et il refuse tout mouvement que le processus n'autorise pas. Un agent qui se trompe, ou que le texte d'une issue manipule, ne peut donc ni sauter une vérification ni fusionner.

Des comptes séparés sur ta machine garantissent cela. Clique sur l'un d'eux pour voir ce qu'il exécute, ce qu'il détient et ce qu'il ne peut pas faire :

<AccountsDiagram />

Tu travailles sur GitHub, avec des issues et des commentaires comme `/approve`. Le terminal ne sert qu'à installer, vérifier et lancer okala.

Pour en savoir plus : [Concepts](concepts.md) et [Quel utilisateur système exécute okala](os-users.md).

## Avec Claude Code {#with-claude-code}

Claude Code peut préparer le projet à ta place. Ouvre-le à la racine de ton projet et colle :

```text
Install okala in this project by following https://github.com/mikamboo/okala/blob/main/INSTALL.md
```

Il ouvre une pull request avec les fichiers de l'étape 3, que tu relis et fusionnes. Il ne lance jamais `sudo` et ne voit jamais de token : il te donne donc ensuite les commandes qui préparent la machine. Continue à l'étape 4 une fois qu'elles sont faites.

Pour tout faire toi-même, suis les étapes ci-dessous.

## Étape 1 : installer okala {#step-1-install-okala}

Avec ton compte, et **sans `sudo`** :

```bash
npx okala install
```

La commande demande ton dépôt (`your-name/your-project`), puis ton mot de passe, et te guide :

```text
◆ 1/5 Machine
◆ 2/5 GitHub
◆ 3/5 Claude Code
◆ 4/5 Claude token
◆ 5/5 Check

★ The machine is ready
```

Si elle s'arrête, elle dit comment corriger le problème. Relance la même commande : elle reprend à cet endroit. Pour installer depuis un fichier plutôt que depuis npm, voir [Sans clone](upgrade.md#without-a-clone).

À partir de maintenant, `okala` est une commande normale, et `okala install` répare l'installation. Pour passer plus tard à une version plus récente, suis [Mettre à jour okala](upgrade.md). Tu pourras [voir la liste des dépôts ou en ajouter un](configuration.md#which-repositories-okala-works-on) ensuite.

## Étape 2 : donner à chaque compte son identifiant {#step-2-give-each-account-its-credential}

Le guide demande les deux. okala ne les affiche jamais.

**GitHub, pour le spine.** Crée un [token à permissions fines](https://github.com/settings/personal-access-tokens/new) limité à ton dépôt, avec les permissions listées dans [Token GitHub](github-token.md#permissions), et colle-le. okala le vérifie auprès de GitHub avant de l'enregistrer : une erreur se voit donc maintenant, et non au milieu d'un job. Il crée ensuite ses labels sur GitHub. Si la branche de base de ton dépôt n'est pas `main`, ajoute `--base-branch <branch>` à la commande de l'étape 1, avec `--repo your-name/your-project`.

**Claude, pour les agents.** Le guide installe Claude Code pour `okala-agent`, avec ton accord, puis ouvre `claude setup-token` : connecte-toi avec ton abonnement à l'adresse affichée, et colle dans le terminal le code que tu reçois. Un token s'affiche alors : copie-le **sur une seule ligne**, et colle-le quand okala le demande.

Pour changer l'un des deux plus tard :

```bash
sudo okala auth github
sudo okala auth claude
```

## Étape 3 : préparer le dépôt {#step-3-prepare-the-repository}

```bash
git clone https://github.com/your-name/your-project.git ~/your-project
cd ~/your-project
okala init                  # avec ton compte, sans sudo
```

`init` te dit ce qu'il a fait de chaque fichier. Il crée ce qui manque, et n'écrase jamais une configuration ou un script de vérifications qui existe déjà.

| Fichier | À regarder |
|---|---|
| `.okala/config.yml` | `owners` : les seuls utilisateurs GitHub à qui okala obéit. Toutes les autres clés ont une valeur par défaut ([Configuration](configuration.md)). |
| `.okala/checks.sh` | Les commandes qui décident si un changement est sain : lint, tests, build. Si okala n'en a reconnu aucune, le script **échoue** tant que tu ne l'as pas écrit. |
| `CLAUDE.md` | Une courte section avec les règles pour les agents. Le reste du fichier n'est pas touché. |

Lis-les, puis mets-les sur `main`. okala ne fait confiance qu'à ce qui s'y trouve : un agent ne peut donc pas changer ses propres règles ou vérifications sur sa branche.

```bash
git add .okala CLAUDE.md && git commit -m "Set up okala" && git push origin main
```

## Étape 4 : tout vérifier {#step-4-check-everything}

```bash
sudo okala doctor
```

`doctor` teste l'installation depuis l'intérieur de chaque compte. Par exemple, il essaie de lire le token GitHub en tant qu'agent, et s'attend à échouer. Il lance aussi tes vérifications sur `main`, car aucun job ne peut passer si `main` est déjà rouge. Tu as fini quand il ne reste aucun `✖` ; sous chacun, `→` donne la commande qui le corrige :

```text
✔ secrets, seen by okala-agent: out of reach
✔ spine, called by okala-agent: starts, and refuses a config chosen by the agent
✖ Claude Code: not installed for okala-agent
    → sudo -iu okala-agent bash -c 'curl -fsSL https://claude.ai/install.sh | bash'
```

## Étape 5 : confier une issue {#step-5-hand-over-an-issue}

Cherche d'abord les issues ouvertes qui portent encore le label `okala`, par exemple après un essai précédent. Ferme-les ou retire le label, sinon okala les prendra pour du nouveau travail.

Ouvre ensuite une issue comme tu le ferais pour un collègue : ce que tu veux, et comment savoir que ça marche. Plus la seconde partie est claire, meilleurs seront la spécification et les tests. Ajoute le label `okala`.

> **Ajouter une fonction greet**
>
> `greet(name)` dans `src/greet.ts` renvoie `hi <name>`. Un nom vide renvoie `hi there`.

Tu ne choisis ni le risque ni le type : l'agent intake les évalue, et le risque décide combien de fois okala te demande ton accord. Tu peux corriger ensuite avec `/risk` ou `/kind`.

## Étape 6 : lancer okala {#step-6-run-okala}

```bash
okala run                   # sans sudo ; il demande ton mot de passe ; `sudo okala passwordless` l'évite
okala watch                 # dans un second terminal : suivre en direct (--web : sur une page)
okala status                # les mêmes jobs, en quelques lignes
```

Un lancement est un passage sur le dépôt. Le spine fait d'abord tout ce qu'il peut faire seul : lire tes commentaires et tes fusions sur GitHub, puis lancer les vérifications et les fusions en attente. Il ouvre ensuite **une session Claude par agent** qu'un job attend, chacune avec ses droits et son budget, jusqu'à ce qu'aucun job ne puisse avancer. Choisis une situation :

<RunSimulator />

Avec l'issue de l'étape 5, tu vois chaque agent commencer et finir, avec son coût :

```text
okala run on your-name/your-project
✔ issue-1 is a new job, now at intake
▶ issue-1: intake is at work (opus, up to $5.00)
✔ issue-1: intake is done (0:48, $0.21)
✔ issue-1 is now at spec
▶ issue-1: spec-writer is at work (opus, up to $4.79)
```

Un job prend de quelques minutes à une heure ou plus, selon l'issue et tes vérifications. Tu peux arrêter avec Ctrl-C et relancer plus tard : il reprend.

## La suite {#what-comes-next}

Le job traverse les étapes du [cycle de vie d'un job](job-lifecycle.md), que tu peux y rejouer. Un job à faible risque n'attend rien de toi. Sinon, okala ajoute `needs-human` ou `needs-info`, explique pourquoi dans un commentaire, et attend ta réponse :

| okala s'arrête parce que | Tu réponds sur l'issue |
|---|---|
| la spécification ou la conception demande ton accord (risque moyen ou élevé) | `/approve`, ou `/revise <feedback>` |
| l'issue n'est pas claire (`needs-info`) | un commentaire normal, en tant qu'auteur de l'issue |
| okala ne fusionne pas seul ce genre de PR : nouvelle dépendance, gros diff, doute de l'approver | fusionne toi-même la PR, `/revise <feedback>`, ou `/reject <reason>` |
| quelque chose a cassé : fichier d'agent invalide, CI en échec | `/retry` |
| le job a épuisé son budget | augmente `budget.max_usd_per_job` sur la branche de base, puis `/retry` |

`/hold` sur la PR arrête la fusion à tout moment. Le prochain `okala run` lit ta réponse. Toutes les commandes : [Commandes et labels](commands.md#slash-commands).

Quand tu lui feras confiance sur ce dépôt, un timer pourra remplacer les lancements manuels :

```bash
sudo okala schedule         # toutes les 10 minutes par défaut
sudo okala schedule --off   # l'arrête
```

## En cas de problème {#troubleshooting}

Commence par `sudo okala doctor` : il nomme le problème et la commande qui le corrige.

| Message | Que faire |
|---|---|
| `no system-wide Node.js (a version under nvm cannot be used)` | Installe Node.js 22.12+ depuis ta distribution ou NodeSource, puis refais l'étape 1. |
| `… anyone who can write there could replace okala` | `sudo chmod go-w /usr/local /usr/local/lib /usr/local/bin`, puis refais l'étape 1. |
| `cannot read the GitHub token …` | `sudo okala auth github` n'a pas été lancé, ou a refusé le token. |
| `the token cannot read: …` | Ajoute les permissions nommées dans les réglages du token sur GitHub, puis relance `sudo okala auth github`. |
| `run okala init as yourself, without sudo` | Lance-le sans `sudo`, dans ton propre clone. |
| `checks of …: red on origin/main` dans `doctor` | Répare d'abord `main` : avec une base rouge, aucun job ne peut passer. S'il manque un outil, installe-le pour tout le système. |
| `… no progress in the last try` | L'agent n'a rien changé : souvent la limite de ton abonnement, ou une limite de temps. `okala status` donne la raison. okala attend avant de réessayer ; `okala run --force` réessaie tout de suite. |
| `… the budget of this run is used` | `budget.max_usd_per_run` est atteint. Relance `okala run` pour continuer. |

## Nettoyer {#clean-up}

Ferme l'issue, ou retire son label `okala`. Pour enlever okala de la machine, suis [Le retirer](os-users.md#remove-it), puis supprime le token sur GitHub.

## Pour aller plus loin {#where-next}

- [Cycle de vie d'un job](job-lifecycle.md) : toutes les étapes et les portes, avec un job à suivre pas à pas.
- [Commandes et labels](commands.md) : toutes les commandes et options.
- [Mettre à jour okala](upgrade.md) : prendre une nouvelle version sans perdre un job.
- [Modèle de sécurité](security.md) : ce qu'okala protège, et comment.
