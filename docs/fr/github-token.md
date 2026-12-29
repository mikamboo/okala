# Token GitHub (`OKALA_GITHUB_TOKEN`)

`OKALA_GITHUB_TOKEN` est l'identifiant GitHub de l'usine. Seul le spine (`okala job …`) le lit, et c'est son seul moyen d'atteindre GitHub : les appels aux API REST et GraphQL *et* chaque fetch ou push de git. Claude et ses agents ne le voient jamais ([décision 004](../decisions.md)).

État : **disponible**. Le spine lit la variable aujourd'hui. Sur un [okala installé](os-users.md), `sudo okala auth github` vérifie le token et l'enregistre pour l'utilisateur système `okala` ; la variable sert à piloter le spine à la main.

## Qui le lit {#what-reads-it}

| Composant | Usage |
|---|---|
| `okala job …` (`src/cli/job.ts`) | Lit la variable une fois, refuse de démarrer si elle manque ou n'est pas un seul mot, et la passe aux deux adaptateurs ci-dessous. |
| Adaptateur GitHub (`src/github/octokit.ts`) | Issues, commentaires, labels, pull requests, statut de commit `okala/checks`, état de la CI (statuts de commit et exécutions GitHub Actions), fusion squash au commit fixé. |
| git (`src/io/git.ts`) | `fetch` et `push` vers `https://github.com/<owner>/<repo>.git`, authentifiés avec ce seul token. |

Rien d'autre ne le reçoit. Chaque processus git enfant tourne sans `OKALA_GITHUB_TOKEN` dans son environnement, et le script de vérifications tourne sans aucun token ([modèle de sécurité](security.md)).

## Permissions {#permissions}

Utilise un **token d'accès personnel à permissions fines** (*fine-grained*), jamais un token classique, limité à **un seul dépôt** (*Repository access → Only select repositories*).

| Permission du dépôt | Accès | Pourquoi |
|---|---|---|
| Contents | Read and write | fetch et push git des branches `agent/*` ; la fusion squash |
| Issues | Read and write | lire les issues et les commentaires, publier des commentaires, ajouter, retirer et créer des labels |
| Pull requests | Read and write | ouvrir des PR en brouillon, les marquer prêtes à relire, fusionner |
| Commit statuses | Read and write | publier `okala/checks`, lire le statut combiné avant de fusionner |
| Actions | Read | lire les exécutions GitHub Actions du commit avant de fusionner (voir plus bas) |
| Metadata | Read | obligatoire, accordée automatiquement |

N'accorde rien d'autre. En particulier :

- **Workflows** : inutile. okala refuse de fusionner seul des changements de workflows (chemins protégés) : il n'a donc jamais besoin de les pousser.
- **Checks** : les tokens à permissions fines ne la proposent pas. L'API check-runs ne répond qu'aux tokens de GitHub App.
- **Actions: Read and write**, **Administration**, **Secrets**, permissions de compte : jamais.

Expiration : 7 jours pour un essai, 90 jours au plus pour une usine durable. Remplace-le avant qu'il expire.

Si le dépôt appartient à une organisation, un propriétaire devra peut-être approuver le token avant qu'il fonctionne (*Settings → Personal access tokens → Pending requests*).

## Le créer {#create-it}

1. Ouvre [github.com/settings/personal-access-tokens/new](https://github.com/settings/personal-access-tokens/new).
2. Nomme-le d'après le dépôt et la machine (`okala your-project wsl`), pour savoir quoi révoquer.
3. Choisis le propriétaire de la ressource, *Only select repositories*, et le dépôt.
4. Règle les permissions ci-dessus et une date d'expiration, puis génère-le et copie-le une seule fois.

## Le définir {#set-it}

Sur ta machine, pour une session de terminal, sans laisser le token dans l'historique de ton shell :

```bash
read -rs OKALA_GITHUB_TOKEN && export OKALA_GITHUB_TOKEN   # colle le token, puis Entrée
okala job queue                                              # échoue tout de suite si le token manque
```

Ne le passe jamais sur la ligne de commande (`OKALA_GITHUB_TOKEN=ghp_… okala …` finit dans ton historique), ne le mets jamais dans le dépôt, dans `.okala/`, dans l'URL d'un dépôt distant ou dans `.git/config`.

Pour de vrais passages, le token appartient au seul utilisateur système `okala`. Après [`okala install`](os-users.md) :

```bash
sudo okala auth github                       # saisie masquée ; --repo <owner>/<repo> si plusieurs dépôts sont enregistrés
```

La commande n'accepte que les tokens à permissions fines, vérifie que GitHub connaît le token et qu'il peut lire tout ce que liste le tableau ci-dessus, puis écrit `~okala/.config/okala/tokens/<owner>__<repo>` avec le mode `600`. Un token refusé n'est jamais écrit. Relance-la pour remplacer le token. **L'accès en écriture ne peut pas être vérifié sans écrire** : si tu n'as accordé que *Read*, c'est le premier push qui le dira.

**Pas un secret GitHub Actions.** okala tourne sur ta machine, pas dans Actions ([décision 003](../decisions.md)) ; aucun workflow ne lit ce token. Ne l'ajoute pas aux secrets du dépôt : cela ne ferait qu'élargir le cercle de ceux qui peuvent s'en servir.

## Comment git l'utilise {#how-git-uses-it}

Le spine ne compte jamais sur les identifiants git de l'utilisateur système sous lequel il tourne (clés ssh, `gh auth`, trousseau, stockage d'identifiants). À chaque fetch et chaque push, il :

