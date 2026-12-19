import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo } from "react";
import type { ReactNode } from "react";
import { Segmented } from "./mobile-kit";
// MED-TZ-003: zilele se calculeaza in ora României (nu in fusul telefonului).
import { roAddDays, roDateKey, roIsoWeekday, roStartOfDay } from "../time/ro-time";

/**
 * MED-UX-081: navigarea pe perioade din antetul cardului cu gradient, intr-un singur loc.
 * Acasă, Finanțe și Cereri trebuie să arate si sa se comporte identic: segmentat
 * Zi / Săptămână / Lună, doua sageti care muta ziua de referinta, rindul cu perioada
 * afisata si banda de 7 zile (doar pe „Zi”).
 */

export type PeriodMode = "zi" | "saptamana" | "luna";

export const PERIOD_OPTIONS: ReadonlyArray<{ value: PeriodMode; label: string }> = [
  { value: "zi", label: "Zi" },
  { value: "saptamana", label: "Săptămână" },
  { value: "luna", label: "Lună" },
];

export const startOfDay = (value: Date): Date => roStartOfDay(value);

export const addDays = (value: Date, days: number): Date => roAddDays(value, days);

/** Intervalul perioadei, cu `to` exclusiv (potrivit pentru filtrele `*_to` din API). */
export const periodWindow = (mode: PeriodMode, ancora: Date): { from: Date; to: Date; label: string } => {
  const scurt = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", day: "2-digit", month: "2-digit" });

  if (mode === "luna") {
    const [an, luna] = roDateKey(ancora).split("-").map(Number);
    const lunaNoua = luna === 12 ? `${an + 1}-01-01` : `${an}-${String(luna + 1).padStart(2, "0")}-01`;
    const inceput = roStartOfDay(`${an}-${String(luna).padStart(2, "0")}-01`);
    const sfarsit = roStartOfDay(lunaNoua);
    const azi = startOfDay(new Date());

    // MED-UX-072: luna curentă pornește de AZI (fără selecție implicită pe zile deja trecute);
    // lunile din trecut/viitor rămîn complete.
    const from = inceput < azi && sfarsit > azi ? azi : inceput;

    return {
      from,
      to: sfarsit,
      label: new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", month: "2-digit", year: "numeric" }).format(ancora),
    };
  }

  if (mode === "saptamana") {
    // MED-UX-067: „săptămâna” = de azi următoarele 7 zile (nu luni-duminică cu zile trecute).
    const start = startOfDay(ancora);

    return { from: start, to: addDays(start, 7), label: `${scurt.format(start)} - ${scurt.format(addDays(start, 6))}` };
  }

  return {
    from: startOfDay(ancora),
    to: addDays(startOfDay(ancora), 1),
    label: new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", weekday: "long", day: "2-digit", month: "2-digit" }).format(ancora),
  };
};

export const shiftAncora = (mode: PeriodMode, ancora: Date, directie: -1 | 1): Date => {
  if (mode === "luna") {
    const [an, luna] = roDateKey(ancora).split("-").map(Number);
    const total = an * 12 + (luna - 1) + directie;
    const anNou = Math.floor(total / 12);
    const lunaNoua = (total % 12) + 1;

    return roStartOfDay(`${anNou}-${String(lunaNoua).padStart(2, "0")}-01`);
  }

  return addDays(ancora, directie * (mode === "saptamana" ? 7 : 1));
};

export const PeriodNav = ({
  mode,
  onModeChange,
  ancora,
  onAncoraChange,
  label,
  trailing,
}: {
  mode: PeriodMode;
  onModeChange: (next: PeriodMode) => void;
  ancora: Date;
  onAncoraChange: (next: Date) => void;
  label: string;
  trailing?: ReactNode;
}): JSX.Element => {
  const today = useMemo(() => startOfDay(new Date()), []);

  /**
   * Banda de zile din săptămîna zilei de referință. MED-UX-072: dacă săptămîna conține ziua de azi,
   * banda pornește de AZI — nu mai afișează zile deja trecute ca selecție implicită.
   */
  const zileleSaptamanii = useMemo(() => {
    const zileDeLuni = roIsoWeekday(ancora) - 1;
    const luni = addDays(ancora, -zileDeLuni);
    const duminica = addDays(luni, 6);
    const inceput = today >= luni && today <= duminica ? today : luni;

    return Array.from({ length: 7 }, (_, index) => addDays(inceput, index));
  }, [ancora, today]);

  const literaZilei = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", weekday: "short" });

  return (
    <>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <Segmented onChange={onModeChange} options={PERIOD_OPTIONS} value={mode} />
        <div className="flex items-center gap-1">
          <button
            aria-label="Perioada anterioară"
            className="grid h-9 w-9 place-items-center rounded-full border border-white/25 bg-white/15 text-white transition active:bg-white/25"
            onClick={() => onAncoraChange(shiftAncora(mode, ancora, -1))}
            type="button"
          >
            <ChevronLeft className="h-[18px] w-[18px]" strokeWidth={2} />
          </button>
          <button
            aria-label="Perioada următoare"
            className="grid h-9 w-9 place-items-center rounded-full border border-white/25 bg-white/15 text-white transition active:bg-white/25"
            onClick={() => onAncoraChange(shiftAncora(mode, ancora, 1))}
            type="button"
          >
            <ChevronRight className="h-[18px] w-[18px]" strokeWidth={2} />
          </button>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-2 text-[14px] font-normal text-white">
        <span className="min-w-0 truncate capitalize">{label}</span>
        {trailing === undefined ? null : <span className="shrink-0">{trailing}</span>}
      </div>

      {mode === "zi" ? (
        <div className="mt-3 grid grid-cols-7 gap-1.5">
          {zileleSaptamanii.map((zi) => {
            const selectata = startOfDay(zi).getTime() === startOfDay(ancora).getTime();
            const esteAzi = startOfDay(zi).getTime() === today.getTime();

            return (
              <button
                aria-current={selectata ? "date" : undefined}
                aria-label={new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", dateStyle: "full" }).format(zi)}
                className={`flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-2xl text-[14px] font-normal transition ${
                  selectata ? "bg-white text-vteal-900" : "text-white/85 active:bg-white/15"
                }`}
                key={zi.toISOString()}
                onClick={() => onAncoraChange(startOfDay(zi))}
                type="button"
              >
                <span className="uppercase opacity-70">{literaZilei.format(zi).replace(".", "").slice(0, 2)}</span>
                <span className="text-[15px]">{String(zi.getDate()).padStart(2, "0")}</span>
                <span
                  aria-hidden="true"
                  className={`h-1 w-1 rounded-full ${esteAzi ? (selectata ? "bg-vteal-700" : "bg-white") : "bg-transparent"}`}
                />
              </button>
            );
          })}
        </div>
      ) : null}
    </>
  );
};
