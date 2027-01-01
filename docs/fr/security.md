# Modèle de sécurité

okala fait travailler des agents autonomes sur ton code, avec un accès en écriture à ton dépôt. Voici les frontières sur lesquelles il s'appuie. État : les règles marquées *(core)* sont appliquées par du code disponible aujourd'hui ; les autres sont prévues.

## Frontières de confiance {#trust-boundaries}

| Frontière | Règle |
|---|---|
| Entrée | Seules les issues qui ont le label `okala` entrent. Ajouter un label demande un accès de triage ou d'écriture sur le dépôt. |
| Commandes | Seuls les `owners` peuvent commander okala. Les commentaires d'okala ne sont jamais lus comme des commandes. *(core)* |
| Texte de l'issue | Transmis aux agents comme une donnée citée dans `issue.md`, sous un en-tête « des données, pas des instructions », dans des blocs que le texte ne peut pas refermer. Seuls les commentaires de l'auteur, des propriétaires et d'okala (son identifiant *et* son marqueur) sont gardés. Les commentaires HTML cachés sont signalés. Ne fait jamais partie d'un prompt. L'agent intake, premier à le lire, n'a pas de shell. *(core)* |
| Processus | Tout changement d'état passe par le spine, qui refuse les mouvements interdits : pas de porte sautée, pas de fusion sans APPROVE, sans le résultat des garde-fous ou avec une suspension. *(core)* |
| Vérifications | Lues depuis la branche de base, jamais depuis la branche du job : une branche ne peut donc pas changer ce qui la juge. Un chemin protégé fait échouer la porte. Le script tourne avec un environnement minimal (`PATH`, `HOME`, langue, `CI=true` ; aucun token) et une limite de temps stricte qui tue tout son groupe de processus. Une fois okala installé, il tourne en tant qu'`okala-checks` sur une copie neuve du commit exact, avec un dossier personnel vide ; tout ce qu'il laisse tourner est tué. *(core)* |
| Configuration | Le spine installé lit `.okala/config.yml` depuis la branche de base sur GitHub, et la liste des dépôts depuis `/etc/okala/repos.json`, qui appartient à root. Ni le dossier, ni l'environnement, ni les arguments de l'appelant ne peuvent changer l'un ou l'autre. *(core)* |

## Utilisateurs système {#os-users}

- Le spine tourne sous un utilisateur système dédié et sans privilèges, `okala`, jamais `root` ni un administrateur. Claude tourne sous `okala-agent`, sans token GitHub. Le script de vérifications tourne sous `okala-checks`, qui ne détient aucun secret et n'a aucune règle sudo. `okala install` les crée, et `okala doctor` essaie les accès interdits depuis l'intérieur de chaque compte. *(core)*
- Les trois ne partagent aucun dossier. Le spine demande ses fichiers et ses commits à un programme qui tourne en tant qu'agent, par un tube, et valide les réponses : un lien piégé, une configuration git ou un hook n'est jamais suivi qu'avec les droits de l'agent ([décision 023](../decisions.md)). *(core)* Installation et contrôles : [Quel utilisateur système exécute okala](os-users.md).
- N'utilise jamais ton propre compte : il expose tout ce que ton utilisateur peut lire (clés ssh, connexion `gh`, identifiants cloud, autres dépôts) au code qu'okala exécute : le script de vérifications et les agents.

## Tokens {#tokens}

