# Warmup

Warmup is a Windows Orca plugin that checks the sign-in readiness of your local Codex and Claude Code profiles. This milestone includes manual readiness through the Warmup panel, command palette, and status bar.

## Check a profile

1. Build the plugin with `vp run build`. Load `dist/` in Orca and review the trusted-worker, settings, and storage permissions.
2. In Orca, open **Settings → Plugins → Warmup** and enter the absolute directory for the profile you already use. For Codex this is its `CODEX_HOME`. For Claude Code this is its `CLAUDE_CONFIG_DIR`. Enter an absolute native executable path if Warmup cannot find the CLI.
3. Open **Warmup** in the sidebar and choose **Check readiness** for either provider. **Warmup: Check readiness** in the command palette checks both configured profiles.

Use a native `.exe` on Windows. Warmup requires Codex 0.174.0 or later and Claude Code 2.1.268 or later for their profile-readiness interfaces. Codex confirms the selected CLI home and remembers an opaque fingerprint of the ChatGPT sign-in when the CLI supplies a user ID. If the sign-in changes at the same path, verify the active account in Codex before confirming it in Warmup. Claude Code verifies the CLI configuration directory and authentication status. Its account identity remains unverified.

Readiness uses your installed CLI. The CLI can contact its account service and update files in its profile as part of normal operation. Warmup keeps the local profile paths in Orca settings and excludes account identifiers, credentials, and CLI output from its logs. Quota and scheduling are later milestones. Provider inference is disabled.

## Develop

Use Orca 1.4.299 for the tested Windows configuration. The manifest uses fields available from Orca 1.4.248. Install Vite+, then run these from the repository root.

```powershell
vp install
vp run types
vp run build
vp run check
vp run test:unit
vp run test:orca
vp run check:orca
vp run validate:orca
```

Vite+ Pack resolves the source alias and writes the manifest and loadable entries to `dist/`. `vp run dev` builds once and starts Orca's watcher on that directory. Run `vp run dev:build` in a second terminal to rebuild as you edit. The Orca test and validation scripts build and check the same artifact.

Windows cancellation stops a running CLI process tree. A fixture confirmed that a detached descendant can survive after its parent exits. Cleanup for that case remains a release check.
