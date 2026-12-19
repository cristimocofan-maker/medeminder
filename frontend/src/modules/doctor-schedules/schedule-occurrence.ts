/**
 * MED-SCHED-REC-001: aceeasi regula de recurenta ca in backend
 * (`backend/src/modules/doctor-schedules/doctor-schedules.recurrence.ts`), folosita de grilele
 * de disponibilitate ca sa nu afiseze ore in zilele in care programul nu are loc.
 *
 * Sursa (utilizator, 19.12.2026): „la dr tr severin, are program luni pe 21 din 2 in 2 saptamani”;
 * „la poiana mare 1 zi / luna”.
 */

export interface ScheduleRecurrenceFields {
  weekday: number;
  is_active?: boolean;
  recurrence_weeks?: number | null;
  recurrence_anchor_date?: string | null;
  recurrence_month_week?: number | null;
}

export const isoWeekdayOfIsoDate = (dateIso: string): number => {
  const zi = new Date(`${dateIso}T00:00:00Z`).getUTCDay();

  return zi === 0 ? 7 : zi;
};

const dayDiffIso = (fromIso: string, toIso: string): number =>
  Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);

const isLastWeekdayOfMonthIso = (dateIso: string): boolean => {
  const zi = new Date(`${dateIso}T00:00:00Z`);

  return zi.getUTCMonth() !== new Date(zi.getTime() + 7 * 86_400_000).getUTCMonth();
};

const normalizeAnchor = (value: string | null | undefined): string | null => {
  if (value === null || value === undefined) {
    return null;
  }

  const text = String(value).trim().slice(0, 10);

  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
};

/** Programul are loc in ziua ceruta (data locala „YYYY-MM-DD”)? */
export const scheduleOccursOn = (schedule: ScheduleRecurrenceFields, dateIso: string): boolean => {
  if (schedule.is_active === false) {
    return false;
  }

  if (Number(schedule.weekday) !== isoWeekdayOfIsoDate(dateIso)) {
    return false;
  }

  const anchor = normalizeAnchor(schedule.recurrence_anchor_date);

  if (anchor !== null && dateIso < anchor) {
    return false;
  }

  const luna = schedule.recurrence_month_week;

  if (luna !== null && luna !== undefined) {
    const numar = Number(luna);

    if (numar === 5) {
      return isLastWeekdayOfMonthIso(dateIso);
    }

    return Math.ceil(Number(dateIso.slice(8, 10)) / 7) === numar;
  }

  const weeks = Number(schedule.recurrence_weeks ?? 1);

  if (!Number.isInteger(weeks) || weeks <= 1 || anchor === null) {
    return true;
  }

  const diferenta = dayDiffIso(anchor, dateIso);

  if (diferenta < 0) {
    return false;
  }

  return Math.floor(diferenta / 7) % weeks === 0;
};

const ZILE_RO = ["luni", "marți", "miercuri", "joi", "vineri", "sâmbătă", "duminică"];

export const weekdayNameRo = (weekday: number): string =>
  ZILE_RO[Math.max(0, Math.min(6, Number(weekday) - 1))] ?? `ziua ${weekday}`;

const formatRoDate = (dateIso: string): string => {
  const [an, luna, zi] = dateIso.split("-");

  return `${zi}.${luna}.${an}`;
};

/** „în fiecare săptămână”, „la fiecare 2 săptămâni (din 21.12.2026)”, „lunar: a treia luni din lună”. */
export const describeScheduleRecurrenceRo = (schedule: ScheduleRecurrenceFields): string => {
  const luna = schedule.recurrence_month_week;
  const anchor = normalizeAnchor(schedule.recurrence_anchor_date);
  const weeks = Number(schedule.recurrence_weeks ?? 1);
  const zi = weekdayNameRo(schedule.weekday);

  if (luna !== null && luna !== undefined) {
    const ordinale: Record<number, string> = {
      1: "prima",
      2: "a doua",
      3: "a treia",
      4: "a patra",
      5: "ultima",
    };
    const text = `lunar: ${ordinale[Number(luna)] ?? `a ${luna}-a`} ${zi} din lună`;

    return anchor === null ? text : `${text} (din ${formatRoDate(anchor)})`;
  }

  if (!Number.isInteger(weeks) || weeks <= 1) {
    return anchor === null
      ? "în fiecare săptămână"
      : `în fiecare săptămână (din ${formatRoDate(anchor)})`;
  }

  const text = `la fiecare ${weeks} săptămâni`;

  return anchor === null ? text : `${text} (din ${formatRoDate(anchor)})`;
};

/** Urmatoarea data (>= fromIso) in care programul se aplica; null daca nu pica in `horizonDays`. */
export const nextOccurrenceIso = (
  schedule: ScheduleRecurrenceFields,
  fromIso: string,
  horizonDays: number = 366,
): string | null => {
  for (let offset = 0; offset <= horizonDays; offset += 1) {
    const candidat = new Date(Date.parse(`${fromIso}T00:00:00Z`) + offset * 86_400_000)
      .toISOString()
      .slice(0, 10);

    if (scheduleOccursOn(schedule, candidat)) {
      return candidat;
    }
  }

  return null;
};
