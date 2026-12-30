/**
 * Typed browser client for the Ball Knowledge API (contract: docs/API.md).
 *
 * Client-side code: may import ONLY types (and plain constants) from lib/types.ts.
 * Never import lib/repo, lib/matching or lib/scoring from here.
 *
 * Mock switch:
 *   - NEXT_PUBLIC_USE_MOCK_API=1   -> always use the in-browser mock (lib/client/mock.ts)
 *   - any real route answers 501   -> switch to the mock for the rest of the session
 * The mock is loaded with a dynamic import so it is code-split out of the main bundle.
 */
import type {
  AnswerRequest,
  AnswerResponse,
  ApiError,
  DailyResponse,
  DailyResultsResponse,
  FinishRequest,
  IsoDate,
  PlayResult,
  RevealResponse,
  StartPromptRequest,
  StartPromptResponse,
} from "@/lib/types";

export interface GameApi {
  daily(): Promise<DailyResponse>;
  start(req: StartPromptRequest): Promise<StartPromptResponse>;
  answer(req: AnswerRequest): Promise<AnswerResponse>;
  finish(req: FinishRequest): Promise<PlayResult>;
  results(date: IsoDate): Promise<DailyResultsResponse>;
  /** Every accepted answer for one prompt (403 not_revealed until the play is finished). */
  reveal(date: IsoDate, promptId: string): Promise<RevealResponse>;
}

export type ApiErrorCode = ApiError["code"] | "not_implemented" | "network";

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  constructor(status: number, code: ApiErrorCode, message: string) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = code;
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

async function request<T>(fetchImpl: FetchLike, url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      ...init,
      cache: "no-store",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
    });
  } catch (err) {
    throw new ApiRequestError(0, "network", err instanceof Error ? err.message : "Network error");
  }
  if (res.status === 501) {
    throw new ApiRequestError(501, "not_implemented", "API route not implemented yet");
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // Non-JSON body; handled below.
  }
  if (!res.ok) {
    if (res.status === 404 && body === null) {
      // A route that doesn't exist yet (Next's HTML 404), not an ApiError.
      throw new ApiRequestError(404, "not_implemented", "API route not found");
    }
    const err = (body ?? {}) as Partial<ApiError>;
    throw new ApiRequestError(res.status, err.code ?? "internal", err.error ?? `HTTP ${res.status}`);
  }
  return body as T;
}

/** Plain HTTP implementation that follows docs/API.md exactly. */
export function createHttpApi(
  fetchImpl: FetchLike = (input, init) => fetch(input, init),
  baseUrl = "",
): GameApi {
  const post = <T,>(path: string, body: unknown) =>
    request<T>(fetchImpl, `${baseUrl}${path}`, { method: "POST", body: JSON.stringify(body) });
  return {
    daily: () => request<DailyResponse>(fetchImpl, `${baseUrl}/api/daily`),
    start: (req) => post<StartPromptResponse>("/api/start", req),
    answer: (req) => post<AnswerResponse>("/api/answer", req),
    finish: (req) => post<PlayResult>("/api/finish", req),
    results: (date) =>
      request<DailyResultsResponse>(fetchImpl, `${baseUrl}/api/results/${encodeURIComponent(date)}`),
    reveal: (date, promptId) =>
      request<RevealResponse>(
        fetchImpl,
        `${baseUrl}/api/reveal/${encodeURIComponent(date)}/${encodeURIComponent(promptId)}`,
      ),
  };
}

export interface CreateGameApiOptions {
  /** Force the mock (defaults to NEXT_PUBLIC_USE_MOCK_API === "1"). */
  useMock?: boolean;
  /** Real API implementation (defaults to createHttpApi()). */
  http?: GameApi;
  /** Lazily provides the mock (defaults to a dynamic import of ./mock). */
  loadMock?: () => Promise<GameApi>;
  /** Called once when the client falls back to the mock. */
  onFallback?: () => void;
}

export type SwitchingGameApi = GameApi & { isMock(): boolean };

const defaultLoadMock = async (): Promise<GameApi> => (await import("./mock")).getMockApi();

/**
 * API that uses the real routes and transparently falls back to the mock when
 * NEXT_PUBLIC_USE_MOCK_API=1 or when a route is not implemented (501, or a
 * missing route) BEFORE any real call has succeeded. Once it falls back it stays
 * on the mock; once a real call has succeeded it stays on the real API (a later
 * "not implemented" is surfaced as an error), so a play never mixes backends.
 */
export function createGameApi(opts: CreateGameApiOptions = {}): SwitchingGameApi {
  const http = opts.http ?? createHttpApi();
  const loadMock = opts.loadMock ?? defaultLoadMock;
  let mockMode = opts.useMock ?? process.env.NEXT_PUBLIC_USE_MOCK_API === "1";
  let mock: Promise<GameApi> | null = null;
  const getMock = () => (mock ??= loadMock());
  let realWorked = false;

  async function call<T>(invoke: (api: GameApi) => Promise<T>): Promise<T> {
    if (mockMode) return invoke(await getMock());
    try {
      const out = await invoke(http);
      realWorked = true;
      return out;
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === "not_implemented" && !realWorked) {
        if (!mockMode) {
          mockMode = true;
          opts.onFallback?.();
        }
        return invoke(await getMock());
      }
      throw err;
    }
  }

  return {
    daily: () => call((api) => api.daily()),
    start: (req) => call((api) => api.start(req)),
    answer: (req) => call((api) => api.answer(req)),
    finish: (req) => call((api) => api.finish(req)),
    results: (date) => call((api) => api.results(date)),
    reveal: (date, promptId) => call((api) => api.reveal(date, promptId)),
    isMock: () => mockMode,
  };
}

let singleton: SwitchingGameApi | null = null;

/** Shared API instance for the browser. */
export function getGameApi(): SwitchingGameApi {
  singleton ??= createGameApi({
    onFallback: () =>
      console.info("[ball-knowledge] API returned 501 (not implemented); using the mock API."),
  });
  return singleton;
}
