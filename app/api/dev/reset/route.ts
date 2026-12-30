// LOCAL TESTING ONLY. Disabled (404) in production builds unless the build was
// made with NEXT_PUBLIC_ENABLE_TEST_MODE=1 (used by `npm run preview` locally).
// Never set that variable on Vercel.
//
// POST /api/dev/reset -> gives this browser a fresh device id (so it can play
// again today) and, with the memory backend, rotates to the next seeded day's
// 7 prompts.
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { DEVICE_COOKIE, deviceCookieOptions, newDeviceId } from "@/lib/device";
import { getRepository } from "@/lib/repo";

export async function POST() {
  if (process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_ENABLE_TEST_MODE !== "1") {
    return NextResponse.json({ error: { code: "not_found", message: "Not found" } }, { status: 404 });
  }
  const store = await cookies();
  store.set(DEVICE_COOKIE, newDeviceId(), deviceCookieOptions());
  const repo = getRepository() as { advancePracticeRound?: () => number };
  const round = repo.advancePracticeRound?.() ?? 0;
  return NextResponse.json({ ok: true, round });
}
