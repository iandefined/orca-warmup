# Orca Warmup: implementation plan

Status: M1.5 architecture foundation implemented
Target: Windows desktop first; Claude Code and Codex at MVP parity
Stack: TypeScript, Orca native plugin runtime, Vite+ with pnpm
Last reviewed: 2026-12-11
Repository: `orca-warmup`
Plugin display name: Warmup
Manifest ID: `warmup` (Orca reserves the `orca-` prefix)

[M0 discovery evidence and decisions](DISCOVERY.md)

## 1. Objective

Build a small, local-first Orca plugin that lets users manage readiness checks and optional warm-up requests for their existing Claude Code and Codex installations. The original use case is to initiate a provider's usage window before a planned coding session, where that behavior is supported and permitted. A warm-up is an ordinary inference request, not a mechanism that resets, extends, bypasses, or changes a provider's enforced limits.

Reuse Orca's account, usage and execution infrastructure wherever its public interfaces allow it. Do not build a replacement account manager, usage dashboard, authentication system or desktop application.

**Release gate:** The MVP ships without inference enabled for either provider. Anthropic's consumer terms require explicit permission for automated access through subscription authentication. Codex documents scripted execution, but M0 did not establish permission for the proposed subscription warm-up. A future inference proposal must identify the supported authentication and execution path, applicable terms for the target plan, and separate approval for live testing. Never retry to circumvent a rate limit or switch accounts to evade exhaustion.

## 2. MVP scope

| Feature                              | Priority               | Acceptance condition                                                                                                                                                                  |
| ------------------------------------ | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Codex and Claude Code adapters       | P0                     | Both providers work independently; one failing does not disable the other.                                                                                                            |
| Windows native runtime               | P0                     | Works with supported local CLI installations without requiring WSL.                                                                                                                   |
| Local profile selection              | P0                     | One explicitly configured native CLI profile per provider. Verify the profile and account where supported. Claude can report profile authentication with account identity unverified. |
| Usage information                    | P0                     | Displays available five-hour and weekly windows, timestamps and freshness; unavailable data is shown as unknown.                                                                      |
| Manual readiness check               | P0                     | Explicit action, clear outcome, no inference required.                                                                                                                                |
| Manual warm-up                       | Deferred, policy-gated | Add only after the provider-specific release gate passes.                                                                                                                             |
| Startup and daily scheduling         | P0                     | Opt-in readiness checks and notifications per provider profile while Orca is running.                                                                                                 |
| Reset-aware monitoring               | P0                     | Reports changes observed across fresh, comparable usage snapshots. A displayed reset time is an estimate.                                                                             |
| Reset-triggered warm-up              | Conditional            | Only after provider-specific policy and behavior verification; otherwise notify the user.                                                                                             |
| Persistent background worker         | P0                     | Works with panel closed and window minimized; stops cleanly on disable or exit.                                                                                                       |
| Native UI                            | P0                     | Compact panel, status bar item, commands and settings using documented Orca components.                                                                                               |
| Multiple saved accounts per provider | P1                     | Supported only through reliable account identity and isolation.                                                                                                                       |
| WSL, macOS, Linux                    | P1                     | Design portable boundaries now; verify each environment separately later.                                                                                                             |
| Additional providers                 | P2                     | Add an adapter without changing scheduling or UI core.                                                                                                                                |

### Non-goals

- A separate tray app, daemon, web server, database, cloud service or credential vault.
- Auto-switching accounts when quotas are exhausted, quota bypass, unauthorized endpoint access or credential extraction.
- Duplicating all Orca usage-monitoring features or supporting every Orca provider at launch.
- Running when Orca is fully closed, waking a sleeping computer, or silently installing OS startup tasks.
- Custom OAuth refresh logic, remote credential storage, modifying user CLI configuration without consent, or unofficial inference transports.
- Premature package extraction, generic plugin frameworks or heavy UI dependencies.

## 3. Reference repositories and discovery

Study the references before writing production code. Use shallow clones in a sibling `references/` directory outside the plugin's published source. Record the commit SHA, relevant files, verified behavior, license, and decisions in a short discovery report. Distinguish README claims from inspected implementation and locally verified behavior.

