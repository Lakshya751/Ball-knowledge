// OWNER: Frontend agent. Landing page.
import { HomeHero } from "@/components/HomeHero";
import { HowToPlay } from "@/components/HowToPlay";
import { Shell } from "@/components/Shell";

export default function Home() {
  return (
    <Shell>
      <div className="flex flex-col gap-6">
        <section className="bk-pitch bk-rise px-6 pt-10 pb-8 text-center" aria-labelledby="title">
          <div className="relative z-10 flex flex-col items-center gap-3">
            <span className="bk-roll text-5xl" aria-hidden="true">
              ⚽
            </span>
            <h1 id="title" className="bk-display text-[3.25rem] sm:text-6xl">
              Ball
              <br />
              <span style={{ color: "var(--bk-accent)" }}>Knowledge</span>
            </h1>
            <p className="max-w-xs text-lg leading-snug opacity-95">
              7 football questions a day. Anyone can name Messi. The rarer your right answer, the
              more it scores.
            </p>
          </div>
        </section>
        <HomeHero />
        <HowToPlay />
      </div>
    </Shell>
  );
}
