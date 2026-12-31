# Concepts

## L'idée en un paragraphe {#the-idea-in-one-paragraph}

Tu écris des **intentions** sous forme d'issues GitHub et tu leur donnes le label `okala`. okala transforme chaque issue en **un job, une branche (`agent/<n>-<slug>`) et une pull request**. Les agents apportent le jugement (est-ce que ça vaut la peine, quoi exactement, le code, est-ce bon). Un **spine** déterministe fait tout le reste : c'est le seul composant qui change l'état d'un job, parle à GitHub ou fusionne, et il refuse tout mouvement que le processus n'autorise pas.

## Qui fait quoi {#who-does-what}

| Composant | Rôle | État |
|---|---|---|
| **Toi** | Écrire les issues, répondre aux questions, approuver aux portes, fusionner ou suspendre | — |
| **Lanceur** (`okala run`) | Démarre les agents que chaque job attend, enregistre leur coût. Du simple code : il ne juge rien | disponible |
| **Spine** (`okala job …`) | Machine à états, routage, porte des vérifications, garde-fous de fusion, GitHub, coût | disponible |
| **Agents** (une session Claude Code chacun) | intake, spec-writer, architect, builder, relecteurs, approver | disponible |

Le lanceur est remplaçable : `okala run` aujourd'hui, un démon dédié `okala serve` pour passer à l'échelle. D'autres modèles et harnais que Claude Code arrivent en [phase 3](roadmap.md#phase-3-evals-models-and-harnesses). Le spine, les agents et les portes restent les mêmes.

### Ce que chaque agent peut faire {#what-each-agent-may-do}

| Agent | Outils | Peut écrire |
|---|---|---|
| intake, spec-writer, architect, relecteurs, approver | Lire et chercher dans les fichiers ; pas de shell | Son unique fichier |
| builder | Les mêmes, et un shell | Son worktree, son unique fichier, des commits signés `okala builder` |

Un agent ne peut pas terminer sa session tant que son fichier ne respecte pas le [contrat](agent-output.md). Le builder doit en plus avoir committé son travail, et les vérifications de ton projet doivent passer. Cela évite des tours inutiles ; le spine rejuge quand même tout de son côté.

## La chaîne {#pipeline}

```
intake ─ACCEPT─► spec ─[G1?]─► design? ─[G2?]─► build ─► gate ─PASS─► review ─all PASS─► approve ─APPROVE─► merging ─► merged
  │                                               ▲        │FAIL        │CHANGES             │ESCALATE
  ├─NEEDS-INFO─► needs-info                       └────────┴────────────┘ (≤ max_rounds)     ▼
  └─REJECT─► rejected                                          last round failed ────────► needs-human
```

| Étape | Faite par | Produit |
|---|---|---|
| `intake` | agent intake | Une décision (ACCEPT, NEEDS-INFO, REJECT), le risque, le type, les surfaces |
| `needs-info` | toi ou l'auteur de l'issue | Une réponse sur l'issue |
| `spec` | spec-writer | `spec.md` : le besoin, les récits utilisateur, des critères d'acceptation testables |
| `design` | architect | `design.md` : comment le construire, et les décisions de structure |
| `build` | builder | Le code et les tests, tests d'abord, sur la branche du job |
| `gate` | spine (script) | Lance les vérifications de ton projet ; si elles échouent, retour au builder |
| `review` | relecteurs, en parallèle | Un verdict chacun : PASS ou CHANGES |
| `approve` | approver | APPROVE, ou ESCALATE avec une question précise |
| `merging` | spine | Se resynchronise avec la branche de base, relance les vérifications, fusionne |
| `needs-human` | toi | `/approve`, `/revise`, `/retry`, `/reject`, ou fusionner toi-même la PR |

