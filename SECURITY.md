# Security

## Report a vulnerability

Report it in private: on GitHub, open the **Security** tab of this repository, then **Report a vulnerability**. Do not open an issue or a pull request for it.

Say which version you run (`okala --version`), how you installed it, and how to reproduce the problem. Never include a real token.

What matters most: an agent, an issue or a pull request that can read a token, skip a check or a gate, run a command as another OS user, or merge what nobody approved.

## Supported versions

Only the [latest release](https://github.com/mikamboo/okala/releases/latest) gets fixes. Run `okala upgrade` to take it.

## What okala protects, and what it does not

See the [security model](docs/security.md).
