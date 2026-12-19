import { useEffect, useRef } from "react";
import { X } from "lucide-react";
// MED-TZ-003: zilele se calculează în ora României, nu în fusul telefonului.
import { roAddDays, roDateKey, roIsoWeekday, roStartOfDay } from "../time/ro-time";

/**
 * MED-UX-052: alegere rapidă a unui interval de date, cu o bandă orizontală de zile.
 *
 * Înlocuiește două cîmpuri `type="date"` (greu de folosit pe telefon) cu:
 * - pastile de interval (`Toate`, `Azi`, `Ieri`, `7 zile`, `30 zile`);
 * - o bandă de 14 zile (azi + 13 în urmă) în care se atinge ziua de început și cea de sfîrșit;
 * - un rezumat scurt și buton de ștergere.
 *
 * Valorile sînt `yyyy-mm-dd` (aceeași formă ca `input type="date"`), deci se pot folosi
 * împreună cu cîmpurile existente. Zilele se construiesc în ora locală, ca să nu apară decalaje
 * de o zi față de fusul orar.
 */

const WEEKDAYS_RO = ["dum", "lun", "mar", "mie", "joi", "vin", "sâm"];
const LOCALE = "ro-RO";

const pad = (value: number): string => String(value).padStart(2, "0");

export const toIsoDate = (date: Date): string => roDateKey(date);

const startOfDay = (date: Date): Date => roStartOfDay(date);

const addDays = (date: Date, days: number): Date => roAddDays(date, days);

const parseIsoDate = (iso: string): Date => roStartOfDay(iso);

const shortDate = (iso: string): string =>
  new Intl.DateTimeFormat(LOCALE, { timeZone: "Europe/Bucharest", day: "2-digit", month: "2-digit" }).format(parseIsoDate(iso));

const longDate = (iso: string): string =>
  new Intl.DateTimeFormat(LOCALE, { timeZone: "Europe/Bucharest", weekday: "long", day: "2-digit", month: "2-digit" }).format(parseIsoDate(iso));

export interface DateQuickPickerProps {
  /** `yyyy-mm-dd` sau""(fără limită). */
  from: string;
  /** `yyyy-mm-dd` sau""(fără limită). */
  to: string;
  onChange: (from: string, to: string) => void;
  /** Cîte zile în urmă arată banda (fără ziua de azi). Implicit 13. */
  pastDays?: number;
  className?: string;
}

export const DateQuickPicker = ({
  from,
  to,
  onChange,
  pastDays = 13,
  className = "",
}: DateQuickPickerProps): JSX.Element => {
  const stripRef = useRef<HTMLDivElement | null>(null);
  const today = startOfDay(new Date());
  const todayIso = toIsoDate(today);
  const yesterdayIso = toIsoDate(addDays(today, -1));

  const days = Array.from({ length: Math.max(1, pastDays) + 1 }, (_, index) => {
    const date = addDays(today, index - Math.max(1, pastDays));
    return { iso: toIsoDate(date), date, isToday: toIsoDate(date) === todayIso };
  });

  // Banda pornește de la ziua de azi (ultima), ca să nu fie nevoie de derulare la deschidere.
  useEffect(() => {
    const strip = stripRef.current;

    if (strip !== null) {
      strip.scrollLeft = strip.scrollWidth;
    }
  }, []);

  const presets = [
    { key: "all", label: "Toate", from: "", to: "" },
    { key: "today", label: "Azi", from: todayIso, to: todayIso },
    { key: "yesterday", label: "Ieri", from: yesterdayIso, to: yesterdayIso },
    { key: "7d", label: "7 zile", from: toIsoDate(addDays(today, -6)), to: todayIso },
    { key: "30d", label: "30 zile", from: toIsoDate(addDays(today, -29)), to: todayIso },
  ];

  const inRange = (iso: string): boolean => from !== "" && to !== "" && iso > from && iso < to;

  /**
   * Prima atingere alege o zi; a doua o transformă în interval. După ce intervalul este complet,
   * următoarea atingere pornește o selecție nouă (comportamentul din aplicațiile de rezervări).
   */
  const handleDay = (iso: string): void => {
    if (from === "" && to === "") {
      onChange(iso, iso);
      return;
    }

    if (from === iso && to === iso) {
      onChange("", "");
      return;
    }

    if (from === to) {
      onChange(iso < from ? iso : from, iso < from ? from : iso);
      return;
    }

    onChange(iso, iso);
  };

  const summary = (() => {
    if (from === "" && to === "") {
      return "Toate zilele";
    }

    if (from !== "" && to !== "" && from === to) {
      return from === todayIso ? `Azi, ${shortDate(from)}` : longDate(from);
    }

    if (from !== "" && to !== "") {
      return `${shortDate(from)} – ${shortDate(to)}`;
    }

    return from !== "" ? `Din ${shortDate(from)}` : `Pînă la ${shortDate(to)}`;
  })();

  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-2">
        {presets.map((preset) => {
          const active = from === preset.from && to === preset.to;

          return (
            <button
              aria-pressed={active}
              className={`min-h-9 rounded-full border px-3 text-[14px] font-normal transition ${
                active
                  ? "border-primary bg-primary text-white"
                  : "border-line bg-white text-slate-600 hover:border-accent/40 hover:text-ink"
              }`}
              key={preset.key}
              onClick={() => onChange(preset.from, preset.to)}
              type="button"
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      <div
        aria-label="Alege zilele intervalului"
        className="-mx-1 mt-3 flex snap-x snap-mandatory gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        ref={stripRef}
        role="group"
      >
        {days.map((day) => {
          const selected = from !== "" && to !== "" && day.iso >= from && day.iso <= to;
          const between = inRange(day.iso);
          const isStartOrEnd = day.iso === from || day.iso === to;

          return (
            <button
              aria-label={`${longDate(day.iso)}${day.isToday ? ", azi" : ""}`}
              aria-pressed={selected}
              className={`flex min-w-[64px] snap-start flex-col items-center justify-center gap-0.5 rounded-[22px] border px-2 py-3 transition ${
                isStartOrEnd
                  ? "border-primary bg-primary text-white"
                  : between
                    ? "border-transparent bg-primarySoft text-primary"
                    : "border-line bg-white text-ink hover:border-accent/40"
              }`}
              key={day.iso}
              onClick={() => handleDay(day.iso)}
              type="button"
            >
              <span className="text-xl font-medium leading-none">{roDateKey(day.date).slice(8, 10)}</span>
              <span className="text-[14px] font-normal uppercase tracking-[0.12em] opacity-80">
                {WEEKDAYS_RO[roIsoWeekday(day.date) % 7]}
              </span>
              <span
                aria-hidden="true"
                className={`mt-0.5 h-1.5 w-1.5 rounded-full ${
                  day.isToday ? (isStartOrEnd ? "bg-white" : "bg-accent") : "bg-transparent"
                }`}
              />
            </button>
          );
        })}
      </div>

      <div className="mt-2 flex min-h-6 items-center justify-between gap-3">
        <p className="text-[14px] font-normal text-slate-500">{summary}</p>
        {from === "" && to === "" ? null : (
          <button
            className="inline-flex min-h-8 items-center gap-1 rounded-full px-2 text-[14px] font-normal text-slate-500 transition hover:bg-slate-100 hover:text-ink"
            onClick={() => onChange("", "")}
            type="button"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Șterge
          </button>
        )}
      </div>
    </div>
  );
};