Un **tour** est un passage build → gate → review. Un nouveau tour ne commence que lorsque le builder retravaille ; après `max_rounds` tours ratés, le job te revient. Quand okala met un job en pause pour une raison qui ne dit rien du code (fichier d'agent invalide, construction vide, fusion bloquée par une suspension, la CI ou GitHub, budget épuisé), `/retry` le reprend à l'étape où il s'est arrêté, dans le même tour. Après la porte, rien n'avance sur un autre commit que celui qu'elle a validé. Si tu fusionnes toi-même la PR, à n'importe quelle étape, le job se termine en `merged`.

## Qui a fait quoi, sur GitHub {#who-did-what-on-github}

Sur la branche du job, les commits du builder ont `okala builder` pour auteur et se terminent par `Okala-Job` et `Okala-Round`. Tout ce qui est poussé, commenté ou fusionné passe par le token de l'usine : GitHub y affiche donc son propriétaire.

À G1 et G2, le commentaire d'okala contient la spécification ou la conception complète, repliée : tu approuves le texte même que reçoit le builder. Le HTML, les mentions et les définitions de liens y sont neutralisés : rien n'y est caché, et personne n'est notifié.

Quand le builder rend son travail, okala committe la spécification et la conception à côté du code, dans `docs/specs/issue-12/`. Tu les relis et les fusionnes dans la même PR, et elles restent avec le code. okala les écrit lui-même à partir du texte qu'il a jugé : le builder ne peut donc pas les changer. Les autres fichiers du job (intake, relectures, rapports des vérifications) restent hors de ton dépôt.

Un squash remplace les commits du job par un seul. okala en écrit le message, si bien que la branche de base garde la trace :

```text
Closes #12

Okala-Job: issue-12
Okala-Risk: high
Okala-Builder: opus, 2 rounds
Okala-Reviewer: code (sonnet) PASS
Okala-Approver: opus APPROVE
Okala-Owner-Approved: spec, design
```

`git log --grep "Okala-Job: issue-12"` le retrouve. Quand tu fusionnes toi-même la PR, c'est GitHub qui écrit le message.

## Les portes {#gates}

| Porte | Nature | Bloque quand | Comment l'ouvrir |
|---|---|---|---|
| G0 intake | agent | NEEDS-INFO ou REJECT | Répondre à la question sur l'issue |
| G1 spec | humaine | `risk: high`, ou une `feature` à `risk: medium` (routage par défaut) | `/approve` ou `/revise <feedback>` |
| G2 design | humaine | `risk: high` (la conception est sautée à `risk: low`) | `/approve` ou `/revise <feedback>` |
| Vérifications | script | Elles échouent, ou la branche touche un chemin protégé | Automatique : retour au builder |
| Relectures | agents | Un seul verdict CHANGES suffit | Automatique : retour au builder |
| G3 fusion | agent + script | ESCALATE, un garde-fou se déclenche, `do-not-merge/hold`, ou `merge.mode: manual` | Fusionner toi-même ou `/revise` ; `/hold cancel` si seule la suspension bloque |

**La fusion est automatique, sauf si tu en décides autrement.** L'approver fusionne ce dont il est sûr. Des garde-fous déterministes passent avant lui et te consultent toujours :

- les chemins protégés (`.okala/**`, `.claude/**`, `CLAUDE.md`, `AGENTS.md`, `.github/workflows/**` par défaut) ;
- une nouvelle dépendance, une montée de version majeure (mineure en dessous de 1.0), ou une dépendance dont la version n'est pas semver (URL git, tag, chemin) ;
- un lockfile qui change alors qu'aucun `package.json` ne change ;
- un fichier binaire, ou un diff plus grand que `merge.max_changed_lines`, sans compter la spécification et la conception qu'okala committe ;
- `max_rounds` atteint, ou le budget du job dépassé.

> **Fusionner n'est pas déployer.** Si une fusion dans ta branche de base déploie en production, ajoute une porte de mise en production (par exemple une branche de production séparée) avant d'utiliser `merge.mode: auto`.

### Comment GitHub voit les vérifications {#how-github-sees-the-checks}

GitHub ne lance pas les vérifications d'okala, il en affiche seulement le résultat. Le spine lance `.okala/checks.sh` **tel qu'il est sur la branche de base**, jamais la copie de la branche du job, et publie le résultat sur la PR comme un statut de commit nommé `okala/checks`. La CI de ton projet est à part : okala ne la lance jamais, mais il la lit avant de fusionner, attend tant qu'elle est en cours et refuse de fusionner si elle est rouge. Pour que GitHub lui-même bloque les fusions tant que les vérifications d'okala ne passent pas, exige le statut `okala/checks` dans une règle de protection de branche.

## Routage par risque {#risk-routing}

L'intake note chaque issue acceptée : son risque (`low`, `medium` ou `high`), son type (`feature`, `bug`, `chore`, `docs`) et ses surfaces (par exemple `ui`, `security`). Un tableau de ta configuration, et non un LLM, en déduit les portes, les relecteurs et les modèles :

| Risque | Relecteur de code | G1 | Conception |
|---|---|---|---|
| low | haiku | auto | sautée |
| medium | sonnet | humaine pour les features | auto |
| high | sonnet | humaine | humaine (G2) |

Les surfaces ajoutent des relecteurs en plus du relecteur de code : `ui` ajoute un relecteur UX (sonnet), `security` un relecteur sécurité (opus). Les agents intake, spec-writer, architect, builder et approver utilisent toujours le grand modèle (`models.large`), car c'est là que les erreurs coûtent cher. Tu peux corriger le risque avec `/risk <level>` ; le job est alors rerouté.

## État et reprise {#state-and-recovery}

- L'état visible est sur GitHub : un seul label `status/<stage>` à la fois, plus `needs-human` ou `needs-info` quand un job attend.
- L'état détaillé est sur ta machine, dans `~/.okala/<owner>/<repo>/jobs/<id>/` : `job.json`, l'issue citée, le fichier de chaque agent, les journaux des vérifications, le coût.
- Les spécifications et les conceptions sont committées sur la branche du job : ce sont des livrables du projet, pas des journaux.
- Chaque écriture de `job.json` est atomique, et chaque job a un verrou : deux commandes du spine ne peuvent jamais modifier le même job à la fois (la seconde échoue tout de suite). `okala.pid` empêche deux sessions `okala run` sur le même dépôt. Un verrou laissé par un plantage ou une coupure de courant est repris.
- Un job qu'okala ne peut pas lire est laissé de côté et nommé ; les autres continuent, et son issue n'est pas commencée une seconde fois.
- Tu peux tuer `okala run` à tout moment ; le passage suivant reprend chaque job à son étape.

## Coût {#cost}

Chaque job enregistre le coût de ses agents, en équivalent API. Avec un abonnement, cela montre où va ton usage, pas ce que tu paies.

Comment il est mesuré : Claude Code donne le coût de chaque session, et une session correspond à un agent sur un job. okala ne contient aucune grille de prix.

- **`budget.max_usd_per_job`** limite chaque session à ce qu'il reste au job ; les relecteurs se le partagent. Une fois épuisé, le job se met en pause avec `needs-human`. Augmente-le sur la branche de base, puis `/retry` : le job reprend où il s'était arrêté.
- **`budget.max_usd_per_run`** limite ce que dépense un `okala run`. Le passage suivant continue.

Claude Code vérifie la limite entre deux étapes : une session peut donc la dépasser légèrement. Une session interrompue ne donne aucun coût : okala ne peut pas l'imputer au job, et compte pour le passage tout ce qu'elle aurait pu dépenser. Ces coûts sont rapportés du côté des agents : c'est de la comptabilité, pas une preuve.
