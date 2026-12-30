/**
 * In-browser mock of the Ball Knowledge API (docs/API.md), used when
 * NEXT_PUBLIC_USE_MOCK_API=1 or while the real routes return 501.
 *
 * It contains a small, made-up SAMPLE daily with its own answer lists. These are
 * not the real prompts' answer sets (those never leave the server). It is loaded
 * with a dynamic import, so it is only downloaded when the mock is actually used.
 *
 * Shares and points are invented but follow the v1 formula so the UI looks
 * realistic: five tiers by share with fixed points (10/40/65/85/100).
 */
import {
  PROMPT_TIME_LIMIT_SECONDS,
  TIMER_GRACE_MS,
  TIER_POINTS,
  type AnswerRejectReason,
  type AnswerResponse,
  type DailyPrompt,
  type DailyResponse,
  type DailyResultsResponse,
  type IsoDate,
  type PlayResult,
  type PromptAnswerStat,
  type PromptProgress,
  type RevealAnswer,
  type RevealResponse,
  type PromptResult,
  type Tier,
} from "@/lib/types";
import { ApiRequestError, type GameApi } from "./api";
import { normalizeName } from "./normalize";
import { todayUtc } from "./date";

interface MockAnswer {
  name: string;
  share: number;
  aliases?: string[];
}

interface MockPrompt {
  id: string;
  text: string;
  answers: MockAnswer[];
}

const a = (name: string, share: number, ...aliases: string[]): MockAnswer => ({ name, share, aliases });

