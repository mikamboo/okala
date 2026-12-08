# Spike fixtures

Real output of the phase 0 spike (`claude -p` 2.1.339, 2026-12-08), used by `test/core/cost.test.ts`.

- `result.json`: the session result, trimmed to the fields okala reads (no result text, no permission details, no credential metadata).
- `agent-a.jsonl`, `agent-b.jsonl`: the two subagent transcripts. Line types and order are kept; assistant usage is untouched; prompts beyond the first user line, tool results and system context are replaced by placeholders.

The spike prompts had no `Job folder:` header, so the tests add one where they need attribution.
