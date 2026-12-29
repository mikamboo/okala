# Contrat de sortie des agents

Chaque agent écrit **exactement un fichier**. okala le lit pour décider de la suite : le fichier a donc un en-tête lisible par la machine et un résumé lisible par une personne. État : **disponible** (`src/core/contract.ts` ; les prompts sont dans `agents/`).

```markdown
---
agent: reviewer-code
verdict: CHANGES
---
## Summary
- Missing test for negative amounts
- Rounding happens twice

## Detail
Free-form explanation, evidence, file references…
```

## Règles {#rules}

- Le fichier commence par un en-tête YAML entre deux lignes `---`. Son champ `agent` doit correspondre à l'agent qui l'a écrit.
- `## Summary` contient de 1 à 8 puces (3 à 5 recommandées). C'est ce que tu vois dans les commentaires GitHub.
- Tout ce qui suit l'en-tête est conservé tel quel : c'est le corps.
- Les champs inconnus sont refusés. Les fins de ligne Windows sont acceptées.

## Champs par agent {#fields-per-agent}

| Agent | Champs obligatoires | Valeurs admises |
|---|---|---|
| `intake` | `verdict` ; `risk` et `kind` s'il accepte ; `surfaces` facultatif | `ACCEPT`, `NEEDS-INFO`, `REJECT` ; risque `low/medium/high` ; type `feature/bug/chore/docs` ; surfaces `[]` par défaut |
| `spec-writer`, `architect` | aucun en plus de `agent` | — |
| `builder` | `verdict` | `READY`, `BLOCKED` |
| `reviewer-<name>` (par ex. `reviewer-code`, `reviewer-ux`) | `verdict` | `PASS`, `CHANGES` |
| `approver` | `verdict` ; `question` s'il te consulte | `APPROVE`, `ESCALATE` |

okala fournit trois relecteurs : `reviewer-code`, `reviewer-security` et `reviewer-ux`.

## Quand un fichier est invalide {#when-a-file-is-invalid}

La session de l'agent ne peut pas se terminer tant que son fichier manque ou est invalide : okala lui dit ce qui ne va pas. S'il échoue quand même, ou si tu as écrit le fichier à la main :

okala ne devine pas. Un fichier absent, un résumé absent, un verdict inconnu ou un champ `agent` qui ne correspond pas lèvent une erreur de contrat, et le job passe en `needs-human` avec la raison.