export const MOCK_PROMPTS: readonly MockPrompt[] = [
  {
    id: "mock-barcelona-and-real-madrid",
    text: "Name a player who played for both Barcelona and Real Madrid",
    answers: [
      a("Luís Figo", 0.31, "figo", "luis figo"),
      a("Ronaldo Nazário", 0.17, "ronaldo", "r9", "ronaldo nazario", "ronaldo luis nazario de lima"),
      a("Michael Laudrup", 0.12, "laudrup"),
      a("Samuel Eto'o", 0.1, "etoo", "eto o"),
      a("Luis Enrique", 0.08),
      a("Javier Saviola", 0.04, "saviola"),
      a("Gheorghe Hagi", 0.03, "hagi"),
      a("Bernd Schuster", 0.025, "schuster"),
      a("Robert Prosinečki", 0.009, "prosinecki"),
      a("Alfonso Pérez", 0.007, "alfonso"),
      a("Albert Celades", 0.005, "celades"),
      a("Ricardo Zamora", 0.004, "zamora"),
    ],
  },
  {
    id: "mock-world-cup-winners",
    text: "Name a country that has won the men's World Cup",
    answers: [
      a("Brazil", 0.3),
      a("Argentina", 0.22),
      a("Germany", 0.18, "west germany"),
      a("France", 0.12),
      a("Italy", 0.1),
      a("Spain", 0.045),
      a("England", 0.02),
      a("Uruguay", 0.008),
    ],
  },
  {
    id: "mock-champions-league-winners",
    text: "Name a club that has won the European Cup / Champions League",
    answers: [
      a("Real Madrid", 0.3),
      a("Barcelona", 0.12, "barca", "fc barcelona"),
      a("Liverpool", 0.11),
      a("Bayern Munich", 0.1, "bayern", "bayern munchen", "fc bayern"),
      a("AC Milan", 0.09, "milan"),
      a("Manchester United", 0.06, "man utd", "man united"),
      a("Chelsea", 0.04),
      a("Inter Milan", 0.035, "inter", "internazionale"),
      a("Manchester City", 0.03, "man city"),
      a("Ajax", 0.025),
      a("Juventus", 0.02, "juve"),
      a("Porto", 0.015, "fc porto"),
      a("Nottingham Forest", 0.012, "forest"),
      a("Benfica", 0.01),
      a("Borussia Dortmund", 0.01, "dortmund", "bvb"),
      a("Celtic", 0.006),
      a("Aston Villa", 0.005, "villa"),
      a("PSV Eindhoven", 0.004, "psv"),
      a("Marseille", 0.004, "olympique de marseille", "om"),
      a("Feyenoord", 0.003),
      a("Hamburger SV", 0.003, "hamburg", "hsv"),
      a("Steaua Bucharest", 0.002, "steaua", "fcsb"),
      a("Red Star Belgrade", 0.002, "red star", "crvena zvezda"),
    ],
  },
  {
    id: "mock-pl-100-goals",
    text: "Name a player who scored 100+ Premier League goals",
    answers: [
      a("Alan Shearer", 0.21, "shearer"),
      a("Harry Kane", 0.18, "kane"),
      a("Wayne Rooney", 0.13, "rooney"),
      a("Thierry Henry", 0.1, "henry"),
      a("Sergio Agüero", 0.08, "aguero", "kun aguero"),
      a("Mohamed Salah", 0.07, "salah", "mo salah"),
      a("Frank Lampard", 0.04, "lampard"),
      a("Robin van Persie", 0.03, "van persie", "rvp"),
      a("Son Heung-min", 0.03, "son", "heung min son", "son heungmin"),
      a("Andy Cole", 0.02, "andrew cole", "cole"),
      a("Robbie Fowler", 0.02, "fowler"),
      a("Jamie Vardy", 0.02, "vardy"),
      a("Michael Owen", 0.015, "owen"),
      a("Jermain Defoe", 0.015, "defoe"),
      a("Raheem Sterling", 0.01, "sterling"),
      a("Steven Gerrard", 0.01, "gerrard"),
      a("Romelu Lukaku", 0.01, "lukaku"),
      a("Les Ferdinand", 0.008),
      a("Teddy Sheringham", 0.008, "sheringham"),
      a("Ian Wright", 0.007),
      a("Jimmy Floyd Hasselbaink", 0.005, "hasselbaink"),
      a("Nicolas Anelka", 0.005, "anelka"),
      a("Peter Crouch", 0.005, "crouch"),
      a("Dion Dublin", 0.003, "dublin"),
      a("Dwight Yorke", 0.003, "yorke"),
      a("Matt Le Tissier", 0.003, "le tissier", "letissier"),
    ],
  },
  {
    id: "mock-world-cup-hosts",
    text: "Name a country that has hosted the men's World Cup",
    answers: [
      a("Brazil", 0.2),
      a("Germany", 0.15, "west germany"),
      a("Qatar", 0.12),
      a("Russia", 0.1),
      a("England", 0.08),
      a("France", 0.06),
      a("Italy", 0.06),
      a("Spain", 0.05),
      a("South Africa", 0.05),
      a("United States", 0.04, "usa", "us", "america", "united states of america"),
      a("Mexico", 0.03),
      a("Japan", 0.02),
      a("South Korea", 0.02, "korea", "korea republic"),
      a("Argentina", 0.015),
      a("Uruguay", 0.01),
      a("Switzerland", 0.007),
      a("Sweden", 0.006),
      a("Chile", 0.005),
    ],
  },
  {
    id: "mock-pl-winning-managers",
    text: "Name a manager who has won the Premier League",
    answers: [
      a("Alex Ferguson", 0.34, "ferguson", "sir alex", "sir alex ferguson", "fergie"),
      a("Pep Guardiola", 0.2, "guardiola", "pep"),
      a("Arsène Wenger", 0.12, "wenger", "arsene wenger"),
      a("José Mourinho", 0.1, "mourinho", "jose mourinho"),
      a("Jürgen Klopp", 0.08, "klopp", "jurgen klopp"),
      a("Claudio Ranieri", 0.05, "ranieri"),
      a("Carlo Ancelotti", 0.03, "ancelotti"),
      a("Antonio Conte", 0.03, "conte"),
      a("Roberto Mancini", 0.02, "mancini"),
      a("Arne Slot", 0.02, "slot"),
      a("Kenny Dalglish", 0.008, "dalglish", "king kenny"),
      a("Manuel Pellegrini", 0.008, "pellegrini"),
    ],
  },
  {
    id: "mock-italian-champions",
    text: "Name a club that has won the Italian top-flight title",
    answers: [
      a("Juventus", 0.3, "juve"),
      a("Inter Milan", 0.2, "inter", "internazionale"),
      a("AC Milan", 0.18, "ac milan"), // "Milan" alone is ambiguous here (AC or Inter)
      a("Napoli", 0.1),
      a("Roma", 0.06, "as roma"),
      a("Lazio", 0.05),
      a("Torino", 0.02),
      a("Bologna", 0.015),
      a("Fiorentina", 0.015),
      a("Sampdoria", 0.012),
      a("Hellas Verona", 0.01, "verona"),
      a("Cagliari", 0.01),
      a("Genoa", 0.005),
      a("Pro Vercelli", 0.003),
      a("Casale", 0.001),
    ],
  },
];

