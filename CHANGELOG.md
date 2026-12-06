# Changelog

## 0.2.3 — 2026-12-06

First public release.

- **Settings → Memory** page: view, add, edit, pause, delete (with a second confirmation), refresh, and the storage location; English and Chinese copy, theme-token styling, dedicated navigation icon.
- Enabled memories are injected into every session's system prompt as `## User memory`, subagent sessions included; edits apply from the next model step.
- `memory` agent tool with `list`, `save`, `delete`, and `setEnabled`; the main agent may change memories, delegated subagents are read-only.
- `memory.json` is written atomically with serialized mutations and rollback on failure; corrupt files and invalid records are backed up instead of silently replaced; a temporarily unreadable file degrades to a warning and a refused write instead of disabling the plugin.
- The injected prompt text is bounded (about 12,000 characters, long entries shortened with a marker); the `list` tool returns bounded previews.
- Distribution: GitHub Releases tarball with `SHA256SUMS.txt` and a format-1 plugin market index (`index.json`); the Release workflow publishes both when a `v*` tag is pushed.
