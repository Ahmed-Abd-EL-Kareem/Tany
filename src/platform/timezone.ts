/**
 * Timezone validation and local day-boundary calculation helpers.
 */

export function isValidIanaTimezone(timezone: unknown): boolean {
  if (!timezone || typeof timezone !== 'string') return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

function getLocalTimestampAtInstant(date: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hour12: false,
  }).formatToParts(date);

  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;
  let second = 0;

  for (const part of parts) {
    if (part.type === 'year') year = parseInt(part.value, 10);
    if (part.type === 'month') month = parseInt(part.value, 10);
    if (part.type === 'day') day = parseInt(part.value, 10);
    if (part.type === 'hour') hour = parseInt(part.value, 10) % 24;
    if (part.type === 'minute') minute = parseInt(part.value, 10);
    if (part.type === 'second') second = parseInt(part.value, 10);
  }

  return Date.UTC(year, month - 1, day, hour, minute, second);
}

/**
 * Calculates the UTC Date corresponding to 00:00:00 (midnight) in the given IANA timezone.
 * Defaults to 'Africa/Cairo' if timezone is missing or invalid.
 */
export function getStartOfDayInTimezone(
  timezone: string = 'Africa/Cairo',
  now: Date = new Date(),
): Date {
  const validTimezone = isValidIanaTimezone(timezone) ? timezone : 'Africa/Cairo';

  // Format current date in target timezone as YYYY-MM-DD
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: validTimezone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(now);

  let year = 0;
  let month = 0;
  let day = 0;
  for (const part of parts) {
    if (part.type === 'year') year = parseInt(part.value, 10);
    if (part.type === 'month') month = parseInt(part.value, 10);
    if (part.type === 'day') day = parseInt(part.value, 10);
  }

  const targetLocalMidnight = Date.UTC(year, month - 1, day, 0, 0, 0);

  // Initial estimate: calculate timezone offset for the calendar date
  const approxUtc = new Date(targetLocalMidnight);
  const offsetMs = getLocalTimestampAtInstant(approxUtc, validTimezone) - approxUtc.getTime();
  let resultTime = targetLocalMidnight - offsetMs;

  // Refine for exact boundary (handles DST transitions)
  const localAtResult = getLocalTimestampAtInstant(new Date(resultTime), validTimezone);
  const diff = localAtResult - targetLocalMidnight;
  if (diff !== 0) {
    resultTime -= diff;
  }

  return new Date(resultTime);
}
