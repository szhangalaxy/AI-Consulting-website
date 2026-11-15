# CLAUDE.md

Project instructions are shared with Codex and live in AGENTS.md. Edit that file, not this one, so both agents stay in sync.

@AGENTS.md

## Claude Code notes

- Edit sources with the Edit/Write tools, then regenerate with `node scripts/build-preview.mjs --apply`. The build writes files itself; there is no `apply_patch` step.
- Generated HTML files are about 2–4 MB of mostly base64. Do not Read them whole; grep or read narrow ranges, and diff the sources instead.
