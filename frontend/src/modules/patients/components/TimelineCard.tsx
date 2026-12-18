import { CalendarDays, FilePenLine, MessageSquareText, RefreshCcw } from "lucide-react";
import type { TimelineItem } from "./patient-command.helpers";
import { formatDateTimeLabel } from "./patient-command.helpers";

interface TimelineCardProps {
  items: TimelineItem[];
}

const getTimelineIcon = (kind: TimelineItem["kind"]): typeof CalendarDays => {
  if (kind === "sms") {
    return MessageSquareText;
  }

  if (kind === "note") {
    return FilePenLine;
  }

  if (kind === "reschedule") {
    return RefreshCcw;
  }

  return CalendarDays;
};

export const TimelineCard = ({ items }: TimelineCardProps): JSX.Element => {
  return (
    <section className="rounded-[18px] border border-slate-200 bg-white p-5">
      <div>
        <p className="text-[14px] font-normal uppercase tracking-[0.16em] text-slate-400">Activitate</p>
        <h2 className="mt-2 text-xl font-medium text-ink">Timeline pacient</h2>
      </div>

      {items.length === 0 ? (
        <div className="mt-5 rounded-[18px] border border-dashed border-slate-200 bg-slate-50 px-4 py-5 text-sm text-slate-500">
          Nu există activitate înregistrată încă pentru acest pacient.
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          {items.map((item, index) => {
            const Icon = getTimelineIcon(item.kind);

            return (
              <div className="relative flex gap-3" key={item.id}>
                <div className="relative flex w-10 shrink-0 flex-col items-center">
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-slate-100 text-slate-600">
                    <Icon className="h-4 w-4" />
                  </span>
                  {index < items.length - 1 ? <span className="mt-2 h-full w-px bg-slate-200" /> : null}
                </div>

                <div className="min-w-0 flex-1 rounded-[16px] border border-slate-200 bg-slate-50 px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium text-ink">{item.title}</p>
                    <p className="text-[14px] font-normal text-slate-400">{formatDateTimeLabel(item.timestamp)}</p>
                  </div>
                  <p className="mt-2 line-clamp-3 text-sm leading-6 text-slate-600">{item.description}</p>
                  {item.status !== undefined ? (
                    <p className="mt-2 text-[14px] font-normal uppercase tracking-[0.12em] text-slate-400">
                      {item.status}
                    </p>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
