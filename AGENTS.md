# Working on Warmup

Read [PLAN.md](PLAN.md) for architecture, scope, milestones and engineering conventions. [DISCOVERY.md](DISCOVERY.md) records the source evidence and provider limitations.

- Use `feat/` and `fix/` branches. Leave committing, publishing, and live provider tests to explicit user authorization.
- Use Vite+ and the pinned package manager. Run `vp run types` before checking a fresh checkout. `vp run build` writes the loadable Orca plugin to `dist/`. `tsconfig.json` owns the `@/` mapping used by Vite+, Vitest, and Pack.
- Use `./` for neighboring files and `@/` for cross-directory imports. Import a module's named public API from its `index.ts` or a designated public file. Keep private implementation files private. Oxlint checks import spelling, and Fallow checks boundaries, cycles, and dead code.
- Keep `worker.ts` and `panel.tsx` as composition roots. Put readiness state, cancellation, and account-binding decisions in `features/readiness/`. Keep provider-specific CLI behavior in its adapter and use the shared contract in `providers/types.ts`.
- Put the Orca-specific host calls and wire declarations in `platform/orca/`. Put native process execution and executable resolution in `platform/process/`. Keep panel state and presentation in `ui/readiness/`. The panel consumes snapshots and sends typed requests. Keep paths, identities, and CLI output in the worker.
- Keep types, constants, and pure helpers with their owner. Extract common code when it has independent callers. Use `contracts/` for data shared across module boundaries. Avoid global utility modules, cross-provider imports, and speculative features. No prose comments in handwritten panel code.
- Colocate Vitest cases as `__tests__/*.unit.ts`. Keep Orca host tests as `*.test.ts(x)` and register their entries in Vite+ Pack. Run the smallest relevant check, then `vp run check` and the affected test lanes.
