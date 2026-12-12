# Warmup for Orca

Warmup shows Codex and Claude Code readiness in [Orca](https://orca.dev/). It finds your default CLI profiles automatically and shows available Codex usage in the sidebar.

## Install

Open a terminal in Orca and run the install command.

```sh
orca plugin install iandefined/orca-warmup --json
```

> [!IMPORTANT]
> Warmup targets Windows, macOS, and Linux. Desktop smoke tests cover Windows and Linux. See the [plugin manifest](orca-plugin.json) for the minimum Orca version.

Review the permissions, then rerun the approval command Orca prints. With a workspace open, click the Warmup bolt in the bottom status bar. You can also run **Warmup: Show provider usage and status** from the command palette.

## Usage

Sign in through the Codex or Claude Code CLI on the machine running the Orca worker. Warmup uses the default profiles (`~/.codex` and `~/.claude`) and looks for the CLIs on `PATH` and in standard install locations, including `~/.local/bin`. Providers with a detected sign-in appear in the panel.

- **Warm Up Now** checks enabled providers immediately. Checks also run at startup and every five minutes by default.
- **Settings** lets you turn providers on or off and change the shared **Warm up interval**. The Claude Code switch is disabled if Warmup can’t reach its CLI or profile.
- Codex shows available usage for the 5-hour and weekly windows. A dash means usage is unavailable. Claude Code shows sign-in status only.

If Warmup flags a changed Codex sign-in, verify your account in Codex, then run **Warmup: Confirm Codex sign-in** from the command palette.

## Updating or Removing

- Update with `orca plugin update iandefined.warmup --json`.
- Pause checks by disabling Warmup in **Settings → Plugins**.
- Remove with `orca plugin uninstall iandefined.warmup --json`.

> [!TIP]
> Switching from the old ZIP? Remove that copy with `orca plugin uninstall local.warmup --json`. Set any custom preferences again after installing from Git.

## Privacy

> [!NOTE]
> Warmup runs a trusted worker with your user account’s permissions to launch the local CLIs. Checks send no prompts. The CLIs may contact their own services and update local profile files.

Warmup requests `settings:own` for provider preferences and `storage:own` for opaque Codex sign-in fingerprints. Usage stays in memory.

## Development

Build from the source checkout with the Orca CLI and [Vite+](https://www.viteplus.dev/guide/). Windows builds also need the .NET Framework C# compiler.

```sh
vp install --frozen-lockfile
vp run types
vp run build
orca plugin install ./dist --json
```

> [!NOTE]
> In a Linux terminal outside Orca, use `orca-ide` for direct CLI commands. Orca-managed terminals provide the `orca` command. [Orca CLI documentation](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/cli/overview.mdx)

Use `vp run dev` to load the development plugin in Orca and `vp run dev:build` to rebuild as files change. Restart the build watcher after changing the launcher.

```sh
vp run check
vp run test:unit
vp run test:orca
vp run check:orca
vp run validate:orca
```

## License

[MIT License](LICENSE)