/** Mock matcher normaliser (shared with the reveal search; see ./normalize). */
export const mockNormalize = normalizeName;

function tierForShare(share: number): Tier {
  if (share > 0.2) return "tap-in";
  if (share >= 0.1) return "header";
  if (share >= 0.05) return "worldie";
  if (share >= 0.01) return "hidden-gem";
  return "ball-knowledge";
}

/** Mirrors lib/scoring.ts: fixed points per tier (10/40/65/85/100). */
const pointsForShare = (share: number) => TIER_POINTS[tierForShare(share)];

type MatchResult = { hit: MockAnswer } | { hit: null; reason: AnswerRejectReason; candidates?: string[] };

function exactMatch(prompt: MockPrompt, n: string): MockAnswer | undefined {
  return prompt.answers.find(
    (ans) => mockNormalize(ans.name) === n || ans.aliases?.some((al) => mockNormalize(al) === n),
  );
}

function matchAnswer(prompts: readonly MockPrompt[], prompt: MockPrompt, input: string): MatchResult {
  const n = mockNormalize(input);
  const exact = n ? exactMatch(prompt, n) : undefined;
  if (exact) return { hit: exact };
  // Surname match ("figo" style) as a small fuzzy fallback; several = ambiguous.
  const bySurname = prompt.answers.filter((ans) => mockNormalize(ans.name).split(" ").at(-1) === n);
  if (bySurname.length === 1) return { hit: bySurname[0] };
  if (bySurname.length > 1) {
    const candidates = [...bySurname].sort((x, y) => y.share - x.share).slice(0, 4).map((a) => a.name);
    return { hit: null, reason: "ambiguous", candidates };
  }
  const known = prompts.some((p) => p !== prompt && exactMatch(p, n));
  return { hit: null, reason: known ? "not-in-answer-set" : "unrecognized" };
}

interface Scored {
  name: string;
  share: number;
}

interface MockState {
  date: IsoDate;
  playId: string;
  starts: Record<string, number>;
  scored: Record<string, Scored>;
  tried: Record<string, string[]>;
  result: PlayResult | null;
}

export interface MockStorage {
  get(): MockState | null;
  set(state: MockState): void;
}

export interface MockOptions {
  now?: () => number;
  today?: () => IsoDate;
  storage?: MockStorage | null;
  /** Artificial latency in ms (default 0). */
  latencyMs?: number;
  prompts?: readonly MockPrompt[];
}

const STORAGE_KEY = "bk:mock-state";

function localStorageAdapter(): MockStorage | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
  } catch {
    return null;
  }
  return {
    get() {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        return raw ? (JSON.parse(raw) as MockState) : null;
      } catch {
        return null;
      }
    },
    set(state) {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        // ignore
      }
    },
  };
}

