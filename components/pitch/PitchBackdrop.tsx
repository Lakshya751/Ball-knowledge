import { PitchSvg } from "./PitchSvg";

/** Fixed full-screen pitch behind every page (decorative). */
export function PitchBackdrop() {
  return (
    <div className="bk-backdrop bk-stripes" aria-hidden="true">
      <PitchSvg preserveAspectRatio="xMidYMid meet" />
      <div className="bk-flood" />
    </div>
  );
}
