import { Download, FileArchive } from "lucide-react";

interface PatientDocumentItem {
  date: string;
  fileName: string;
  sizeLabel: string;
}

interface DocumentsCardProps {
  documents: PatientDocumentItem[];
}

export const DocumentsCard = ({ documents }: DocumentsCardProps): JSX.Element => {
  return (
    <section className="rounded-[18px] border border-slate-200 bg-white p-5">
      <div className="flex items-center gap-3">
        <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-violet-50 text-violet-600">
          <FileArchive className="h-5 w-5" />
        </span>
        <div>
          <p className="text-[14px] font-normal uppercase tracking-[0.16em] text-slate-400">Documente</p>
          <h2 className="mt-1 text-xl font-medium text-ink">Fișiere pacient</h2>
        </div>
      </div>

      {documents.length === 0 ? (
        <div className="mt-5 rounded-[18px] border border-dashed border-slate-200 bg-slate-50 px-4 py-5 text-sm text-slate-500">
          Nu există documente încărcate pentru acest pacient.
        </div>
      ) : (
        <div className="mt-5 space-y-3">
          {documents.map((document) => (
            <div
              className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3"
              key={`${document.fileName}-${document.date}`}
            >
              <div>
                <p className="text-sm font-medium text-ink">{document.fileName}</p>
                <p className="mt-1 text-[14px] text-slate-500">
                  {document.sizeLabel} · {document.date}
                </p>
              </div>
              <button className="button-secondary gap-2" type="button">
                <Download className="h-4 w-4" />
                Descarcă
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