function randomId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `mock-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }
}

export function createMockApi(opts: MockOptions = {}): GameApi {
  const now = opts.now ?? (() => Date.now());
  const today = opts.today ?? (() => todayUtc(new Date(now())));
  const storage = opts.storage === undefined ? localStorageAdapter() : opts.storage;
  const prompts = opts.prompts ?? MOCK_PROMPTS;
  const limitMs = PROMPT_TIME_LIMIT_SECONDS * 1000;
  let state: MockState | null = storage?.get() ?? null;

  const delay = () =>
    opts.latencyMs ? new Promise<void>((r) => setTimeout(r, opts.latencyMs)) : Promise.resolve();

  function current(): MockState {
    const date = today();
    if (!state || state.date !== date) {
      state = { date, playId: randomId(), starts: {}, scored: {}, tried: {}, result: null };
      persist();
    }
    return state;
  }

  function persist() {
    if (state) storage?.set(state);
  }

  function requirePlay(playId: string, promptId?: string): { s: MockState; prompt?: MockPrompt } {
    const s = current();
    if (playId !== s.playId) throw new ApiRequestError(400, "bad_request", "Unknown play");
    if (s.result) throw new ApiRequestError(409, "already_finished", "Play already finished");
    if (promptId === undefined) return { s };
    const prompt = prompts.find((p) => p.id === promptId);
    if (!prompt) throw new ApiRequestError(400, "bad_request", "Prompt is not in this daily");
    return { s, prompt };
  }

  const msRemaining = (s: MockState, promptId: string) =>
    Math.max(0, s.starts[promptId] + limitMs - now());

  function buildResult(s: MockState): PlayResult {
    const results: PromptResult[] = prompts.map((p, i) => {
      const hit = s.scored[p.id];
      return {
        promptId: p.id,
        position: i + 1,
        text: p.text,
        correct: Boolean(hit),
        canonicalName: hit?.name ?? null,
        points: hit ? pointsForShare(hit.share) : 0,
        tier: hit ? tierForShare(hit.share) : null,
        share: hit?.share ?? null,
      };
    });
    return {
      playId: s.playId,
      date: s.date,
      totalScore: results.reduce((sum, r) => sum + r.points, 0),
      results,
      final: false,
    };
  }

  return {
    async daily(): Promise<DailyResponse> {
      await delay();
      const s = current();
      const list: DailyPrompt[] = prompts.map((p, i) => ({
        id: p.id,
        text: p.text,
        position: i + 1,
        timeLimitSeconds: PROMPT_TIME_LIMIT_SECONDS,
      }));
      const progress: PromptProgress[] = prompts.map((p, i) => {
        const hit = s.scored[p.id];
        const attempts = (s.tried[p.id]?.length ?? 0) + (hit ? 1 : 0);
        const base = { promptId: p.id, position: i + 1, attempts };
        if (hit) {
          return {
            ...base,
            status: "scored",
            points: pointsForShare(hit.share),
            tier: tierForShare(hit.share),
            canonicalName: hit.name,
            msRemaining: null,
          };
        }
        const started = s.starts[p.id];
        const left = started === undefined ? null : Math.max(0, started + limitMs - now());
        const status = left === null ? "unstarted" : left === 0 || s.result ? "missed" : "active";
        return { ...base, status, points: 0, tier: null, canonicalName: null, msRemaining: status === "active" ? left : null };
      });
      return { date: s.date, playId: s.playId, prompts: list, finished: s.result !== null, progress };
    },

    async start({ playId, promptId }) {
      await delay();
      const { s } = requirePlay(playId, promptId);
      s.starts[promptId] ??= now();
      persist();
      return {
        promptId,
        startedAt: new Date(s.starts[promptId]).toISOString(),
        msRemaining: msRemaining(s, promptId),
      };
    },

    async answer({ playId, promptId, input }): Promise<AnswerResponse> {
      await delay();
      const { s, prompt } = requirePlay(playId, promptId);
      s.starts[promptId] ??= now();
      const remaining = msRemaining(s, promptId);
      if (now() > s.starts[promptId] + limitMs + TIMER_GRACE_MS) {
        persist();
        return { correct: false, timedOut: true, points: 0, tier: null, msRemaining: 0 };
      }
      if (s.scored[promptId]) {
        return { correct: false, alreadyUsed: true, points: 0, tier: null, msRemaining: remaining };
      }
      const match = matchAnswer(prompts, prompt!, input);
      const hit = match.hit;
      if (hit) {
        s.scored[promptId] = { name: hit.name, share: hit.share };
        persist();
        return {
          correct: true,
          canonicalName: hit.name,
          points: pointsForShare(hit.share),
          tier: tierForShare(hit.share),
          msRemaining: remaining,
        };
      }
      const key = mockNormalize(input);
      const tried = (s.tried[promptId] ??= []);
      const repeated = tried.includes(key);
      if (!repeated) tried.push(key);
      persist();
      return {
        correct: false,
        ...(repeated
          ? { alreadyUsed: true }
          : {
              reason: "reason" in match ? match.reason : "unrecognized",
              ...("candidates" in match && match.candidates ? { candidates: match.candidates } : {}),
            }),
        points: 0,
        tier: null,
        msRemaining: remaining,
      };
    },

    async finish({ playId }) {
      await delay();
      const s = current();
      if (playId !== s.playId) throw new ApiRequestError(400, "bad_request", "Unknown play");
      s.result ??= buildResult(s);
      persist();
      return s.result;
    },

    async reveal(date, promptId): Promise<RevealResponse> {
      await delay();
      const s = current();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > s.date) {
        throw new ApiRequestError(400, "bad_request", "Bad date");
      }
      const index = prompts.findIndex((p) => p.id === promptId);
      if (index < 0) throw new ApiRequestError(404, "not_found", "Prompt not scheduled on that date");
      const isToday = date === s.date;
      if (isToday && !s.result) {
        throw new ApiRequestError(403, "not_revealed", "Finish today's play to see every answer");
      }
      const prompt = prompts[index];
      const yours = isToday ? s.scored[promptId] : undefined;
      const answers: RevealAnswer[] = prompt.answers
        .map((ans) => ({
          entityId: mockEntityId(ans.name),
          canonicalName: ans.name,
          tier: tierForShare(ans.share),
          points: pointsForShare(ans.share),
          share: ans.share,
          count: mockCount(ans.share),
        }))
        .sort((x, y) => y.points - x.points || x.canonicalName.localeCompare(y.canonicalName));
      return {
        date,
        promptId,
        position: index + 1,
        text: prompt.text,
        final: !isToday,
        totalAnswers: answers.reduce((sum, ans) => sum + ans.count, 0),
        yourEntityId: yours ? mockEntityId(yours.name) : null,
        answers,
      };
    },

    async results(date): Promise<DailyResultsResponse> {
      await delay();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        throw new ApiRequestError(400, "bad_request", "Bad date");
      }
      const s = current();
      const play = s.date === date ? s.result : null;
      const reveal = play !== null || date < s.date;
      return {
        date,
        final: false,
        play,
        prompts: prompts.map((p, i) => ({
          promptId: p.id,
          position: i + 1,
          text: p.text,
          totalAnswers: 1000 + p.answers.length * 37,
          topAnswers: reveal
            ? [...p.answers]
                .sort((x, y) => y.share - x.share)
                .slice(0, 5)
                .map<PromptAnswerStat>((ans) => ({
                  canonicalName: ans.name,
                  share: ans.share,
                  tier: tierForShare(ans.share),
                }))
            : [],
        })),
      };
    },
  };
}

/** Stable mock entity id for an answer name. */
export function mockEntityId(name: string): string {
  return `mock:${normalizeName(name).replace(/ /g, "-")}`;
}

/**
 * Invented "real player" counts for the reveal: proportional to share, with the
 * very rarest answers still unfound (count 0) so the UI can tease them.
 */
export function mockCount(share: number): number {
  return share < 0.005 ? 0 : Math.max(1, Math.round(share * 1200));
}

let shared: GameApi | null = null;

/** Shared browser mock instance (persists to localStorage). */
export function getMockApi(): GameApi {
  shared ??= createMockApi({ latencyMs: 120 });
  return shared;
}
