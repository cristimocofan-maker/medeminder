import { FileText, PencilLine } from "lucide-react";
import type { ObservationTagKey } from "./patient-command.helpers";
import { getObservationTagLabel } from "./patient-command.helpers";

interface ObservationsCardProps {
  notes: string | null;
  onEdit: () => void;
  tags: ObservationTagKey[];
}

export const ObservationsCard = ({ notes, onEdit, tags }: ObservationsCardProps): JSX.Element => {
  return (
    <section className="rounded-[18px] border border-slate-200 bg-white p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-sky-50 text-sky-600">
            <FileText className="h-5 w-5" />
          </span>
          <div>
            <p className="text-[14px] font-normal uppercase tracking-[0.16em] text-slate-400">Observații</p>
            <h2 className="mt-1 text-xl font-medium text-ink">Note importante</h2>
          </div>
        </div>
        <button className="button-secondary gap-2" onClick={onEdit} type="button">
          <PencilLine className="h-4 w-4" />
          Editează
        </button>
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        {tags.length > 0 ? (
          tags.map((tag) => (
            <span
              className="rounded-full bg-slate-100 px-3 py-1 text-[14px] font-normal uppercase tracking-[0.14em] text-slate-600"
              key={tag}
            >
              {getObservationTagLabel(tag)}
            </span>
          ))
        ) : (
          <span className="rounded-full border border-dashed border-slate-300 px-3 py-1 text-[14px] font-normal uppercase tracking-[0.14em] text-slate-400">
            Fără etichete detectate
          </span>
        )}
      </div>

      <div className="mt-4 rounded-[18px] border border-slate-200 bg-slate-50 px-4 py-4 text-sm leading-6 text-slate-600">
        {(notes ?? "").trim() === "" ? "Nu există observații salvate pentru acest pacient." : notes}
      </div>
    </section>
  );
};
