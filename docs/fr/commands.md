# Commandes et labels

## Commandes en commentaire {#slash-commands}

Écris-les dans un commentaire de l'issue ou de sa PR. État : **disponible** avec `okala job sync`, qui lit les nouveaux commentaires de chaque job actif.

| Commande | Effet |
|---|---|
| `/approve` | Ouvre la porte humaine que le job attend (G1 ou G2). |
| `/revise <feedback>` | Envoie ton retour à l'agent de la porte en cours (spec-writer à G1, architect à G2, builder quand le job t'est revenu ; de nouveau le spec-writer, l'architect ou l'intake si le job s'est mis en pause à cette étape). Le retour continue sur les lignes suivantes, jusqu'à une ligne vide ou une autre commande. |
| `/hold` | Ajoute `do-not-merge/hold` : okala ne fusionnera pas la PR. |
| `/hold cancel` | Lève la suspension. Un job qui n'attendait que cela continue vers la fusion au prochain run, sans relancer d'agent. |
| `/retry` | Relance l'étape où okala a mis le job en pause, dans le même tour, quand rien n'a été jugé dans le code : fichier d'agent invalide, construction qui n'a rien changé, fusion bloquée par une suspension, CI ou GitHub en échec, budget épuisé (augmente-le d'abord). Après la porte, seulement si HEAD est toujours le commit qu'elle a validé. Sinon (builder bloqué, nombre maximal de tours, conflit avec la base, HEAD déplacé), le job retourne en construction dans un nouveau tour, avec une note dans `feedback.md`. Un fichier de spécification, de conception ou d'intake que ton retour renvoie est aussi déplacé dans `history/`. Le commentaire de pause dit lequel des deux `/retry` fera. Un fichier encore invalide au moment de réessayer est déplacé dans `history/`, pour que l'agent reprenne. |
| `/reject <reason>` | Termine le job et ferme sa PR. La raison est obligatoire. |
| `/risk low\|medium\|high` | Corrige le risque évalué par l'intake ; le job est rerouté. Seulement après l'intake et avant la construction. |
| `/kind feature\|bug\|chore\|docs` | Corrige le type. |

Fusionner toi-même la PR vaut toujours approbation finale.

**Les règles qu'okala applique en lisant les commentaires**

- Seuls les identifiants listés dans `owners` peuvent commander okala (sans distinction de majuscules). Les autres commentaires sont ignorés.
- Une commande doit être en début de ligne. Au milieu d'une phrase, dans une citation (`>`), dans du code en ligne ou dans un bloc de code, elle ne compte pas : tu peux donc expliquer une commande sans la déclencher.
- Les commentaires d'okala portent un marqueur caché `<!-- okala -->` et ne sont jamais lus comme des commandes.
- Les commandes inconnues ou mal formées (`/lgtm`, `/risk extreme`, `/reject` sans raison) te sont signalées, jamais devinées.

```text
/revise Use integer CFA francs, never floats.
Add a test for a zero quantity.

/hold
```

Ce commentaire envoie un retour de deux lignes, puis suspend la fusion de la PR.

## Ce qu'okala affiche {#what-okala-prints}

Dans un terminal, chaque message commence par une icône : `◆` une étape, `▶` un agent au travail, `✔` fait, `◌` en attente, `▲` un avertissement, `✖` un problème, `•` une information, `★` la fin. Une ligne qui commence par `$` est une commande à copier, sans le `$`.

Dans un fichier, un tube ou le journal du timer, les mêmes messages sont en texte simple : seuls `✓`, `!` et `✗` restent. La sortie d'`okala job` et de `--json` est faite pour des programmes et n'a jamais d'icône.

`NO_COLOR=1` retire les couleurs et garde les icônes. Il n'a pas d'effet sur les commandes qui passent par `sudo`, comme `doctor` ou `run` : `sudo` ne le transmet pas.

## Commandes du spine (`okala job …`) {#spine-commands-okala-job}

`okala run` ne fait avancer les jobs que par ces commandes ; avec l'[installation manuelle](os-users.md#manual-setup-one-user), tu peux aussi les lancer à la main. Elles s'exécutent sous l'utilisateur système `okala`, ont besoin d'[`OKALA_GITHUB_TOKEN`](github-token.md), et travaillent sur le dépôt du dossier courant (`origin` doit être un dépôt distant github.com). Chacune affiche une ligne par résultat et sort avec `0` (fait ou en attente), `3` (refusé par le spine, avec la raison) ou `1` (erreur inattendue).

| Commande | Ce qu'elle fait |
|---|---|
| `okala job queue` | Liste les issues ouvertes qui ont le label `okala` et pas encore de job (`new #12 …`), puis chaque job actif. Comme `summary` et `sync`, elle finit par une ligne `skipped: …` pour chaque job qu'elle ne peut pas lire. |
| `okala job create <issue>` | Crée un job : `job.json`, `issue.md` (citée, filtrée), un worktree sur `agent/issue-<n>`, le label `status/intake`. |
| `okala job route <id>` | Applique le verdict de l'intake lu dans `intake.md` : route et pose les labels (`kind/*`, `risk/*`), demande des précisions, ou rejette. |
| `okala job advance <id> [to]` | Fait sortir un job de spec, design, build, review ou approve. Le spine lit les fichiers des agents et décide de la destination (arrêts G1, G2 et G3 compris) ; `to`, s'il est donné, doit correspondre. À build, pousse la branche et ouvre une PR en brouillon. À approve, applique les garde-fous de fusion. |
| `okala job gate <id>` | Lance la porte des vérifications, publie `okala/checks`, puis passe en relecture, retourne en construction, ou te consulte à `max_rounds`. |
| `okala job merge <id>` | G3 : se synchronise avec la base (te consulte en cas de conflit), relance la porte, attend la CI (`waiting …`), marque la PR prête et fusionne au commit vérifié. |
| `okala job sync` | Pour chaque job actif : les commandes des propriétaires, les réponses de l'auteur à `needs-info`, les PR fusionnées à la main, les issues fermées. |
| `okala job feedback <id>` | Dit où se trouve le retour des propriétaires (`feedback.md`) pour un job. |
| `okala job reject <id> --reason <text>` | Termine un job, comme `/reject` : commente, ferme sa PR ouverte, laisse l'issue ouverte. |
| `okala job summary` | Chaque job avec son étape, son tour, sa PR et son coût. |
| `okala job work` | Ce qui peut avancer maintenant, en JSON : portes, fusions, issues à commencer, et jobs à l'étape d'un agent, avec chaque agent à lancer, son modèle et son fichier. Un fichier déjà écrit est laissé de côté. Donne aussi ce qu'on peut montrer à une personne : chaque job ouvert avec le titre de son issue, les derniers terminés, les issues qui attendent, et pourquoi un job illisible est laissé de côté. Utilisée par `okala run`. |
| `okala job settings` | Ce dont `okala run` a besoin dans la configuration, en JSON. |
| `okala job cost <id> <usd>` | Ajoute au job ce qu'une session a dépensé, et met le job en pause quand son budget est épuisé. Utilisée par `okala run`. |

### Le spine installé (`okala-job`) {#the-installed-spine-okala-job}

Les agents n'appellent pas `okala job` mais `okala-job` : les mêmes commandes, derrière une règle sudo. Deux différences :

- `--config` n'existe pas. La configuration est celle de la branche de base.
- `--repo <owner/repo>` choisit un dépôt de [`/etc/okala/repos.json`](configuration.md#which-repositories-okala-works-on). Facultatif quand un seul est enregistré.

`gate` et `merge` répondent `waiting …` quand un autre job de la machine lance ses vérifications : relance-les plus tard. `okala install` l'installe.

## Préparer un projet (`okala init`) {#prepare-a-project-okala-init}

État : **disponible**. Lance-le avec ton compte, sans `sudo`, n'importe où dans ton clone. Il n'écrit que des fichiers dans ta copie de travail : tu les relis, tu les committes et tu les fusionnes dans la branche de base.

| Fichier | Ce que fait `okala init` |
|---|---|
| `.okala/config.yml` | Créé avec `owners` et `base_branch`. S'il existe, il est validé et conservé. |
| `.okala/checks.sh` (ou le chemin de la configuration) | Créé à partir des scripts `lint`, `typecheck`, `test` et `build` d'un projet pnpm ou npm, et de `ruff` et `pytest` d'un projet uv. Quand rien n'est reconnu, ou que les dépendances n'ont pas de lockfile, le script **échoue** tant que tu ne l'as pas écrit. S'il existe, il est conservé. |
| `CLAUDE.md` | Une section entre `<!-- okala:start -->` et `<!-- okala:end -->` est ajoutée, avec son diff. Le reste du fichier n'est jamais touché. |

| Option | Effet |
|---|---|
| `--owner <login...>` | Qui peut commander okala. Par défaut : le propriétaire du dépôt. Une organisation ne peut pas commenter : nomme donc des personnes. |
| `--base-branch <branch>` | Par défaut : la branche par défaut du dépôt distant, sinon `main`. |
| `--update` | Remplace une section okala de `CLAUDE.md` qui diffère. Sans cette option, okala montre le diff et ne change rien. |

Le relancer ne change rien. Lis le script de vérifications avant de le committer : c'est lui qui décide de ce qu'okala peut fusionner.

## Lancer okala (`run`, `watch`, `status`, `chat`, `schedule`) {#run-okala-run-watch-status-chat-schedule}

État : **disponible**, sur Linux et WSL, une fois `okala doctor` au vert. `run`, `watch`, `status` et `chat` entrent dans le compte `okala-agent` par `sudo`, qui demande *ton* mot de passe ; tape-les sans `sudo`. Pour ne plus le taper, vois [Lancer sans mot de passe](#run-without-a-password).

| Commande | Ce qu'elle fait |
|---|---|
| `okala run` | Un passage sur le dépôt, décrit plus bas. `--force` réessaie tout de suite ce qui n'a rien fait avancer la dernière fois. Sort avec `0`, `1` si une session ou un job a échoué, `2` s'il ne peut pas démarrer. |
| `okala watch` | Un passage en direct, dans un second terminal ou, avec `--web`, sur une page locale : [voir plus bas](#follow-a-run-okala-watch). Ne change rien. |
| `okala status` | Chaque job avec son étape, son tour, sa PR et son coût, puis la dernière session et les étapes qui attendent un nouvel essai. Ne change rien. Montre tous les dépôts enregistrés, sauf si `--repo` en nomme un. |
| `okala chat` | Une session Claude Code interactive en tant qu'`okala-agent`, pour demander ce que fait un job et pourquoi. Elle lit les jobs et les commandes `summary` et `queue` du spine, et te demande avant toute autre action. Modèle : `models.orchestrator`. Elle n'a pas de budget et ne compte pas dans le coût des jobs. |
| `sudo okala schedule` | Installe un timer systemd qui lance `okala run`. `--every <interval>` (`10m`, `1h`) remplace `schedule_every`. Relance la commande pour changer l'intervalle. |
| `sudo okala schedule --off` | Retire le timer et ses fichiers ; sans `--repo`, ceux de tous les dépôts. Un passage en cours va jusqu'à sa fin. |
| `sudo okala passwordless` | Permet à ton compte de lancer `run`, `watch` et `status` [sans mot de passe](#run-without-a-password). Désactivé tant que tu ne le demandes pas. |
| `sudo okala passwordless --off` | Redemande le mot de passe. |

`--repo <owner/repo>` choisit le dépôt quand plusieurs sont [enregistrés](configuration.md#which-repositories-okala-works-on).

### Ce que fait un passage {#what-one-run-does}

1. Il prend le verrou du dépôt. Un second passage au même moment le dit et s'arrête.
2. Il lit les commandes et les fusions faites sur GitHub (`okala job sync`).
3. Il mène chaque job aussi loin que possible : d'abord les fusions, puis les portes, puis les agents, puis les nouvelles issues dans la limite de `concurrency`. Les fusions et les portes n'ont pas besoin de Claude, et n'avoir rien à faire ne coûte rien.
4. Pour un job qui attend des agents, il lance **une session Claude Code par agent**, enregistre leur coût, et laisse le spine lire leurs fichiers et faire avancer le job. Les relecteurs travaillent en même temps.
5. Il garde le résultat de chaque session dans `~okala-agent/.okala/<owner>/<repo>/sessions/` (les 200 dernières).

Pendant qu'il travaille, le passage écrit aussi `activity.jsonl` à côté de ce dossier : un événement JSON par ligne, pour les jobs, chaque étape, les outils qu'un agent utilise et sur quoi, et les coûts. Il ne contient jamais le contenu d'un fichier ni une réponse de Claude. Le passage suivant le remplace. Un journal impossible à écrire est signalé et n'arrête pas le passage.

Un seul passage peut donc mener une issue jusqu'à sa fusion. Il s'arrête à une porte qui t'attend, quand `budget.max_usd_per_run` est épuisé, ou quand rien ne peut avancer.

**Ce qui limite une session**

| Limite | Valeur |
|---|---|
| Temps | `step_timeout_minutes` ; le double pour le builder, qui lance aussi les vérifications |
| Argent | Le plus petit de ce qui reste de `max_usd_per_job` et de `max_usd_per_run` ; les relecteurs se le partagent |
| Droits | [Ceux de son rôle](concepts.md#what-each-agent-may-do), donnés par okala sur la ligne de commande |

Les réglages Claude du projet, ses hooks, ses skills et ses serveurs MCP sont laissés de côté, car une branche de job pourrait les changer. Les agents lisent bien `CLAUDE.md` ou `AGENTS.md`, pour tes conventions.

Le builder lance tes vérifications en tant qu'`okala-agent` : les outils nécessaires (pnpm, uv…) doivent marcher pour ce compte, pas seulement pour `okala-checks`.

**Quand un agent ne fait rien avancer** (la limite de ton abonnement est atteinte, Claude ne répond pas, le temps est écoulé), okala attend avant de réessayer cette étape : 10 minutes, puis deux fois plus longtemps à chaque fois, jusqu'à 6 heures. Les autres jobs continuent. `okala status` montre quand aura lieu le prochain essai.

Tu peux arrêter un passage à tout moment (Ctrl-C) : Claude et ce qu'il a lancé sont arrêtés, et le passage suivant reprend chaque job à son étape. Le builder retrouve son travail inachevé dans son worktree. Claude Code ne donne aucun coût pour une session arrêtée ainsi : aucun n'est donc enregistré.

### Lancer sans mot de passe {#run-without-a-password}

`sudo okala passwordless`, tapé une fois depuis ton propre compte, ajoute une règle sudo pour toi et les dépôts enregistrés. Elle survit aux mises à jour.

| Sans mot de passe | Le demande encore | Pourquoi |
|---|---|---|
| `okala run`, `okala watch`, `okala status` | | Ils n'acceptent aucun argument libre |
| | `okala run --force` | Il saute les pauses qui épargnent ton abonnement Claude |
| | `okala chat` | Claude y dispose d'un shell : cela ouvrirait tout le compte `okala-agent` |
| | Tout ce que tu tapes avec `sudo` : installation, mise à jour, tokens, `doctor` | Ces commandes changent la machine ou ses secrets |

**Ce que tu acceptes :** tout programme lancé sous ton compte peut aussi démarrer un passage, sans que tu le remarques. Il peut consommer ton abonnement Claude, dans la limite des budgets et des pauses, et lire ce que `watch` montre. Il n'obtient ni shell ni token ([sécurité](security.md#tokens)).

Après avoir enregistré un autre dépôt, relance `sudo okala passwordless` : d'ici là, okala demande le mot de passe pour ce dépôt, et `doctor` le signale. Une seule personne à la fois peut avoir ce droit.

### Suivre un passage (`okala watch`) {#follow-a-run-okala-watch}

Ouvre-le dans un second terminal, pendant un passage ou entre deux, que ce soit toi ou le timer qui l'ait lancé. Il montre chaque job et, pour celui que tu choisis : chaque étape avec son agent, sa durée et son coût, ce que fait l'agent au travail, et ce qui t'attend.

| Touche | Effet |
|---|---|
| `↑` `↓` | Choisir un job. Au départ, okala montre celui qui est au travail, sinon celui qui t'attend. |
| `o` | Ouvrir le job sur GitHub : ce qui t'attend, sinon sa PR, sinon son issue. Sans navigateur sur cette machine, le lien est affiché. |
| `q` | Quitter. Le passage continue. |

- **Signes :** `●` au travail, `!` t'attend, `○` pas commencé, `✓` fait, `✗` échoué.
- **Il ne fait que lire.** Tu réponds sur GitHub, avec les [commandes en commentaire](#slash-commands).
- **Il ne coûte aucun token**, et au plus une lecture de GitHub, à l'ouverture. Entre deux passages, les jobs sont tels qu'à l'heure affichée en bas : ta réponse apparaît au passage suivant.
- **Le coût d'un agent** apparaît quand il finit : Claude Code ne le donne pas avant. Les vérifications montrent leur durée et leur résultat, pas leur sortie.
- **La frise** laisse de côté le temps où rien ne travaillait. Elle est masquée, avec le modèle, en dessous de 100 colonnes.
- **Dans un tube ou un fichier** (`okala watch | less`), il affiche l'état une fois, en texte brut.

#### Sur une page (`okala watch --web`) {#on-a-page-okala-watch-web}

`okala watch --web` affiche un lien ; ouvre-le dans ton navigateur. Ctrl+C arrête la page, et le passage continue. La page montre la même chose que le terminal, sous la forme d'une ligne d'agents :

- **Un agent s'allume quand il travaille.** Si ton système demande moins d'animations, il s'allume sans bouger.
- **Chaque job avance sur la ligne**, d'un agent au suivant, à travers les portes `G1`, `G2`, vérifications et `G3`. Une porte fermée, en orange, t'attend.
- **La liste donne à chaque job une icône et un mot :** Your turn (à toi), In progress (en cours), Failed (échoué), Waiting (en attente), Queued (en file), Merged (fusionné) ou Rejected (refusé). Choisis un job pour voir ses étapes, ses coûts, et ce que fait l'agent au travail.
- **Clique sur le résultat d'une étape**, comme « wrote the spec », pour lire ce que son agent a écrit : la spécification, la conception, le rapport du builder, une relecture ou le verdict de l'approver, à chaque tour. L'interrupteur en haut passe de l'aperçu (œil) au fichier tel quel (`</>`) ; les boutons à côté copient le texte ou l'ouvrent dans un onglet. C'est la copie de l'agent ; ce que tu approuves est le texte sur GitHub.
- **Quand un job t'attend**, un bouton ouvre l'issue ou la PR où répondre. La page elle-même ne change rien.
- **Clair ou sombre :** la page suit ton système, sauf si tu choisis un thème en haut à droite.
- **Le titre de l'onglet** commence par le nombre de jobs qui t'attendent.

`--port <n>` règle le port (de 1024 à 65535) ; sans cette option, okala en prend un libre. Le lien change à chaque fois et ne marche que sur cette machine, Windows compris quand okala tourne dans WSL. Ne le partage pas : c'est lui qui donne accès à la page ([pourquoi](security.md#the-local-page)).

`--host <address>` sert dans un conteneur : là, `127.0.0.1` désigne le conteneur lui-même, et un port publié ne l'atteint pas. Publie le port sous le même numéro, pour ta machine seulement, comme avec `-p 127.0.0.1:48080:48080`, puis lance `okala watch --web --port 48080 --host 0.0.0.0` dans le conteneur. Le lien reste le même. Hors d'un conteneur, n'utilise pas cette option.

Si la commande réclame `okala install`, ton `okala` et celui qui est installé n'ont pas la même version.

### Le timer {#the-timer}

L'intervalle commence à la fin d'un passage : les passages ne s'empilent donc jamais. Suis-le avec `systemctl list-timers 'okala-*'` et `journalctl -u 'okala-*'`.

Sur WSL, `schedule` a besoin de systemd : mets `[boot]` et `systemd=true` dans `/etc/wsl.conf`, puis `wsl --shutdown` depuis Windows. Windows arrête une machine WSL qui n'a aucun terminal ouvert, timer compris : gardes-en un ouvert pendant qu'okala travaille.

## Administration (`install`, `auth`, `labels`, `doctor`) {#administration-install-auth-labels-doctor}

État : **disponible**, sur Linux et WSL. Tu les lances avec `sudo`, sauf `okala upgrade`, qui demande lui-même ton mot de passe ; les agents ne le peuvent pas. Sur macOS elles s'arrêtent : utilise l'[installation manuelle](os-users.md#manual-setup-one-user). Elles sortent avec `0`, ou `2` avec la raison. `doctor` sort avec `1` quand un contrôle échoue.

| Commande | Ce qu'elle fait |
|---|---|
| `sudo okala install --repo <owner/repo>` | Crée `okala`, `okala-agent` et `okala-checks`, copie okala dans `/usr/local/lib/okala`, enregistre le dépôt et ajoute les règles sudo une fois que `visudo` les accepte. Refuse de remplacer okala pendant un passage, et arrête les timers en attendant. Relance-la pour réparer ou pour ajouter un dépôt ; pour une nouvelle version, utilise `okala upgrade`. Depuis le clone d'une nouvelle version, elle demande d'abord à celle-ci si elle accepte la configuration de chaque projet. Sans `sudo`, elle demande elle-même ton mot de passe ; elle marche donc aussi depuis npm : `npx okala install`, ou depuis le fichier d'une version publiée : `npx ./okala-X.Y.Z.tgz install`. `--repo` n'est obligatoire que la première fois ; `--base-branch <branch>` vaut `main` par défaut. Son nom avant la `v0.1.0`, `okala setup-users`, marche toujours. Dans un terminal et sans `sudo`, elle [te guide pour toute la machine](#the-guided-installation). |
| `okala upgrade` | Installe la dernière version publiée : affiche ses notes, demande ton accord, la compile dans ton clone, l'installe avec `sudo`, puis lance `doctor --no-checks`. `--check` dit seulement s'il y a une version plus récente ; `--to <version>` installe cette version, aussi pour revenir en arrière. Un échec avant le remplacement de l'ancienne version ne change rien. Sans clone, voir [d'où vient la version suivante](upgrade.md#without-a-clone). Sort avec `1` quand `doctor` trouve un problème. Voir [Mettre à jour okala](upgrade.md). |
| `sudo okala auth github` | Demande le [token GitHub](github-token.md) sans l'afficher, le vérifie auprès de GitHub, et l'enregistre pour `okala` seulement. Un token refusé n'est jamais enregistré et le précédent reste. `--repo <owner/repo>` choisit le dépôt quand plusieurs sont enregistrés. |
| `sudo okala auth claude` | Demande le token affiché par `claude setup-token` et l'enregistre pour `okala-agent` seulement. |
| `sudo okala labels` | Crée les [labels](#labels) qui manquent sur GitHub. Un label qui existe garde sa couleur et sa description. Tant que le projet n'a pas de configuration sur sa branche de base, le label de la file est `okala`. `--repo <owner/repo>` comme ci-dessus. |
| `sudo okala doctor` | Contrôle tout ce qui suit, et affiche la commande qui corrige chaque problème. `--no-checks` saute les vérifications des projets, la partie lente. `--machine` laisse les projets de côté : ni configuration, ni labels, ni vérifications. Avec elle, `--json` affiche une ligne de JSON pour un programme. |

`auth` lit aussi un tube, pour un gestionnaire de mots de passe : `pass okala/github | sudo okala auth github`.

### L'installation guidée {#the-guided-installation}

`okala install`, tapée dans un terminal sans `sudo`, prépare toute la machine :

1. **Machine :** les comptes, les programmes et les règles sudo. Elle demande le dépôt la première fois.
2. **GitHub :** dit quel token créer, l'enregistre, et crée les labels.
3. **Claude Code :** l'installe pour `okala-agent`, avec ton accord.
4. **Token Claude :** ouvre `claude setup-token`, puis enregistre le token que tu colles.
5. **Contrôle :** `okala doctor --machine`.

Elle s'arrête au premier problème et dit comment le corriger. Relance-la pour continuer : ce qui est déjà en place est sauté. Chaque étape est une des commandes ci-dessus, et le guide lui-même ne voit jamais de token. Elle sort avec `1` quand la machine n'est pas prête. Ensuite vient ton projet : [prépare-le](getting-started.md#step-3-prepare-the-repository).

Avec `sudo`, dans un script ou derrière un tube, `okala install` ne fait que l'étape 1 et ne demande rien. `--guided` est ce que le guide passe à cette étape ; tu n'en as pas besoin.

### Ce que contrôle `doctor` {#what-doctor-checks}

- **Comptes :** les trois utilisateurs existent, n'ont aucun groupe administrateur et ont un dossier personnel privé.
- **Installation :** seul root peut changer les programmes ; les règles sudo sont celles installées ; la version installée, avec un avertissement si le clone d'où elle vient contient une autre version compilée.
- **Version publiée :** s'il en existe une plus récente, lue avec l'accès git du propriétaire du clone, ou sur npm si okala en vient. Sans réseau ou sans accès, il indique `not checked` et n'échoue pas.
- **Règle sans mot de passe :** si elle est [activée](#run-without-a-password), et qu'elle ne contient rien qu'okala n'écrirait pas.
- **Frontière, essayée depuis l'intérieur de chaque compte :** `okala-agent` et `okala-checks` ne peuvent ni lire le token ni lancer d'autres commandes en tant qu'`okala` ; le spine refuse une configuration choisie par l'agent.
- **Par dépôt :** le token GitHub (permissions de lecture, avertissement 14 jours avant son expiration), la configuration sur la branche de base, les labels, et les vérifications, lancées en tant qu'`okala-checks` sur la branche de base.
- **Claude Code :** version 2.1.339 ou plus récente, et une connexion pour `okala-agent`.

Ce qu'il ne peut pas savoir, et qu'il te dit : si le token GitHub peut **écrire**, ce que seule la première écriture montre (sur un dépôt public, lire ne prouve aucune permission non plus), et si Claude accepte son token, ce que seul le premier passage montre.

### Où écrivent les agents {#where-agents-write}

Les fichiers sont dans `~/.okala/<owner>/<repo>/jobs/<id>/`, et le code du job dans son worktree, sous `worktrees/<id>`. Une fois okala installé, `~` est le dossier personnel d'`okala-agent` ; le spine garde sa propre copie de chaque fichier qu'il a jugé.

| Agent | Fichier |
|---|---|
| intake | `intake.md` |
| spec-writer | `spec.md` |
| architect | `design.md` |
| builder | `round-<n>/build.md` (et des commits dans le worktree ; okala pousse) |
| reviewer-`<name>` | `round-<n>/review-<name>.md` |
| approver | `round-<n>/approve.md` |

okala committe `spec.md` et `design.md` avec le code, dans `docs/specs/<id>/`. Les autres fichiers n'entrent jamais dans le dépôt.

okala leur donne `issue.md`, `feedback.md`, et à chaque tour `checks.md` et `diff.patch` : le changement que la porte a validé, pour les relecteurs, qui n'ont pas de shell.

## Labels {#labels}

| Famille | Labels | Posés par |
|---|---|---|
| Entrée | `okala` | Toi |
| Type | `kind/feature`, `kind/bug`, `kind/chore`, `kind/docs` | L'intake (ou `/kind`) |
| Risque | `risk/low`, `risk/medium`, `risk/high` | L'intake (ou `/risk`) |
| Étape | `status/intake`, `status/spec`, `status/design`, `status/build`, `status/review`, `status/approve` | okala, un seul à la fois |
| Attente | `needs-human`, `needs-info`, `okala:quota` | okala |
| Blocage | `do-not-merge/hold` | Toi ou `/hold` |
| Priorité (facultatif) | `priority/critical-urgent`, `priority/important-soon`, `priority/backlog` | Toi |

Les noms des labels suivent les conventions de Kubernetes et Prow : ils sont donc familiers à qui les connaît déjà.
