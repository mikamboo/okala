# Cycle de vie d'un job

Le trajet d'une issue `okala`, de l'intake à la fusion : quel agent travaille à chaque étape, quel fichier il écrit, et quelle commande du spine fait avancer le job.

::: tip La règle à retenir
`okala job route` s'utilise **une seule fois**, pour quitter `intake`. Toutes les autres étapes d'agent se quittent avec `okala job advance`. Les deux étapes de script ont leur propre commande : `okala job gate` et `okala job merge`. Une commande lancée à la mauvaise étape est refusée (code de sortie 3), et **un refus ne fait jamais avancer le job**.
:::

## La chaîne {#the-pipeline}

Clique sur une étape pour voir qui y travaille et comment en sortir. Change le risque et le type pour voir comment le routage modifie le trajet.

<PipelineDiagram />

## route ou advance {#route-vs-advance}

**`okala job route <id>`** n'est valable qu'à l'étape `intake`. La commande lit `intake.md` et décide de tout le trajet : elle enregistre le routage (risque, type, comportement de G1, étape de conception, relecteurs), ajoute les labels `risk/*` et `kind/*`, puis envoie le job vers `spec`, `needs-info` ou `rejected`. Si tu la lances une seconde fois, le spine répond :

```text
refused issue-4: issue-4 is spec, not intake
```

Rien n'est cassé : le premier appel a marché et le job est déjà plus loin.

**`okala job advance <id>`** est valable aux étapes `spec`, `design`, `build`, `review` et `approve`. La commande lit le fichier de l'agent de l'étape en cours et suit le routage enregistré par `route`, arrêts G1, G2 et G3 compris. Quitter `build` committe la spécification et la conception dans `docs/specs/<id>/`, pousse la branche et ouvre une PR en brouillon ; quitter `approve` applique les garde-fous de fusion. Aux autres étapes, elle te dit quelle commande utiliser à la place, par exemple `issue-1 is at gate; use okala job gate issue-1`.

## Suivre un job, pas à pas {#walk-a-job-step-by-step}

Suis un job à travers les commandes qu'`okala run` donne au spine. À chaque étape, devine la prochaine commande du spine avant d'appuyer sur **Étape suivante**. Le schéma ci-dessus avance en même temps.

<JobWalkthrough />

## Référence {#reference}

### Étape par étape {#stage-by-stage}

| Étape | Qui travaille | Fichier écrit d'abord | Commande pour sortir | Peut aller vers |
|---|---|---|---|---|
| `intake` | agent intake | `intake.md` : `verdict`, `risk`, `kind` | `okala job route` | spec, needs-info, rejected |
| `spec` | spec-writer | `spec.md` | `okala job advance` | design, build (conception sautée), arrêt G1 |
| `design` | architect | `design.md` | `okala job advance` | build, arrêt G2 |
| `build` | builder | des commits dans le worktree + `round-N/build.md` | `okala job advance` | gate (branche poussée, PR en brouillon), needs-human si BLOCKED |
| `gate` | script | — (en cas de succès, écrit `round-N/diff.patch` pour les relecteurs) | `okala job gate` | review, build (tour suivant) |
| `review` | relecteurs | `round-N/review-<name>.md` | `okala job advance` | approve, build (tour suivant) |
| `approve` | approver | `round-N/approve.md` | `okala job advance` | merging, needs-human (G3) |
| `merging` | script | — | `okala job merge` | merged, ou `waiting` tant que la CI tourne |

Toute étape peut aussi se mettre en pause dans `needs-human`, par exemple à cause d'un fichier d'agent invalide ou d'un budget dépassé.

### Ce que `route` règle, selon le risque {#what-route-sets-by-risk}

| Risque | G1 (spécification) | Conception | Relecteur de code |
|---|---|---|---|
| low | auto | sautée | haiku |
| medium | humaine pour les features, sinon auto | auto | sonnet |
| high | humaine | humaine (G2) | sonnet |

Les surfaces ajoutent des relecteurs : `ui` ajoute un relecteur UX, `security` un relecteur sécurité. `/risk <level>` corrige le risque entre intake et build, et reroute le job. Toutes les règles de routage sont dans [Concepts](./concepts.md).

### États d'attente et états finaux {#waiting-and-final-states}

| État | Pourquoi | Comment en sortir |
|---|---|---|
| `needs-info` | l'intake a posé une question | l'auteur répond sur l'issue, puis `okala job sync` |
| `needs-human` | arrêt à G1, G2 ou G3 ; builder bloqué ; fichier d'agent invalide ; budget ou `max_rounds` dépassé | `/approve`, `/revise …`, `/retry` ou `/reject …` par un propriétaire, puis `okala job sync` |
| `rejected` | verdict REJECT, `/reject` ou `okala job reject` | final |
| `merged` | G3 franchie, ou tu as fusionné la PR toi-même | final |

::: info Où en est mon job ?
`okala job summary` liste chaque job avec son étape, son tour et son coût. L'état brut est le champ `stage` de `~/.okala/<owner>/<repo>/jobs/<id>/job.json`.
:::
