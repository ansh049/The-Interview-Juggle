export const DISPLAY_TIMEZONE = "Asia/Kolkata";
export const DEFAULT_DEMO_CLOCK_ISO = "2026-12-10T06:30:00.000Z"; // Thu 2026-12-10 12:00:00 IST

export interface Clock {
  now(): Date;
  nowMs(): number;
  nowIso(): string;
}

export class FixedClock implements Clock {
  private readonly instantMs: number;

  constructor(isoOrDate: string | Date = DEFAULT_DEMO_CLOCK_ISO) {
    const ms = typeof isoOrDate === "string" ? Date.parse(isoOrDate) : isoOrDate.getTime();
    if (!Number.isFinite(ms)) {
      throw new Error(`Invalid FixedClock timestamp: ${String(isoOrDate)}`);
    }
    this.instantMs = ms;
  }

  now(): Date {
    return new Date(this.instantMs);
  }

  nowMs(): number {
    return this.instantMs;
  }

  nowIso(): string {
    return new Date(this.instantMs).toISOString();
  }
}

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }

  nowMs(): number {
    return Date.now();
  }

  nowIso(): string {
    return new Date().toISOString();
  }
}

export function createClockFromEnv(): Clock {
  const ref = process.env.REFERENCE_CLOCK_ISO?.trim();
  if (ref) {
    return new FixedClock(ref);
  }
  return new SystemClock();
}

export function addHoursIso(baseIso: string, hours: number): string {
  const ms = Date.parse(baseIso);
  if (!Number.isFinite(ms)) {
    throw new Error(`Invalid ISO timestamp: ${baseIso}`);
  }
  return new Date(ms + hours * 60 * 60 * 1000).toISOString();
}

/**
 * Converts an IST local date+time (`YYYY-MM-DD`, `HH:mm`) into a UTC ISO string.
 * Asia/Kolkata has no DST and is permanently UTC+05:30.
 */
export function istToUtcIso(dateYmd: string, timeHm: string): string {
  const iso = `${dateYmd}T${timeHm}:00+05:30`;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid IST date/time: ${dateYmd} ${timeHm}`);
  }
  return new Date(parsed).toISOString();
}

export function formatIstDateTime(utcIso: string): string {
  const date = new Date(utcIso);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid UTC ISO timestamp: ${utcIso}`);
  }
  const formatter = new Intl.DateTimeFormat("en-IN", {
    timeZone: DISPLAY_TIMEZONE,
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `${formatter.format(date)} IST`;
}

export function getIstDateKey(utcIso: string): string {
  const ms = Date.parse(utcIso) + 5.5 * 60 * 60 * 1000;
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Returns [mondayStartUtcIso, sundayEndUtcIso] in UTC covering the Monday-Sunday
 * week in Asia/Kolkata containing `clock.now()`.
 */
export function getIstWeekBounds(clock: Clock): { startUtc: string; endUtc: string } {
  const istShifted = new Date(clock.nowMs() + 5.5 * 60 * 60 * 1000);
  const dayOfWeek = istShifted.getUTCDay(); // 0=Sun..6=Sat in IST
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const mondayIst = new Date(
    Date.UTC(
      istShifted.getUTCFullYear(),
      istShifted.getUTCMonth(),
      istShifted.getUTCDate() + diffToMonday,
      0,
      0,
      0,
      0,
    ),
  );
  const sundayEndIst = new Date(mondayIst.getTime() + 7 * 24 * 60 * 60 * 1000 - 1);
  return {
    startUtc: new Date(mondayIst.getTime() - 5.5 * 60 * 60 * 1000).toISOString(),
    endUtc: new Date(sundayEndIst.getTime() - 5.5 * 60 * 60 * 1000).toISOString(),
  };
}
