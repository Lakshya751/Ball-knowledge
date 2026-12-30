/**
 * Commentator captions shown in the lower-third banner after each kick.
 * All lines are original. Choice is deterministic from (date, prompt position,
 * attempt), so a caption is stable across re-renders but varies between prompts.
 */
import type { IsoDate, Tier } from "@/lib/types";
import { hashUnit } from "./pitch";

export type CommentaryOutcome = Tier | "wrong" | "ambiguous" | "already-used" | "time-up";

export const COMMENTARY: Record<CommentaryOutcome, readonly string[]> = {
  "tap-in": [
    "Tidy. Simple. Effective.",
    "Passed into the net like a training drill.",
    "Nobody's writing poems about that one, but it counts.",
    "The safe pair of boots strikes again.",
    "Bread and butter, served warm.",
    "Straight out of the coaching manual.",
    "A finish your nan would be proud of.",
    "Calm head, sensible answer, job done.",
    "Not flashy, but the scoreboard doesn't mind.",
    "Half the stadium saw that one coming.",
  ],
  header: [
    "Rises highest and nods it on. Lovely.",
    "Good leap, good contact, good answer.",
    "Heads up! That one's going places.",
    "A brave header, right into the mixer.",
    "Not everyone thinks of that one. Nicely done.",
    "Up like a salmon and away it goes!",
    "Forehead, meet football. A fine partnership.",
    "That's a cut above the obvious.",
    "Read the flight of that perfectly.",
    "Clever movement to find that space.",
  ],
  worldie: [
    "Ooh, that's got some curl on it!",
    "Now we're talking: a proper strike from distance.",
    "The keeper got a fingertip to it… but only a fingertip.",
    "That's one for the end-of-season montage.",
    "Struck sweet as you like from way out.",
    "The crowd are off their seats for that one!",
    "Plenty knew it. Few dared to hit it.",
    "A cracker from beyond the centre circle!",
    "That flew past the defence like they were cardboard cut-outs.",
    "Good feet, even better memory.",
  ],
  "hidden-gem": [
    "Where on earth did that come from?!",
    "The scouts in the stands are scribbling furiously.",
    "A deep cut from the vaults. Sublime!",
    "Only the real anoraks saw that one coming.",
    "It's dipped, it's swerved, it's landed in the history books.",
    "The analysts are rewinding that one already.",
    "Proper old-school knowledge, that.",
    "You don't learn that from the highlight reels.",
    "The kit man just nodded in quiet respect.",
    "Found a pass nobody else in the ground could see!",
  ],
  "ball-knowledge": [
    "Oh, that's been hit from the car park!",
    "GOOOAL! The net is still shaking!",
    "That's not a guess, that's a doctorate in football.",
    "Somebody check those boots, they're on fire!",
    "Frame it. Hang it in the museum. Name a stand after it.",
    "The commentary box has gone silent… in pure awe.",
    "From the depths of the memory into the top corner!",
    "In off the stanchion and straight into folklore.",
    "Even the referee wants to applaud that one.",
    "Pure, distilled, one hundred percent ball knowledge.",
  ],
  wrong: [
    "That's gone out for a throw-in.",
    "Skied it. That one's landed in the car park.",
    "Scuffed it straight into the advertising boards.",
    "Off the shin and out for a goal kick.",
    "Swing and a miss. The ball barely moved.",
    "Clipped the corner flag. Not ideal.",
    "The linesman's flag is up on that one.",
    "That's in the back row of the stand, I'm afraid.",
    "Wrong end of the pitch, that.",
    "Plenty of effort, zero end product.",
  ],
  ambiguous: [
    "There are a few by that name. Which one do you mean?",
    "Too many players in the box! Be more specific.",
    "The referee needs a full name, please.",
    "A case of mistaken identity. Narrow it down!",
    "Half the squad turned round when you said that.",
    "The officials are checking… we need a fuller name.",
    "That could be a few people. Spell it out!",
    "Close, but the fourth official wants the whole name.",
  ],
  "already-used": [
    "You've already had a pop with that one.",
    "Same shot, same result. Mix it up!",
    "We've seen this replay already.",
    "That's been tried. Find another angle!",
    "Groundhog Day in the penalty area.",
    "Déjà vu on the touchline. Try something new.",
    "The keeper's read that one now.",
    "Repeating yourself won't fool the ref.",
  ],
  "time-up": [
    "The referee checks the watch… and that's it!",
    "Peep! The whistle goes before the shot.",
    "Out of time. Left it far too late.",
    "The board's gone up and the clock has won.",
    "Dithered on the ball and the chance is gone.",
    "Time waits for no striker.",
    "Should've shot earlier. The whistle has gone!",
    "That's full time on this one.",
  ],
};

export interface CommentarySeed {
  date: IsoDate;
  position: number;
  attempt: number;
}

/** Pick a caption deterministically for an outcome. */
export function commentaryFor(outcome: CommentaryOutcome, seed: CommentarySeed): string {
  const lines = COMMENTARY[outcome];
  const u = hashUnit(`${seed.date}|${seed.position}|${seed.attempt}|${outcome}`, 7);
  return lines[Math.floor(u * lines.length) % lines.length];
}
