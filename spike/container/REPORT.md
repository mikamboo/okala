# okala in one container: first result (2026-12-31)

**GO without tokens; a real job is still to run.** Nothing in `src/` had to change. No real GitHub token or Claude session was used.

Machine: WSL 2 (kernel 6.18), Docker Desktop 29.9.3 and wslc 3.0.5. Image: `node:22-bookworm-slim`, Claude Code 2.1.351 from npm.

| Checked | Docker | wslc |
|---|---|---|
| `test/isolation/run.sh`: the attacks of decision 023, a job from the issue to the merge on a fake GitHub and a fake Claude, `okala upgrade` | ✅ | not run |
| `okala install` and the 12 checks of `okala doctor --machine` that need no token | ✅ | ✅ |
| A new container on the same volumes keeps the repository, the job store and the Claude token, with their owners | ✅ | ✅ |
| `okala schedule` refuses, and says that systemd is missing | ✅ | ✅ |
| A second container on the same volumes sees that a job is locked | ❌ | ❌ |
| The page of `okala watch --web` answers inside the container | ✅ | ✅ |
| The page answers on the host, asked from WSL | ❌ | ❌ |
| The page answers on the host through a relay on the container's own address, asked from WSL | ✅ | ❌ |

The `schedule` part of the attacks is skipped: it needs systemd.

## What it means for the next lots

1. **One container per set of volumes (lot 4).** A lock holds a process number, which means nothing in another container: the second one takes the lock of a live job for a dead one, and both would work on it. Commands go into the running container (`exec`), never into a second one (`run`).
2. **`no-new-privileges` cannot be used (lot 2).** This common hardening option stops sudo, and okala's boundary is made of sudo rules. `doctor` sees it: `✗ spine, called by okala-agent`.
3. **The accounts belong in the image, with fixed ids (lot 2).** The homes are volumes. Ids chosen at each start could give one user's files to another. `okala install` accepts accounts that exist already.
4. **`okala install` can run at each start (lots 2 and 4).** It puts back the programs and the sudo rules, which are not in a volume. The container is ready in 9 to 12 s. The repository must be named the first time only.
5. **The page needs another listening address, nothing more (lot 5).** It listens on `127.0.0.1` inside the container, which a published port does not reach. Its check of the host name passes if the port is the same on both sides.
6. **Claude Code can come from npm, at a fixed version (lot 2).** `okala` finds it in `/usr/local/bin`.

## wslc

WSL has its own container command since version 3, so development does not need Docker Desktop. It builds the same Dockerfile and gave the same results, except for the page: WSL is refused on the published port, even with the relay. The port may be open on the Windows side only, where the browser is; that was not tried. Two other differences: `exec -d` waits for the end of the command, and there is no `--security-opt` or `--init`, so the image brings its own `tini`.

## Not known yet

- With wslc, whether the browser of Windows reaches the page.
- A real job: a GitHub token, a Claude token, an issue to its merge.
- macOS, and arm64.
- The image is 840 MB; nothing was done about its size.
