import type { ApiError } from "../types";

/** A failure with an HTTP status and an ApiError code (see docs/API.md). */
export class GameError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiError["code"],
    message: string,
  ) {
    super(message);
    this.name = "GameError";
  }

  toBody(): ApiError {
    return { error: this.message, code: this.code };
  }
}

export const badRequest = (message: string) => new GameError(400, "bad_request", message);
export const alreadyFinished = (message = "This daily is already finished") =>
  new GameError(409, "already_finished", message);
export const noDaily = (message = "No daily is scheduled for this date") =>
  new GameError(404, "no_daily", message);
export const rateLimited = (message: string) => new GameError(429, "rate_limited", message);
export const unauthorized = (message = "Unauthorized") =>
  new GameError(401, "unauthorized", message);
export const notFound = (message = "Not found") => new GameError(404, "not_found", message);
export const notRevealed = (message = "Answers are revealed once you finish this daily") =>
  new GameError(403, "not_revealed", message);
