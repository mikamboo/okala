# okala in one container: the trial

Phase 2, lot 1 ([roadmap](../../docs/roadmap.md)). Not a supported install: the official image is lot 2. What it showed: [REPORT.md](REPORT.md).

| Command | What it does |
|---|---|
| `bash spike/container/trial.sh` | builds the image, then checks the accounts, the locks, the page and the volumes, without any token |
| `bash spike/container/trial.sh attacks` | replays `test/isolation/run.sh` in a container; a few minutes |

It uses `wslc` when WSL has it, else `docker`. `ENGINE=docker` chooses. Docker is the reference; `wslc` is very recent, and experimental here. The script calls that engine itself, many times. It removes the containers and volumes it creates, all named `okala-trial-*`, and keeps the images.

`trial.sh` ends with an error today, on purpose: two of its checks show what lots 4 and 5 have to solve.
