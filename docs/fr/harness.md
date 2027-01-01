# Harness engineering

Ce qui entoure le modèle dans okala : ce qu'on dit à un agent, ce qu'il a le droit de faire, et ce qui vérifie son travail. Cette page dit ce qui est en place, ce qui manque et ce qui vient ensuite. Elle change dans la même pull request que le harnais.

Légende : ✅ fait · 🚧 en cours · 💤 plus tard · ⬜ à faire

## Ce qu'est un harnais {#what-is-a-harness}

Un modèle seul ne produit que du texte. Le harnais est tout ce qui lui permet de travailler : le prompt, les outils et leurs droits, l'isolation, les vérifications, le budget, la boucle qui le lance et l'arrête. C'est en améliorant le harnais qu'okala obtient de meilleurs résultats avec moins de surveillance, quel que soit le modèle.

Une règle ne dépend pas du harnais : **les agents jugent, le spine décide**. Un programme déterministe lit ce qu'un agent a écrit et choisit l'étape suivante ([architecture](architecture.md)). Remplacer le harnais ne doit rien changer à cela.

## Carte {#map}

Un **guide** agit avant l'agent, pour qu'il réussisse du premier coup. Un **capteur** agit après, pour attraper ce qui a raté. L'un comme l'autre est soit du **code** (même réponse à chaque fois, peu coûteux), soit un **LLM** (il juge le sens, et il peut se tromper).

### Guides {#guides}

| Guide | Nature | État |
|---|---|---|
| Un prompt par rôle et des règles communes (`agents/`) | texte | ✅ |
| Le `CLAUDE.md` ou l'`AGENTS.md` du projet, lu avant d'écrire ou de juger du code | texte | ✅ |
| L'issue citée comme une donnée, jamais mêlée au prompt ([sécurité](security.md#trust-boundaries)) | code | ✅ |
| Spécification et conception écrites avant le code | LLM | ✅ |
| Tes portes sur la spécification et la conception | une personne | ✅ |
| Droits, modèle, budget et délai par agent | code | ✅ |

### Capteurs {#sensors}

| Capteur | Nature | État |
|---|---|---|
| Le [contrat de sortie](agent-output.md) : un fichier absent ou invalide ne passe jamais | code | ✅ |
| Le hook `Stop` renvoie un agent au travail tant que son fichier n'est pas valide ; pour le builder, aussi tant que son travail n'est pas commité ou que les vérifications échouent | code | ✅ |
| Les vérifications du projet, lues sur la branche de base et lancées sur le commit exact | code | ✅ |
| Garde-fous de fusion : chemins protégés, taille du diff, commit vérifié | code | ✅ |
| Relecteurs du code, de la sécurité et de l'UX | LLM | ✅ |
| L'approver, qui fusionne ou te demande | LLM | ✅ |
| Évaluations : des issues de référence avec des tests cachés | code | 💤 |
| Mesure des vrais jobs : fusions sans reprise, tours, coût | code | 💤 |
| Les remarques qui reviennent transformées en meilleur guide ou capteur | LLM, puis une personne | 💤 |

### Autour de l'agent {#around-the-agent}

