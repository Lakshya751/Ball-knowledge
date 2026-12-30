// OWNER: Frontend agent. Landing page.
import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-6 p-6 text-center">
      <h1 className="text-4xl font-bold">Ball Knowledge</h1>
      <p className="text-lg opacity-80">
        7 football prompts a day. The rarer your correct answer, the more you score.
      </p>
      {/* TODO(frontend): how-to-play, streak, countdown to next daily. */}
      <Link href="/play" className="rounded-full bg-foreground px-6 py-3 font-semibold text-background">
        Play today&apos;s daily
      </Link>
    </main>
  );
}
