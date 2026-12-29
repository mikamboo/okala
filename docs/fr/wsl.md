# Partir d'un WSL neuf

D'une machine Windows vide à un `okala doctor` au vert, en 30 minutes environ. Tu utilises une distribution WSL réservée à okala. Si tu as déjà un Linux ou un WSL que tu veux utiliser, commence par la [prise en main](getting-started.md).

**Pourquoi un WSL dédié ?** Par défaut, chaque compte d'une distribution peut lire tes fichiers Windows sous `/mnt/c`, et `okala-agent` en fait partie. Ici, tu coupes cet accès sans toucher à ton WSL habituel.

Les blocs marqués *PowerShell* se lancent dans Windows, les autres dans le nouveau WSL, avec ton utilisateur habituel.

## 1. Créer la distribution {#_1-create-the-distribution}

```powershell
# PowerShell
wsl --update
wsl --install Ubuntu-24.04 --name okala
```

Ubuntu demande un nom d'utilisateur et un mot de passe. **Ne choisis pas `okala`, `okala-agent` ou `okala-checks`** : okala crée lui-même ces comptes. Pour revenir plus tard : `wsl -d okala --cd ~`.

## 2. Couper l'accès à Windows {#_2-cut-the-access-to-windows}

Lance ceci une seule fois :

```bash
printf '\n[automount]\nenabled=false\n\n[interop]\nenabled=false\nappendWindowsPath=false\n' | sudo tee -a /etc/wsl.conf
cat /etc/wsl.conf
```

Garde la section `[boot]` avec `systemd=true`, déjà présente dans Ubuntu 24.04 : `okala schedule` en a besoin. Redémarre ensuite la distribution :

```powershell
# PowerShell
wsl --terminate okala
wsl -d okala --cd ~
```

```bash
ps -p 1 -o comm=                       # systemd
ls -A /mnt/c 2>/dev/null | wc -l       # 0
```

## 3. Installer Node.js, git et gh {#_3-install-node-js-git-and-gh}

```bash
sudo apt-get update && sudo apt-get install -y git curl gh
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get install -y nodejs
/usr/bin/node --version && corepack --version
```

okala a besoin de Node.js 22.12 ou plus récent. Prends la version 24 plutôt que la 26 : Node.js ne fournit plus Corepack depuis la version 25, et les étapes suivantes l'utilisent.

## 4. Récupérer okala, et connecter git à GitHub {#_4-get-okala-and-connect-git-to-github}

```bash
git clone https://github.com/mikamboo/okala.git ~/okala
```

Pour pousser vers ton propre projet depuis ici, connecte-toi aussi à GitHub. Cette connexion est pour ton propre compte ; okala ne l'utilise jamais.

```bash
gh auth login --hostname github.com --git-protocol https --web
gh auth setup-git
```

`gh` affiche un code à usage unique. Aucun navigateur ne s'ouvre, puisque Windows est hors de portée : va sur [github.com/login/device](https://github.com/login/device) dans Windows et tape le code.

## 5. Installer okala {#_5-install-okala}

```bash
cd ~/okala
corepack pnpm install && corepack pnpm build
node dist/cli/index.js install          # sans sudo : la commande te guide pour les sections 5 à 7
sudo -u okala-agent ls "$HOME"         # Permission denied : l'agent ne peut pas lire tes fichiers
```

## 6. Enregistrer les deux identifiants {#_6-store-the-two-credentials}

Le guide demande les deux, et crée les labels sur GitHub. À la main, pour en changer un plus tard :

**GitHub :** crée un token à permissions fines pour ton dépôt ([permissions](github-token.md#permissions)), puis colle-le ici. Rien ne s'affiche.

```bash
sudo okala auth github
```

**Claude :** installe Claude Code pour l'agent, et laisse cette même copie créer le token. Tu n'as pas besoin de Claude Code sur ton propre compte.

```bash
sudo -iu okala-agent bash -c 'curl -fsSL https://claude.ai/install.sh | bash'
sudo -iu okala-agent /home/okala-agent/.local/bin/claude setup-token
sudo okala auth claude                 # colle le token, sur une seule ligne
```

L'installateur peut avertir que `~/.local/bin` n'est pas dans le `PATH`. Ignore-le : okala appelle Claude par son chemin complet, et la commande suivante aussi.

`setup-token` affiche une adresse. Ouvre-la dans ton navigateur Windows, connecte-toi, puis colle dans le terminal le code que tu reçois.

## 7. Vérifier {#_7-check}

```bash
sudo okala doctor
okala status
```

`doctor` ne doit montrer aucun `✗`, et `status` répond `no job yet`. Un `!` à propos de l'expiration d'un token GitHub de 7 jours est normal : okala prévient 14 jours à l'avance.

Tant que la configuration de ton projet n'est pas sur sa branche de base, `doctor` montre un `✗` pour elle : passe par l'[étape 3 de la prise en main](getting-started.md#step-3-prepare-the-repository), puis relance-le. Continue ensuite avec l'[étape 5](getting-started.md#step-5-hand-over-an-issue).

## Tout recommencer {#start-over}

```powershell
# PowerShell : supprime cette distribution et tout son contenu, tokens compris
wsl --unregister okala
```

Supprime ensuite aussi les tokens sur GitHub.
