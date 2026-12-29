# Quel utilisateur système exécute okala

**En bref.** Fais tourner le spine sous un utilisateur système dédié et sans privilèges, nommé `okala`. N'utilise jamais `root` ni ton propre compte. Claude tourne sous un second utilisateur, `okala-agent`.

| Situation | Qui lance `okala job …` | Pourquoi |
|---|---|---|
| Tous les dépôts | `okala` (dédié, pas administrateur) | Du code que tu n'as pas écrit tourne ici : le script de vérifications et les commits des agents. Il ne doit pas voir tes clés, tes connexions ou tes autres projets. |
| Jamais | `root`, un compte administrateur, ou le tien | Un seul mauvais `checks.sh` ou un seul agent manipulé posséderait la machine, ou tout ce que ton compte peut lire. |

## Organisation visée (v0.1.0) {#target-layout-v0-1-0}

| Utilisateur système | Exécute | Détient |
|---|---|---|
| toi | rien d'okala ; tu administres la machine et tu tapes `okala run`, qui entre dans `okala-agent` | tes propres clés et connexions, qu'okala n'utilise jamais |
| `okala` | le spine (`okala job …`) | le token GitHub, le stockage des jobs `~okala/.okala/`, son propre clone et ses worktrees |
| `okala-agent` | `okala run` (lancé par toi ou par le timer) et Claude Code : une session par agent | son propre token Claude ; **aucun token GitHub**. Il n'atteint le spine que par `sudo -u okala …/okala-job` |
| `okala-checks` | le `checks.sh` du projet, sur une copie neuve du commit | rien : ni token, ni connexion Claude, ni règle sudo |

