# Ball Knowledge ⚽

A daily football trivia game where the **rarer your correct answer, the more points you score**.

Every day, everyone gets the same 7 prompts. "Name a player who played for both Barcelona and Real Madrid": anyone can say Figo, but do you know someone rarer?

**Status:** M0 (foundation). See [PLAN.md](PLAN.md) for the game design, tech stack, milestones and agent breakdown.

## Development

```bash
npm install
npm run dev        # http://localhost:3000 (DATA_BACKEND=memory by default: no DB needed)
npm run lint
npm run typecheck
npm test
npm run build
```

- API contract: [docs/API.md](docs/API.md). Shared types are in `lib/types.ts`.
- Seed data format: [docs/DATA_FORMAT.md](docs/DATA_FORMAT.md)
- Who owns what: [docs/OWNERSHIP.md](docs/OWNERSHIP.md)
- Database schema: `supabase/migrations/`. Env vars: `.env.example`
