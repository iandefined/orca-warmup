# Warmup

Warmup shows provider readiness in Orca’s bottom status bar. It uses your default local profiles and checks enabled providers when it starts.

## Install

From source, follow the build steps below to produce `dist/`. From a built copy, use the folder containing `orca-plugin.json` and `src/`. Install that folder with Orca. [Orca plugin installation](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-authoring.md)

```powershell
orca plugin install .\dist --json
```

Review Orca's requested worker, settings, and storage access. If you approve, rerun the command Orca prints with its approval fingerprint.

## Use Warmup

- Click the Warmup item in Orca’s bottom status bar to open **Warmup** in the current workspace’s right sidebar. Providers appear after Warmup detects a usable local sign-in.
- **Warm Up Now** checks enabled providers without sending a prompt. The **Warm up interval** in Settings applies to every enabled provider and defaults to five minutes.
- The Claude Code switch is available when Warmup can find the default profile and run a supported native CLI. Re-enabling a previously detected provider shows its card while the new check runs.
- The panel follows Orca’s active theme, including custom colors and the configured interface font stack.
- Warmup uses `%USERPROFILE%\.codex` and `%USERPROFILE%\.claude`. It finds native CLI executables on `PATH` or in supported native install locations.

If Warmup reports a changed Codex sign-in, verify the active account in Codex, then run **Warmup: Confirm Codex sign-in** from the command palette. Claude Code readiness verifies profile authentication. Its account identity and quota remain unknown.

## Privacy and provider policy

Warmup runs readiness and supported usage checks without sending prompts. The CLIs may contact their account services and update profile files during normal operation. Warmup stores opaque Codex binding fingerprints locally and keeps usage in worker memory.

Claude Code subscription automation requires permission for the target plan. Codex's documented scripted execution does not establish permission for subscription warm-up. An inference feature requires a separately approved execution and authentication path for the target plan. [Provider policy decisions](DISCOVERY.md)

## Compatibility

| Component   | Requirement                                 | Verified                                            |
| ----------- | ------------------------------------------- | --------------------------------------------------- |
| Windows     | Windows 10 or later with .NET Framework 4.x | Windows 11 x64 process and install tests            |
| Orca        | 1.4.299 manifest floor                      | Windows Orca 1.4.305                                |
| Codex       | Native CLI 0.174.0 or later                 | 0.174.0 signed-in usage check                       |
| Claude Code | Native CLI 2.1.268 or later                 | 2.1.268 signed-out readiness and signed-in fixtures |

## Develop

Build on Windows with Vite+, the Orca CLI, and the inbox .NET Framework C# compiler. Run these commands from the repository root.

```powershell
vp install --frozen-lockfile
vp run types
vp run build
vp run check
vp run test:unit
vp run test:orca
vp run check:orca
vp run validate:orca
```

The build packages the Windows launcher, worker, Warmup panel, and manifest. `vp run dev` loads that folder in Orca’s development watcher. Use `vp run dev:build` to rebuild TypeScript as you edit. Restart that command after editing the launcher.

On Windows, each CLI starts in a Job Object. The launcher stops descendants when the CLI exits, the worker cancels the check, or the worker process dies. Windows Job Objects contain processes created directly by the job's members. [Microsoft Job Object documentation](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects)

The Codex mark in Warmup comes from the Orca project's status bar. [Orca source](https://github.com/stablyai/orca/blob/main/src/renderer/src/components/status-bar/accounts/provider-icons.tsx), [Orca's MIT license](assets/orca-license.txt)

Warmup uses Lucide’s Zap and Refresh CW icons. [Lucide license](assets/lucide-license.txt)

[Discovery](DISCOVERY.md) records implementation references and their licenses. This repository has no distribution license recorded.
