import { HeartPulse } from "lucide-react";

const medicalRows = [
  { label: "Grupă sanguină", value: null },
  { label: "Alergii", value: null },
  { label: "Afecțiuni cronice", value: null },
  { label: "Medicație curentă", value: null },
] as const;

export const MedicalInfoCard = (): JSX.Element => {
  return (
    <section className="rounded-[18px] border border-slate-200 bg-white p-5">
      <div className="flex items-center gap-3">
        <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
          <HeartPulse className="h-5 w-5" />
        </span>
        <div>
          <p className="text-[14px] font-normal uppercase tracking-[0.16em] text-slate-400">Medical</p>
          <h2 className="mt-1 text-xl font-medium text-ink">Context medical rapid</h2>
        </div>
      </div>

      <div className="mt-5 grid gap-3">
        {medicalRows.map((row) => (
          <div
            className="flex items-start justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3"
            key={row.label}
          >
            <span className="text-sm font-medium text-slate-500">{row.label}</span>
            <span className="text-sm font-medium text-slate-700">
              {row.value ?? "Nespecificat în datele pacientului"}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
};
