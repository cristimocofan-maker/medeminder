import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo } from "react";
import type { ReactNode } from "react";
import { Segmented } from "./mobile-kit";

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

export const startOfDay = (value: Date): Date => new Date(value.getFullYear(), value.getMonth(), value.getDate());

export const addDays = (value: Date, days: number): Date =>
  new Date(value.getFullYear(), value.getMonth(), value.getDate() + days);

/** Intervalul perioadei, cu `to` exclusiv (potrivit pentru filtrele `*_to` din API). */
export const periodWindow = (mode: PeriodMode, ancora: Date): { from: Date; to: Date; label: string } => {
  const scurt = new Intl.DateTimeFormat("ro-RO", { day: "2-digit", month: "2-digit" });

  if (mode === "luna") {
    return {
      from: new Date(ancora.getFullYear(), ancora.getMonth(), 1),
      to: new Date(ancora.getFullYear(), ancora.getMonth() + 1, 1),
      label: new Intl.DateTimeFormat("ro-RO", { month: "2-digit", year: "numeric" }).format(ancora),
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
    label: new Intl.DateTimeFormat("ro-RO", { weekday: "long", day: "2-digit", month: "2-digit" }).format(ancora),
  };
};

export const shiftAncora = (mode: PeriodMode, ancora: Date, directie: -1 | 1): Date => {
  if (mode === "luna") {
    return new Date(ancora.getFullYear(), ancora.getMonth() + directie, 1);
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

  /** Banda de zile (luni → duminica) din saptamana zilei de referinta. */
  const zileleSaptamanii = useMemo(() => {
    const zileDeLuni = (ancora.getDay() + 6) % 7;
    const luni = addDays(ancora, -zileDeLuni);

    return Array.from({ length: 7 }, (_, index) => addDays(luni, index));
  }, [ancora]);

  const literaZilei = new Intl.DateTimeFormat("ro-RO", { weekday: "short" });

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

      <div className="mt-4 flex items-center justify-between gap-2 text-[14px] font-normal text-white/85">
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
                aria-label={new Intl.DateTimeFormat("ro-RO", { dateStyle: "full" }).format(zi)}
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
