// OWNER: Frontend agent. Landing page.
import { HomeHero } from "@/components/HomeHero";
import { HowToPlay } from "@/components/HowToPlay";
import { Shell } from "@/components/Shell";

export default function Home() {
  return (
    <Shell kitPrompt>
      <div className="flex flex-col gap-6">
        <HomeHero />
        <HowToPlay />
      </div>
    </Shell>
  );
}
