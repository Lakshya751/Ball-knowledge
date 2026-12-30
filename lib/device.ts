/**
 * Anonymous device id (cookie). OWNER: Backend agent. SERVER ONLY.
 *
 * The id lives in the httpOnly cookie `bk_device` (one year). It is created by
 * GET /api/daily when missing (or malformed); other routes only read it.
 */
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";

export const DEVICE_COOKIE = "bk_device";
/** One year. */
export const DEVICE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

const DEVICE_ID_RE = /^[A-Za-z0-9-]{16,64}$/;

export function isValidDeviceId(value: string | undefined | null): value is string {
  return typeof value === "string" && DEVICE_ID_RE.test(value);
}

export function newDeviceId(): string {
  return randomUUID();
}

export const deviceCookieOptions = () =>
  ({
    httpOnly: true,
    sameSite: "lax",
    // Secure on the live site; off for the local `npm run preview` build (http://localhost).
    secure: process.env.NODE_ENV === "production" && process.env.NEXT_PUBLIC_ENABLE_TEST_MODE !== "1",
    path: "/",
    maxAge: DEVICE_COOKIE_MAX_AGE,
  }) as const;

/** Reads the device id from the request cookies (null if missing or malformed). */
export async function readDeviceId(): Promise<string | null> {
  const value = (await cookies()).get(DEVICE_COOKIE)?.value;
  return isValidDeviceId(value) ? value : null;
}

/** Reads the device id, creating and setting the cookie if needed (Route Handlers only). */
export async function getOrCreateDeviceId(): Promise<string> {
  const store = await cookies();
  const existing = store.get(DEVICE_COOKIE)?.value;
  if (isValidDeviceId(existing)) return existing;
  const id = newDeviceId();
  store.set(DEVICE_COOKIE, id, deviceCookieOptions());
  return id;
}
