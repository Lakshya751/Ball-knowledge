// OWNER: Backend agent. End-of-day job: refresh answer counts and finalize the
// previous UTC day's scores. Called by Vercel Cron (GET with
// `Authorization: Bearer $CRON_SECRET`). Optional `?date=YYYY-MM-DD` re-runs a
// specific past day (idempotent).
import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { isIsoDate, todayUtc } from "@/lib/date";
import { badRequest, unauthorized } from "@/lib/game/errors";
import { handle, json } from "@/lib/game/http";
import { previousUtcDate, recomputeDay } from "@/lib/game/service";
import { getRepository } from "@/lib/repo";

export const maxDuration = 300;

function authorized(header: string | null, secret: string | undefined): boolean {
  if (!secret || !header) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(header);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export async function GET(request: NextRequest) {
  // Request-time reads stay outside handle() (see app/api/daily/route.ts).
  const authHeader = request.headers.get("authorization");
  const dateParam = new URL(request.url).searchParams.get("date");
  return handle(async () => {
    if (!authorized(authHeader, process.env.CRON_SECRET)) throw unauthorized();
    const now = new Date();
    const date = dateParam ?? previousUtcDate(now);
    if (!isIsoDate(date)) throw badRequest("date must be YYYY-MM-DD");
    if (date >= todayUtc(now)) throw badRequest("Only past days can be finalized");
    return json(await recomputeDay(getRepository(), date, now));
  });
}
