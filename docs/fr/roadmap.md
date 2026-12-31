# Feuille de route

Où va l'usine, et où elle en est. Mise à jour dans la même pull request que le travail qu'elle décrit. Les décisions de conception correspondantes sont dans le [journal des décisions](../decisions.md) (en anglais).

Légende : ✅ fait · 🚧 en cours · ⏳ ensuite · 💤 plus tard

## Phase 0 : spike ✅ {#phase-0-spike}

Prouver que `claude -p` sans interface + des sous-agents en arrière-plan + le spine par sudo fonctionnent, avec un abonnement Claude. **GO le 2026-12-08, 9 critères sur 9** ([rapport](https://github.com/mikamboo/okala/blob/main/spike/REPORT.md)).

## Phase 1 : v0.1.0, le prototype 🚧 {#phase-1-v0-1-0-the-prototype}

Objectif : une issue avec le label `okala` sur `okala-sandbox` va jusqu'à une PR fusionnée sans aide ; une feature à risque élevé s'arrête à G1 et G2.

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
| 8 | De bout en bout sur `okala-sandbox` ✅, [gestion des versions](#release-management) 🚧, publication de `v0.1.0` ✅ | 🚧 |

### Gestion des versions 🚧 {#release-management}

Objectif : que les utilisateurs prennent chaque nouvelle version sans difficulté. Elle arrive avant `v0.1.0` ou avec elle.

| Partie | Périmètre | État |
|---|---|---|
| Savoir ce qui tourne | `okala --version` et `doctor` montrent le commit ; une [mise à jour et un retour en arrière](upgrade.md) sûrs | ✅ |
| Versions et tags | Versions sémantiques, un tag git `vX.Y.Z` par version ; les utilisateurs n'installent plus `main` | ✅ |
| Changelog par version | **Unreleased** devient la section de la version, avec ce que l'utilisateur doit faire | ✅ |
| Publication | Fusionner la pull request de version la publie : vérifications, tag, version GitHub avec ses notes et une archive ([comment](https://github.com/mikamboo/okala/blob/main/RELEASING.md), décision 038). La CI la dépose ensuite sur npm, où une personne l'approuve ✅ (décision 046) | ✅ |
| Recevoir une version | Les utilisateurs installent un tag ; `okala upgrade` prend le suivant ou revient en arrière, et `doctor` signale quand une version plus récente existe (décision 040) | ✅ |
| Installer | `okala install` remplace `setup-users` ✅ (décision 042) ; un seul fichier à installer, sans clone ni compilation ✅ (décision 043) ; une seule commande, du téléchargement à une machine prête ✅ (décision 044) ; sur npm depuis la `v0.2.0` : `npx okala install` ✅ | ✅ |
| Compatibilité | Les jobs en cours et les configurations de la version précédente sont testés avec la nouvelle ; une clé retirée est annoncée une version avant. Les jobs portent un format et un job illisible n'arrête plus les autres ✅ (décision 037) ; l'avertissement pour une clé retirée viendra avec le premier retrait | 🚧 |

## Phase 2 : durcissement 💤 {#phase-2-hardening}

- Isoler les agents (conteneur, liste d'accès réseau autorisés).
- Un utilisateur système séparé pour le builder, avant qu'okala travaille sur un projet important.
- Une GitHub App `okala[bot]` à la place d'un token personnel.
- Évaluations : un jeu d'issues de référence, le taux de fusion sans reprise, les tours, le coût.
- **Hermes Agent** comme autre lanceur (`okala run --orchestrator hermes`).
- Des jobs en parallèle (`concurrency > 1`).

## Phase 3 : fondations du SaaS 💤 {#phase-3-saas-foundations}

- Le démon **`okala serve`** : webhooks de la GitHub App, routage dans le code, même spine.
- Plan de contrôle serverless, runners cloud éphémères, tableau de bord animé en temps réel.
- Une **passerelle IA** devant les clés API du SaaS (routage, repli, budgets et mesure par client).

## Phase 4 : SaaS multi-client 💤 {#phase-4-multi-tenant-saas}

Isolation des clients, coffre à secrets, journal d'audit, règles par client, facturation, conformité (« Powered by Claude », DPA, hébergement dans l'UE).
