import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";

interface ScheduleGridDay {
  dateLabel: string;
  dateValue: string;
  /**
   * MED-UX-WIZ-011: starea zilei, cand apelantul o știe — diferențiaza „zi liberă” (concediu),
   * „fără program” și „ocupat” (program, dar plin). Lipsa ei = comportamentul de dinainte.
   */
  state?: "free" | "booked" | "no_schedule" | "day_off" | "closed";
  slots: Array<{
    end: string;
    label: string;
    start: string;
    state: "available" | "unavailable" | "selected";
  }>;
}

interface ScheduleGridProps {
  days: ScheduleGridDay[];
  /** MED-UX-WIZ-010: cate carduri de zi pe rând (implicit 7, ca la reprogramare). */
  columns?: number;
  onPickFirstAvailable: () => void;
  onSelectSlot: (slot: { end: string; start: string }) => void;
  onShiftPeriod: (delta: number) => void;
  onToggleViewMode: () => void;
  periodLabel: string;
  selectedSlot: { end: string; start: string } | null;
  viewMode: "week" | "month";
}

const WEEKDAY_SHORT = ["dum", "lun", "mar", "mie", "joi", "vin", "sâm"];
const MONTH_SHORT = ["ian", "feb", "mar", "apr", "mai", "iun", "iul", "aug", "sep", "oct", "noi", "dec"];

