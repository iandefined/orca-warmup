# Working on Warmup

Read [PLAN.md](PLAN.md) for architecture, scope, milestones and engineering conventions. [DISCOVERY.md](DISCOVERY.md) records the source evidence and provider limitations.

- Use `feat/` and `fix/` branches. Leave committing, publishing, and live provider tests to explicit user authorization.
- Use Vite+ and the pinned package manager. Run `vp run types` before checking a fresh checkout. `vp run build` writes the loadable Orca plugin to `dist/`. `tsconfig.json` owns the `@/` mapping used by Vite+, Vitest, and Pack.
- Use `./` for neighboring files and `@/` for cross-directory imports. Import a module's named public API from its `index.ts` or a designated public file. Keep private implementation files private. Oxlint checks import spelling, and Fallow checks boundaries, cycles, and dead code.
- Keep `worker.ts` and `ui/agents/agents.ts` as composition roots. Put readiness, default profile selection, cancellation, and Codex account binding in `features/readiness/`. Keep provider CLI behavior in its adapter.
- Put the shared provider interval timer in `features/scheduling/`. Keep usage samples in memory and persist only the Codex binding through Orca storage.
- Put status-bar presentation, commands, and the panel bridge in `platform/orca/`. Keep Warmup panel presentation and controls in `ui/agents/`. Send only display data to the panel. Keep paths, identities, and CLI output in the worker.
- Keep types, constants, and pure helpers with their owner. Use `src/types/` and `src/constants/` for values shared across modules. Validate external data with Zod at the boundary and infer types from schemas when both describe the same data. Avoid global utility modules and cross-provider imports.
- Colocate Vitest cases as `__tests__/*.unit.ts`. Register Orca worker tests as `*.test.ts` entries in Vite+ Pack. Run the smallest relevant check, then `vp run check` and the affected test lanes.
