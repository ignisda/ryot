# Backend SDK

- The `package.json` export entry modules are aggregation points; internal imports use defining modules in `src/core/`, `src/graphql/` and `src/workflow/`.
- Export only backend-only code.
- Keep compiler-recognized host operation declarations in `src/core/host-contracts.ts`.
- `src/library.ts` re-exports every entry point in `SANDBOX_LIBRARY_IMPORTS`; add an entry point that needs only `core` tier modules to both.
