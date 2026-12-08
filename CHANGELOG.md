# Changelog

All notable changes to okala are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and okala uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Before 1.0.0, any minor version may break compatibility.

Every pull request that changes behaviour (`src/`, `templates/`, `INSTALL.md`, `labels.yml`) adds a line under **Unreleased**. CI enforces it; a maintainer can waive it with the `skip-changelog` label for purely internal changes.

## [Unreleased]

### Added
- Project scaffold: TypeScript strict, vitest with coverage thresholds, eslint `strictTypeChecked`, CI, MIT license.
- `okala config validate [path]`: validates `.okala/config.yml` and prints the resolved values.
- Config schema with defaults and strict keys (`src/config`).
- Spine core, without I/O (`src/core`): state machine with G1/G2/G3 gates, rounds, budget and manual merges; risk routing; agent output contract; Prow-style slash commands.
- User documentation (`docs/`): architecture diagram, concepts, configuration, commands and labels, agent output contract, security model.
- Phase 0 spike scripts and result (`spike/`): GO, 9 of 9 criteria.
- Docs sync tests: CI fails when a config key, command or agent is missing from the docs.
- Changelog check in CI, roadmap and design decision log (`docs/roadmap.md`, `docs/decisions.md`).

[Unreleased]: https://github.com/mikamboo/okala/commits/main