| Reference                                                                          | What to investigate                                                                                                  | Reuse decision                                                                 |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| [Orca](https://github.com/stablyai/orca)                                           | Actual plugin worker lifecycle, account discovery, usage services, Windows process launch, automation API, native UI | Primary authority; prefer public interfaces.                                   |
| [QuotaWarmer](https://github.com/bcanozgur/quota-warmer)                           | Dual-provider feature design, scheduler behavior, state transitions, verification, failure handling                  | Primary product reference; verify license before copying.                      |
| [Qwake](https://github.com/jiangqiusuo/qwake)                                      | TypeScript process boundaries, cross-platform execution, scheduling and tests                                        | Code-level reference; verify Apache-2.0 license at chosen revision.            |
| [Codex Keep Warm](https://github.com/AnimaSA/codex-keep-warm)                      | Windows support, account isolation, dual-provider integrations, error handling                                       | Architectural reference; verify license; do not port credential refresh logic. |
| [Codex Switcher](https://github.com/Lampese/codex-switcher)                        | Native scheduler lifecycle, missed schedules, persisted state                                                        | Secondary behavior reference.                                                  |
| [CodexBar](https://github.com/steipete/CodexBar)                                   | Provider descriptors, fetch strategies and normalized usage data                                                     | Small adapter design reference; verify MIT license.                            |
| [Claude Code Usage Monitor](https://github.com/CodeZeno/Claude-Code-Usage-Monitor) | Windows and WSL detection, provider identity and usage display                                                       | Secondary platform reference.                                                  |
| [agent-warmup](https://github.com/diyanbogdanov/agent-warmup)                      | Provider-native schedules and limitations                                                                            | Compare with Orca automation; verify actual interfaces.                        |
| [claude-codex-warmer](https://github.com/viseshb/claude-codex-warmer)              | Dual-provider behavior and reported window-verification limitations                                                  | Research only; do not copy cloud credential workflows.                         |

### Authoritative documentation

- [Orca plugin authoring](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-authoring.md)
- [Orca plugin Host API](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-host-api.md)
- [Orca plugin manifest](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-manifest.md)
- [Orca plugin examples](https://github.com/stablyai/orca/tree/main/examples/plugins)
- [Orca plugin-authoring skill](https://orca.dev/docs/cli/skills)
- [Codex App Server protocol](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md)
- [Codex documentation](https://developers.openai.com/codex/)
- [Claude Code CLI reference](https://code.claude.com/docs/en/cli-reference)
- [Claude Code status line](https://code.claude.com/docs/en/statusline)
- [OpenAI Terms of Use](https://openai.com/policies/terms-of-use/)
- [Anthropic legal terms](https://www.anthropic.com/legal)

The selected manifest and Host API fields have a documented floor of Orca 1.4.248. The Windows desktop probe ran on 1.4.299. Generate types with the installed Orca CLI and review the floor against the implemented manifest and calls.

### Discovery questions resolved in M0

1. Which account and quota APIs are public in the target Orca version? Can account identity, runtime and usage freshness be read without reading internal databases or secrets?
2. Does `orca account list` provide a documented machine-readable output and stable IDs? Can the selected account's execution context be resolved through a supported interface? Do not assume an ID is a CLI home path.
3. Can `agent.launch` or native automation execute a bounded non-interactive task using the correct provider/account without creating an unwanted workspace, terminal or conversation? Is there an account-selection argument?
4. Does a status bar contribution keep the worker active across minimize, panel closure, plugin restart and app restart? What happens on capability denial or host shutdown?
5. What is the smallest supported mechanism for reading Claude usage outside a live session? Can Orca expose its existing cached status-line data without introducing new polling?
6. Which provider policies permit third-party scheduling/inference with the user's existing authentication? Is the requested use case explicitly supported? Record evidence separately for each provider.
7. Do five-hour reset timestamps represent an active window, a rolling estimate, or another model? What can actually be observed without assuming provider behavior?
8. Which reference licenses allow reuse? Preserve required notices for any copied code; otherwise independently implement the behavior.

If an interface is missing, document the limitation and pick the narrowest supported fallback. Do not monkey-patch Orca, read undocumented credential files, reverse-engineer private endpoints or fork the application by default.

## 4. Engineering conventions and toolchain

Treat these conventions as requirements for this repository. Adapt them to the actual Orca runtime rather than importing a full-stack application architecture.

### Tooling

- Use Vite+ as the development toolchain: `vp install` for dependency installation, `vp add` for dependencies, `vp run` for scripts, `vp exec` for installed executables, and `vpx` for one-off packages. Do not mix npm, yarn, Bun, and raw pnpm commands into the routine workflow. Use pnpm as the underlying package manager.
- Use a private, ESM, single-package repository. Commit `pnpm-lock.yaml` and pin Vite+ 1.8.0, `pnpm@12.24.0` in `packageManager`, and Node 26.13.1 in `.node-version`. The disposable Windows scaffold passed with these pins. Extend Orca's generated TypeScript config and set `preserveSymlinks: false` in the project config for pnpm type resolution. Check runtime compatibility in the Orca worker.
- Centralize tooling in `vite.config.ts` with `defineConfig` from `vite-plus`. Use its Oxfmt, Oxlint (type-aware linting and type checking), and Vitest integration. Prefer Vite+ test imports where supported. Do not install parallel formatter, linter, or test-runner stacks.
- Use `vp config --hooks --no-agent` in `prepare` to configure supported commit hooks while keeping project guidance hand-maintained. A staged fix hook may invoke `vp run fix`. Use Conventional Commits and a small commitlint configuration if compatible. Keep the hook local, deterministic and free of live provider calls.
- Use Fallow 3.48.0 for dead code, duplication, cycles, and dependency boundaries. Fallow discovers the manifest entry points and treats check fixtures, tests, and Orca type augmentation as support entries. Verify findings before removing code.
- Pin direct dependencies, review lockfile changes and dependency build-script permissions. Consider a small release-age policy where supported. Do not import unrelated workspace catalogs, overrides, patches or web-framework lint rules.
- TypeScript owns the `@/` mapping in `tsconfig.json`. Vitest resolves it through Vite+. Orca 1.4.299 requires a bundle because its loaders reject raw `@/` specifiers. Vite+ Pack writes `dist/` with the original manifest paths and leaves Orca virtual modules and Node built-ins external. Use Orca's watcher and validation commands on that artifact.

Development scripts

| Script             | Behavior                                                                                       |
| ------------------ | ---------------------------------------------------------------------------------------------- |
| `vp run build`     | Build the loadable Orca plugin in `dist/`                                                      |
| `vp run dev`       | Build once and run `orca plugin dev watch dist --check --json`                                 |
| `vp run dev:build` | Rebuild the artifact as source files change                                                    |
| `vp run check`     | `vp run fallow && vp check`                                                                    |
| `vp run fix`       | `vp check --fix`                                                                               |
| `vp run test:unit` | `vp test` with colocated `*.unit.ts` tests                                                     |
| Orca verification  | `vp run test:orca`, `vp run check:orca`, and `vp run validate:orca` against the built artifact |
| `vp run fallow`    | Pinned architecture and dead-code analysis                                                     |

Keep Windows-compatible scripts; use Node for filesystem/process tasks where shell portability matters. Avoid introducing a shell abstraction or task runner just for simple scripts. CI installs with a frozen lockfile, runs check and the unit lane, and verifies the distributable where feasible. Never require real provider credentials in CI.

### TypeScript and formatting

- Enable strict TypeScript and use precise domain types. Prefer `type` aliases, inline type imports, exhaustive discriminated unions and explicit error outcomes. Avoid explicit `any`, broad assertions, and suppression directives that hide real errors.
- Validate untrusted protocol responses, persisted settings and worker/panel messages at the owning I/O boundary. Use Zod if a runtime schema library is needed; reuse generated host contracts where sufficient. Keep a schema beside its consumer until reuse justifies extracting it.
- Configure 120-column formatting, double quotes, semicolons, no trailing commas, sorted imports and sorted package metadata. Preserve Markdown code samples rather than reformatting embedded examples. Use React correctness and accessibility lint rules only if the chosen panel runtime supports them.
- Use `./` for adjacent modules and a verified internal alias for non-adjacent imports when supported by Orca, TypeScript and tests. Avoid deep parent traversal and imports into another owner's private implementation. Use `index.ts` for actual public boundaries, not a barrel in every folder.

### Ownership and source organization

- Start each capability with the smallest cohesive owner; colocate its state, logic, types, UI and tests. Extract common code only when there are real consumers or a concrete shared runtime contract.
- Keep the worker and panel entry points at the source root or the scaffold's required location. Keep Node-only capabilities out of the panel import graph. Compose providers at the worker boundary; providers must not depend on one another or on UI modules.
- Use purpose-based segments only where needed: `ui/` for components, `lib/` for behavior and integrations, `utils/` for pure helpers, `types/` for shared schemas and contracts, `config/` for declarative settings, `constants/` for fixed values, and `__tests__/` beside the owning source. Avoid empty directories, generic `services/` dumping grounds, speculative shared modules and single-use wrappers.
- Prefer descriptive capability-based filenames; where segments exist, use consistent suffixes such as `.types.ts`, `.schema.ts`, `.config.ts` and `.test.ts` as appropriate. Verify runtime entry filenames before imposing naming rules.
- Do not introduce a monorepo, full Feature-Sliced Design hierarchy, router, server, database, global state library or standalone UI framework just to mirror larger projects. Use Orca-native components and styles first.

### Comments and documentation

- Do not add prose comments to handwritten panel/UI source without explicit approval. Everywhere else, write a comment only when important information cannot reasonably be expressed with code, types, tests or existing documentation.
- Valid exceptions include external API constraints, security/concurrency invariants, unavoidable workarounds with a removal condition, and public API obligations not evident in types. Preserve mandatory license notices, generated markers and narrow compiler directives. Remove misleading or redundant comments; do not remove a documented correctness constraint without checking that it is enforced.
- No comments that narrate code, repeat test names or types, contain review notes, or duplicate agent instructions. Encode recurring rules in architecture, types or focused checks rather than repeatedly explaining them.
- Maintain a short `AGENTS.md` with links to focused `.agents/` documents for workflow, organization, testing and comments as needed. Add durable guidance only with user authorization; this plan authorizes establishing the listed conventions during scaffolding. Do not create a separate no-comments skill. Keep README and UI copy concise, natural and concrete; avoid promotional filler and unnecessary em dashes. Load technical-writing/unslop skills if installed and relevant.

### Diagnostics

- Use structured local diagnostics. Emit one meaningful completion event per background operation, carrying an operation name, opaque account/job ID where needed, duration, outcome and safe error context. Prefer the host's logger when available; consider evlog only if justified by the actual runtime and logging needs. Do not build a generic logging framework.
- Log an unexpected exception at its owning boundary once. Preserve safe diagnostic messages and useful stack frames; do not replace all errors with an unhelpful generic string. Exclude tokens, email addresses, raw environment/CLI dumps, prompts and sensitive paths. Redaction is a fallback, not a reason to collect sensitive information.
- Use ERROR for unexpected faults, WARN for actionable degradation, INFO for meaningful outcomes and DEBUG for investigation. Use lowercase dot-separated event names. Treat expected cancellation and provider limits as normal outcomes. Keep history bounded and local; no telemetry by default.

### Workflow and review

- Before substantial work, load the installed Orca authoring skill and other relevant skills; use the grilling approach for M0 and new architectural decisions. Present prioritized findings, source evidence, options and a recommendation. Ask for approval only for unresolved convention conflicts, consequential design choices, or operations with real side effects; proceed with routine implementation after the discovery gate.
- Verify in proportion to risk, starting with the smallest check that can fail on a meaningful regression. For Markdown-only edits, use `vp fmt --check <files>`; for source/config, use the affected file or package checks and `vp test <file>`. Broaden for shared contracts, dependencies, lifecycle changes and release checks. Reuse applicable passing results.
- Use task-based branches (`feat/`, `fix/`) and reviewable Conventional Commits. Keep related source, tests and documentation together; separate unrelated changes. Review the staged diff. Do not commit, publish, deploy, or mutate real user configurations or accounts without authorization.
- Report behavior, checks actually executed and their outcomes, remaining risks and unverified claims. Do not describe a skipped check as passing.

## 5. Architecture decisions

### Host-first, adapter-second

Reuse Orca's worker lifecycle, native components, settings, storage and notifications. The 1.4.299 Plugin Host API exposes neither managed-account binding nor cached quota reads. An upstream read-only account and quota API would let us adopt those capabilities later.

| Concern           | Preferred integration                                                                      | Fallback                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Account discovery | One user-selected native CLI profile per provider                                          | Show an unverified or unavailable state if the CLI cannot establish the binding    |
| Codex usage       | Version-checked Codex App Server `account/rateLimits/read` on the selected ChatGPT profile | Show unknown on unavailable or unbound data                                        |
| Claude usage      | Show unknown in the MVP                                                                    | Consider a public Orca cache or consented status-line integration after MVP        |
| Execution         | Local CLI for readiness and eligible usage checks                                          | Keep inference absent until a provider passes its release gate                     |
| Scheduling        | Orca resident worker                                                                       | Show the last check and reconcile on the next activation if the worker was stopped |
| Persistence       | Plugin-owned storage                                                                       | No separate database                                                               |
| UI                | Native panel, commands, status bar                                                         | Minimal supported Orca components                                                  |

The status bar contribution keeps the worker resident during ordinary operation. Orca's agent launch and automation APIs create agent sessions in workspaces, and their contracts cannot bind the selected CLI profile. Keep all Warmup schedules in the worker.

### Components

```text
Native Orca panel / status bar / commands
                  |
              Worker
                  |
       Readiness coordinator
          /       |        \
  Account source  |    Plugin storage
                  |
          Provider registry
          /               \
  Codex adapter       Claude adapter
          \               /
       Supported local runtime
```

Keep provider I/O in adapters, policy and orchestration in the coordinator, persistence in a small storage boundary, and UI as a projection of worker state. No background scheduling in the panel renderer.

### Source ownership

```text
src/
  worker.ts, panel.tsx    Orca entrypoints
  contracts/              Readiness snapshots, requests and JSON validation
  features/readiness/     Readiness coordination and Codex account binding
  providers/              Provider contracts, CLI support, Codex and Claude adapters
  platform/orca/          Settings, storage, commands and panel messaging
  platform/process/       Native executable resolution and child process lifecycle
  ui/readiness/           Panel state and rendering
```

Keep new behavior with the capability that owns it. Add a public entrypoint when another module needs the capability. [AGENTS.md](AGENTS.md) records the import and ownership rules.

## 6. Shared contracts

Define only the contracts required by the two implementations. The following is a design sketch, not a claim about Orca's API.

```ts
type ProviderId = "codex" | "claude";

type AccountRef = {
  provider: ProviderId;
  id: string;
  label: string;
  runtime: "local";
};

type UsageWindow = {
  id: string;
  durationMinutes: number | null;
  usedPercent: number | null;
  resetsAt: number | null;
};

type UsageSnapshot = {
  account: AccountRef;
  windows: UsageWindow[];
  observedAt: number;
  source: "app-server";
  freshness: "fresh" | "stale" | "unknown";
};

type Readiness =
  | { status: "ready" }
  | { status: "unavailable"; reason: string }
  | { status: "unknown"; reason: string };

type Provider = {
  id: ProviderId;
  detect(signal: AbortSignal): Promise<Readiness>;
  readUsage(account: AccountRef, signal: AbortSignal): Promise<UsageSnapshot | null>;
  checkReadiness(account: AccountRef, signal: AbortSignal): Promise<Readiness>;
};
```

The shared account ID identifies the Warmup profile. Keep provider account identifiers in the worker. Distinguish provider availability, profile authentication, account binding, and individual usage windows.

Design an execution contract only after a provider passes the release gate. Distinguish request outcome from any usage change observed afterward.

Use Unix milliseconds internally. Normalize seconds and milliseconds at provider boundaries; preserve unknown fields and additional rate-limit buckets when useful. Do not infer `0%` from missing data. Keep credentials and executable environment details out of shared UI contracts and persisted settings.

## 7. Provider implementation requirements

### Codex

- Detect the installed executable and its supported version. Check authentication using supported CLI or App Server interfaces.
- Use the documented experimental App Server stdio JSON-RPC protocol for `account/read` with token refresh disabled and `account/rateLimits/read`. The installed CLI 0.174.0 generated both schemas. Verify the supported response contract at runtime and keep unknown as the fallback.
- Handle multiple limit buckets and absent/nullable windows. Normalize timestamps, rate-limit notifications and errors without assuming a single model or plan.
- Bind operations to an explicitly configured `CODEX_HOME`. Require a matching ChatGPT identity before attribution. A user ID and the usage account ID describe different scopes. When the usage ID is available, verify it against the selected workspace binding and invalidate samples on account changes. A missing or ambiguous scope leaves usage unknown.
- If inference is approved, use a supported bounded non-interactive execution path. Do not add custom OAuth, API-key fallback, private usage endpoints or unrestricted sandbox settings.

### Claude Code

- Detect the local `claude` executable and use `claude auth status`. Claude Code 2.1.268 is the documented minimum for checking `configDirectory`. Report authentication at the profile level. The documented output does not establish a canonical account ID.
- Display Claude usage as unknown in the MVP. The official status line supplies quota fields during eligible sessions after an API response. A future integration can accept independently observed, account-bound snapshots with consent.
- Any future Orca cache integration must respect the host's Claude usage polling preference. Do not add direct OAuth usage polling or read credentials from keychains or files.
- Do not replace the user's status-line command or settings automatically. Any future supported status-line integration must preserve existing configuration and require consent.
- Use an explicitly configured `CLAUDE_CONFIG_DIR` only where the installed CLI and account setup support isolation. Validate identity; otherwise disable account-specific execution.
- If inference is approved, use a documented non-interactive Claude CLI path with bounded execution. Disable unnecessary tool access through supported configuration. Never bypass permission prompts or authentication controls.
- If a supported snapshot source becomes available, retain the last observed snapshot with a timestamp and show stale data as stale. Keep snapshots bound to the account that produced them.

### Windows runtime

Use one shared process boundary for the providers. Support resolved native executables first. Add npm shim support only after verifying argument handling and cancellation without shell interpolation. Use structured arguments and a dedicated non-project working directory. Bound output and runtime, cancel child processes on shutdown, and pass an explicit environment that excludes credential, endpoint and provider overrides. WSL requires separate verification after MVP.

## 8. Lifecycle, scheduling and persistence

Each provider profile supports Off, Monitor, and Scheduled readiness. Default to Off until the user configures a profile. Startup and daily checks are opt-in and perform readiness or available usage checks without inference.

- Startup: restore settings and run the opted-in readiness check on worker activation. That includes enable, app startup and the first demand after an explicit worker restart.
- Daily scheduling: store a wall-clock time and IANA timezone. Run once per local date, choosing the earlier occurrence on a repeated hour and skipping a nonexistent time. Skip missed daily slots after sleep or a restart. Persist the last processed local date per schedule to avoid replay when the clock moves backward.
- Reset observation: monitor supported usage snapshots and display observed reset events. Any reset-triggered inference remains disabled unless separately approved and verified for that provider. Never use an unknown or stale quota window as authorization to execute.
- Runtime: one active operation per profile. Use a worker-level abort controller and clean up timers, listeners and child processes in `deactivate`. Orca waits up to two seconds. An explicit Orca worker restart stops the worker until a command or panel request starts it again. An app restart starts an enabled resident worker automatically.
- Failures: respect server restrictions and `Retry-After` where available. Back off metadata polling on errors; do not automatically retry failed or ambiguous inference. Never switch to another account or payment method on exhaustion.
- App closure: no execution guarantee while Orca is closed. Document how users may independently configure Orca to launch at login; do not install OS tasks.

Persist a versioned record containing account selections, settings, last observed snapshots (if needed), last operation outcome, schedule metadata and a bounded recent history. No tokens, raw CLI output, prompts containing user data or full environment dumps. Store only what the UI needs; use plugin-owned storage and validate data on load.

Record an operation intent before an approved inference request and its outcome afterward; interrupted/ambiguous execution must remain unknown rather than being replayed on restart. Treat clock jumps, sleep and worker restarts as expected lifecycle events.

## 9. UI and product behavior

Use Orca-native styling and components. Do not recreate the main usage dashboard. The panel should answer: which providers/accounts are enabled, what is their current readiness, when was usage last observed, what is configured, and what happened last?

```text
Warmup                               [Refresh]

Codex           [profile selector]   Ready
5-hour:  12%    Resets in 3h 42m
Weekly:  34%    Updated 30s ago
Mode: Off / Monitor / Scheduled
[Check readiness]

Claude Code     [profile selector]   Signed in
5-hour: Unknown  Weekly: Unknown
Mode: Off / Monitor / Scheduled
[Check readiness]

Settings: startup, local schedule, notifications
Recent activity: time, provider, outcome
```

Illustrative values only. Open the native panel from Orca's sidebar and edit settings from Orca's plugin settings. Use the status bar for a compact summary and bind it to the readiness command if appropriate. Show CLI missing, signed out, unverified profile, account mismatch, unknown or stale usage, limits reached, and cancellation when applicable.

## 10. Implementation milestones

### M0: Research and architecture spike

- [x] Install Orca's official plugin-authoring skill and read the 1.4.299 references.
- [x] Inspect upstream source and reference implementations. Record revisions, licenses and decisions in [DISCOVERY.md](DISCOVERY.md).
- [x] Identify the public account, usage and execution boundaries. Select worker scheduling.
- [x] Record the evidence and decision for each provider's inference gate.
- [x] Generate types and verify the status bar worker lifecycle with a disposable Windows desktop probe.
- [x] Verify the Vite+, pnpm and Node pins, the separate test naming conventions and Fallow entry points on the disposable scaffold.
- [x] Document the Orca version floor, provider version evidence and remaining release checks.

Exit requires approval of the proposed architecture and MVP scope. Production scaffolding, project scripts and agent guidance begin in M1.

### M1: Plugin shell and account resolution

- [x] Implement worker, native panel, status bar, commands and settings.
- [x] Resolve local CLI installations and verify profiles through supported interfaces.
- [x] Persist explicit profile selection and handle identity changes or unknown binding.
- [x] Add a shared cancellable process boundary and typed error mapping.

Exit: both provider rows render independently; no inference is sent; missing CLI and signed-out states are actionable.

### M1.5: Architecture and module boundaries

- [x] Extract provider adapters, host integration, and the readiness feature behind deliberate public APIs.
- [x] Resolve `@/` in TypeScript, Vitest and the Vite+ artifact loaded by Orca. Preserve the manifest and entry filenames.
- [x] Enforce source import spelling with Oxlint and dependency direction, public entrypoints and cycles with Fallow.
- [x] Preserve the M1 settings, wire protocol and Codex binding record. Verify existing tests and the built artifact in the Windows desktop.

Exit requires review before M2.

### M2: Provider usage adapters

- [ ] Implement Codex usage through the version-checked App Server.
- [ ] Show unknown Claude usage and document the session dependency of the status line.
- [ ] Normalize windows, timestamps, freshness and errors.
- [ ] Display source, last observation time and unknown/stale states.

Exit requires a successful Windows Codex usage check with a separately approved test profile, or a documented decision to ship without live Codex usage. Claude readiness and unknown usage must appear independently.

### M3: Readiness, scheduling and approved execution

- [ ] Implement manual readiness checks and independent account configuration.
- [ ] Implement startup/daily schedule and sleep/restart reconciliation using the selected scheduling authority.
- [ ] Add reset notifications and bounded activity history.
- [ ] Document the disabled inference capabilities and their provider-specific gates.
- [ ] Handle cancellation, duplicate checks, unavailable usage and worker cleanup.

Exit requires working startup and daily readiness checks, missed-slot handling, reset notifications when observable, and clean shutdown.

### M4: Verification and packaging

- [ ] Run targeted unit tests and plugin host validation.
- [ ] Verify the integrated plugin in an actual Windows Orca installation. Cover panel closure, minimize, disable, app restart and demand-driven activation after an explicit worker restart.
- [ ] Verify no unexpected billing/account selection or project side effects using explicitly authorized test accounts.
- [ ] Complete README, compatibility matrix, privacy notes, policy limitations, license notices and installation instructions.
- [ ] Validate the source distribution independently of the development folder and install it locally using the documented Orca folder or Git installation flow.

Exit: clean local install, verified lifecycle, transparent per-provider limitations, and release decision. Do not claim actual window activation without measured evidence.

### M5: Follow-up, not MVP

Multiple Orca-managed accounts, WSL support, macOS/Linux, more providers, richer history, upstream account/usage APIs where needed. Prioritize the missing public Orca integration over maintaining fragile private implementations.

## 11. Verification strategy

Keep the suite focused on behavior with real failure modes. Put Vitest `<source>.unit.ts` files in the nearest `src/**/__tests__/` directory and configure the unit lane in `vite.config.ts`. Reserve `*.test.ts(x)` for Orca's test runner, which discovers those files recursively. Use representative sanitized protocol fixtures, a fake clock and process-boundary fakes. Avoid routine snapshots, broad framework mocks, a shared fixture framework and a separate browser test stack.

| Area             | Essential coverage                                                                                    |
| ---------------- | ----------------------------------------------------------------------------------------------------- |
| Codex parsing    | Missing fields, multiple buckets, correct timestamps, malformed response, provider restriction        |
| Claude readiness | Missing CLI, signed out, mismatched config directory, unverified account, unknown usage               |
| Account safety   | Missing profile, changed identity, mismatched runtime, no silent fallback                             |
| Scheduling       | Startup disabled by default, one run per local date, missed schedule, clock change, sleep and restart |
| Process boundary | Missing binary, timeout, cancellation, bounded output, structured arguments, child cleanup            |
| Persistence      | Restart, invalid schema, interrupted operation and bounded history                                    |
| Worker lifecycle | Panel closed, minimized, disable/restart, capability denial                                           |

Use actual provider integration checks only when explicitly authorized, bounded and consistent with provider terms. Do not send inference in normal CI or unit tests. Verify real provider reset behavior separately from process success; if the effect cannot be reliably established, report it as unverified.

Suggested tooling (verify exact commands with installed version):

```powershell
orca skills install --skill orca-plugin-authoring --agent codex
orca skills get orca-plugin-authoring
orca plugin create ./warmup-scaffold --template worker-panel --id warmup --name Warmup --json
# Run the following commands in the plugin repository after M1 scaffolding.
vp install
vp run types
vp run build
vp run test:orca
vp run check:orca
vp run validate:orca
vp run check
vp run test:unit
```

Use the scaffold command only for a new directory; for an existing repository, use the installed authoring skill to initialize without nesting or overwriting user files. Wire these host commands through project scripts where appropriate. Run focused Vite+ tests before broader validation. Use `orca plugin --help` and generated skill references if any command or flag differs. Do not assume the above is an exhaustive or version-pinned command list.

## 12. Definition of done

- [ ] Claude Code and Codex are both implemented as first-class providers.
- [ ] The plugin works natively on Windows, with documented tested versions.
- [ ] The worker persists while Orca is running and the panel is closed; disabling it stops work.
- [ ] Profile selection is explicit. The UI identifies where account binding is verified or unavailable.
- [ ] Available usage windows, freshness and errors are accurately represented.
- [ ] Manual readiness, startup/daily scheduling and reset monitoring are functional.
- [ ] Both providers support readiness without inference. The README records the evidence required to enable inference separately.
- [ ] No custom credential management, private endpoint dependency, silent billing fallback or limit evasion.
- [ ] Targeted Vite+ tests, `vp run check` (including Fallow) and Orca validation pass; real Windows smoke checks are recorded.
- [ ] Reproducible toolchain pins, lockfile, documented scripts and concise agent guidance are present.
- [ ] README explains lifecycle, installation, configuration, provider limitations and privacy behavior.
- [ ] All borrowed code is appropriately licensed and attributed; no unlicensed code copied.

## 13. Agent orchestration and implementation instructions

### Primary agent and model routing

Use GPT-6.2 Sol High as the primary orchestrator (`gpt-6.2-sol`, `high`). The primary agent owns requirements, architecture, task decomposition, shared interfaces, integration, final verification and reporting. Explicitly spawn native Codex subagents for substantive independent implementation work after the M0 approval gate. Do not merely simulate delegation in the primary thread.

Follow the current [OpenAI subagent guidance](https://learn.chatgpt.com/docs/agent-configuration/subagents): for a GPT-6.2 parent, same-model/same-effort is the baseline; use Luna for well-bounded work and adjust effort according to complexity. The following routing is a project-specific preference, not a requirement to spend maximum reasoning on every task.

| Role                                | Preferred model | Effort                                 | Responsibility                                               |
| ----------------------------------- | --------------- | -------------------------------------- | ------------------------------------------------------------ |
| Orchestrator                        | `gpt-6.2-sol`   | `high`                                 | Architecture, decisions, integration, acceptance             |
| Explorer / researcher               | `gpt-6-luna`    | `high`                                 | Read-only source inspection, documentation, evidence         |
| Bounded implementation worker       | `gpt-6-luna`    | `xhigh` if supported; otherwise `high` | Implement a clearly specified module with local tests        |
| UI / tooling / test worker          | `gpt-6-luna`    | `high`                                 | Narrow tasks with explicit contracts and acceptance checks   |
| Complex provider / scheduler worker | `gpt-6.2-sol`   | `high`                                 | Account identity, protocol ambiguity, lifecycle, concurrency |
| Independent reviewer                | `gpt-6.2-sol`   | `high`                                 | Correctness, security, race conditions, maintainability      |
| Escalation worker                   | `gpt-6.2-sol`   | `xhigh` if supported; otherwise `high` | Difficult unresolved failures, not routine work              |

Check the installed client's actual model catalog and supported effort values before spawning. Prefer explicit model and effort on native spawn requests. If the client requires named custom agents, use its documented project-local configuration and verify precedence against existing roles. Do not overwrite global Codex settings or install another orchestration framework. If the requested Luna XHigh combination is unavailable, use Luna High for bounded work or Sol High for complex work, and report the substitution. Never claim a model was used unless the runtime confirms it. A client that cannot select different child models may use inherited Sol High; if it cannot spawn agents at all, disclose that limitation and proceed sequentially only when implementation has been authorized.

### Delegation rules

- Start with two or three concurrent subagents; cap at three active subagents by default unless there is a clear independent fourth task and sufficient quota. Use one level of delegation; workers must not recursively spawn more workers without explicit parent direction.
- Prefer read-only parallel exploration during M0. After approval, delegate actual implementation to workers with non-overlapping write ownership. The orchestrator may implement shared or tightly coupled code itself. Do not create agents merely to satisfy a headcount.
- Define contracts, acceptance criteria and file ownership before parallel edits. One owner for shared contracts, lockfile, manifest, global configuration and integration entry points. Workers must not edit another worker's files, rewrite unrelated code, or modify shared tooling without coordination.
- Use separate worktrees only if needed for conflicting changes and supported by the environment. Prefer disjoint ownership in the existing worktree for this small plugin. Never reset, stash, discard or overwrite user changes; do not push, merge branches or modify global settings without authorization.
- Give each worker the relevant plan sections, verified interfaces, allowed files, dependencies, required checks and a clear stop condition. Workers should read applicable local guidance and inspect existing code before editing; report changed paths, decisions, checks actually run, blockers and residual risks. Return concise summaries, not full command logs.
- Reuse agent threads when they retain relevant context. Close completed threads once their work is collected; avoid overlapping investigations, redundant reviews and indiscriminate extra-high reasoning. Escalate a blocked task with evidence, not a blind retry loop.
- Wait for prerequisite workers before assigning dependent work. Review their diffs, reconcile contracts, and run integrated checks centrally. Subagent success reports are not a substitute for inspecting changes or executing acceptance checks.
- Keep live provider calls, credential-sensitive operations, package installs and final packaging under coordinated control. Workers must not send unapproved inference requests, access private endpoints, read credentials or make user-machine configuration changes.

### Execution waves

| Wave                  | Parallel work                                                                                                                                                                                                           | Orchestrator responsibility / gate                                                                                                       |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| M0 discovery          | Luna High: Orca host/account APIs; dual-provider references and licenses; provider documentation/Windows constraints. Use Sol High for unresolved policy or account semantics.                                          | Synthesize evidence, settle architecture, update plan, present findings. Stop for user review before production changes.                 |
| M1 foundation         | After approval, bounded Luna worker for scaffold/tooling; separate read-only discovery or narrow UI shell work when contracts permit.                                                                                   | Establish shared types, manifest, account resolution contract and process boundary ownership; approve scaffold before dependent edits.   |
| M2 adapters           | Separate Codex and Claude Code implementation workers with disjoint provider directories and tests. Start with Sol High for ambiguous protocol/account work; Luna XHigh for implementation against a verified contract. | Freeze shared contracts first; resolve integration issues; verify both adapters together and prevent silent account fallback.            |
| M3 lifecycle and UI   | Scheduler/lifecycle worker (Sol High); UI/settings worker (Luna High or XHigh for bounded implementation); targeted verification worker only for independent coverage.                                                  | Own cross-module wiring, policy gates and persistence invariants. Do not parallelize edits to shared coordinator files.                  |
| M4 review and release | Independent read-only Sol High reviewer; Luna High for focused verification or documentation, with distinct scope.                                                                                                      | Inspect findings, resolve actionable issues, run consolidated checks, verify packaged plugin and report actual Windows/runtime evidence. |

Waves are dependency boundaries, not mandatory staffing quotas. Split a wave further if its interfaces are unsettled; keep tightly coupled changes sequential. Review and fix cycles should be bounded by material findings rather than open-ended repeated reviews. A reviewer must not be the sole author of the code being reviewed.

### Discovery and implementation gates

You are implementing `orca-warmup`, an Orca plugin named Warmup. Treat this plan as the starting specification, not proof that all described APIs exist. Apply the engineering conventions in section 4 directly; do not import another repository's project structure or guidelines. Start with M0 in plan mode. Inspect the current repository and existing agent guidelines before changing files. Follow the official Orca plugin-authoring skill and generated host types. Present findings with priorities (P0 blockers, P1 important, P2 optional), source paths, proposed decisions and tradeoffs. Identify deviations from this plan explicitly rather than filling gaps with undocumented integrations.

M0 is read-only with respect to production source. Discovery notes and proposed plan changes may be prepared as permitted by the current session mode. Stop after presenting findings and the revised plan; wait for user approval to enter implementation mode. Approval of the architecture is not approval for live inference or other credential-sensitive testing. Preserve the provider-policy gates in sections 1 and 7–12.

Once discovery is approved, implement the smallest vertical slice covering both providers using the execution waves and actual subagents above. Keep the code readable through naming, types and executable contracts. Prefer minimal, focused tests and avoid prose comments that merely restate the code. Do not add infrastructure or abstraction without a concrete requirement. Use concise, natural UI copy and documentation. Leave working user files and configuration untouched unless the user approves a necessary change.

At the end of each milestone, report implemented behavior, subagent roles and confirmed models/efforts (including fallbacks), changed files, tests actually run, evidence from the local Orca runtime, limitations and remaining work. Do not claim tests, account compatibility, agent configurations or provider effects that were not verified.

## 14. Remaining verification

M0 verified the Windows worker lifecycle on Orca 1.4.299 and checked the installed Codex protocol schemas. M1 ran the worker against a native Codex executable with a signed-out profile and checked identity changes with a fixture. Cancellation stopped an active Windows process tree in a fixture. A detached descendant that survives its parent remains a release blocker for process cleanup. The documented Orca floor of 1.4.248 needs a compatibility run if advertised at release. Claude Code 2.1.268 is a documented readiness floor and remains untested against a local Claude executable. Verify signed-in account binding and Codex quota on authorized test profiles before release. Claude live quota and inferred window activation are outside MVP acceptance.