`sudo okala install` crée les trois utilisateurs et les règles sudo ([étapes](#set-up-the-three-users-linux-and-wsl)). Pourquoi trois : [décision 023](../decisions.md).

## Pourquoi pas ton propre compte {#why-not-your-own-account}

Tout ce qui tourne sous ton utilisateur peut lire tout ce que ton utilisateur peut lire. Avec okala, cela comprend du code que personne n'a encore relu :

- **Le script de vérifications exécute le code du projet** (tests, scripts de build, `postinstall` des dépendances). Il est lu depuis la branche de base, mais tout ce qui y est fusionné tourne avec tes droits.
- **Les agents écrivent et exécutent du code.** Une injection de prompt dans une issue ou une dépendance peut tenter de lire des fichiers.
- **Ton compte détient bien plus qu'un dépôt :** les clés de `~/.ssh` et l'agent ssh, la connexion `gh` (`~/.config/gh/hosts.yml`), les stockages d'identifiants git et les trousseaux, les identifiants cloud (`~/.aws`, `~/.config/gcloud`, `~/.kube`), les fichiers `.env` et les clones d'autres projets, les sessions du navigateur, et peut-être des droits `sudo` encore actifs.

Le spine lui-même n'utilise jamais tes identifiants git : depuis la décision 019, il ne fait ses fetch et ses push qu'avec `OKALA_GITHUB_TOKEN` ([Token GitHub](github-token.md)). Mais le code qu'il exécute n'est pas tenu par cette règle. C'est l'utilisateur dédié qui limite une fuite à un seul token à permissions fines, sur un seul dépôt.

## Créer les trois utilisateurs (Linux et WSL) {#set-up-the-three-users-linux-and-wsl}

Il te faut `git`, `sudo` et **Node.js 22.12 ou plus récent installé pour tout le système** (paquet de la distribution ou de NodeSource). Un Node.js installé avec ton propre `nvm` est refusé : les autres utilisateurs ne peuvent pas le lire, et qui peut le changer pourrait changer okala. Tu peux garder `nvm` pour tes propres projets : okala prend `/usr/bin/node` ou `/usr/local/bin/node`.

Le plus court est [l'installation guidée](commands.md#the-guided-installation) : `npx okala install`, avec ton compte, fait les étapes 2 à 4 ci-dessous et crée les labels. La même chose à la main, depuis un clone :

```bash
# 1. Récupère okala et compile-le, avec ton compte.
git clone https://github.com/mikamboo/okala.git ~/okala && cd ~/okala
git switch --detach "$(git describe --tags --abbrev=0 origin/main 2>/dev/null || echo origin/main)"    # la dernière version publiée
corepack pnpm install && corepack pnpm build

# 2. Crée les utilisateurs, installe okala pour eux et ajoute les règles sudo.
sudo node dist/cli/index.js install --repo <owner>/<repo>

# 3. Enregistre le token GitHub (voir : Token GitHub). Rien ne s'affiche quand tu colles.
sudo okala auth github

# 4. Installe Claude Code pour l'agent, puis donne-lui un token d'un an.
sudo -iu okala-agent bash -c 'curl -fsSL https://claude.ai/install.sh | bash'
claude setup-token          # avec ton compte ; affiche un token
sudo okala auth claude

# 5. Dans le clone de ton projet : prépare-le, puis committe et fusionne les fichiers.
okala init
sudo okala labels

# 6. Vérifie tout.
sudo okala doctor
```

Essaie ensuite `okala run` et, quand tu lui fais confiance, `sudo okala schedule` ([commandes](commands.md#run-okala-run-watch-status-chat-schedule)).

`doctor` affiche `✔`, `▲` (avertissement) ou `✖`, avec la commande qui corrige le problème. C'est fini quand il ne reste aucun `✖`.

Ce que `okala install` met sur la machine :

| Chemin | Contenu |
|---|---|
| `/home/okala`, `/home/okala-agent`, `/home/okala-checks` | un dossier personnel privé (`0700`) par utilisateur |
| `/usr/local/lib/okala` | okala et ses dépendances, modifiables par root seulement |
| `/usr/local/bin/okala` | la commande `okala` ; laissée telle quelle si un autre programme porte ce nom |
| `/etc/okala/repos.json` | les dépôts sur lesquels okala peut travailler ([en voir, en ajouter ou en retirer un](configuration.md#which-repositories-okala-works-on)) |
| `/etc/okala/source` | ton clone d'okala, s'il a été installé depuis un clone : `okala upgrade` y compile et `doctor` s'y compare |
| `/etc/systemd/system/okala-<owner>__<repo>.timer` et `.service` | seulement après `sudo okala schedule` |
| `/etc/sudoers.d/okala` | trois règles : l'agent peut lancer `okala-job` en tant qu'`okala` ; le spine peut lancer `okala-exchange` en tant qu'agent et `okala-checks` en tant qu'utilisateur des vérifications |
| `/etc/sudoers.d/okala-passwordless` | seulement après [`sudo okala passwordless`](commands.md#run-without-a-password) : tu peux lancer `run`, `watch` et `status` sans mot de passe |

- **Tu as déjà créé `okala` à la main ?** `okala install` le réutilise si son dossier personnel est `/home/okala` et s'il n'a aucun groupe administrateur. Le token de `~okala/.config/okala/token` n'est pas utilisé par le spine installé : lance `sudo okala auth github`, puis supprime ce fichier.
- **Mise à jour :** suis [Mettre à jour okala](upgrade.md). Les utilisateurs, les tokens et les jobs sont conservés.
- **« writable by other users »** sur `/usr/local`, `/usr/local/lib` ou `/usr/local/bin` (certaines versions de Debian les donnent au groupe `staff`) : qui peut y écrire pourrait remplacer okala. Lance `sudo chmod go-w /usr/local /usr/local/lib /usr/local/bin`.
- **Les vérifications du projet ont besoin d'un outil ?** Installe-le pour tout le système. `okala-checks` démarre avec un dossier personnel vide et ne voit rien de ce qui t'appartient.

### Le retirer {#remove-it}

Ceci supprime les tokens, l'historique des jobs et les clones d'okala. Rien ne change dans tes dépôts.

```bash
sudo okala schedule --off
sudo okala passwordless --off
for user in okala okala-agent okala-checks; do sudo userdel --remove "$user"; done
sudo rm -r /usr/local/lib/okala /etc/okala
sudo rm /etc/sudoers.d/okala /usr/local/bin/okala
```

Supprime ensuite le token dans les réglages de GitHub.

## Installation manuelle, un seul utilisateur {#manual-setup-one-user}

Pour macOS, ou pour piloter le spine à la main. Elle fait tourner le spine et les vérifications sous un seul utilisateur, `okala`. C'est acceptable tant que tu écris toi-même chaque commit, **pas une fois que des agents le font** : elle n'a aucune des garanties de la [décision 023](../decisions.md).

Les étapes installent okala depuis les sources dans le dossier personnel de cet utilisateur et clonent le projet avec le token de l'usine : aucun identifiant personnel n'y est donc jamais copié. Node 22.12 ou plus récent doit être installé pour tout le système (paquet de la distribution, dépôt NodeSource, ou Homebrew sur macOS), pas seulement dans ton propre `nvm`.

### Linux et WSL {#linux-and-wsl}

```bash
# 1. Un utilisateur normal, sans droits sudo ni connexion par mot de passe.
sudo useradd --create-home --shell /bin/bash okala
sudo passwd --lock okala
id okala                                   # les groupes ne doivent contenir ni sudo, ni wheel, ni admin

# 2. Enregistre le token, lisible par okala seulement (saisi, jamais dans ton historique).
sudo -iu okala bash -c 'umask 077 && mkdir -p ~/.config/okala && read -rsp "Token: " t && printf "%s\n" "$t" > ~/.config/okala/token && echo'
sudo -iu okala ls -l .config/okala/token   # -rw------- okala okala

# 3. Ouvre un shell en tant qu'okala pour toutes les étapes suivantes.
sudo -iu okala
```

### macOS {#macos}

```bash
# 1. Un utilisateur standard (pas administrateur), caché de la fenêtre de connexion.
sudo sysadminctl -addUser okala -fullName "okala factory" -password -   # demande un mot de passe
sudo dscl . -create /Users/okala IsHidden 1
dseditgroup -o checkmember -m okala admin                              # doit répondre "no …"

# 2. Enregistre le token, lisible par okala seulement.
sudo -iu okala bash -c 'umask 077 && mkdir -p ~/.config/okala && read -rsp "Token: " t && printf "%s\n" "$t" > ~/.config/okala/token && echo'

# 3. Ouvre un shell en tant qu'okala pour toutes les étapes suivantes.
sudo -iu okala
```

Tu peux aussi créer l'utilisateur dans *Réglages Système → Utilisateurs et groupes → Ajouter un utilisateur*, avec un compte **Standard**.

### Ensuite, en tant qu'`okala` (les deux systèmes) {#then-as-okala-both-systems}

```bash
# Charge le token pour ce shell seulement.
export OKALA_GITHUB_TOKEN="$(cat ~/.config/okala/token)"

# Compile okala.
git clone https://github.com/mikamboo/okala.git ~/okala && cd ~/okala
git switch --detach "$(git describe --tags --abbrev=0 origin/main 2>/dev/null || echo origin/main)"    # la dernière version publiée
corepack pnpm install && corepack pnpm build
alias okala="node $HOME/okala/dist/cli/index.js"

# Clone le projet avec le token de l'usine, jamais avec un identifiant personnel.
git -c credential.helper= \
    -c 'credential.helper=!f() { echo username=x-access-token; echo "password=$OKALA_GITHUB_TOKEN"; }; f' \
    clone https://github.com/<owner>/<repo>.git ~/work/<repo>
cd ~/work/<repo>
okala config validate
okala job queue
```

À chaque session suivante en tant qu'`okala` : `sudo -iu okala`, puis `export OKALA_GITHUB_TOKEN="$(cat ~/.config/okala/token)"`, `cd ~/work/<repo>`, et l'alias. Le stockage des jobs se trouve dans `/home/okala/.okala/` (`/Users/okala/.okala/` sur macOS).

### Contrôles {#checks}

Lance-les depuis ton propre shell (`~` désigne *ton* dossier personnel) :

- `sudo -iu okala ls ~/.ssh ~/.config/gh` échoue avec `Permission denied` (ou « No such file ») : okala ne peut lire ni tes clés ni ta connexion `gh`. S'il le peut, `chmod 700 ~/.ssh ~/.config`. Sur Linux, fais aussi `chmod 700 ~` pour mettre tes autres projets hors de portée ; macOS laisse le dossier personnel lisible mais protège `.ssh` et les dossiers standards.
- `sudo -iu okala sudo -n true` échoue : okala n'a aucun droit sudo.

## Si tu as commencé avec ton propre utilisateur {#if-you-started-as-your-own-user}

Passe à l'utilisateur `okala` : crée-le comme ci-dessus, puis recommence là-bas (le stockage des jobs de ton propre `~/.okala/` n'est pas migré). Supprime le token que tu utilisais.
