# Phase 0 spike: result (2026-12-08)

**GO.** 9 of 9 criteria passed on WSL with Claude Code 2.1.339, signed in with a Claude Pro plan, as the `okala-agent` user, headless (`claude -p`), empty environment, no TTY.

| Criterion | Result |
|---|---|
| `claude -p` exits 0 with valid JSON containing `total_cost_usd` and `usage` | ✅ |
| Skill launches two subagents **in the background**; the session waits for both before exiting | ✅ (`background=yes`, both files written) |
| Session calls the spine via `sudo -n -u okala` | ✅ |
| The spine user can read the token; `okala-agent` cannot | ✅ |
| Subagent transcripts are written per subagent (`<session>/subagents/agent-*.jsonl`) | ✅ |

## Numbers

- Duration 13.7 s, 5 turns, `is_error: false`.
- API-equivalent cost **$0.46** for a trivial task. Almost all of it is context re-read by the orchestrator: 217k cache-read tokens over 5 turns (≈ 43k per turn), 581 output tokens. `--model` was not set, so the orchestrator ran on the account's default model.

## Consequences for v0.1.0

1. The Claude Code orchestrator is confirmed for phase 1. No fallback needed.
2. Always pass `--model sonnet` (`models.orchestrator`) to the orchestrator session and keep the `/okala` skill short: the orchestrator's fixed context dominates the cost of small jobs.
3. Per-job cost attribution can rely on `<session>/subagents/agent-*.jsonl`, with the session's `total_cost_usd` as the cross-check.
4. The sudo boundary works as designed: the agent triggers spine commands without ever reading the token.
