# Changelog

## 0.3.0 — 2026-12-13

- Support for DSH `0.3.0-rc.1`: the plugin now declares `engines.dsh: ^0.3.0-rc.1` and peer dependencies on the 0.3.0 packages, and was verified against the running 0.3.0-rc.1 Web composition (settings section, locale seat, theme tokens, tool registry, System-prompt sections, and the `/api` exact Fetch route are all unchanged for this plugin).
- No plugin behavior change: `memory.json` data, prompt injection, the `memory` tool, and the Settings page keep working, so no data migration is needed.
- The subagent write guard reads the live Session defensively, so it keeps working whether the runtime exposes the Session face on the Agent.
- 0.2.3 remains the last release for DSH 0.2.x. The market index now records each version's `engines.dsh`, and the generator writes it for every new release.

## 0.2.3 — 2026-12-06

First public release.

- **Settings → Memory** page: view, add, edit, pause, delete (with a second confirmation), refresh, and the storage location; English and Chinese copy, theme-token styling, dedicated navigation icon.
- Enabled memories are injected into every session's system prompt as `## User memory`, subagent sessions included; edits apply from the next model step.
- `memory` agent tool with `list`, `save`, `delete`, and `setEnabled`; the main agent may change memories, delegated subagents are read-only.
- `memory.json` is written atomically with serialized mutations and rollback on failure; corrupt files and invalid records are backed up instead of silently replaced; a temporarily unreadable file degrades to a warning and a refused write instead of disabling the plugin.
- The injected prompt text is bounded (about 12,000 characters, long entries shortened with a marker); the `list` tool returns bounded previews.
- Distribution: GitHub Releases tarball with `SHA256SUMS.txt` and a format-1 plugin market index (`index.json`); the Release workflow publishes both when a `v*` tag is pushed.