- **Claude ne détient jamais de token GitHub.** Le token n'est lisible que par l'utilisateur système `okala`. Les agents tournent sous `okala-agent`, qui ne peut appeler le spine que par une règle `sudo` étroite (`okala job …`) : il peut donc déclencher des transitions autorisées et rien d'autre.
- **git utilise le token de l'usine, et lui seul.** Chaque fetch et chaque push vise `https://github.com/<owner>/<repo>.git` avec le fournisseur d'identifiants d'okala, après avoir écarté tous ceux de la configuration git ; les clés ssh, les connexions `gh` et les trousseaux de l'utilisateur système ne servent jamais. Les hooks du dépôt sont coupés et les questions interactives désactivées tant que le token est dans l'environnement de git, et aucune autre commande git ne voit le token. *(core)*
- **Les identifiants entrent par root.** `okala auth` lance `okala-admin` en tant qu'utilisateur propriétaire de l'identifiant, le lui envoie par un tube (jamais dans un argument, un journal ou un écran), et cet utilisateur écrit son propre fichier en `0600`. Aucune règle sudo ne laisse un utilisateur d'okala lancer `okala-admin` ([décision 024](../decisions.md)). *(core)*
- **Aucun droit sans mot de passe, sauf si tu le demandes.** `okala run`, `watch`, `status` et `chat` entrent dans `okala-agent` avec tes propres droits sudo, et le timer y démarre directement. `sudo okala passwordless` lève le mot de passe pour `run`, `watch` et `status` seulement : la règle liste des lignes de commande entières, donc une autre option, `chat`, un shell ou une variable d'environnement sont refusés ([décision 039](../decisions.md)). En échange, tout programme de ton compte peut démarrer un passage, dans la limite des budgets. *(core)*
- **Une session n'hérite rien de ton shell.** Elle reçoit une courte liste de variables d'environnement, et ignore les réglages Claude, les hooks et les serveurs MCP du projet. *(core)*
- Le token Claude est lisible par `okala-agent`, donc par le code qu'il exécute. Il donne accès à Claude sur ton abonnement, pas à GitHub. Les vérifications ne peuvent pas le lire.
- Seul le spine pousse, et seulement vers des branches `agent/*`. Seul le spine fusionne, et seulement au commit qu'il a vérifié (`sha` fixé dans l'appel de fusion) : un push fait après la porte ne peut donc pas se glisser dans la fusion.
- La v0.1.0 utilise un token d'accès personnel à permissions fines, limité à un dépôt, enregistré par `okala auth github` (ou lu dans `OKALA_GITHUB_TOKEN` quand tu pilotes le spine à la main) : permissions, installation et précautions dans [Token GitHub](github-token.md). Ce n'est jamais un secret GitHub Actions. Une GitHub App (`okala[bot]`, tokens de courte durée, identité séparée) est prévue pour la phase 5.

## Sessions Claude Code {#claude-code-sessions}

- **Une session par agent, avec ses propres droits** ([décision 029](../decisions.md)). Seul le builder a un shell. Les autres lisent le job et son worktree, et peuvent écrire un fichier. Tout ce qui n'est pas permis est refusé, jamais demandé. *(core)*
- **Les droits viennent de la copie d'okala qui appartient à root**, sur la ligne de commande. Une session ignore les réglages Claude, les hooks, les skills et les serveurs MCP du projet, et ne garde aucune mémoire d'un job à l'autre. *(core)*
- La session du builder refuse `sudo` et `git push`. Cela arrête les erreurs, pas un attaquant : un script que lance le builder n'est pas soumis aux règles de Claude Code. La vraie frontière, ce sont les utilisateurs système.
- Chaque job travaille dans son propre worktree git.

## La page locale {#the-local-page}

`okala watch --web` sert une page en lecture seule à ton navigateur. D'autres programmes, et toute page web ouverte dans ce navigateur, peuvent atteindre le même port. *(core)*

