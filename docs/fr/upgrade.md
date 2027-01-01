# Mettre à jour okala

Installe un okala plus récent sur une machine qui le fait déjà tourner, en 2 minutes environ. Tes tokens, tes dépôts et tes jobs restent en place.

Cette page concerne l'[installation avec trois utilisateurs](os-users.md#set-up-the-three-users-linux-and-wsl), sur Linux et WSL. Pour l'autre, voir [Installation manuelle](#manual-setup).

## Mettre à jour en une commande {#upgrade-in-one-command}

```bash
okala upgrade                # la dernière version
okala upgrade --check        # dit seulement s'il y en a une
```

Lance-la avec ton compte, **sans `sudo`** : compiler okala exécute du code de ses dépendances, ce que root ne doit pas faire. Elle demande ton mot de passe au moment d'installer.

Ces étapes concernent un okala installé depuis ton clone. Depuis npm, rien n'est compilé : voir [Sans clone](#without-a-clone).

1. Elle cherche la dernière [version publiée](https://github.com/mikamboo/okala/releases) avec ton propre accès git, et affiche les notes de chaque version franchie. Lis d'abord **What to do**, si cette partie existe.
2. Elle te demande ton accord. Rien n'a changé jusque-là.
3. Elle compile cette version dans ton clone d'okala (`~/okala`).
4. Elle passe la main à la nouvelle version, avec `sudo`. Celle-ci lit la configuration de chaque projet, démarre une fois, puis remplace l'ancienne.
5. Elle lance `sudo okala doctor`, sans les vérifications de tes projets.

**Si une étape échoue avant le remplacement de l'ancienne version, rien ne change :** l'ancienne reste installée, et ton clone revient où il était.

Ferme d'abord `okala watch` et `okala chat`, et attends la fin du passage en cours : il ne faut pas remplacer okala pendant qu'il travaille, et la commande refuse. Les jobs n'ont pas besoin d'être finis : celui qui attend ton `/approve` peut attendre pendant la mise à jour.

`sudo okala doctor` signale qu'une nouvelle version est disponible. `okala --version` montre celle que tu utilises, avec son commit : `0.1.0 (a1b2c3d, 2026-12-30)`.

### Ce que veulent dire les numéros {#what-the-numbers-mean}

okala est avant la 1.0.0. Un **correctif** (de `0.1.0` à `0.1.1`) ne te demande jamais rien. Une **version mineure** (de `0.1.1` à `0.2.0`) le peut : ses notes disent quoi. Seule la dernière version est corrigée.

### Sans clone {#without-a-clone}

`npx okala install` prend okala sur npm, déjà compilé, avec ses dépendances dedans. Chaque version publiée existe aussi en un fichier, `okala-X.Y.Z.tgz`. Rien n'est compilé chez toi : ni git ni clone ne sont nécessaires. La façon dont okala a été installé décide d'où vient la version suivante :

| Installé depuis | `okala upgrade` |
|---|---|
| Ton clone | y compile la version publiée suivante, comme ci-dessus |
| Le fichier d'une [version publiée](https://github.com/mikamboo/okala/releases) | s'arrête, et te dit de télécharger le fichier suivant, puis de lancer `npx ./okala-X.Y.Z.tgz install` dans son dossier |
| npm | télécharge la version suivante depuis npm, affiche ses notes, demande ton accord, puis l'installe |

Installer depuis npm ou depuis un fichier fait oublier ton clone à okala. Pour recommencer à compiler dans le clone, installe de nouveau depuis lui.

### Avec l'image Docker {#with-the-docker-image}

Un okala venu avec son [image Docker](docker.md#upgrade) se met à jour avec une nouvelle image. `okala upgrade` n'y change rien, avec ou sans `--check` et `--to` : une mise à jour faite dans le conteneur serait perdue quand le conteneur est recréé. Attends la fin de tout `okala run`, puis lance ceci sur l'hôte, dans le dossier de `compose.yaml` :

```bash
docker compose pull
docker compose up --detach --wait
```

Si tu as construit ta propre image par-dessus, [change plutôt sa ligne `FROM`](docker.md#upgrade).

## Ce que touche une mise à jour {#what-an-upgrade-touches}

Avec un clone, il y a deux copies d'okala : ton clone, où tu le compiles, et la copie installée, celle qui tourne. `okala upgrade` compile la première, puis `okala install` la copie à la place de la seconde.

| | Après `okala install` |
|---|---|
| Programmes et agents, dans `/usr/local/lib/okala` | **Remplacés** |
| Règles sudo, dans `/etc/sudoers.d/okala` | Mises à jour si la nouvelle version les change |
| [Règle sans mot de passe](commands.md#run-without-a-password), si tu l'as activée | Conservée |
| Tokens GitHub et Claude | Conservés |
| Dépôts enregistrés, dans `/etc/okala/repos.json` | Conservés |
| Jobs, leur historique et leurs worktrees | Conservés ; le passage suivant reprend chaque job à son étape |
| Timers | Arrêtés pendant l'installation, puis relancés au même intervalle |
| `.okala/` et `CLAUDE.md` dans tes projets | Pas touchés : [à toi de les mettre à jour](#update-your-projects) |

## Mettre à jour tes projets {#update-your-projects}

Une nouvelle version peut apporter de nouveaux labels, ou de nouvelles règles pour les agents dans `CLAUDE.md`. Pour chaque projet :

```bash
sudo okala labels --repo <owner>/<repo>           # ne crée que ce qui manque
cd ~/<your project>
okala init                                        # montre ce qui diffère dans CLAUDE.md, s'il y a lieu
okala init --update                               # l'applique ; puis committe et fusionne
```

`init` n'écrase jamais ta configuration ni ton script de vérifications.

## Revenir à la version précédente {#go-back-to-the-previous-version}

```bash
okala upgrade --to v0.1.0    # la version que tu veux
```

- Si les deux versions écrivent les jobs dans le même format, c'est sans danger à tout moment.
- Si la plus récente a changé le format, revenir en arrière n'est sans danger qu'avant son premier passage. Après, l'ancienne version laisse de côté chaque job écrit par la nouvelle, le dit (`skipped: job … was written by a newer okala`) et n'y touche pas. Installe la version qu'elle nomme pour continuer ce job.
- Si tu as ajouté une nouvelle clé à une configuration, retire-la d'abord : l'ancienne version refuse de s'installer si elle ne peut pas lire une configuration.

## Compatibilité {#compatibility}

- **Jobs :** une version lit les jobs de la version mineure précédente. Le format ne change que si c'est nécessaire.
- **Configuration :** la configuration de la version mineure précédente est toujours lue.
- **Comment c'est vérifié :** `test/compat/` garde des fichiers tels que chaque version les a écrits, une configuration et un job à chaque étape. Les tests les lisent avec le code actuel.

## Mettre à jour à la main {#upgrade-by-hand}

Pour un okala antérieur à `v0.1.0`, qui n'a pas `okala upgrade`, ou pour voir chaque étape :

```bash
cd ~/okala
git fetch origin --tags
git switch --detach "$(git describe --tags --abbrev=0 origin/main 2>/dev/null || echo origin/main)"    # la dernière version publiée
corepack pnpm install && corepack pnpm build
sudo node dist/cli/index.js install
sudo okala doctor
```

::: warning Pas `sudo okala install`
Cette commande lance la copie installée, qui peut se réparer mais pas se mettre à jour elle-même. Elle répond `repaired, still …`.
:::

## Installation manuelle {#manual-setup}

Avec l'[installation manuelle](os-users.md#manual-setup-one-user), par exemple sur macOS, le clone est l'installation. Il n'y a ni `okala upgrade`, ni `okala install`, ni timer, ni `doctor`. En tant qu'utilisateur `okala`, sans aucune commande `okala job` en cours, lance les quatre premières lignes [ci-dessus](#upgrade-by-hand), puis essaie la nouvelle version sur la configuration de chaque projet :

```bash
cd ~/work/<repo>
git fetch origin
git show origin/main:.okala/config.yml > /tmp/okala-config.yml
okala config validate /tmp/okala-config.yml
```

## En cas de problème {#troubleshooting}

| Ce que tu vois | Que faire |
|---|---|
| `okala is working (…)` | Un passage, `okala watch` ou `okala chat` est ouvert. Attends ou ferme-le, puis relance `okala upgrade`. |
| `the new okala refuses a project's config` | Corrige la clé nommée sur la branche de base ([Configuration](configuration.md)), puis relance `okala upgrade`. |
| `config of …: not checked (…)` | Son token ou GitHub n'a pas répondu. La mise à jour continue ; `sudo okala doctor` contrôle de nouveau cette configuration. |
| `… holds changes of its own` | Ton clone a été modifié. `git -C ~/okala status` montre quoi ; committe-le sur une branche ou retire-le. |
| `… is not its git clone any more` | Le clone a été déplacé ou supprimé. Clone okala de nouveau à l'endroit donné par le message. |
| `… was installed from a file` | okala ne sait pas où est la version suivante. Télécharge son fichier et [installe-le](#without-a-clone). |
| `git ls-remote failed`, ou `not checked` dans `doctor` | git ne peut pas lire le dépôt d'okala depuis ton compte. Essaie `git -C ~/okala fetch`, et reconnecte-toi à GitHub s'il le demande. |
| `… could not be built` | L'ancienne version est toujours en place. Les lignes au-dessus disent pourquoi ; réessaie, ou ouvre une issue avec elles. |
| `the new okala does not start` | L'ancienne version est toujours en place. Ouvre une issue avec le message. |
| `no system-wide Node.js …` | La nouvelle version a besoin d'un Node.js plus récent. Le message donne la version ; installe-la pour tout le système, puis relance `okala upgrade`. |
| `the new version is installed, but its timer did not start` | Lance `sudo okala schedule --repo <owner>/<repo>` pour chaque dépôt, avec `--every` si tu avais choisi un intervalle. |
| `… was built from … but is now at …` | Tu as mis à jour à la main sans compiler. Lance les commandes du message, puis de nouveau `okala install`. |
| `okala and its installed copy are not the same version` | Lance la commande du message dans ton clone d'okala. |
| `skipped: job … was written by a newer okala …` | Tu es revenu à une version plus ancienne. Installe la version nommée par le message ; les autres jobs continuent en attendant. |
| `skipped: corrupt job …` | Le `job.json` de ce job est abîmé, ou contient quelque chose qu'okala ne connaît pas. Les autres jobs continuent. Ouvre une issue avec le message. |
