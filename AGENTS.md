# Working on Warmup

Warmup is a Windows Orca plugin that checks local Codex and Claude Code readiness and displays available usage. The v1 release is installed from a built folder and targets Orca 1.4.299 or newer.

## Workflow

- Use Conventional Commits and `feat/` or `fix/` branches. Get explicit authorization before committing, publishing, or running a signed-in provider check.
- Load the installed Orca plugin authoring skill for host, manifest, or release work. Use Vite+ with the pinned Node and pnpm versions. Run `vp run types` on a fresh checkout and leave the generated `.orca/` alone.
- Run the smallest affected check first, then `vp run check` and the relevant test lanes in the README. Colocate Vitest cases in `__tests__/*.unit.ts`. Add Orca worker `*.test.ts` files to Vite+ Pack's entries. Use fixtures without live credentials.
- `vp run build` creates the installable `dist/` folder. Pack resolves `@/` and bundles Zod while leaving Orca and Node modules external. Keep the manifest, package and Codex App Server client versions aligned. Archive the contents of `dist/` without `src/worker.test.ts`, keeping the manifest, launcher and license notices in their built locations. Validate and install the extracted folder in an isolated Orca profile. The panel opener targets the folder install identity `local.warmup`.

## Module ownership

- `src/worker.ts` and `src/ui/agents/agents.ts` wire up the worker and the sandboxed HTML panel. Keep panel controls in `ui/agents/` and use Orca theme tokens. The panel receives display data only.
- `platform/orca/` owns host calls, status-bar presentation, commands, settings and the panel bridge. `platform/process/` owns native executable and profile resolution, bounded process I/O, and Windows Job Object cleanup.
- `features/readiness/` owns default profile selection, check coordination, cancellation, and Codex account binding. `features/scheduling/` owns the shared interval. Keep usage in memory and persist only the Codex binding through Orca storage.
- `providers/codex/` and `providers/claude/` own their CLI protocols and readiness interpretation. Keep them independent. Use supported native CLI interfaces and explicit profiles. Withhold Codex usage after an account change until the user confirms the binding. Claude Code usage remains unknown.

## Code conventions

- Use `./` for neighbors and `@/` for cross-directory imports. Go through named public exports from each capability's `index.ts` or designated public file. Oxlint checks import spelling. Fallow checks boundaries, cycles, and dead code.
- Keep types, constants and pure helpers with their owners. Use `src/types/` and `src/constants/` when multiple modules genuinely need the values. Use strict TypeScript and validate external data with Zod at the owning boundary. Infer types from schemas that own a shape.
- Keep diagnostics local and structured. Exclude credentials, identities, sensitive paths, prompts, and raw CLI output. Reserve comments for constraints the code or tests cannot express. Get explicit approval before adding prose comments to handwritten UI code.
- Keep inference out of readiness checks. Any proposal to add inference needs a supported provider execution and authentication path, review of terms for the target plan, and separate approval for live testing. Never retry or switch accounts to evade limits.
