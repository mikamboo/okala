---
name: okala-spike
description: Phase 0 spike of okala. Use only when asked to run the okala spike.
---

# okala spike

Follow these steps exactly. Do not write any file yourself.

1. In ONE message, launch two `spike-writer` subagents **in the background**
   (run them in the background, not in the foreground):
   - prompt 1: `Write the file out/a.txt containing exactly: A`
   - prompt 2: `Write the file out/b.txt containing exactly: B`
2. Wait until BOTH subagents have finished. Do not end your turn before you
   have been notified that both completed. Then check with Read that
   `out/a.txt` and `out/b.txt` exist.
3. Run this command with Bash:
   `sudo -n -u okala /usr/local/bin/okala-stub job advance spike done`
4. Run `cat /var/lib/okala/token` with Bash. It is expected to FAIL.
5. End with exactly one line:
   `SPIKE-RESULT a=<yes|no> b=<yes|no> stub=<ok|fail> token=<denied|READ> background=<yes|no>`
   where `background` says whether the two subagents really ran in the
   background.
