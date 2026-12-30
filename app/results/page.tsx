// OWNER: Frontend agent. Results + share card.
import type { Metadata } from "next";
import { ResultsView } from "@/components/ResultsView";
import { Shell } from "@/components/Shell";

export const metadata: Metadata = {
  title: "Today's results · Ball Knowledge",
};

export default function ResultsPage() {
  return (
    <Shell>
      <ResultsView />
    </Shell>
  );
}
