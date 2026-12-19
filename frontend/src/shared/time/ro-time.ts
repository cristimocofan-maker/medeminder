/**
 * MED-TZ-003: ora României peste tot în interfață.
 *
 * Baza de date și API-ul lucrează în UTC; afișarea și cheile de zi se fac mereu în ora
 * României, indiferent de fusul setat pe telefon/calculator (personalul poate avea dispozitivul
 * pe alt fus orar, iar orele trebuie să fie aceleași pentru toți).
 */

export const RO_TIME_ZONE = "Europe/Bucharest";

/** Cheia zilei românești: `YYYY-MM-DD`. */
export const roDateKey = (value: string | number | Date): string =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: RO_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));

/** Ora românească scurtă: `HH:mm`. */
export const roTimeKey = (value: string | number | Date): string =>
  new Intl.DateTimeFormat("ro-RO", {
    timeZone: RO_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));

/** Ziua săptămînii în România: 1 = luni … 7 = duminică. */
export const roIsoWeekday = (value: string | number | Date): number => {
  const key = roDateKey(value);
  const [year, month, day] = key.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();

  return weekday === 0 ? 7 : weekday;
};

/** Offset-ul României față de UTC (ms) la un moment dat (120 min iarna, 180 vara). */
const roOffsetMs = (instantMs: number): number => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: RO_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(new Date(instantMs));
  const read = (type: string): number => Number(parts.find((part) => part.type === type)?.value ?? 0);
  const asUtc = Date.UTC(read("year"), read("month") - 1, read("day"), read("hour") % 24, read("minute"), read("second"));

  return asUtc - Math.floor(instantMs / 1000) * 1000;
};

/** Miezul nopții în România pentru ziua din care face parte momentul dat. */
export const roStartOfDay = (value: string | number | Date): Date => {
  const [year, month, day] = roDateKey(value).split("-").map(Number);
  const naive = Date.UTC(year, month - 1, day);
  const first = naive - roOffsetMs(naive);
  const second = naive - roOffsetMs(first);

  // `second` este chiar momentul UTC al miezului nopții românesc (nu se scade încă o dată!).
  return new Date(second);
};

/**
 * Adună/scade zile calendaristice românești. Se socotește pe cheia zilei (nu pe milisecunde),
 * ca trecerea la ora de iarnă (ziua de 25 de ore) să nu întoarcă aceeași zi.
 */
export const roAddDays = (value: string | number | Date, days: number): Date => {
  const [year, month, day] = roDateKey(value).split("-").map(Number);

  return roStartOfDay(Date.UTC(year, month - 1, day + days));
};

/** Ora României („HH:mm”, opțional cu secunde) → momentul UTC, în milisecunde. */
export const roWallClockToMs = (dateIso: string, time: string): number => {
  const [year, month, day] = dateIso.split("-").map(Number);
  const [hour, minute, second] = time.split(":").map(Number);
  const naive = Date.UTC(year, month - 1, day, hour, minute, Number.isFinite(second) ? second : 0);
  const first = naive - roOffsetMs(naive);

  return naive - roOffsetMs(first);
};

/** Momentul dat ca valoare pentru `<input type="datetime-local">`, în ora României: `YYYY-MM-DDTHH:mm`. */
export const roLocalInputValue = (value: string | number | Date): string =>
  `${roDateKey(value)}T${roTimeKey(value)}`;

/** `YYYY-MM-DDTHH:mm` (ora României) → ISO UTC, exact cum așteaptă API-ul. */
export const roLocalInputToIso = (localValue: string): string => {
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2}))?/.exec(localValue.trim());

  if (match === null) {
    return new Date(localValue).toISOString();
  }

  const ora = match[3] === undefined ? match[2] : `${match[2]}:${match[3]}`;

  return new Date(roWallClockToMs(match[1], ora)).toISOString();
};
