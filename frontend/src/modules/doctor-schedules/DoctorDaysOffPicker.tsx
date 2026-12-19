import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarOff, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useToast } from "../../shared/ui/toast-provider";
import { addDoctorDayOff, deleteDoctorDayOff, getDoctorDaysOff } from "./doctor-days-off.api";
import { buildNonWorkingCalendar, getNonWorkingDays } from "./non-working-days.api";
// MED-TZ-003: ora României peste tot.
import { roAddDays, roDateKey, roIsoWeekday, roStartOfDay } from "../../shared/time/ro-time";

/**
 * MED-SCHED-OFF-002: selector de zile libere / concediu cu bifare multiplă.
 *
 * Sursa cererii (utilizator, 19.12.2026): „LA SELECTORUL DE CONCEDIU NU TREBUIE SA ALEG CATE O ZI
 * VREAU UN PICKER UNDE SA POT BIFA MAI MULTE ZILE O DATA”, „SA ARATA CA CEL DE LA REPROGRAMARE
 * PACIENT” (grila din `patients/components/ScheduleGrid.tsx`: 7 zile pe rând, navigare pe perioadă,
 * comutator Săptămână / Lună, celulele selectate în culoarea primară).
 *
 * Se bifează mai multe zile, apoi „Salvează” trimite diferența (zile adăugate / zile scoase).
 */

interface DoctorDaysOffPickerProps {
  doctorId: number;
}

const WEEKDAY_SHORT = ["dum", "lun", "mar", "mie", "joi", "vin", "sâm"];
const MONTH_SHORT = ["ian", "feb", "mar", "apr", "mai", "iun", "iul", "aug", "sep", "oct", "noi", "dec"];

// MED-TZ-003: zilele se calculează în ora României, nu în fusul telefonului.
const startOfDay = (date: Date): Date => roStartOfDay(date);

const addDays = (date: Date, days: number): Date => roAddDays(date, days);

const toIsoDate = (date: Date): string => roDateKey(date);

const formatPeriodBoundary = (date: Date): string => {
  const cheie = roDateKey(date);

  return `${cheie.slice(8, 10)}.${cheie.slice(5, 7)}`;
};

