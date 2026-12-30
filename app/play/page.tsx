// OWNER: Frontend agent. Play screen.
import type { Metadata } from "next";
import { PlayGame } from "@/components/PlayGame";
import { Shell } from "@/components/Shell";

export const metadata: Metadata = {
  title: "Kick off · Ball Knowledge",
};

export default function PlayPage() {
  return (
    <Shell backdrop={false}>
      <PlayGame />
    </Shell>
  );
}
