# Architecture

![Architecture d'okala, phase 1](architecture.svg)

## Composants {#components}

| Composant | Exécuté par | Nature | Responsabilité |
|---|---|---|---|
| **Timer systemd** | `okala-agent` | — | Lance `okala run` `schedule_every` (10 min par défaut) après la fin du passage précédent. Installé par `sudo okala schedule`. Tu peux aussi lancer un passage à la main. |
| **`okala run`** | toi → `okala-agent` | déterministe | Prend un verrou par dépôt, laisse le spine synchroniser, vérifier et fusionner, puis lance les agents que chaque job attend, un job à la fois, jusqu'à ce que rien ne puisse avancer. Enregistre chaque coût par le spine. Il ne juge rien ([décision 029](../decisions.md)). |
| **Agents** | `okala-agent` | LLM | intake, spec-writer, architect, builder, relecteurs, approver. Chacun est une session Claude Code sans interface, avec son prompt (`agents/`), son modèle, ses droits et son budget. Un worktree git par job, un fichier de sortie par agent ([contrat](agent-output.md)). |
| **Spine** (`okala job …`) | `okala` | déterministe | Machine à états, routage par risque, porte des vérifications, garde-fous de fusion, coût et budget, adaptateur GitHub. Refuse tout mouvement interdit. Seul détenteur du token GitHub et seul lien avec GitHub. |
| **Stockage des jobs** | `okala` | données | `~/.okala/<owner>/<repo>/jobs/<id>/` : `job.json`, l'issue citée, les fichiers des agents, les journaux des vérifications, le coût. |
| **`okala watch`** | toi → `okala-agent` | déterministe | Vue en direct d'un passage, dans un terminal ou sur une page locale (`--web`). Un lecteur, dans le compte `okala-agent`, calcule l'état à partir du journal qu'écrit `okala run` ; ton compte l'affiche ([décision 031](../decisions.md)). La page vient d'un petit serveur dans ton compte, sur `127.0.0.1` seulement ([décision 032](../decisions.md)). Elle ouvre aussi ce qu'un agent a écrit, que le lecteur va lire à la demande ([décision 033](../decisions.md)). |

## Les deux frontières qui comptent {#the-two-boundaries-that-matter}

1. **La frontière des privilèges (sudo).** Claude Code tourne sous `okala-agent`, qui n'a aucun identifiant GitHub. Une seule règle sudo lui permet de lancer `okala job …` en tant qu'`okala`. L'agent peut donc demander des transitions autorisées et rien d'autre ; le spine vérifie les preuves et refuse le reste. Vérifié par le [spike de la phase 0](https://github.com/mikamboo/okala/blob/main/spike/REPORT.md). Rien sur le disque n'est partagé de part et d'autre : les agents ont leur propre clone, et les vérifications du projet, qui exécutent du code écrit par les agents, ont un troisième utilisateur, `okala-checks` ([décision 023](../decisions.md)).
2. **Juger n'est pas décider.** Les agents jugent (est-ce que ça vaut la peine, que construire, est-ce bon). Le spine décide de ce qui est permis (quelle porte bloque, si les vérifications passent, si une fusion peut avoir lieu). Un agent qui se trompe ou qui est manipulé peut rendre un mauvais verdict, mais il ne peut ni sauter une porte, ni fusionner sans les garde-fous, ni pousser en dehors de `agent/*`.

## Organisation du code {#code-layout}

| Dossier | Règle | Contenu |
|---|---|---|
| `src/core` | Pur : ni système de fichiers, ni réseau, ni horloge | Machine à états, routage, contrat de sortie, commandes, garde-fous de fusion, coût, construction d'`issue.md`, l'état et l'écran d'`okala watch` |
| `src/config` | Analyse pure, un seul chargeur | Schéma et chargeur de `.okala/config.yml` |
| `src/io` | Effets locaux seulement | Stockage et verrous des jobs, collecte des diffs git, porte des vérifications, et échanges entre utilisateurs système (`frame`, `exchange`, `agent-side`, `checks-runner`, `installed`) |
| `src/github` | Le seul code qui parle à GitHub | `GitHubPort`, l'adaptateur Octokit, `FakeGitHub` pour les tests |
| `src/web` | Le seul code qui tourne dans un navigateur | La page d'`okala watch --web`, avec son HTML et son CSS dans `web/` |
| `src/ops` | Ce qui tourne autour du spine | `okala run` et les sessions qu'il lance, `okala watch`, le hook `Stop`, `install`, `auth`, `doctor`, `schedule`, `passwordless`, `init` |
| `agents` | Des prompts seulement | Un rôle par fichier, les règles communes (`common.md`), et `chat.md` pour `okala chat` |
| `src/cli` | Relie le reste | Les commandes `okala` et les programmes installés (`okala-job`, `okala-exchange`, `okala-checks`, `okala-session`, `okala-admin`) |

## Qui parle à qui, une fois installé {#who-talks-to-whom-once-installed}

| Programme | Exécuté par | Lancé par | Reçoit | Renvoie |
|---|---|---|---|---|
| `okala-session` | `okala-agent` | toi, par sudo, ou le timer ; Claude Code pour le hook `Stop` | `run`, `watch`, `status`, `chat` ou `verify` | l'avancement, dans le terminal ou le journal ; pour `watch`, un état JSON par ligne ; pour le hook, la raison pour laquelle l'agent doit continuer |
| `okala-job` | `okala` | `okala-agent`, par sudo | une commande du spine | une ligne par résultat |
| `okala-exchange` | `okala-agent` | `okala`, par sudo | une demande, et des commits sous forme de bundle git | le fichier d'un agent, ou les commits du builder |
| `okala-checks` | `okala-checks` | `okala`, par sudo | le commit à vérifier et le `checks.sh` de la branche de base | le code de sortie et la fin du journal |

Les commits du builder arrivent au spine quand le job quitte `build`. Les commits faits après sont ignorés jusqu'au prochain tour de construction : ce qui a été vérifié est donc ce qui est fusionné.

## Évolution {#evolution}

Ce qui lance les agents, et le harnais qui les fait tourner, sont les parties qui changent d'une phase à l'autre. Le spine, les rôles et les portes restent les mêmes.

| Phase | Lanceur | Pourquoi |
|---|---|---|
| 1 | `okala run`, qui lance Claude Code | Un seul environnement, ton abonnement Claude, pas de LLM entre les agents |
| 2 | Le même, aussi dans un conteneur | Une autre façon d'installer okala, macOS compris ([décision 050](../decisions.md)) |
| 3 | `okala run`, avec un fournisseur et un harnais au choix | Claude Code ou OpenCode, avec d'autres modèles, comparés par des évaluations ([décision 051](../decisions.md)) |
| 4 | Le même, avec le builder dans son propre conteneur | Un builder hostile ne peut plus falsifier un verdict |
| 5 | le démon `okala serve` | Webhooks, jobs en parallèle, runners distants |
