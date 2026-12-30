// OWNER: Frontend agent. Play screen.
import type { Metadata } from "next";
import { PlayGame } from "@/components/PlayGame";
import { Shell } from "@/components/Shell";

export const metadata: Metadata = {
  title: "Play today's 7 · Ball Knowledge",
};

export default function PlayPage() {
  return (
    <Shell compact>
      <PlayGame />
    </Shell>
  );
}