- vise l'adresse canonique `https://github.com/<owner>/<repo>.git`, quelle que soit l'URL d'`origin` (ssh, ou identifiants inclus dans l'URL) : aucune clé ssh n'est donc jamais utilisée ;
- écarte tous les fournisseurs d'identifiants de la configuration du système, de l'utilisateur et du dépôt (`-c credential.helper=`), puis ajoute le sien, qui répond avec `x-access-token` et le token lu dans l'environnement du processus enfant ; le token n'est jamais sur une ligne de commande, dans une URL ou dans un fichier ;
- désactive les hooks du dépôt (`core.hooksPath=/dev/null`) tant que le token est dans l'environnement ;
- coupe les questions interactives (`GIT_TERMINAL_PROMPT=0`) : un token refusé est donc une erreur, pas une demande de mot de passe.

Résultat : un push ou un fetch ne peut faire que ce que permet le token, sur le seul dépôt auquel il est limité.

## Comment okala lit la CI {#how-okala-reads-ci}

Avant de fusionner, le spine a besoin de tous les résultats de CI sur le commit qu'il va fusionner. Il lit deux sources :

- **les statuts de commit** (`Commit statuses: Read`), qui comprennent `okala/checks` et les intégrations de CI plus anciennes ;
- **les check runs**, par l'API check-runs. GitHub ne la sert qu'aux tokens de GitHub App : un token à permissions fines reçoit donc `403`. Le spine lit alors à la place les **exécutions de workflows GitHub Actions** du commit (`Actions: Read`).

Limite : par ce chemin, les check runs publiés par des GitHub Apps tierces (ni Actions, ni statuts de commit) sont invisibles pour okala. Si tu comptes sur l'une d'elles, rends-la obligatoire dans la protection de branche, pour que GitHub refuse lui-même la fusion tant qu'elle est rouge. La GitHub App prévue pour la phase 2 lit tous les check runs.

Si le token ne peut lire ni l'une ni l'autre, `okala job merge` s'arrête avec une erreur qui nomme la permission manquante, au lieu de fusionner à l'aveugle.

## Précautions de sécurité {#security-caveats}

- **Le token agit en ton nom.** Les commentaires, PR et fusions apparaissent sous ton compte. « Seul okala fusionne, après les portes » est garanti par la conception, pas par l'identité GitHub. Une GitHub App (`okala[bot]`, tokens de courte durée, identité propre) remplace le token en phase 2.
- **Le périmètre limite les dégâts, pas le risque.** Quiconque lit le token peut écrire dans ce dépôt jusqu'à son expiration. Choisis une expiration courte et un seul dépôt.
- **S'il fuite**, révoque-le tout de suite (*Settings → Developer settings → Fine-grained tokens → Delete*), puis crée-en un nouveau. Contrôle les pushs, fusions et labels récents du dépôt.
- **La protection de branche** sur la branche de base, si ton offre GitHub la permet, est le dernier rempart : exige le statut `okala/checks` et interdis les push forcés.

## En cas de problème {#troubleshooting}

| Message | Cause |
|---|---|
| `OKALA_GITHUB_TOKEN is not set` | La variable est absente ou vide dans ce shell. |
| `OKALA_GITHUB_TOKEN is malformed` | Elle contient un espace ou un saut de ligne : colle-la de nouveau. |
| `git push … failed: … 403` ou `Write access to repository not granted` | Contents n'est pas en *Read and write*, le token vise un autre dépôt, ou une organisation ne l'a pas approuvé. |
| `Resource not accessible by personal access token` | Il manque une permission du tableau ci-dessus. |
| `the token can read neither check runs nor workflow runs` | Il manque `Actions: Read`. |
| `the token cannot read: …` (`okala auth github`) | Les permissions nommées manquent. Ajoute-les dans les réglages du token sur GitHub, puis relance la commande. |
| `this is not a fine-grained personal access token` | Tu as collé un token classique (`ghp_…`). |
| `Bad credentials`, ou `GitHub does not accept this token` | Le token a expiré ou a été révoqué. |
