# Warmup for Orca

Warmup shows Codex and Claude Code readiness in [Orca](https://orca.dev/). It finds your default CLI profiles automatically and shows available Codex usage in the sidebar.

## Install

Open a terminal in Orca and run the install command.

```sh
orca plugin install iandefined/orca-warmup --json
```

> [!IMPORTANT]
> Warmup currently supports Windows x64. Its launcher and provider discovery are Windows-specific. See the [plugin manifest](orca-plugin.json) for the minimum Orca version.

Review the permissions, then rerun the approval command Orca prints. With a workspace open, click the Warmup bolt in the bottom status bar. You can also run **Warmup: Show provider usage and status** from the command palette.

## Use Warmup

Sign in through the native Codex or Claude Code CLI as usual. Warmup uses the default profiles (`~/.codex` and `~/.claude`) and shows providers with a detected sign-in.

- **Warm Up Now** checks enabled providers immediately. Checks also run at startup and every five minutes by default.
- **Settings** lets you turn providers on or off and change the shared **Warm up interval**. The Claude Code switch is disabled if Warmup can’t reach its CLI or profile.
- Codex shows available usage for the 5-hour and weekly windows. A dash means usage is unavailable. Claude Code shows sign-in status only.

If Warmup flags a changed Codex sign-in, verify your account in Codex, then run **Warmup: Confirm Codex sign-in** from the command palette.

## Update or remove

- Update with `orca plugin update iandefined.warmup --json`.
- Pause checks by disabling Warmup in **Settings → Plugins**.
- Remove with `orca plugin uninstall iandefined.warmup --json`.

> [!TIP]
> Switching from the old ZIP? Remove that copy with `orca plugin uninstall local.warmup --json`. Set any custom preferences again after installing from Git.

## Access and privacy

> [!NOTE]
> Warmup runs a trusted worker with your user account’s permissions to launch the local CLIs. Checks send no prompts. The CLIs may contact their own services and update local profile files.

Warmup requests `settings:own` for provider preferences and `storage:own` for opaque Codex sign-in fingerprints. Usage stays in memory.

## Contribute

Build from the source checkout on Windows with the .NET Framework C# compiler, the Orca CLI, and [Vite+](https://www.viteplus.dev/guide/).

```sh
vp install --frozen-lockfile
vp run types
vp run build
orca plugin install ./dist --json
```

Use `vp run dev` to load the development plugin in Orca and `vp run dev:build` to rebuild as files change. Restart the build watcher after changing the launcher.

```sh
vp run check
vp run test:unit
vp run test:orca
vp run check:orca
vp run validate:orca
```

## License

Warmup is [MIT licensed](LICENSE). Releases include notices for [Orca’s Codex mark](assets/orca-license.txt), [Lucide icons](assets/lucide-license.txt), and [Zod](https://github.com/colinhacks/zod/blob/main/LICENSE).
