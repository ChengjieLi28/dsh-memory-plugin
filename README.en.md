# Memory

[中文](README.md)

[![CI](https://github.com/ChengjieLi28/dsh-memory-plugin/actions/workflows/ci.yml/badge.svg)](https://github.com/ChengjieLi28/dsh-memory-plugin/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/ChengjieLi28/dsh-memory-plugin)](https://github.com/ChengjieLi28/dsh-memory-plugin/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Durable user memories for DeepSeek Harness: write a preference once, and every later conversation applies it automatically.

For example, a memory could be:

> External downloads, especially Hugging Face weights, go through the local proxy `http://127.0.0.1:7897`.

Once saved, the next session that involves such a download reads that preference from the `## User memory` block of its system prompt — no need to repeat it.

![The Memory page in Settings](docs/preview.svg)

## Features

- **One place to manage them**: **Settings → Memory** in the sidebar lets you add, edit, pause (kept but not injected), and delete (with a second confirmation) memories; it shows where they are stored and has a refresh button.
- **Applied automatically**: enabled memories are injected into every session's system prompt as `## User memory` (subagent sessions included). Edits apply from the next message; new sessions always include them.
- **Saved from chat too**: ask the agent to remember something and the main conversation's agent writes it through the `memory` tool. Delegated subagents can read memories but cannot change them, so a subagent working on untrusted content cannot persist an instruction.
- **Crash-safe storage**: `memory.json` is written atomically (0600 permission requested), mutations are serialized, and a failed write rolls back. Corrupt files, invalid records, and temporarily unreadable files are reported with a backup instead of being silently replaced.
- **Simple by design**: no npm dependencies and no build step. The Host half is plain ESM; the browser half is a plain classic script that only uses DSH theme tokens.

## Requirements

- DeepSeek Harness Desktop or Web. Developed and verified against DSH `0.4.0-rc.1`; requires `dsh` `^0.4.0-rc.1`.
- DSH 0.3.0-rc.1 or later in the 0.3.x line should use release 0.3.0, and DSH 0.2.2-rc.1 or later in the 0.2.x line (such as `0.2.2-rc.5`) should use release 0.2.3; the plugin market index records each version's DSH requirement, so Discover selects a compatible release automatically.
- The Settings page needs the Web GUI composition (the authenticated `/api` channel). In compositions without a Web carrier the plugin still registers the `memory` tool and the prompt injection.

## Install

The bundle installs through a plugin index in Discover, from this Git repository, from a release tarball, or from a local directory. A local-directory install links the checkout into the profile, so **keep the checkout in place**; Git and tarball installs copy the package into the profile's package store, and re-running the install command updates them.

### Through Discover (plugin index)

This project publishes a format-1 plugin index:

1. **Plugins → Experimental plugins** and switch on **Custom plugin indexes**.
2. Open the **Discover** tab → **Add index source** and enter:

   ```text
   https://cdn.jsdelivr.net/gh/ChengjieLi28/dsh-memory-plugin@main/index.json
   ```

3. Search for **Memory** and install the listed version. The confirmation shows the commit-pinned Git source it uses.

The index is [`index.json`](index.json); every listed version points at a commit of this repository, so it needs neither an npm registry nor a build step.

### From GitHub

GUI: **Plugins → Add plugin → install a third-party plugin** and enter `github:ChengjieLi28/dsh-memory-plugin`.

CLI (quit DSH Desktop first):

```powershell
& 'D:\DSH\resources\runtime\cli\bin\dsh.cmd' plugin --profile desktop add github:ChengjieLi28/dsh-memory-plugin
```

Pin a commit for reproducibility with `github:ChengjieLi28/dsh-memory-plugin#<full-sha>`.

### From a release tarball

Download `dsh-memory-plugin-<version>.tgz` and `SHA256SUMS.txt` from [Releases](https://github.com/ChengjieLi28/dsh-memory-plugin/releases), verify the checksum if you like, then install the file:

GUI: **Plugins → Add plugin** and enter the absolute path of the downloaded `.tgz` file.

CLI:

```powershell
& 'D:\DSH\resources\runtime\cli\bin\dsh.cmd' plugin --profile desktop add 'C:\Users\you\Downloads\dsh-memory-plugin-<version>.tgz'
```

### From a local checkout

GUI: **Plugins → Add plugin** and enter the absolute directory path (for example `D:\workspace\dsh-memory-plugin`).

## Usage

1. Open **Settings** at the sidebar foot and choose **Memory**.
2. Select **Add memory**, enter an optional title and the content, then **Save**.
3. Every memory can be edited, paused, or deleted; deletion asks for a second confirmation.
4. You can also say "remember that…" in chat: the agent writes the same store through the `memory` tool.
5. Changes apply from your next message, and every new session carries all enabled memories.

The `memory` tool has four actions: `list`, `save`, `delete`, and `setEnabled`. `list` returns each memory's id, state, and a 160-character preview (about 4,000 characters total); the full text lives on the Settings page.

## Storage and scope

- File: `memory.json` in the DSH home directory (default `~/.dsh/memory.json`), written atomically with a requested 0600 permission (on NTFS the system ACL decides).
- One store is shared by every workspace, session, and subagent; only enabled memories enter the system prompt.
- Each memory is at most 8,000 characters; the injected total is capped at about 12,000 characters, and the part beyond the cap is shortened or omitted with a visible warning.
- Memories are sent to the model as part of the system prompt, so **never store secrets**.
- If the file is temporarily unreadable (permission change, locked by another program), the plugin still loads: the page shows a warning and refuses to overwrite the file; fix the cause and press Refresh to recover without restarting.
- This store is separate from the global instruction file (`~/.dsh/AGENTS.md`, shown as `Instructions from: ...`): instructions fit long-lived policy, memories fit personal preferences you want to edit freely.
- Memories are model-writable durable text: the main agent can change them through `memory`; **subagents are read-only**.

## Implementation

- Host ([`index.js`](index.js)): reads and atomically writes `memory.json`; injects through `ctx.systemPrompt.section()` (order 9500, dynamic text, interpolation off); registers the `memory` tool; serves the Settings page through an owner-only read/write Fetch route at `/api/memory`.
- Client ([`client.js`](client.js)): registers the **Settings → Memory** page and its navigation icon, and calls the route above. Plain `React.createElement`, no build step, `--dsw-alias-*` theme tokens only.
- Uninstalling the plugin keeps `memory.json`; installing it again resumes where you left off.

## Development and release

```sh
node --check index.js
node --check client.js
node scripts/validate-repo.mjs
node scripts/make-market-index.mjs --version 0.4.0 --commit <40-hex-sha> --timestamp <unix-seconds>
```

Publish like the sibling plugin: with `package.json` matching the tag, push a `v*` tag. The [Release workflow](.github/workflows/release.yml) verifies the tag, runs the checks, packs `dsh-memory-plugin-<version>.tgz` plus `SHA256SUMS.txt`, creates the GitHub Release, then adds the commit-pinned version to [`index.json`](index.json) and asks jsDelivr to purge its cache. No npm account is involved.

## License

MIT
