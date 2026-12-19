/**
 * MED-SCHED-REC-001: recurenta programului medicului.
 *
 * Sursa cererii (utilizator, 19.12.2026):
 *   „la dr tr severin, are program luni pe 21 din 2 in 2 saptamani. cum putem afisa asta la
 *    program, ca este posibil sa apara aceasta situatie si la alte locatii sau alti medici”
 *   „la poiana mare 1 zi / luna”
 *
 * Modelul are trei feluri de program, toate in acelasi rand din `doctor_schedules`:
 *   - saptamanal  : recurrence_weeks = 1, recurrence_month_week = NULL  (comportamentul vechi)
 *   - la N saptamani: recurrence_weeks = N (2..12) + recurrence_anchor_date (o aparitie reala)
 *   - lunar       : recurrence_month_week = 1..4 (a N-a <zi> din luna) sau 5 (ultima <zi> din luna)
 *
 * Toate datele sunt date locale „YYYY-MM-DD” ale clinicii (fara ora si fara fus orar).
 */

export interface ScheduleRecurrenceFields {
  weekday: number;
  is_active?: boolean;
  recurrence_weeks?: number | null;
  recurrence_anchor_date?: string | Date | null;
  recurrence_month_week?: number | null;
  /** „HH:MM” — necesare pentru regula de distanță între două locații în aceeași zi. */
  start_time?: string | null;
  end_time?: string | null;
}

/** Ziua saptamanii ISO (1 = luni … 7 = duminica), ca `doctor_schedules.weekday`. */
export const isoWeekdayOfIsoDate = (dateIso: string): number => {
  const zi = new Date(`${dateIso}T00:00:00Z`).getUTCDay();

  return zi === 0 ? 7 : zi;
};

/** Diferenta in zile intre doua date locale „YYYY-MM-DD” (toIso - fromIso). */
export const dayDiffIso = (fromIso: string, toIso: string): number =>
  Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);

