/**
 * Anonymous device id (cookie). OWNER: Backend agent.
 * TODO(backend): read/set the cookie via `cookies()` from "next/headers" in route handlers.
 */
export const DEVICE_COOKIE = "bk_device";
/** One year. */
export const DEVICE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
