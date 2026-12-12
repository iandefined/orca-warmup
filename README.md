# Warmup for Orca

Warmup puts Codex and Claude Code readiness in [Orca](https://orca.dev/)'s bottom status bar. It detects your default local profiles, checks enabled providers while Orca is open, and shows available Codex usage in the Warmup sidebar.

## Install

You’ll need Orca **1.4.299 or later** on Windows x64 with .NET Framework 4.x, and a supported native CLI for each provider you use. Warmup has been tested on Windows 11 x64.

With Orca open, run this in PowerShell.

```powershell
orca plugin install iandefined/orca-warmup --json
```

Review the access Orca lists. If you approve, rerun the command Orca prints with its approval fingerprint. With a workspace open, click **Warmup** in the bottom status bar to open the right sidebar panel. You can also run **Warmup: Show provider usage and status** from the command palette.

If you installed the v1.0.0 ZIP, remove that copy with `orca plugin uninstall local.warmup --json` before switching. Orca uses a new plugin identity for the Git install, so set your provider switches and interval again if you customized them.

To update, run `orca plugin update iandefined.warmup --json`. To stop checks, disable Warmup in **Settings → Plugins**. To remove it, run `orca plugin uninstall iandefined.warmup --json`.

## Provider setup

| Provider    | Native CLI       | Default profile         | What Warmup shows                                                                 |
| ----------- | ---------------- | ----------------------- | --------------------------------------------------------------------------------- |
| Codex       | 0.174.0 or later | `%USERPROFILE%\.codex`  | Sign-in readiness and available 5-hour and weekly usage from the Codex App Server |
| Claude Code | 2.1.268 or later | `%USERPROFILE%\.claude` | Sign-in status for the default profile. Account identity and quota are unknown.   |

Sign in through each provider’s CLI as usual. Warmup finds native executables on `PATH` or in supported native install locations. Providers without detected sign-in stay out of the summary. If Claude Code is unavailable, its switch is disabled.

**Warm Up Now** runs a check immediately. In the panel’s **Settings**, enable or disable either provider and set **Warm up interval**, which defaults to five minutes for all enabled providers. A dash means the usage reading is unavailable.

If Warmup flags a changed Codex sign-in, verify the active account in Codex and run **Warmup: Confirm Codex sign-in** from Orca’s command palette to resume showing usage.

## Access and privacy

Warmup runs a trusted worker as your Windows user so it can launch the local CLIs. It requests `settings:own` for provider switches and the interval, and `storage:own` for opaque Codex sign-in fingerprints. Usage stays in worker memory. Checks send no prompts. The CLIs may contact provider services and update their own profile files during normal operation.

Windows desktop checks covered Orca 1.4.299 and 1.4.305. Codex usage was verified with a signed-in native CLI. Claude Code was verified with a signed-out native CLI and signed-in fixtures.

## Develop

Run these commands from the source checkout on Windows with [Vite+](https://www.viteplus.dev/guide/), Orca’s native CLI, and the .NET Framework C# compiler.

```powershell
vp install --frozen-lockfile
vp run types
vp run build
orca plugin install .\dist --json
```

To develop against a running Orca, use `vp run dev` for Orca’s watcher and `vp run dev:build` to rebuild as source files change. Restart the build watcher after changing the launcher.

```powershell
vp run check
vp run test:unit
vp run test:orca
vp run check:orca
vp run validate:orca
```

## License

Warmup is [MIT licensed](LICENSE). The release includes separate notices for [Orca’s Codex mark](assets/orca-license.txt), [Lucide icons](assets/lucide-license.txt), and [Zod](https://github.com/colinhacks/zod/blob/main/LICENSE).
