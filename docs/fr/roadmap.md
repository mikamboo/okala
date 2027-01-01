# Feuille de route

Où va l'usine, et où elle en est. Mise à jour dans la même pull request que le travail qu'elle décrit. Les décisions de conception correspondantes sont dans le [journal des décisions](../decisions.md) (en anglais).

Légende : ✅ fait · 🚧 en cours · ⏳ ensuite · 💤 plus tard

## Phase 0 : spike ✅ {#phase-0-spike}

Prouver que `claude -p` sans interface + des sous-agents en arrière-plan + le spine par sudo fonctionnent, avec un abonnement Claude. **GO le 2026-12-08, 9 critères sur 9** ([rapport](https://github.com/mikamboo/okala/blob/main/spike/REPORT.md)).

## Phase 1 : v0.1.0, le prototype ✅ {#phase-1-v0-1-0-the-prototype}

Objectif : une issue avec le label `okala` sur `okala-sandbox` va jusqu'à une PR fusionnée sans aide ; une feature à risque élevé s'arrête à G1 et G2. **Atteint le 2026-12-28.** Au 2026-12-29, okala y avait fusionné 11 jobs : 10 à risque faible sans approbation (8 en un seul tour, et un après qu'okala a demandé une précision qui manquait dans l'issue), et un [à risque élevé](https://github.com/mikamboo/okala-sandbox/issues/25) qui s'est arrêté à G1 et G2 pour une approbation. Ce sont de petits changements dans un projet témoin : ils ne remplacent pas les évaluations de la [phase 3](#phase-3-evals-models-and-harnesses).

| Lot | Périmètre | État |
|---|---|---|
| 0 | Projet témoin dans `okala-sandbox` (petite bibliothèque TypeScript + tests) | ✅ |
| 1 | Structure du projet, schéma de configuration, point d'entrée de la CLI | ✅ |
| 2 | Cœur pur : machine à états, routage, contrat de sortie, commandes | ✅ |
| 3 | Entrées-sorties locales : stockage des jobs, garde-fous de fusion, porte des vérifications, coût | ✅ |
| 4 | Adaptateur GitHub, construction d'`issue.md` (anti-injection) | ✅ |
| 5 | CLI du spine `okala job …` | ✅ |
| M2 | Test manuel du spine sur `okala-sandbox` | ✅ |
| 6 | CLI d'exploitation : `init`, `auth`, `install`, `doctor`, `run`, `schedule`, `status`, `chat`. En quatre parties : frontière du token ✅, comptes ✅ (`install`, `auth`, `doctor`), projet ✅ (`init`, `labels`), exécution ✅ (`run`, `schedule`, `status`, `chat`), puis `passwordless` ✅ | ✅ |
| 7 | Agents. En quatre parties : ce que le spine leur donne ✅ (texte complet à G1/G2, diff, agents à lancer, message de fusion), les 8 agents lancés un par un par `okala run` ✅, `INSTALL.md` et un premier vrai job sur `okala-sandbox` ✅ (2026-12-27 : de l'issue à la fusion en 5 minutes, un tour, 0,67 $), vue en direct ✅ (`okala watch`, qui remplace le tableau de bord : journal du passage ✅, terminal ✅, page locale ✅ ; essayé sur WSL) | ✅ |
| 8 | De bout en bout sur `okala-sandbox` ✅, [gestion des versions](#release-management) ✅, publication de `v0.1.0` ✅ | ✅ |

### Gestion des versions ✅ {#release-management}

Objectif : que les utilisateurs prennent chaque nouvelle version sans difficulté. Elle arrive avant `v0.1.0` ou avec elle.

| Partie | Périmètre | État |
|---|---|---|
| Savoir ce qui tourne | `okala --version` et `doctor` montrent le commit ; une [mise à jour et un retour en arrière](upgrade.md) sûrs | ✅ |
| Versions et tags | Versions sémantiques, un tag git `vX.Y.Z` par version ; les utilisateurs n'installent plus `main` | ✅ |
| Changelog par version | **Unreleased** devient la section de la version, avec ce que l'utilisateur doit faire | ✅ |
| Publication | Fusionner la pull request de version la publie : vérifications, tag, version GitHub avec ses notes et une archive ([comment](https://github.com/mikamboo/okala/blob/main/RELEASING.md), décision 038). La CI la dépose ensuite sur npm, où une personne l'approuve ✅ (décision 046) | ✅ |
| Recevoir une version | Les utilisateurs installent un tag ; `okala upgrade` prend le suivant ou revient en arrière, et `doctor` signale quand une version plus récente existe (décision 040) | ✅ |
| Installer | `okala install` remplace `setup-users` ✅ (décision 042) ; un seul fichier à installer, sans clone ni compilation ✅ (décision 043) ; une seule commande, du téléchargement à une machine prête ✅ (décision 044) ; sur npm depuis la `v0.2.0` : `npx okala install` ✅ | ✅ |
| Compatibilité | Les jobs en cours et les configurations de la version précédente sont testés avec la nouvelle ; une clé retirée est annoncée une version avant. Les jobs portent un format et un job illisible n'arrête plus les autres ✅ (décision 037) ; l'avertissement pour une clé retirée est une [règle des versions](https://github.com/mikamboo/okala/blob/main/RELEASING.md#remove-a-config-key), pour le premier retrait | ✅ |

## Phase 2 : installation Docker 🚧 {#phase-2-docker-install}

Objectif : installer okala partout, macOS compris, sans créer de comptes sur la machine. C'est une alternative à l'installation actuelle, qui reste prise en charge (décision 050). Docker est le moteur de référence ; `wslc`, celui que WSL inclut, est expérimental (décision 055). La documentation utilisateur arrive avec l'image officielle.

| Lot | Périmètre | État |
|---|---|---|
| 1 | Essai : okala entier dans un conteneur, avec ses trois utilisateurs système et ses règles sudo. Une vraie issue y est allée jusqu'à sa fusion ([rapport](https://github.com/mikamboo/okala/blob/main/spike/container/REPORT.md)) | ✅ |
| 2 | Image officielle, que chaque projet étend avec ses propres outils ([conception](https://github.com/mikamboo/okala/blob/main/docs/specs/docker-image/design.md), [plan](https://github.com/mikamboo/okala/blob/main/docs/specs/docker-image/plan.md), en anglais). L'image et son `compose.yaml` sont construits et testés par la CI ; [documentés](docker.md) ; publiés sur ghcr.io avec `v0.4.0`. Une vraie issue est allée jusqu'à sa fusion dans l'image ([okala-sandbox #38](https://github.com/mikamboo/okala-sandbox/issues/38)) | ✅ |
| 3 | Une planification sans systemd | 💤 |
| 4 | Volumes pour les tokens et les jobs, mise à jour, `doctor`. Les volumes, et le refus d'`okala upgrade` dans le conteneur, sont arrivés avec le lot 2 ; reste à faire : que `doctor` signale une image plus récente, et une sauvegarde des volumes | 💤 |
| 5 | `okala run --web` : le passage et sa page en une commande, avec une page accessible depuis l'hôte (`okala watch --web --host` ✅, décision 057) | 🚧 |

**Terminée quand** une issue va jusqu'à sa fusion dans le conteneur, suivie depuis le navigateur de l'hôte, sur Linux et macOS.

## Phase 3 : évaluations, modèles et harnais 💤 {#phase-3-evals-models-and-harnesses}

Objectif : ne plus dépendre d'un seul modèle ni d'un seul harnais, et prouver ce que vaut chaque choix (décision 051).

| Lot | Périmètre | État |
|---|---|---|
| 1 | Journal permanent des sessions : agent, harnais, modèle, durée, coût, résultat (décision 052) | 💤 |
| 2 | Évaluations : 5 à 10 issues de référence avec le résultat attendu, des tests cachés, une commande pour les rejouer | 💤 |
| 3 | Mesure de départ avec Claude Code et Claude, au moins 3 passages par issue | 💤 |
| 4 | Fournisseur au choix : Claude Code avec DeepSeek, par son API compatible Anthropic ; clé API et tarifs | 💤 |
| 5 | Une interface de harnais, puis OpenCode avec une API compatible OpenAI | 💤 |
| 6 | Harnais, fournisseur et modèle réglés par agent | 💤 |
| 7 | Ce qu'apporte chaque pièce du [harnais](harness.md) : la retirer, rejouer les évaluations, comparer | 💤 |

**Terminée quand** le même jeu compare trois configurations (Claude Code et Claude, Claude Code et DeepSeek, OpenCode et un modèle compatible OpenAI) sur le résultat, les tours, le coût et la durée.

## Phase 4 : usage réel et confiance 💤 {#phase-4-real-use-and-trust}

Objectif : utiliser okala sur des projets qui comptent.

| Lot | Périmètre | État |
|---|---|---|
| 1 | okala travaille sur son propre dépôt | 💤 |
| 2 | Mesure continue des vrais jobs : fusions sans reprise, tours, coût | 💤 |
| 3 | Une notification quand une porte t'attend | 💤 |
| 4 | Le builder isolé des autres agents, dans son propre conteneur | 💤 |
| 5 | Liste d'accès réseau autorisés, clés API protégées | 💤 |
| 6 | Essai d'une sandbox autour de toute la session du builder, hook `Stop` compris, quel que soit le harnais ([harnais](harness.md#isolate)) | 💤 |
| 7 | Le réseau des vérifications coupé ou filtré | 💤 |
| 8 | Les remarques de relecture qui reviennent deviennent un changement de `CLAUDE.md` ou des vérifications, validé par une personne | 💤 |
| 9 | La page du harnais découpée en `docs/harness/` (carte, sandbox, évaluations, veille), quand il y aura de quoi la remplir | 💤 |

**Terminée quand** 30 vraies issues sont traitées, dont 70 % fusionnées sans reprise, et que le builder ne peut plus falsifier un verdict.

**D'ici là**, garde okala pour des projets où une mauvaise fusion coûte peu, ou choisis `merge.mode: manual` ([risques restants](security.md#residual-risks)).

## Phase 5 : échelle 💤 {#phase-5-scale}

Démarre quand il y a une vraie demande ; son objectif sera fixé à ce moment-là.

- Plusieurs jobs traités en parallèle, conflits entre jobs, plusieurs dépôts à la fois.
- Des appels directs aux API pour les 7 agents qui n'écrivent qu'un fichier ; le builder garde un harnais.
- Une GitHub App `okala[bot]` à la place d'un token personnel.
- Le démon **`okala serve`**, des runners distants, une base de données partagée pour les jobs.

## Non prévu {#not-planned}

- **SaaS multi-client :** une hypothèse, à réexaminer après la phase 5. L'isolation des clients, les secrets et le journal d'audit viendraient avant le premier client.
- **Mémoire des agents d'un job à l'autre :** écartée volontairement (décision 052).
- **Hermes Agent** comme lanceur : abandonné (décision 051).