| Protection | État |
|---|---|
| Trois utilisateurs système : le token, les agents et les vérifications sont séparés ([sécurité](security.md#os-users)) | ✅ |
| Une session ignore les réglages, hooks et serveurs MCP Claude du projet, et ne garde aucune mémoire | ✅ |
| Vue en direct d'un passage (`okala watch`) | ✅ |
| Journal permanent des sessions | 💤 |
| Sandbox autour d'une session | 💤 |
| Le builder dans son propre conteneur | 💤 |
| Liste d'accès réseau autorisés | 💤 |

Les trous connus sont dans les [risques restants](security.md#residual-risks) : le builder partage son utilisateur système avec les agents qui le jugent, et les agents comme les vérifications ont un accès réseau ouvert.

## Ce qui dépend de Claude Code {#claude-code}

Claude Code est le harnais d'aujourd'hui, et il doit rester remplaçable. Ce tableau est ce qu'un autre harnais doit fournir, ou qu'okala doit faire lui-même. Un test échoue quand un fichier de `src/` se met à nommer Claude Code ou ses modèles sans figurer ici.

| Besoin | Aujourd'hui | Où |
|---|---|---|
| Une session par agent, et `okala chat` | `claude -p` et ses options | `src/ops/agent-session.ts`, `src/ops/run.ts` |
| Droits par outil | règles de permission, `--tools` | `src/ops/agent-session.ts` |
| Ignorer les réglages du projet, ne rien mémoriser | options et variables `CLAUDE_CODE_*` | `src/ops/agent-session.ts` |
| Renvoyer un agent au travail | hook `Stop` ; la vérification elle-même est celle d'okala | `src/ops/agent-session.ts`, `src/ops/verify.ts` |
| Budget et coût | `--max-budget-usd`, `total_cost_usd` | `src/ops/agent-session.ts`, `src/core/cost.ts` |
| Activité en direct | événements `stream-json` | `src/core/stream.ts` |
| Connexion | token de `claude setup-token` | `src/ops/admin.ts`, `src/ops/guide.ts`, `src/ops/install.ts`, `src/cli/ops.ts` |
| Installer et vérifier | installeur de Claude Code, version minimale | `src/ops/admin.ts`, `src/ops/guide.ts`, `docker/` |
| Attendre le quota | label du quota de l'abonnement Claude | `src/core/labels.ts` |
| Modèles | `haiku`, `sonnet`, `opus` par défaut | `src/config/schema.ts` |
| Consignes du projet | `okala init` écrit une section de `CLAUDE.md` | `src/ops/init.ts`, `src/ops/templates.ts`, `src/ops/upgrade.ts` |
| Prompts | ils nomment les outils de Claude Code | `agents/` |

La clé `orchestrator` de `.okala/config.yml` nomme déjà ce qui lance les agents ; `claude-code` est la seule valeur qui fonctionne.

## Liste des tâches {#checklist}

La [feuille de route](roadmap.md) donne l'ordre. Les évaluations d'abord, puis d'autres modèles, puis d'autres harnais ([décision 051](../decisions.md)).

### Harnais remplaçable {#replaceable}

[Phase 3](roadmap.md#phase-3-evals-models-and-harnesses), lots 5 et 6.

- ⬜ Écrire ce qu'un harnais doit fournir, sous forme d'interface
- ⬜ Placer le code propre à Claude Code derrière elle, sans changer le comportement
- ⬜ Accepter des noms de modèles et des tarifs qui ne sont pas ceux de Claude
- ⬜ Connexion, installation et `doctor` pour chaque harnais
- ⬜ Des prompts qui ne nomment aucun outil d'un seul harnais
- ⬜ Un second harnais : OpenCode

### Mesurer {#measure}

[Phase 3](roadmap.md#phase-3-evals-models-and-harnesses), lots 1 à 3 et 7.

- ⬜ Journal permanent des sessions
- ⬜ Évaluations avec tests cachés, et une mesure de départ
- ⬜ Ce qu'apporte chaque pièce du harnais : la retirer, rejouer les évaluations, comparer

### Isoler {#isolate}

[Phase 4](roadmap.md#phase-4-real-use-and-trust), lots 4 à 7.

- ⬜ Essayer une sandbox autour de toute la session du builder, hook `Stop` compris : empêche-t-elle de falsifier un verdict ? Elle doit envelopper le processus. La sandbox de Claude Code couvre son outil shell, pas ses hooks, et un autre harnais ne l'aurait pas.
- ⬜ Couper ou filtrer le réseau des vérifications
- ⬜ Le builder dans son propre conteneur
- ⬜ Liste d'accès réseau autorisés, clés API protégées

### Apprendre des passages {#learn}

[Phase 4](roadmap.md#phase-4-real-use-and-trust), lot 8.

- ⬜ Repérer les remarques de relecture qui reviennent, et proposer un changement de `CLAUDE.md` ou des vérifications, validé par une personne

## Sources {#sources}

- [Harness engineering for coding agent users](https://martinfowler.com/articles/harness-engineering.html), Birgitta Böckeler, avril 2026 : guides et capteurs.
- [Harness design for long-running application development](https://www.anthropic.com/engineering/harness-design-long-running-apps), Anthropic, mars 2026 : séparer celui qui construit de celui qui juge, et vérifier que chaque pièce d'un harnais sert encore.
- [Sandboxing](https://code.claude.com/docs/en/sandboxing), documentation de Claude Code.
