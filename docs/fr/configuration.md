# Référence de la configuration

Deux fichiers configurent okala. Ils répondent à deux questions différentes :

| | `/etc/okala/repos.json` | `.okala/config.yml` |
|---|---|---|
| Dit | **sur quels** dépôts okala travaille | **comment** okala travaille sur l'un d'eux |
| Se trouve | sur la machine, un seul fichier pour tous les dépôts | dans chaque dépôt, lu depuis sa branche de base |
| Écrit par | `sudo okala install` | toi, ou `okala init` ; modifié par un commit |

## Sur quels dépôts okala travaille {#which-repositories-okala-works-on}

Une fois [installé](os-users.md#set-up-the-three-users-linux-and-wsl), okala ne travaille que sur les dépôts enregistrés dans `/etc/okala/repos.json`. Le dossier où tu tapes `okala run` ne compte pas, et un `.okala/config.yml` dans un dépôt ne suffit pas à l'enregistrer. Seul root peut écrire cette liste : un agent ne peut donc pas y ajouter un dépôt.

```json
{
  "repos": [
    { "owner": "your-name", "repo": "your-project", "base_branch": "main" }
  ]
}
```

Avec un seul dépôt enregistré, toutes les commandes l'utilisent. Avec plusieurs, `run`, `watch`, `chat`, `schedule`, `labels` et `auth github` te demandent de choisir avec `--repo <owner/repo>`.

L'[installation manuelle](os-users.md#manual-setup-one-user) fait exception : `okala job …` ignore cette liste et utilise le dépôt distant `origin` du dossier courant.

### Voir la liste {#see-the-list}

| Commande | Montre |
|---|---|
| `cat /etc/okala/repos.json` | La liste elle-même. Ne demande pas `sudo` et marche toujours. |
| `okala status` | Chaque dépôt avec ses jobs. S'arrête avec une erreur au premier qui n'a pas encore de token ou de configuration valide. |
| `sudo okala doctor` | La liste, sur la ligne `repositories`, puis l'état de chaque dépôt. |

### Ajouter un dépôt {#add-a-repository}

```bash
sudo okala install --repo <owner>/<repo>    # ceux déjà enregistrés restent
sudo okala auth github --repo <owner>/<repo>    # chaque dépôt a son propre token
okala init                                      # dans son clone ; puis committe et fusionne les fichiers
sudo okala labels --repo <owner>/<repo>
sudo okala doctor
```

Si tu utilises le timer, lance aussi `sudo okala schedule --repo <owner>/<repo>` : il y en a un par dépôt.

Si sa branche de base n'est pas `main`, ajoute `--base-branch <branch>` à `okala install`. Elle doit être la même que `base_branch` dans `.okala/config.yml`, sinon okala refuse de travailler sur le dépôt.

### Retirer un dépôt {#remove-a-repository}

Aucune commande ne le fait pour l'instant. Retire d'abord son timer, puis son entrée :

```bash
sudo okala schedule --off --repo <owner>/<repo>
sudoedit /etc/okala/repos.json
```

La liste doit contenir au moins un dépôt ; pour arrêter complètement okala, [retire-le](os-users.md#remove-it). Le token et l'historique des jobs restent sur la machine : supprime le token dans les réglages de GitHub.

## Réglages d'un projet {#settings-of-a-project}

okala lit `.okala/config.yml` à la racine de ton projet. Les clés sont en snake_case. **Les clés inconnues sont refusées** : une faute de frappe provoque une erreur visible au lieu d'un retour silencieux à une valeur par défaut.

Valider un fichier et afficher les valeurs résolues (disponible aujourd'hui) :

```bash
okala config validate              # lit .okala/config.yml
okala config validate path/to/config.yml
```

Code de sortie `0` en cas de succès, `2` si le fichier est invalide ou absent, avec un message comme `invalid okala config: merge.mode: Invalid option: expected one of "auto"|"manual"`.

## Fichier minimal {#minimal-file}

[`okala init`](commands.md#prepare-a-project-okala-init) l'écrit pour toi, avec un script de vérifications.

```yaml
owners: [your-github-login]
```

Tout le reste a une valeur par défaut.

## Référence complète {#full-reference}

| Clé | Type | Défaut | Signification |
|---|---|---|---|
| `owners` | liste d'identifiants GitHub, **obligatoire** | — | Qui peut commander okala (`/approve`, `/hold`…). Les commandes des autres sont ignorées. |
| `base_branch` | texte | `main` | La branche que visent les PR et d'où sont lues les vérifications. |
| `queue_label` | texte | `okala` | Le label qui fait entrer une issue dans l'usine. |
| `orchestrator` | `claude-code` \| `daemon` | `claude-code` | Ce qui lance les agents. Seul `claude-code` (`okala run`) fonctionne aujourd'hui ; `daemon` est gardé pour `okala serve` ([phase 5](roadmap.md#phase-5-scale)). |
| `schedule_every` | durée (`10m`, `1h`) | `10m` | Temps entre deux passages, utilisé par `okala schedule` ; relance cette commande après un changement. |
| `concurrency` | entier de 1 à 10 | `1` | Nombre de jobs en cours à la fois : au-delà, okala ne prend pas de nouvelle issue. Les jobs qui t'attendent ne comptent pas. Ils avancent quand même chacun leur tour : seuls les relecteurs d'un même job tournent en même temps. |
| `max_rounds` | entier de 1 à 10 | `3` | Nombre de tours build → gate → review avant de te consulter. |
| `step_timeout_minutes` | entier ≥ 1 | `30` | Limite de temps d'une session d'agent, et des vérifications. Le builder a le double, car il lance aussi les vérifications. |
| `checks` | chemin | `.okala/checks.sh` | Les vérifications de ton projet. Toujours lues depuis `base_branch`, jamais depuis la branche du job. |
| `budget.max_usd_per_job` | nombre > 0 | `5` | En dollars, équivalent API. Une fois épuisé, le job se met en pause ; augmente-le, puis `/retry`. |
| `budget.max_usd_per_run` | nombre > 0 | `15` | Ce qu'un `okala run` peut dépenser, tous agents confondus. |
| `merge.mode` | `auto` \| `manual` | `auto` | `manual` fait de G3 une porte humaine bloquante pour chaque PR. |
| `merge.method` | `squash` \| `merge` \| `rebase` | `squash` | Méthode de fusion de GitHub. Avec `rebase`, okala ne peut pas écrire [qui a fait quoi](concepts.md#who-did-what-on-github) dans le commit. |
| `merge.max_changed_lines` | entier > 0 | `400` | Les diffs plus grands te reviennent toujours. La spécification et la conception qu'okala committe ne sont pas comptées. |
| `protected_paths` | liste de motifs glob | `.okala/**`, `.claude/**`, `CLAUDE.md`, `AGENTS.md`, `.github/workflows/**` | Tout changement à ces endroits fait échouer la porte des vérifications et te revient, sauf la spécification et la conception qu'okala committe. Remplace la liste par défaut si tu la définis. |
| `models.orchestrator` | alias de modèle | `sonnet` | Modèle d'`okala chat`. |
| `models.large` | alias de modèle | `opus` | intake, spec-writer, architect, builder, approver. |
| `routing.<risk>.code` | alias de modèle | low `haiku`, medium/high `sonnet` | Modèle du relecteur de code. |
| `routing.<risk>.g1` | `auto` \| `feature` \| `human` | low `auto`, medium `feature`, high `human` | `feature` ne bloque G1 que pour les features. |
| `routing.<risk>.design` | `skip` \| `auto` \| `human` | low `skip`, medium `auto`, high `human` | `human` bloque G2. |
| `surface_reviewers` | table surface → table relecteur → modèle | `ui: {ux: sonnet}`, `security: {security: opus}` | Relecteurs supplémentaires par surface, parmi ceux qu'okala possède : `code`, `security`, `ux`. L'intake n'utilise que les surfaces nommées ici. Une surface ne peut pas remplacer le relecteur de code. |

## Exemple : un projet en production, prudent {#example-a-cautious-production-project}

```yaml
owners: [alice]
merge:
  mode: manual          # tu fusionnes chaque PR toi-même
budget:
  max_usd_per_job: 3
protected_paths:
  - ".okala/**"
  - ".claude/**"
  - "CLAUDE.md"
  - ".github/workflows/**"
  - "prisma/**"         # un changement de schéma passe toujours par une personne
  - "lib/auth/**"
routing:
  low:    { code: sonnet, g1: auto,  design: skip }
  medium: { code: sonnet, g1: human, design: auto }
  high:   { code: opus,   g1: human, design: human }
```
