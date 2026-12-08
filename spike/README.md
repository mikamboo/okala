# Phase 0 spike

Proves the chain okala relies on, on your machine (WSL), with your Claude plan:

`claude -p` headless → skill → two background subagents → `sudo -u okala` spine call → token unreadable by the agent.

Nothing here touches GitHub. The token is fake.

| Step | Command | Who |
|---|---|---|
| 1 | `sudo bash spike/setup.sh` | creates users `okala` and `okala-agent`, the fake token, the sudo rule |
| 2 | `sudo -iu okala-agent` then `curl -fsSL https://claude.ai/install.sh \| bash` | installs Claude Code for okala-agent |
| 3 | still as okala-agent: `~/.local/bin/claude`, log in with your Claude account, `/exit`, then `exit` | stores the plan login for okala-agent |
| 4 | `bash spike/run.sh` | runs the spike headless |
| 5 | `bash spike/check.sh` | checks the criteria, writes `spike/out/REPORT.md` |

Clean up afterwards: `sudo rm /etc/sudoers.d/okala-spike /usr/local/bin/okala-stub && sudo rm -rf /var/lib/okala`. Keep the users if you continue with okala.
