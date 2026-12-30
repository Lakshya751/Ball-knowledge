import { TIERS, TIER_LABELS, type PromptResult } from "@/lib/types";
import { KICK_SPOT, landingFor, markerFor, type Point } from "@/lib/client/pitch";
import { PitchSvg } from "../pitch/PitchSvg";

/** Full-pitch shot map: where each of today's kicks landed, numbered, ringed by tier, filled with your kit. */
export function ShotMap({ results }: { results: readonly PromptResult[] }) {
  const rows = [...results].sort((a, b) => a.position - b.position);
  const hits = rows.filter((r) => r.correct);
  const misses = rows.filter((r) => !r.correct);
  // Landing marker per hit (Ball Knowledge goals fan out along the goal line).
  let bk = 0;
  const spots = new Map<string, Point & { tier: ReturnType<typeof landingFor>["tier"]; distance: number }>();
  for (const r of hits) {
    const l = landingFor(r.points, r.tier, r.promptId);
    const m = markerFor(l, l.tier === "ball-knowledge" ? bk++ : 0);
    spots.set(r.promptId, { ...m, tier: l.tier, distance: l.distance });
  }
  const summary =
    `Shot map: ${hits.length} of ${rows.length} kicks scored. ` +
    hits.map((r) => `Kick ${r.position}: ${r.tier ? TIER_LABELS[r.tier] : "scored"}`).join(", ");

  return (
    <figure className="bk-card flex flex-col gap-3 p-4">
      <figcaption className="bk-display text-2xl">Shot map</figcaption>
      <div className="bk-stripes mx-auto w-full max-w-[340px] overflow-hidden rounded-2xl border-[3px] border-[var(--card-line)]">
        <PitchSvg className="block h-auto w-full" title={summary}>
          {hits.map((r, i) => {
            const l = spots.get(r.promptId)!;
            const bend = (i % 2 === 0 ? 1 : -1) * Math.min(10, 3 + l.distance / 12);
            const cx = (KICK_SPOT.x + l.x) / 2 + bend;
            const cy = (KICK_SPOT.y + l.y) / 2;
            return (
              <path
                key={`p${r.promptId}`}
                d={`M${KICK_SPOT.x} ${KICK_SPOT.y} Q${cx} ${cy} ${l.x} ${l.y}`}
                fill="none"
                stroke="var(--kit-2)"
                strokeOpacity={0.75}
                strokeWidth={0.45}
                strokeDasharray="1.2 1"
                strokeLinecap="round"
              />
            );
          })}
          {hits.map((r) => {
            const l = spots.get(r.promptId)!;
            return (
              <g key={`m${r.promptId}`}>
                <circle cx={l.x} cy={l.y} r={2.9} fill="var(--kit-1)" stroke={`var(--tier-${l.tier})`} strokeWidth={0.9} />
                <text
                  x={l.x}
                  y={l.y + 1.05}
                  textAnchor="middle"
                  fontSize={3}
                  fontWeight={900}
                  fill="var(--kit-ink)"
                  style={{ fontFamily: "var(--display)" }}
                >
                  {r.position}
                </text>
              </g>
            );
          })}
          {misses.map((r, i) => {
            const x = KICK_SPOT.x + (i - (misses.length - 1) / 2) * 4.2;
            const y = KICK_SPOT.y + 5;
            return (
              <g key={`x${r.promptId}`} opacity={0.9}>
                <circle cx={x} cy={y} r={1.9} fill="#10202b" stroke="#fff" strokeWidth={0.35} />
                <text x={x} y={y + 0.8} textAnchor="middle" fontSize={2.2} fontWeight={900} fill="#fff">
                  {r.position}
                </text>
              </g>
            );
          })}
          <circle cx={KICK_SPOT.x} cy={KICK_SPOT.y} r={1} fill="#ffd23f" stroke="#10202b" strokeWidth={0.3} />
        </PitchSvg>
      </div>
      <ul className="flex flex-wrap justify-center gap-x-3 gap-y-1 text-xs font-bold" aria-label="Legend">
        {TIERS.map((t) => (
          <li key={t} className="flex items-center gap-1">
            <span
              className="inline-block h-3.5 w-3.5 rounded-full"
              style={{ background: "var(--kit-1)", boxShadow: `0 0 0 2.5px var(--tier-${t})` }}
              aria-hidden="true"
            />
            {TIER_LABELS[t]}
          </li>
        ))}
        <li className="flex items-center gap-1">
          <span className="inline-block h-3.5 w-3.5 rounded-full bg-[#10202b]" aria-hidden="true" />
          Miss
        </li>
      </ul>
    </figure>
  );
}
