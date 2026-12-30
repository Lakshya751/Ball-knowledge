# File ownership

Each agent works on its own branch or worktree and edits **only the paths it owns**. The Architect
reviews and merges. If you need a change to a file you don't own, describe it in your PR description
under **"Requested changes to shared files"** instead of making it. The one exception is a small,
additive dependency added to `package.json` / `package-lock.json`. Call it out in the PR.

| Agent | Branch | Owns (exclusive) |
|---|---|---|
| **Architect / Lead** | `main` | `lib/types.ts`, `lib/normalize.ts`, `lib/date.ts`, `lib/repo/**`, `supabase/migrations/**`, `package.json`, `package-lock.json`, `tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `vitest.config.mts`, `.github/**`, `.env.example`, `.gitignore`, `docs/**`, `tests/seed.test.ts`, `tests/normalize.test.ts`, `tests/repo.*.test.ts`, `app/layout.tsx`, `app/globals.css` |
| **Data Engineer** | `feat/data-etl` | `data/etl/**`, `data/seed/entities.json`, `data/seed/aliases.json` |
| **Question Designer** | `feat/prompts` | `data/prompts/**`, `data/seed/prompts.json`, `data/seed/prompt_answers.json`, `data/seed/schedule.json` |
| **Backend / Game Logic** | `feat/matching`, `feat/api` | `lib/matching.ts`, `lib/scoring.ts`, `lib/device.ts`, `lib/game/**` (new server-side game logic), `app/api/**`, `tests/matching*.test.ts`, `tests/scoring*.test.ts`, `tests/api*.test.ts` |
| **Frontend / UX** | `feat/ui` | `app/page.tsx`, `app/play/**`, `app/results/**`, `app/archive/**`, `components/**`, `public/**`, `lib/client/**` (new client-side helpers and API mocks), `tests/ui*.test.ts(x)` |

## Notes

- `lib/repo/postgres.ts` is a stub. The Backend agent may implement it on its branch, but must not
  change the `GameRepository` interface (`lib/repo/types.ts`) without the Architect's sign-off.
- Client components may import **types only** from `lib/types.ts`, and must never import
  `lib/repo/**`, `lib/matching.ts` or `lib/scoring.ts`, so answer data never reaches the bundle.
- Seed JSON must follow [DATA_FORMAT.md](DATA_FORMAT.md). `npm test` validates it.
- Schema changes go in a **new** migration file (`supabase/migrations/000N_*.sql`). The agent
  proposes it and the Architect merges it. Never edit a migration that has already been merged.
- Before pushing, every branch must pass `npm run lint && npm run typecheck && npm test && npm run build`.
