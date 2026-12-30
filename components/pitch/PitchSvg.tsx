import type { ReactNode, Ref } from "react";
import { TIERS, type Tier } from "@/lib/types";
import {
  BOX_DEPTH,
  BOX_WIDTH,
  GOAL_DEPTH,
  GOAL_WIDTH,
  HALFWAY_Y,
  PENALTY_SPOT_DIST,
  PITCH_L,
  PITCH_W,
  TIER_ZONES,
} from "@/lib/client/pitch";

/** Full pitch view (metres), with room for the goals. */
export const FULL_VIEWBOX = { x: -3, y: -4, w: PITCH_W + 6, h: PITCH_L + 8 };

const STRIPE = PITCH_L / 12;
const SIX_DEPTH = 5.5;
const SIX_WIDTH = 18.32;
const CIRCLE_R = 9.15;

interface Props {
  viewBox?: { x: number; y: number; w: number; h: number };
  preserveAspectRatio?: string;
  className?: string;
  /** Draw translucent tier zones with labels. */
  zones?: boolean;
  /** Ref to the far goal's net group (for the ripple animation). */
  netRef?: Ref<SVGGElement>;
  children?: ReactNode;
  title?: string;
}

/** A portrait football pitch in metres: far goal at the top, your goal at the bottom. */
export function PitchSvg({
  viewBox = FULL_VIEWBOX,
  preserveAspectRatio = "xMidYMid meet",
  className,
  zones = false,
  netRef,
  children,
  title,
}: Props) {
  const vb = `${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`;
  const stripeStart = Math.floor(viewBox.y / STRIPE) - 1;
  const stripeCount = Math.ceil(viewBox.h / STRIPE) + 3;
  const cx = PITCH_W / 2;
  return (
    <svg
      viewBox={vb}
      preserveAspectRatio={preserveAspectRatio}
      className={className}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      focusable="false"
    >
      {/* Mown stripes */}
      {Array.from({ length: stripeCount }, (_, i) => {
        const k = stripeStart + i;
        return (
          <rect
            key={k}
            x={viewBox.x - 1}
            y={k * STRIPE}
            width={viewBox.w + 2}
            height={STRIPE + 0.05}
            className={k % 2 === 0 ? "bk-grass-a" : "bk-grass-b"}
          />
        );
      })}

      {zones ? <Zones /> : null}

      {/* Chalk */}
      <g className="bk-chalk">
        <rect x={0} y={0} width={PITCH_W} height={PITCH_L} />
        <line x1={0} y1={HALFWAY_Y} x2={PITCH_W} y2={HALFWAY_Y} />
        <circle cx={cx} cy={HALFWAY_Y} r={CIRCLE_R} />
        {/* Far end (top) */}
        <rect x={cx - BOX_WIDTH / 2} y={0} width={BOX_WIDTH} height={BOX_DEPTH} />
        <rect x={cx - SIX_WIDTH / 2} y={0} width={SIX_WIDTH} height={SIX_DEPTH} />
        <path d={arcPath(PENALTY_SPOT_DIST, BOX_DEPTH, 1)} />
        {/* Own end (bottom) */}
        <rect x={cx - BOX_WIDTH / 2} y={PITCH_L - BOX_DEPTH} width={BOX_WIDTH} height={BOX_DEPTH} />
        <rect x={cx - SIX_WIDTH / 2} y={PITCH_L - SIX_DEPTH} width={SIX_WIDTH} height={SIX_DEPTH} />
        <path d={arcPath(PITCH_L - PENALTY_SPOT_DIST, PITCH_L - BOX_DEPTH, -1)} />
        {/* Corner arcs */}
        <path d="M1 0 A1 1 0 0 1 0 1" />
        <path d={`M${PITCH_W - 1} 0 A1 1 0 0 0 ${PITCH_W} 1`} />
        <path d={`M0 ${PITCH_L - 1} A1 1 0 0 1 1 ${PITCH_L}`} />
        <path d={`M${PITCH_W} ${PITCH_L - 1} A1 1 0 0 0 ${PITCH_W - 1} ${PITCH_L}`} />
      </g>
      <g className="bk-chalk-fill">
        <circle cx={cx} cy={HALFWAY_Y} r={0.45} />
        <circle cx={cx} cy={PENALTY_SPOT_DIST} r={0.35} />
        <circle cx={cx} cy={PITCH_L - PENALTY_SPOT_DIST} r={0.35} />
      </g>

      {/* Corner flags */}
      {[
        [0, 0],
        [PITCH_W, 0],
        [0, PITCH_L],
        [PITCH_W, PITCH_L],
      ].map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <line x1={x} y1={y} x2={x} y2={y - 2.2} stroke="#f4f4f4" strokeWidth={0.22} />
          <path d={`M${x} ${y - 2.2} l${x === 0 ? 1.3 : -1.3} 0.45 l${x === 0 ? -1.3 : 1.3} 0.45 z`} fill="#ffd23f" />
        </g>
      ))}

      {/* Far goal with net (top) */}
      <g ref={netRef} className="bk-net">
        <Goal y={0} dir={-1} />
      </g>
      {/* Own goal (bottom) */}
      <Goal y={PITCH_L} dir={1} />

      {children}
    </svg>
  );
}

