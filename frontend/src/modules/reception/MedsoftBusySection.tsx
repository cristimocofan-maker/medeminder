import { Ban } from "lucide-react";
import { useMedsoftBusy } from "../appointments/use-medsoft-busy";
// MED-TZ-003: ora României peste tot.
import { roTimeKey } from "../../shared/time/ro-time";

const dayLabel = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", weekday: "short", day: "2-digit", month: "2-digit" });

const timeLabel = (value: string): string => roTimeKey(value);

/**
 * MED-SLOT-006: „Ocupat în MedSoft" — intervalele rezervate in sistemul clinicii, afisate
 * langa programarile noastre, ca agenda sa arate realitatea completă.
 *
 * Blocurile nu sunt apasabile: sunt create la clinica, in MedSoft, nu la noi.
 */
export const MedsoftBusySection = ({
  date,
  days = 1,
  doctorId = null,
}: {
  date: Date;
  days?: number;
  doctorId?: number | null;
}): JSX.Element | null => {
  const { blocks } = useMedsoftBusy(date, days, doctorId);

  if (blocks.length === 0) {
    return null;
  }

  return (
    <section className="mt-3 rounded-[18px] border border-[#E7E3D6] bg-[#FBF8EF] px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[14px] font-normal uppercase tracking-[0.1em] text-[#8A5A12]">
          <Ban className="h-3.5 w-3.5" />
          Ocupat în MedSoft
        </p>
        <span className="text-[14px] font-normal text-[#8A5A12]">
          {blocks.length} {blocks.length === 1 ? "interval" : "intervale"}
        </span>
      </div>
      <ul className="mt-1.5 space-y-1">
        {blocks.slice(0, 12).map((block) => (
          <li
            className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-[12px] bg-white/70 px-2.5 py-1.5 text-[14px] text-[#5A4A2B]"
            key={`${block.doctor_id}-${block.start_date_time}`}
          >
            <span className="font-medium tabular-nums">
              {timeLabel(block.start_date_time)}–{timeLabel(block.end_date_time)}
            </span>
            <span className="text-[#8A7A56]">{dayLabel.format(new Date(block.start_date_time))}</span>
            <span className="truncate">{block.doctor_name}</span>
            <span className="ml-auto rounded-full bg-[#FDF3DC] px-2 py-0.5 text-[14px] font-normal uppercase tracking-[0.06em] text-[#8A5A12]">
              {block.label}
            </span>
          </li>
        ))}
      </ul>
      {blocks.length > 12 ? (
        <p className="mt-1 text-[14px] text-[#8A7A56]">+ alte {blocks.length - 12} intervale ocupate</p>
      ) : null}
    </section>
  );
};
