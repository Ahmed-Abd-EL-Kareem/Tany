/**
 * Timezone validation and local day-boundary calculation helpers.
 */

export function isValidIanaTimezone(timezone: string): boolean {
  if (!timezone || typeof timezone !== 'string') return false;
  if (timezone === 'UTC' || timezone === 'GMT' || timezone === 'Etc/UTC') return true;
  try {
    return Intl.supportedValuesOf('timeZone').includes(timezone);
  } catch {
    return false;
  }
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
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: validTimezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  const localDateStr = formatter.format(now);
  const [yearStr, monthStr, dayStr] = localDateStr.split('-');
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);
  const day = parseInt(dayStr, 10);

  // Approximate UTC midnight for the local calendar date
  const approxUtc = new Date(Date.UTC(year, month - 1, day, 0, 0, 0));

  // Determine timezone offset for this exact local date by formatting approxUtc in target timezone
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: validTimezone,
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hour12: false,
  }).formatToParts(approxUtc);

  let localHour = 0;
  let localMinute = 0;
  for (const part of parts) {
    if (part.type === 'hour') localHour = parseInt(part.value, 10) % 24;
    if (part.type === 'minute') localMinute = parseInt(part.value, 10);
  }

  const offsetMinutes = localHour * 60 + localMinute;
  return new Date(approxUtc.getTime() - offsetMinutes * 60 * 1000);
}