export const addDaysIso = (dateIso: string, days: number): string =>
  new Date(Date.parse(`${dateIso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** „YYYY-MM-DD” dintr-un text sau dintr-un Date venit din baza. */
export const normalizeAnchorDate = (value: string | Date | null | undefined): string | null => {
  if (value === null || value === undefined) {
    return null;
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }

  const text = String(value).trim();

  if (text === "") {
    return null;
  }

  const rezultat = text.slice(0, 10);

  return /^\d{4}-\d{2}-\d{2}$/.test(rezultat) ? rezultat : null;
};

/** Este `dateIso` ultima aparitie a zilei ei saptamanii din luna? (ex. ultima luni din luna) */
export const isLastWeekdayOfMonthIso = (dateIso: string): boolean => {
  const zi = new Date(`${dateIso}T00:00:00Z`);

  return zi.getUTCMonth() !== new Date(zi.getTime() + 7 * 86_400_000).getUTCMonth();
};

const greutateWeeks = (schedule: ScheduleRecurrenceFields): number => {
  const weeks = Number(schedule.recurrence_weeks ?? 1);

  return Number.isInteger(weeks) && weeks >= 1 ? weeks : 1;
};

const lunaSa = (schedule: ScheduleRecurrenceFields): number | null => {
  const luna = schedule.recurrence_month_week;

  if (luna === null || luna === undefined) {
    return null;
  }

  const numar = Number(luna);

  return Number.isInteger(numar) && numar >= 1 && numar <= 5 ? numar : null;
};

/**
 * Aparitia programului in ziua ceruta.
 *
 * Ordinea regulilor:
 *   1. programul trebuie sa fie activ si ziua saptamanii sa corespunda;
 *   2. `recurrence_anchor_date`, daca exista, este data de la care programul se aplica
 *      (inainte de acea data => nu se aplica);
 *   3. regula lunara (daca exista);
 *   4. din N in N saptamani (cand N > 1, pornind de la `recurrence_anchor_date`).
 */
export const scheduleOccursOn = (schedule: ScheduleRecurrenceFields, dateIso: string): boolean => {
  if (schedule.is_active === false) {
    return false;
  }

  if (Number(schedule.weekday) !== isoWeekdayOfIsoDate(dateIso)) {
    return false;
  }

  const anchor = normalizeAnchorDate(schedule.recurrence_anchor_date);

  if (anchor !== null && dateIso < anchor) {
    return false;
  }

  const luna = lunaSa(schedule);

  if (luna !== null) {
    if (luna === 5) {
      return isLastWeekdayOfMonthIso(dateIso);
    }

    const ziDinLuna = Number(dateIso.slice(8, 10));

    return Math.ceil(ziDinLuna / 7) === luna;
  }

  const weeks = greutateWeeks(schedule);

  if (weeks <= 1 || anchor === null) {
    return true;
  }

  const diferenta = dayDiffIso(anchor, dateIso);

  if (diferenta < 0) {
    return false;
  }

  return Math.floor(diferenta / 7) % weeks === 0;
};

const gcd = (left: number, right: number): number => (right === 0 ? left : gcd(right, left % right));

const todayIso = (): string => new Date().toISOString().slice(0, 10);

const maxIso = (left: string, right: string): string => (left >= right ? left : right);

/** Orizontul de verificare pentru regulile lunare (4 ani acopera si anii bisecti). */
const MONTHLY_CONFLICT_HORIZON_DAYS = 4 * 366;

/**
 * MED-SCHED-REC-003: distanta minima intre doua programe ale aceluiasi medic, in ACEEASI zi, in
 * locatii diferite.
 *
 * Sursa (utilizator, 19.12.2026): „medicul trebuie sa poate avea programari in aceeasi zi in 2
 * locatii daca este un interval de 30 min intre ele”.
 */
export const MIXED_LOCATION_MIN_GAP_MINUTES = 30;

/** „HH:MM” → minute de la miezul noptii; null daca lipseste sau nu se poate citi. */
const minuteOfDay = (value: string | null | undefined): number | null => {
  if (value === null || value === undefined) {
    return null;
  }

  const potrivire = /^(\d{1,2}):(\d{2})/.exec(String(value).trim());

  if (potrivire === null) {
    return null;
  }

  return Number(potrivire[1]) * 60 + Number(potrivire[2]);
};

/**
 * Minutele libere intre doua intervale din aceeasi zi (programul care incepe mai devreme iese
 * primul). Negativ = intervalele se suprapun; null = lipsesc orele din cel putin un program.
 */
export const dailyGapMinutes = (
  left: ScheduleRecurrenceFields,
  right: ScheduleRecurrenceFields,
): number | null => {
  const startStanga = minuteOfDay(left.start_time);
  const endStanga = minuteOfDay(left.end_time);
  const startDreapta = minuteOfDay(right.start_time);
  const endDreapta = minuteOfDay(right.end_time);

  if (startStanga === null || endStanga === null || startDreapta === null || endDreapta === null) {
    return null;
  }

  return startStanga <= startDreapta ? startDreapta - endStanga : startStanga - endDreapta;
};

/**
 * true daca cele doua programe pot fi in aceeasi zi, in locatii diferite: intre ele raman cel
 * putin `minGapMinutes` minute (fara suprapunere).
 */
export const locationsSeparatedEnough = (
  left: ScheduleRecurrenceFields,
  right: ScheduleRecurrenceFields,
  minGapMinutes: number = MIXED_LOCATION_MIN_GAP_MINUTES,
): boolean => {
  const gap = dailyGapMinutes(left, right);

  return gap !== null && gap >= minGapMinutes;
};

/**
 * MED-SCHED-REC-002: prima zi calendaristica in care doua programe ale ACELUIASI medic (aceeasi
 * zi a saptamanii, locatii diferite) ar cadea simultan; null daca nu se suprapun.
 *
 * Surse (utilizator, 19.12.2026): „pot sa fie la aceleasi ore dar cu siguranta nu si in aceeasi zi”.
 *
 * MED-SCHED-REC-003 (utilizator, 19.12.2026): „medicul trebuie sa poate avea programari in aceeasi
 * zi in 2 locatii daca este un interval de 30 min intre ele” — daca intre intervale raman cel putin
 * 30 de minute, cele doua programe nu se considera in conflict.
 *
 * Pentru doua reguli pe saptamani (fara regula lunara) verificarea este exacta, matematica:
 * sirurile se intersecteaza daca diferenta dintre ancore (in saptamani) se imparte la cmmdc(N1, N2).
 * Cand apare o regula lunara, se cauta concret in urmatorii 4 ani (ex. „luni din 2 in 2 saptamani”
 * si „a doua luni din luna” se pot suprapune abia peste cateva luni).
 */
export const firstConflictDateIso = (
  left: ScheduleRecurrenceFields,
  right: ScheduleRecurrenceFields,
  fromIso: string = todayIso(),
): string | null => {
  if (Number(left.weekday) !== Number(right.weekday)) {
    return null;
  }

  if (left.is_active === false || right.is_active === false) {
    return null;
  }

  // aceeași zi în locații diferite este permisă dacă rămân cel puțin 30 de minute între programe
  if (locationsSeparatedEnough(left, right)) {
    return null;
  }

  const lunaStanga = lunaSa(left);
  const lunaDreapta = lunaSa(right);

  if (lunaStanga === null && lunaDreapta === null) {
    const weeksLeft = greutateWeeks(left);
    const weeksRight = greutateWeeks(right);
    const anchorLeft = normalizeAnchorDate(left.recurrence_anchor_date);
    const anchorRight = normalizeAnchorDate(right.recurrence_anchor_date);

    // „din N in N saptamani” fara data de start nu are aparitii (invalid) - nu se semnaleaza conflict
    if ((weeksLeft > 1 && anchorLeft === null) || (weeksRight > 1 && anchorRight === null)) {
      return null;
    }

    if (weeksLeft > 1 && weeksRight > 1) {
      const zile = Math.abs(dayDiffIso(anchorLeft as string, anchorRight as string));

      if (zile % 7 !== 0) {
        return null;
      }

      const saptamani = zile / 7;

      if (saptamani % gcd(weeksLeft, weeksRight) !== 0) {
        return null;
      }
    }

    // exista suprapuneri: caut prima zi concreta (cel putin una la fiecare 4 ani)
    let start = fromIso;

    if (anchorLeft !== null) {
      start = maxIso(start, anchorLeft);
    }

    if (anchorRight !== null) {
      start = maxIso(start, anchorRight);
    }

    for (let offset = 0; offset <= MONTHLY_CONFLICT_HORIZON_DAYS; offset += 1) {
      const candidat = addDaysIso(start, offset);

      if (scheduleOccursOn(left, candidat) && scheduleOccursOn(right, candidat)) {
        return candidat;
      }
    }

    return null;
  }

  // cel putin o regula lunara: verificare concreta, zi cu zi, pe 4 ani
  const anchorLeft = normalizeAnchorDate(left.recurrence_anchor_date);
  const anchorRight = normalizeAnchorDate(right.recurrence_anchor_date);
  let start = fromIso;

  if (anchorLeft !== null) {
    start = maxIso(start, anchorLeft);
  }

  if (anchorRight !== null) {
    start = maxIso(start, anchorRight);
  }

  for (let offset = 0; offset <= MONTHLY_CONFLICT_HORIZON_DAYS; offset += 1) {
    const candidat = addDaysIso(start, offset);

    if (scheduleOccursOn(left, candidat) && scheduleOccursOn(right, candidat)) {
      return candidat;
    }
  }

  return null;
};

/** true daca cele doua programe cad in aceeasi zi calendaristica (vezi `firstConflictDateIso`). */
export const schedulesConflict = (
  left: ScheduleRecurrenceFields,
  right: ScheduleRecurrenceFields,
  fromIso: string = todayIso(),
): boolean => firstConflictDateIso(left, right, fromIso) !== null;

const ZILE_RO = ["luni", "marți", "miercuri", "joi", "vineri", "sâmbătă", "duminică"];

/** Numele zilei saptamanii (1 = luni … 7 = duminica), pentru mesaje si interfata. */
export const weekdayNameRo = (weekday: number): string =>
  ZILE_RO[Math.max(0, Math.min(6, Number(weekday) - 1))] ?? `ziua ${weekday}`;

/** Formatare „DD.MM.YYYY” pentru textele afisate. */
const formatRoDate = (dateIso: string): string => {
  const [an, luna, zi] = dateIso.split("-");

  return `${zi}.${luna}.${an}`;
};

/** Textul pentru interfata si pentru agent: „în fiecare săptămână”, „la 2 săptămâni (din 21.12.2026)” … */
export const describeScheduleRecurrenceRo = (schedule: ScheduleRecurrenceFields): string => {
  const luna = lunaSa(schedule);
  const zi = weekdayNameRo(schedule.weekday);
  const anchor = normalizeAnchorDate(schedule.recurrence_anchor_date);
  const weeks = greutateWeeks(schedule);

  if (luna !== null) {
    const ordinale: Record<number, string> = {
      1: "prima",
      2: "a doua",
      3: "a treia",
      4: "a patra",
      5: "ultima",
    };
    const text = `lunar: ${ordinale[luna] ?? `a ${luna}-a`} ${zi} din lună`;

    return anchor === null ? text : `${text} (din ${formatRoDate(anchor)})`;
  }

  if (weeks <= 1) {
    return anchor === null
      ? "în fiecare săptămână"
      : `în fiecare săptămână (din ${formatRoDate(anchor)})`;
  }

  const text = `la fiecare ${weeks} săptămâni`;

  return anchor === null ? text : `${text} (din ${formatRoDate(anchor)})`;
};

/** Urmatoarea data (>= fromIso) in care programul se aplica, in urmatorii `horizonDays`; null daca nu pica. */
export const nextOccurrenceIso = (
  schedule: ScheduleRecurrenceFields,
  fromIso: string,
  horizonDays: number = 366,
): string | null => {
  for (let offset = 0; offset <= horizonDays; offset += 1) {
    const candidat = addDaysIso(fromIso, offset);

    if (scheduleOccursOn(schedule, candidat)) {
      return candidat;
    }
  }

  return null;
};
