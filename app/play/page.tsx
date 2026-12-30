// OWNER: Frontend agent. Play screen.
// TODO(frontend): fetch GET /api/daily, POST /api/start per prompt, POST /api/answer, POST /api/finish.
// Build against a mocked API until the Backend agent lands real routes (contract: docs/API.md, lib/types.ts).
export default function PlayPage() {
  return (
    <main className="mx-auto w-full max-w-md flex-1 p-6">
      <h1 className="text-2xl font-bold">Today&apos;s daily</h1>
      <p className="opacity-70">Coming soon.</p>
    </main>
  );
}
