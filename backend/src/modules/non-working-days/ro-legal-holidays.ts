/**
 * MED-SCHED-NWD-001: sărbătorile legale din România, calculate (nu copiate în baza de date).
 *
 * Sursa listei: Codul Muncii (Legea 53/2003) art. 139 alin. (1), forma în vigoare;
 * lista și zilele din 2026/2027 au fost verificate pe zileliberelegale.ro
 * (2026: 16 zile distincte, 2027: 17 zile). Zilele de Paște / Rusalii se calculează cu
 * algoritmul iulian (Meeus/Jones/Butcher) + 13 zile (valabil pentru anii 1900–2099).
 *
 * Notă: sărbătorile legale sunt zile nelucrătoare „din oficiu”; clinica poate deschide
 * o astfel de zi din ecranul de program (rând cu `is_working_day = TRUE`).
 */

export interface RomanianLegalHoliday {
  day_date: string;
  name: string;
}

const MS_PER_DAY = 86_400_000;

const toIsoDate = (date: Date): string => date.toISOString().slice(0, 10);

const addDaysToDate = (date: Date, days: number): Date => new Date(date.getTime() + days * MS_PER_DAY);

/** Paștele ortodox (calendarul iulian), convertit în calendarul gregorian (offset +13 zile). */
const orthodoxEasterGregorian = (year: number): Date => {
  const a = year % 4;
  const b = year % 7;
  const c = year % 19;
  const d = (19 * c + 15) % 30;
  const e = (2 * a + 4 * b - d + 34) % 7;
  const lunaIuliana = Math.floor((d + e + 114) / 31);
  const ziIuliana = ((d + e + 114) % 31) + 1;
  const iulian = new Date(Date.UTC(year, lunaIuliana - 1, ziIuliana));

  return addDaysToDate(iulian, 13);
};

const holidaysForYear = (year: number): Array<{ date: Date; name: string }> => {
  const paste = orthodoxEasterGregorian(year);

  return [
    { date: new Date(Date.UTC(year, 0, 1)), name: "Anul Nou" },
    { date: new Date(Date.UTC(year, 0, 2)), name: "Anul Nou" },
    { date: new Date(Date.UTC(year, 0, 6)), name: "Boboteaza" },
    { date: new Date(Date.UTC(year, 0, 7)), name: "Sfântul Ioan Botezătorul" },
    { date: new Date(Date.UTC(year, 0, 24)), name: "Ziua Unirii Principatelor Române" },
    { date: addDaysToDate(paste, -2), name: "Vinerea Mare" },
    { date: paste, name: "Paștele ortodox" },
    { date: addDaysToDate(paste, 1), name: "A doua zi de Paște" },
    { date: new Date(Date.UTC(year, 4, 1)), name: "Ziua Muncii" },
    { date: new Date(Date.UTC(year, 5, 1)), name: "Ziua Copilului" },
    { date: addDaysToDate(paste, 49), name: "Rusaliile" },
    { date: addDaysToDate(paste, 50), name: "A doua zi de Rusalii" },
    { date: new Date(Date.UTC(year, 7, 15)), name: "Adormirea Maicii Domnului" },
    { date: new Date(Date.UTC(year, 10, 30)), name: "Sfântul Andrei" },
    { date: new Date(Date.UTC(year, 11, 1)), name: "Ziua Națională a României" },
    { date: new Date(Date.UTC(year, 11, 25)), name: "Crăciunul" },
    { date: new Date(Date.UTC(year, 11, 26)), name: "Crăciunul" },
  ];
};

/**
 * Sărbătorile legale din intervalul [fromIso, toIso].
 * Când două sărbători cad în aceeași zi (ex. 2026: 1 iunie = Ziua Copilului și a doua zi de Rusalii),
 * numele se unesc cu „ / ”.
 */
export const listRomanianLegalHolidays = (fromIso: string, toIso: string): RomanianLegalHoliday[] => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromIso) || !/^\d{4}-\d{2}-\d{2}$/.test(toIso) || toIso < fromIso) {
    return [];
  }

  const anStart = Number(fromIso.slice(0, 4));
  const anEnd = Number(toIso.slice(0, 4));
  const peZi = new Map<string, string[]>();

  for (let an = anStart; an <= anEnd; an += 1) {
    for (const sarbatoare of holidaysForYear(an)) {
      const zi = toIsoDate(sarbatoare.date);

      if (zi < fromIso || zi > toIso) {
        continue;
      }

      const nume = peZi.get(zi) ?? [];

      if (!nume.some((existent) => existent.includes(sarbatoare.name))) {
        nume.push(sarbatoare.name);
      }

      peZi.set(zi, nume);
    }
  }

  return [...peZi.entries()]
    .map(([day_date, nume]) => ({ day_date, name: nume.join(" / ") }))
    .sort((left, right) => left.day_date.localeCompare(right.day_date));
};

/** Este ziua o sărbătoare legală? (fără baza de date) */
export const isRomanianLegalHoliday = (dateIso: string): RomanianLegalHoliday | null =>
  listRomanianLegalHolidays(dateIso, dateIso)[0] ?? null;
