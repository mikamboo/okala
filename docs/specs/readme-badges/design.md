# README badges: design and plan

Issue: [#8](https://github.com/mikamboo/okala/issues/8). Approved on 2026-12-30.

**Goal:** a visitor on GitHub or npm sees at once that okala is healthy, published and usable on their machine.

## Design

One line of five badges under the title of `README.md`: CI on `main`, npm version, Node version, license, documentation. Links are absolute, because npm shows the same file.

**Left out:** coverage (CI publishes no figure), downloads and stars (the package is new), GitHub release (repeats the npm version), provenance (npm shows it).

## Approaches

- **Shields.io for all five (chosen):** one look, and the values update alone; it relies on an outside image service.
- **GitHub's own CI badge, Shields for the rest:** less reliance on Shields, but two styles.
- **Images in the repository:** no outside service, but an update at each release.

## Plan

1. Add the badges to `README.md`.
2. Check that each image shows a real value and that each link opens.
3. Run lint, type checks and tests, then open a pull request that closes #8.

No changelog line: behaviour does not change. npm shows the badges from the next release.