export const DoctorDaysOffPicker = ({ doctorId }: DoctorDaysOffPickerProps): JSX.Element => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [viewMode, setViewMode] = useState<"week" | "month">("week");
  const [periodIndex, setPeriodIndex] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [motiv, setMotiv] = useState("Concediu");

  const today = useMemo(() => startOfDay(new Date()), []);
  const todayIso = useMemo(() => toIsoDate(today), [today]);
  const horizonEndIso = useMemo(() => toIsoDate(addDays(today, 365)), [today]);

  const dayCount = viewMode === "week" ? 7 : 30;
  const maxPeriodIndex = viewMode === "week" ? 51 : 11;
  const index = Math.min(periodIndex, maxPeriodIndex);
  const periodStart = useMemo(() => addDays(today, index * dayCount), [today, index, dayCount]);

  const days = useMemo(
    () =>
      Array.from({ length: dayCount }, (_, offset) => {
        const date = addDays(periodStart, offset);
        const cheie = toIsoDate(date);

        return {
          dateValue: cheie,
          date,
          weekdayLabel: WEEKDAY_SHORT[roIsoWeekday(date) % 7],
          dayNumber: cheie.slice(8, 10),
          monthLabel: MONTH_SHORT[Number(cheie.slice(5, 7)) - 1],
        };
      }),
    [periodStart, dayCount],
  );

  const periodLabel = `${formatPeriodBoundary(days[0].date)} – ${formatPeriodBoundary(days[days.length - 1].date)}`;

  const daysOffQuery = useQuery({
    queryKey: ["doctor-days-off", doctorId, todayIso, horizonEndIso],
    queryFn: async () => getDoctorDaysOff(doctorId, todayIso, horizonEndIso),
  });

  const savedDays = useMemo(
    () => new Set((daysOffQuery.data?.days ?? []).map((zi) => zi.day_date)),
    [daysOffQuery.data],
  );

  // Selectia porneste de la zilele salvate (dupa fiecare salvare / reincarcare).
  useEffect(() => {
    setSelected(new Set(savedDays));
  }, [savedDays]);

  const nonWorkingDaysQuery = useQuery({
    queryKey: ["non-working-days", days[0].dateValue, days[days.length - 1].dateValue],
    queryFn: async () => getNonWorkingDays(days[0].dateValue, days[days.length - 1].dateValue),
  });
  const nonWorkingCalendar = useMemo(
    () => buildNonWorkingCalendar(nonWorkingDaysQuery.data),
    [nonWorkingDaysQuery.data],
  );

  const added = useMemo(() => [...selected].filter((zi) => !savedDays.has(zi)).sort(), [selected, savedDays]);
  const removed = useMemo(() => [...savedDays].filter((zi) => !selected.has(zi)).sort(), [selected, savedDays]);
  const hasChanges = added.length > 0 || removed.length > 0;

  const toggleDay = (dateValue: string): void => {
    setSelected((previous) => {
      const next = new Set(previous);

      if (next.has(dateValue)) {
        next.delete(dateValue);
      } else {
        next.add(dateValue);
      }

      return next;
    });
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const nume = motiv.trim() === "" ? "Concediu" : motiv.trim();

      await Promise.all([
        ...added.map((zi) => addDoctorDayOff({ doctor_id: doctorId, day_date: zi, name: nume })),
        ...removed.map((zi) => deleteDoctorDayOff(doctorId, zi)),
      ]);

      return { adaugate: added.length, scoase: removed.length };
    },
    onSuccess: async (rezultat) => {
      await queryClient.invalidateQueries({ queryKey: ["doctor-days-off", doctorId] });
      showToast({
        variant: "success",
        title: "Zile libere salvate",
        description: `${rezultat.adaugate} adăugate, ${rezultat.scoase} scoase.`,
      });
    },
    onError: () => {
      showToast({ variant: "error", title: "Nu am putut salva zilele libere" });
    },
  });

  const shiftPeriod = (delta: number): void => {
    setPeriodIndex(Math.max(0, Math.min(maxPeriodIndex, index + delta)));
  };

  const toggleViewMode = (): void => {
    setViewMode(viewMode === "week" ? "month" : "week");
    setPeriodIndex(0);
  };

  return (
    <div className="rounded-2xl border border-[#E3E5DE] bg-white p-3" id="zile-libere">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="flex items-center gap-1.5 text-[15px] font-medium leading-tight text-ink">
            <CalendarOff className="h-4 w-4 text-[#0F4C5C]" />
            Zile libere / concediu
          </h4>
          <p className="mt-0.5 text-[14px] text-[#5C6A6E]">
            Bifează zilele în care nu faci programări (toate locațiile), apoi salvează.
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            className="grid h-11 w-11 place-items-center rounded-lg border border-[#E3E5DE] bg-white text-[#5C6A6E] transition hover:bg-[#F4F6F0] disabled:opacity-50"
            disabled={index === 0}
            onClick={() => shiftPeriod(-1)}
            title="Perioada anterioară"
            type="button"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="rounded-lg bg-[#F7F8F4] px-2 py-2 text-[14px] font-normal text-[#2B3438]">
            {periodLabel}
          </span>
          <button
            className="grid h-11 w-11 place-items-center rounded-lg border border-[#E3E5DE] bg-white text-[#5C6A6E] transition hover:bg-[#F4F6F0] disabled:opacity-50"
            disabled={index >= maxPeriodIndex}
            onClick={() => shiftPeriod(1)}
            title="Perioada următoare"
            type="button"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            className={`ml-1 min-h-11 rounded-lg border px-3 py-1.5 text-[14px] font-normal transition ${
              viewMode === "month"
                ? "border-primary bg-primary text-white"
                : "border-[#E3E5DE] bg-white text-[#5C6A6E] hover:bg-[#F4F6F0]"
            }`}
            onClick={toggleViewMode}
            type="button"
          >
            {viewMode === "week" ? "Lună" : "Săptămână"}
          </button>
        </div>
      </div>

      {/* MED-UX-114: pe telefon zilele libere se derulează orizontal (carousel cu snap), carduri mari
          (30% din lățime, ~112px) cu țintă de atingere de 104px înălțime; pe desktop rămâne grila de 7. */}
      <div className="mt-2 flex snap-x snap-mandatory gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:grid lg:grid-cols-7 lg:gap-1 lg:overflow-visible lg:pb-0">
        {days.map((day) => {
          const isSelected = selected.has(day.dateValue);
          const isSaved = savedDays.has(day.dateValue);
          const ziInchisaInClinica = nonWorkingCalendar.isClosed(day.dateValue, null);
          const esteWeekend = roIsoWeekday(day.dateValue) >= 6;
          const textStare = isSelected
            ? "concediu"
            : isSaved
              ? "se scoate"
              : ziInchisaInClinica
                ? "închisă"
                : esteWeekend
                  ? "weekend"
                  : "lucrătoare";

          return (
            <button
              aria-pressed={isSelected}
              className={`min-h-[104px] w-[30%] shrink-0 snap-start rounded-xl border px-2 py-2 text-center transition lg:min-h-0 lg:w-auto lg:shrink lg:snap-align-none lg:rounded-lg lg:px-0.5 lg:py-1 ${
                isSelected
                  ? "border-primary bg-primary text-white"
                  : isSaved
                    ? "border-[#B42318]/40 bg-[#FBE9EC] text-[#9B3B48]"
                    : ziInchisaInClinica
                      ? "border-[#C2410C]/60 bg-[#FFE8D2] text-[#7A3410]"
                      : esteWeekend
                        ? "border-[#E3E5DE] bg-[#F1F3ED] text-[#54666B] hover:bg-[#E9ECE5]"
                        : "border-[#E3E5DE] bg-white text-[#2B3438] hover:bg-[#F4F6F0]"
              }`}
              key={day.dateValue}
              onClick={() => toggleDay(day.dateValue)}
              title={`${day.dayNumber}.${day.monthLabel} — ${textStare}`}
              type="button"
            >
              <span
                className={`block text-[11px] font-normal uppercase leading-3 ${
                  isSelected
                    ? "text-white/80"
                    : isSaved
                      ? "text-[#9B3B48]/80"
                      : ziInchisaInClinica
                        ? "text-[#7A3410]/85"
                        : "text-[#6E8189]"
                }`}
              >
                {day.weekdayLabel}
              </span>
              <span
                className={`block text-[14px] font-medium leading-4 ${
                  ziInchisaInClinica && !isSelected && !isSaved ? "line-through decoration-[#7A3410]/70" : ""
                }`}
              >
                {day.dayNumber}
              </span>
              <span
                className={`block text-[11px] leading-3 ${
                  isSelected
                    ? "text-white/70"
                    : isSaved
                      ? "text-[#9B3B48]/70"
                      : ziInchisaInClinica
                        ? "text-[#7A3410]/80"
                        : "text-[#8B9A9C]"
                }`}
              >
                {day.monthLabel}
              </span>
              <span
                className={`mt-0.5 block truncate text-[11px] leading-3 ${
                  isSelected
                    ? "text-white/85"
                    : isSaved
                      ? "text-[#9B3B48]"
                      : ziInchisaInClinica
                        ? "font-medium text-[#7A3410]"
                        : esteWeekend
                          ? "text-[#54666B]"
                          : "text-[#0F4C5C]"
                }`}
              >
                {textStare}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-[#E3E5DE] bg-[#F7F8F4] px-2 py-1.5">
        <span className="text-[14px] font-normal text-[#5C6A6E]">
          {hasChanges
            ? `${added.length} de adăugat, ${removed.length} de scos`
            : `${selected.size} ${selected.size === 1 ? "zi liberă" : "zile libere"}`}
        </span>

        <label className="ml-auto flex items-center gap-1.5 text-[14px] font-normal text-[#5C6A6E]">
          Motiv
          <input
            aria-label="Motivul zilelor libere"
            className="min-h-11 w-[120px] rounded-lg border border-[#E3E5DE] bg-white px-2 py-1 text-[14px] text-[#2B3438]"
            onChange={(event) => setMotiv(event.target.value)}
            placeholder="Concediu"
            type="text"
            value={motiv}
          />
        </label>

        {hasChanges ? (
          <button
            className="min-h-11 rounded-lg border border-[#E3E5DE] bg-white px-3 py-1 text-[14px] font-normal text-[#5C6A6E] transition hover:bg-[#F4F6F0]"
            disabled={saveMutation.isPending}
            onClick={() => setSelected(new Set(savedDays))}
            type="button"
          >
            Renunță
          </button>
        ) : null}

        <button
          className="min-h-11 rounded-lg bg-vteal-800 px-3 py-1 text-[14px] font-normal text-white transition disabled:opacity-50"
          disabled={!hasChanges || saveMutation.isPending}
          onClick={() => saveMutation.mutate()}
          type="button"
        >
          {saveMutation.isPending ? "Se salvează..." : "Salvează"}
        </button>
      </div>
    </div>
  );
};
