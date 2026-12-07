import type { StoredLink } from "./store.ts";

export const EXPIRY_ERROR =
  'Provide a valid "expiresAt": an ISO 8601 date-time with a timezone offset, between 1 minute and 365 days from now.';
export const EXPIRED_ERROR = "Short link has expired.";

/** Static page: must never contain user-supplied content. */
export const EXPIRED_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Link expired · LinkShort</title>
</head>
<body>
  <h1>This short link has expired</h1>
  <p><a href="/">Go to LinkShort</a></p>
</body>
</html>
`;

const ISO_DATE_TIME =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{3}))?)?(Z|[+-]\d{2}:\d{2})$/;

const MIN_LIFETIME_MS = 60_000;
const MAX_LIFETIME_MS = 365 * 86_400_000;

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    return leap ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** Epoch milliseconds for a valid expiresAt string, otherwise undefined. */
export function parseExpiresAt(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined;
  const match = ISO_DATE_TIME.exec(value);
  if (!match) return undefined;

  const [year, month, day, hour, minute, second, millisecond] = match.slice(1, 8).map((part) => Number(part ?? 0));
  const zone = match[8];
  const offsetHour = zone === "Z" ? 0 : Number(zone.slice(1, 3));
  const offsetMinute = zone === "Z" ? 0 : Number(zone.slice(4, 6));

  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return undefined;
  if (hour > 23 || minute > 59 || second > 59 || offsetHour > 23 || offsetMinute > 59) return undefined;

  const sign = zone.startsWith("-") ? -1 : 1;
  const offsetMs = sign * (offsetHour * 60 + offsetMinute) * 60_000;
  return Date.UTC(year, month - 1, day, hour, minute, second, millisecond) - offsetMs;
}

/** Both ends inclusive. */
export function inExpiryWindow(ms: number, now: number): boolean {
  return ms >= now + MIN_LIFETIME_MS && ms <= now + MAX_LIFETIME_MS;
}

export function isExpired(link: StoredLink, now: number): boolean {
  return link.expiresAt !== undefined && now >= link.expiresAt;
}