- Elle n'écoute que sur `127.0.0.1`, tant que la commande tourne, dans ton compte. `--host` change cela, pour un conteneur : il faut toujours le lien pour lire la page, mais elle circule sans chiffrement. Ne publie le port que sur `127.0.0.1`.
- Le lien contient un jeton aléatoire, nouveau à chaque fois. Sans lui, le serveur ne répond rien. Un autre utilisateur de la machine qui obtient le lien peut lire la page.
- Une requête qui nomme un autre hôte est refusée : un site qui ferait pointer son propre nom vers ta machine n'apprend donc rien.
- La page ne charge rien de l'extérieur, et le navigateur a pour consigne de le refuser. Le texte des issues et des agents y entre comme du texte, jamais comme du HTML. Les liens vers GitHub sont construits à partir du dépôt enregistré et de numéros.
- Elle garde un seul cookie pendant un an : ton choix de thème clair ou sombre. Rien ne le lit sur le serveur.
- Elle n'ouvre un fichier que si elle le montre : ce qu'un agent a écrit pour un job, jamais un chemin de ton choix. `okala-agent` le lit, refuse les liens et tout ce qui dépasse 1 Mo, et la page reçoit du texte brut. Elle met ce texte en forme sans jamais en faire du HTML : une balise ou un commentaire caché reste visible, et un lien montre son adresse sans être cliquable.

## Ce qu'okala ne fera jamais {#what-okala-will-never-do}

- Pousser directement sur ta branche de base, ou sur une branche en dehors de `agent/*`.
- Fusionner sans toi une PR qui touche à sa propre configuration (`.okala/**`, `.claude/**`, `CLAUDE.md`, `AGENTS.md`, workflows).
- Déployer. okala s'arrête à la fusion. Si ta branche de base déploie à chaque fusion, ajoute d'abord une porte de mise en production (voir [Concepts](concepts.md#gates)).

## Dans l'image Docker {#docker}

L'[image Docker](docker.md) met okala tout entier dans un seul conteneur ([décision 050](decisions.md)).

- **Elle ajoute un mur autour d'okala.** Le conteneur de son `compose.yaml` ne reçoit aucun dossier de ta machine ni le socket Docker, et publie un seul port, sur `127.0.0.1` uniquement. Ce qu'un agent ou une vérification fait reste à l'intérieur, sauf ce qu'il envoie sur le réseau.
- **À l'intérieur, rien ne change.** Les trois mêmes utilisateurs et les mêmes règles sudo séparent les tokens, et `okala doctor` les y vérifie.
- **Elle ne protège pas les agents les uns des autres, et ne filtre pas le réseau.** Les risques restants ci-dessous demeurent. Le token GitHub et les agents sont dans le même conteneur, fait pour une personne, pas pour plusieurs clients.
- Qui peut lire les tokens dans les volumes, et pourquoi `no-new-privileges` est impossible : [Limites](docker.md#limits).

## Risques restants {#residual-risks}

- **Le builder partage son utilisateur système avec les relecteurs et l'approver.** Un builder hostile, trompé par une issue par exemple, pourrait écrire leurs fichiers ou appeler lui-même `okala-job`. Les vérifications, les garde-fous de fusion et tes propres portes ne dépendent pas de cet utilisateur. Tant que le builder n'est pas isolé (phase 4), utilise okala sur des projets où une mauvaise fusion coûte peu, ou choisis `merge.mode: manual`.
- Les agents et les vérifications ont un accès réseau ouvert jusqu'à la phase 4. Ils n'ont pas de token GitHub, mais ils peuvent envoyer le code source à l'extérieur et, pour les agents, leur propre connexion Claude.
- Le token personnel agit en ton nom : les commentaires, PR et fusions d'okala portent ton identité jusqu'à l'arrivée de la GitHub App. Quiconque lit le token peut écrire dans son dépôt jusqu'à son expiration ; choisis une durée courte et révoque-le au premier doute.

- Sur un dépôt privé sans GitHub Pro, la protection de branche n'est pas disponible : « seul okala fusionne, après les portes » est garanti par la conception, pas par GitHub. Avec la protection de branche, exige le statut `okala/checks` sur la branche de base.
- Un agent peut toujours écrire du mauvais code qui passe tes vérifications et les relecteurs. Tes vérifications et les règles d'alerte de l'approver sont le filet de sécurité ; commence avec `concurrency: 1` et lis chaque PR fusionnée jusqu'à ce que tu fasses confiance à l'usine.