const parseDateValue = (dateValue: string): Date | null => {
  const parsed = new Date(`${dateValue}T00:00:00`);

  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

export const ScheduleGrid = ({
  days,
  columns = 7,
  onPickFirstAvailable,
  onSelectSlot,
  onShiftPeriod,
  onToggleViewMode,
  periodLabel,
  selectedSlot,
  viewMode,
}: ScheduleGridProps): JSX.Element => {
  const [manualDayValue, setManualDayValue] = useState<string | null>(null);
  const selectedDayValue = selectedSlot === null ? null : selectedSlot.start.slice(0, 10);
  const activeDayValue = manualDayValue ?? selectedDayValue;
  const displayedDay =
    days.find((day) => day.dateValue === activeDayValue) ??
    days.find((day) => day.slots.some((slot) => slot.state === "available")) ??
    days[0];

  const hasAvailableSlots = days.some((day) => day.slots.some((slot) => slot.state === "available"));

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-[15px] font-medium leading-tight text-ink">Disponibilitate medic</h4>
          <p className="mt-0.5 text-[14px] text-[#5C6A6E]">Alege ziua, apoi ora liberă din orarul medicului.</p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            className="rounded-lg border border-[#E3E5DE] bg-white px-1.5 py-1 text-[#5C6A6E] transition hover:bg-[#F4F6F0]"
            onClick={() => onShiftPeriod(-1)}
            title="Perioada anterioară"
            type="button"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="rounded-lg bg-[#F7F8F4] px-2 py-1 text-[14px] font-normal text-[#2B3438]">
            {periodLabel}
          </span>
          <button
            className="rounded-lg border border-[#E3E5DE] bg-white px-1.5 py-1 text-[#5C6A6E] transition hover:bg-[#F4F6F0]"
            onClick={() => onShiftPeriod(1)}
            title="Perioada următoare"
            type="button"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
          <button
            className={`ml-1 rounded-lg border px-2 py-1 text-[14px] font-normal transition ${viewMode === "month" ? "border-primary bg-primary text-white" : "border-[#E3E5DE] bg-white text-[#5C6A6E] hover:bg-[#F4F6F0]"}`}
            onClick={onToggleViewMode}
            type="button"
          >
            {viewMode === "week" ? "Lună" : "Săptămână"}
          </button>
        </div>
      </div>

      <div className="mt-2">
        {days.length === 0 || displayedDay === undefined ? (
          <div className="rounded-xl border border-dashed border-[#E3E5DE] bg-[#F7F8F4] px-3 py-4 text-[14px] font-normal text-[#5C6A6E]">
            Medicul nu are program în perioada afișată.
          </div>
        ) : (
          <>
            <div
              className="grid gap-1"
              style={{ gridTemplateColumns: `repeat(${Math.max(1, columns)}, minmax(0, 1fr))` }}
            >
              {days.map((day) => {
                const isSelectedDay = displayedDay.dateValue === day.dateValue;
                const parsedDate = parseDateValue(day.dateValue);
                const weekdayLabel =
                  parsedDate === null ? day.dateLabel.slice(0, 3) : WEEKDAY_SHORT[parsedDate.getDay()];
                const dayNumber = parsedDate === null ? day.dateLabel : String(parsedDate.getDate()).padStart(2, "0");
                const monthLabel = parsedDate === null ? "" : MONTH_SHORT[parsedDate.getMonth()];
                const freeCount = day.slots.filter(
                  (slot) => slot.state === "available" || slot.state === "selected",
                ).length;
                // MED-UX-WIZ-011: eticheta cardului spune DE CE ziua nu are locuri.
                const stareCard = day.state ?? (freeCount > 0 ? "free" : "booked");
                const eticheta =
                  stareCard === "day_off"
                    ? "zi liberă"
                    : stareCard === "closed"
                      ? "închis"
                      : stareCard === "no_schedule"
                        ? "fără program"
                        : freeCount > 0
                          ? `${freeCount} libere`
                          : "ocupat";
                const clasaCard = isSelectedDay
                  ? "border-primary bg-primary text-white"
                  : stareCard === "free"
                    ? "border-[#E3E5DE] bg-white text-[#2B3438] hover:bg-[#F4F6F0]"
                    : stareCard === "day_off" || stareCard === "closed"
                      ? "border-[#F3DEBB] bg-[#FDF6E8] text-[#8A5A12] hover:bg-[#FBEED8]"
                      : stareCard === "booked"
                        ? "border-[#D9E2E1] bg-[#EEF3F2] text-[#5C6A6E] hover:bg-[#E4ECEB]"
                        : "border-[#E9ECE5] bg-[#F7F8F4] text-[#A9B6B6]";

                return (
                  <button
                    className={`rounded-lg border px-1 py-1.5 text-center transition ${clasaCard}`}
                    key={`schedule-day-${day.dateValue}`}
                    onClick={() => setManualDayValue(day.dateValue)}
                    title={eticheta}
                    type="button"
                  >
                    <span
                      className={`block text-[14px] font-normal uppercase ${isSelectedDay ? "text-white/80" : "opacity-70"}`}
                    >
                      {weekdayLabel}
                    </span>
                    <span className="block text-[14px] font-medium leading-5">{dayNumber}</span>
                    <span className={`block text-[14px] ${isSelectedDay ? "text-white/70" : "opacity-70"}`}>
                      {monthLabel}
                    </span>
                    <span
                      className={`mt-0.5 block text-[14px] font-normal ${isSelectedDay ? "text-white/80" : stareCard === "free" ? "text-[#0F4C5C]" : "opacity-90"}`}
                    >
                      {eticheta}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-2 rounded-xl border border-[#E3E5DE] bg-[#FFFFFF] p-2">
              {displayedDay.slots.length === 0 ? (
                <p className="text-[14px] font-normal text-[#5C6A6E]">
                  Medicul nu are program în această zi. Alege altă zi.
                </p>
              ) : (
                <>
                  <p className="text-[14px] font-normal uppercase tracking-[0.12em] text-[#6E8189]">
                    Orar {displayedDay.dateLabel} · {displayedDay.slots.length} intervale
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {displayedDay.slots.map((slot) => {
                      const isSelectedSlot =
                        selectedSlot !== null && selectedSlot.start === slot.start && selectedSlot.end === slot.end;

                      if (slot.state === "unavailable") {
                        return (
                          <span
                            className="rounded-md border border-[#E9ECE5] bg-[#F7F8F4] px-1.5 py-0.5 text-[14px] font-normal text-[#A9B6B6] line-through"
                            key={`schedule-busy-${displayedDay.dateValue}-${slot.label}`}
                            title="Interval ocupat sau în trecut"
                          >
                            {slot.label}
                          </span>
                        );
                      }

                      return (
                        <button
                          className={`rounded-md border px-1.5 py-0.5 text-[14px] font-normal transition ${isSelectedSlot || slot.state === "selected" ? "border-primary bg-primary text-white" : "border-[#E3E5DE] bg-white text-[#2B3438] hover:bg-[#F4F6F0]"}`}
                          key={`schedule-slot-${displayedDay.dateValue}-${slot.label}`}
                          onClick={() => onSelectSlot({ end: slot.end, start: slot.start })}
                          type="button"
                        >
                          {slot.label}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            {hasAvailableSlots ? (
              // MED-UX-WIZ-010: butonul „Alege primul slot liber” este vizibil și usor de atins.
              <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[14px] font-normal text-[#5C6A6E]">
                  Selectează un interval sau alege automat primul liber.
                </p>
                <button
                  className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-full bg-primary px-4 py-2 text-[14px] font-medium text-white transition hover:bg-[#0b3a48] sm:w-auto"
                  onClick={onPickFirstAvailable}
                  type="button"
                >
                  Alege primul slot liber
                </button>
              </div>
            ) : (
              <p className="mt-2 rounded-lg bg-[#F7F8F4] px-2.5 py-1.5 text-[14px] font-normal text-[#5C6A6E]">
                În perioada afișată toate sloturile sunt ocupate sau în trecut.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
};