function arcPath(spotY: number, boxEdgeY: number, dir: 1 | -1): string {
  // Penalty arc: the part of the r=9.15 circle around the spot outside the box.
  const dy = Math.abs(boxEdgeY - spotY);
  const dx = Math.sqrt(CIRCLE_R ** 2 - dy ** 2);
  const cx = PITCH_W / 2;
  return `M${cx - dx} ${boxEdgeY} A${CIRCLE_R} ${CIRCLE_R} 0 0 ${dir === 1 ? 0 : 1} ${cx + dx} ${boxEdgeY}`;
}

function Goal({ y, dir }: { y: number; dir: 1 | -1 }) {
  const x0 = PITCH_W / 2 - GOAL_WIDTH / 2;
  const depth = GOAL_DEPTH * dir;
  const top = Math.min(y, y + depth);
  const lines: ReactNode[] = [];
  for (let i = 0.6; i < GOAL_WIDTH; i += 0.6) {
    lines.push(<line key={`v${i}`} x1={x0 + i} y1={top} x2={x0 + i} y2={top + GOAL_DEPTH} className="bk-net-line" />);
  }
  for (let j = 0.6; j < GOAL_DEPTH; j += 0.6) {
    lines.push(<line key={`h${j}`} x1={x0} y1={top + j} x2={x0 + GOAL_WIDTH} y2={top + j} className="bk-net-line" />);
  }
  return (
    <g>
      <rect x={x0} y={top} width={GOAL_WIDTH} height={GOAL_DEPTH} fill="rgb(255 255 255 / 0.12)" />
      {lines}
      <path
        d={`M${x0} ${y} L${x0} ${y + depth} L${x0 + GOAL_WIDTH} ${y + depth} L${x0 + GOAL_WIDTH} ${y}`}
        fill="none"
        stroke="#ffffff"
        strokeWidth={0.45}
        strokeLinejoin="round"
      />
    </g>
  );
}

const ZONE_FILL: Record<Tier, string> = {
  "tap-in": "var(--tier-tap-in)",
  header: "var(--tier-header)",
  worldie: "var(--tier-worldie)",
  "hidden-gem": "var(--tier-hidden-gem)",
  "ball-knowledge": "var(--tier-ball-knowledge)",
};

function Zones() {
  return (
    <g>
      {TIERS.map((t) => {
        const z = TIER_ZONES[t];
        if (t === "ball-knowledge") {
          return (
            <rect
              key={t}
              x={PITCH_W / 2 - GOAL_WIDTH / 2 - 1}
              y={-GOAL_DEPTH - 0.6}
              width={GOAL_WIDTH + 2}
              height={GOAL_DEPTH + 1.6}
              rx={1}
              fill={ZONE_FILL[t]}
              opacity={0.85}
            />
          );
        }
        return (
          <rect key={t} x={0} y={z.to} width={PITCH_W} height={z.from - z.to} fill={ZONE_FILL[t]} opacity={0.62} />
        );
      })}
    </g>
  );
}
