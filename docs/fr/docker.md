# Faire tourner okala avec Docker

okala dans un seul conteneur : un `compose.yaml`, deux tokens, aucun compte créé sur ta machine. L'image `ghcr.io/mikamboo/okala` est publiée à chaque version, à partir de `v0.4.0`.

<div class="start-hero">

## Démarrage rapide {#quick-start}

**1. Démarre okala.** Remplace `your-name/your-project` par ton dépôt.

```bash
mkdir ~/okala-docker && cd ~/okala-docker
curl -fsSLO \
  https://raw.githubusercontent.com/mikamboo/okala/main/docker/compose.yaml
echo "OKALA_REPO=your-name/your-project" > .env
docker compose up --detach --wait
```

**2. Connecte GitHub et Claude.** Une commande à la fois : elles te demandent un [token GitHub](github-token.md), puis te donnent le token Claude à coller.

```bash
docker compose exec okala okala auth github
docker compose exec okala sudo -iu okala-agent claude setup-token
docker compose exec okala okala auth claude
docker compose exec okala okala labels
```

**3. Prépare ton projet,** dans ton clone. Vérifie que `.okala/checks.sh` lance tes tests ([pourquoi](#project)), puis valide les fichiers et fusionne-les dans `main`.

```bash
cd ~/your-project
docker run --rm --user "$(id -u):$(id -g)" --volume "$PWD:/project" \
  --workdir /project --entrypoint node ghcr.io/mikamboo/okala \
  /opt/okala/dist/cli/index.js init
```

**4. Ajoute le label `okala` à une issue,** et transforme-la en pull request.

```bash
cd ~/okala-docker
docker compose exec okala okala doctor
docker compose exec okala okala run
```

**Suis-le en direct,** depuis un second terminal dans `~/okala-docker`, et ouvre le lien affiché.

```bash
docker compose exec okala okala watch --web --port 48080 --host 0.0.0.0
```

</div>

::: tip Passe toujours par `docker compose`
Pour un shell dans ton okala, tape `docker compose exec okala bash`. `docker run … bash` démarre un autre conteneur, vide, qui s'arrête faute de dépôt nommé.
:::

**Il te faut :**

- Docker avec Compose, `curl`, et le port `48080` libre ;
- un abonnement Claude ;
- un dépôt GitHub **bac à sable** (ici `your-name/your-project`), cloné sur ta machine. okala est encore jeune : ne commence pas par un projet qui compte.

| | Avec Docker | [Installation normale](getting-started.md) |
|---|---|---|
| Il te faut | Docker | Linux ou WSL avec `sudo`, git, Node.js |
| Sur ta machine | un conteneur et trois volumes | trois utilisateurs, des règles sudo, le programme |
| `okala run` planifié | pas encore | `sudo okala schedule` |
| Mise à jour | une nouvelle image | `okala upgrade` |

```text
ghcr.io/mikamboo/okala            container                  volumes
  Debian, Node.js, git, sudo  ─▶    okala install         ─▶   okala_spine  /home/okala
  /opt/okala                        sudo rules                 okala_agent  /home/okala-agent
  okala, okala-agent,               Claude Code                okala_etc    /etc/okala
  okala-checks                      (claude.ai/install.sh)
```

L'image ne contient pas Claude Code : le conteneur le télécharge chez Anthropic à son premier démarrage.

## Démarrer le conteneur {#start}

Le démarrage rapide télécharge `compose.yaml` dans un nouveau dossier, en dehors de ton projet. Tu peux aussi l'enregistrer toi-même :

```yaml
# okala in one container. In .env, next to this file: OKALA_REPO=your-name/your-project
name: okala
services:
  okala:
    image: ghcr.io/mikamboo/okala:${OKALA_VERSION:-latest}
    environment:
      OKALA_REPO: ${OKALA_REPO:?write OKALA_REPO=your-name/your-project in .env}
      # Another Claude Code: add OKALA_CLAUDE_VERSION here, an exact version, never empty.
      # A line in .env alone does not reach the container.
    ports:
      - "127.0.0.1:48080:48080" # the page of okala watch --web
    volumes:
      - spine:/home/okala # the GitHub token and the jobs
      - agent:/home/okala-agent # the Claude token and Claude Code
      - etc:/etc/okala # the repositories
    restart: unless-stopped
volumes:
  spine:
  agent:
  etc:
```

À côté, dans `.env`, nomme ton dépôt :

```bash
OKALA_REPO=your-name/your-project
```

Puis, dans ce dossier :

```bash
docker compose up --detach --wait
```

Le premier démarrage prend quelques minutes, le temps des téléchargements. Si Claude Code n'a pas pu être téléchargé, le conteneur démarre quand même : lis `docker compose logs`, puis lance `docker compose restart okala`.

Toutes les commandes qui suivent se lancent dans ce dossier. Quand un message d'okala dit `sudo okala …`, tape `docker compose exec okala okala …` : dans le conteneur, tu es déjà root.

## Enregistrer les deux tokens {#tokens}

Crée un token GitHub à permissions fines pour ton dépôt : [Token GitHub](github-token.md) liste ses permissions. Puis :

```bash
docker compose exec okala okala auth github                        # colle le token GitHub
docker compose exec okala sudo -iu okala-agent claude setup-token  # affiche le token Claude
docker compose exec okala okala auth claude                        # colle le token Claude
docker compose exec okala okala labels                             # crée les labels qu'okala utilise
```

Ne mets aucun token dans `compose.yaml`, dans `.env` ou dans une variable : `docker inspect` montre les variables, et tous les processus du conteneur pourraient les recevoir. Saisi ainsi, chaque token va dans un fichier que seul son utilisateur peut lire, dans un volume.

## Préparer le projet {#project}

À la racine de ton clone du projet, sur ta machine, laisse l'image écrire les fichiers dont okala a besoin :

```bash
docker run --rm --user "$(id -u):$(id -g)" --volume "$PWD:/project" --workdir /project --entrypoint node ghcr.io/mikamboo/okala:${OKALA_VERSION:-latest} /opt/okala/dist/cli/index.js init
```

Avec Node.js sur ta machine, `npx okala init` fait la même chose. Si le dépôt appartient à une organisation, ajoute `--owner <ton identifiant GitHub>`.

Lis `.okala/config.yml`, `.okala/checks.sh` et `CLAUDE.md`. Écris les vérifications de ton projet dans `.okala/checks.sh` si `init` n'en a reconnu aucune : d'ici là, elles échouent. Elles tournent dans le conteneur, avec [ses outils](#tools). Puis valide ces fichiers et fusionne-les dans `main` (autre branche de base : voir [Dépôts](#repositories)).

## Lancer okala {#run}

Vérifie l'installation :

```bash
docker compose exec okala okala doctor
```

Corrige ce qu'il marque d'un `✗` jusqu'à ce qu'il réussisse. Ouvre ensuite une issue sur ton dépôt, ajoute le label `okala`, et :

```bash
docker compose exec okala okala run
```

Pour suivre les agents dans ton navigateur, dans un second terminal, dans le même dossier :

```bash
docker compose exec okala okala watch --web --port 48080 --host 0.0.0.0
```

Ouvre le lien affiché. `0.0.0.0` ne concerne que l'intérieur du conteneur : `compose.yaml` publie le port sur `127.0.0.1` de ta machine.

À partir d'ici, tu travailles sur GitHub comme avec toute installation : voir [le cycle de vie d'un job](job-lifecycle.md) et [les commandes](commands.md).

## Ajouter les outils de ton projet {#tools}

L'image a git et Node.js. Pour d'autres outils, étends-la. Pour Python avec [uv](https://docs.astral.sh/uv/), écris ce `Dockerfile` à côté de `compose.yaml` :

```dockerfile
FROM ghcr.io/mikamboo/okala:0.4.0
RUN apt-get update && apt-get install -y --no-install-recommends python3 && rm -rf /var/lib/apt/lists/*
COPY --from=ghcr.io/astral-sh/uv:0.14.0 /uv /uvx /usr/local/bin/
```

Dans `compose.yaml`, remplace la ligne `image:` par `build: .`, puis :

```bash
docker compose up --detach --wait --build
```

Installe les outils pour tout le système, comme ci-dessus : les vérifications tournent sous `okala-checks`, qui ne voit pas ce qu'un autre utilisateur a installé dans son dossier personnel. Ne change ni l'utilisateur (`root`) ni le point d'entrée de l'image.

## Ajouter un dépôt ou une branche de base {#repositories}

```bash
docker compose exec okala okala install --repo your-name/other-project --base-branch develop
docker compose exec okala okala auth github --repo your-name/other-project
docker compose exec okala okala labels --repo your-name/other-project
```

`--base-branch` vaut `main` sauf indication contraire. Pour ton premier dépôt aussi, si sa branche de base n'est pas `main`, lance la première ligne avec son nom. Avec plusieurs dépôts, `okala run` et `okala watch` prennent `--repo`.

## Mettre à jour {#upgrade}

Attends la fin de tout `okala run`, puis :

```bash
docker compose pull
docker compose up --detach --wait
docker compose exec okala okala doctor
```

Les tokens, les dépôts et les jobs restent dans les volumes. Lis d'abord les [notes de version](https://github.com/mikamboo/okala/releases). `okala upgrade` ne fait rien dans un conteneur, et le dit.

Pour revenir en arrière, écris `OKALA_VERSION=0.4.0` dans `.env`, avec la version voulue, puis lance les mêmes commandes.

**Avec ton propre `Dockerfile`,** il n'y a rien à télécharger avec `pull`, et `OKALA_VERSION` est sans effet : change la version après `FROM`, puis lance `docker compose up --detach --wait --build`.

## Limites {#limits}

- **Pas encore de planification.** Tu lances `okala run` toi-même. `okala schedule` refuse dans le conteneur ; son conseil à propos de WSL ne s'y applique pas.
- **macOS n'a pas été essayé sur un vrai Mac.** L'image `arm64` est testée par la CI.
- **Un seul conteneur par jeu de volumes.** Ne partage pas les volumes entre deux conteneurs.
- **N'ajoute pas `no-new-privileges`,** que beaucoup de guides recommandent : il bloque `sudo`, dont okala a besoin pour séparer ses trois utilisateurs.
- **Les administrateurs de ta machine, et toute personne de son groupe `docker`, peuvent lire les volumes,** donc tes tokens.
- Le conteneur protège ta machine, pas les agents les uns des autres, et ne filtre pas le réseau : voir le [Modèle de sécurité](security.md#docker).

## Désinstaller {#remove}

```bash
docker compose down
```

Cela supprime le conteneur. Les volumes restent : `docker compose up --detach --wait` retrouve tout.

```bash
docker compose down --volumes
```

**Cela supprime définitivement** le token GitHub, le token Claude, les jobs et leur historique, la liste des dépôts et Claude Code. Révoque ensuite le token GitHub sur GitHub.
