import { PencilLine } from "lucide-react";
import type { ReactNode } from "react";
import type { ObservationTagKey } from "./patient-command.helpers";
import { getObservationTagLabel } from "./patient-command.helpers";

interface PatientInfoCardProps {
  allergies: string | null;
  birthDate: string;
  bloodType: string | null;
  city: string | null;
  cnp: string | null;
  chronicConditions: string | null;
  email: string | null;
  name: string;
  notes: string | null;
  onEdit: () => void;
  currentMedication: string | null;
  phoneNumber: string;
  sex: string;
  statusLabel: string;
  tags: ObservationTagKey[];
}

/**
 * MED-UX-058: fișa se citește ca o listă „etichetă — valoare”, fără casete pe fiecare rînd.
 * Un singur punct de editare (creionul din colț, 44×44) înlocuiește cele trei butoane
 * „Editează …” care împingeau titlul pe două rînduri și adăugau ~150px de „chrome”.
 * Valorile lipsă apar ca un „—” discret, nu ca textul repetat „Lipsește”.
 */

const rowClassName = "flex items-baseline justify-between gap-3 border-b border-slate-100 py-1.5";

const sectionLabelClassName = "text-[14px] font-normal uppercase tracking-[0.14em] text-slate-400";

const Field = ({ label, value }: { label: string; value: ReactNode }): JSX.Element => (
  <div className={rowClassName}>
    <dt className="shrink-0 text-[14px] font-normal text-slate-500">{label}</dt>
    <dd className="min-w-0 truncate text-right text-[14px] font-medium text-slate-800">{value}</dd>
  </div>
);

const valoare = (value: string | null | undefined, fallback = "—"): ReactNode =>
  value === null || value === undefined || value.trim() === "" ? (
    <span className="font-normal text-slate-400">{fallback}</span>
  ) : (
    value
  );

export const PatientInfoCard = ({
  allergies,
  birthDate,
  bloodType,
  city,
  cnp,
  chronicConditions,
  email,
  name,
  notes,
  onEdit,
  currentMedication,
  phoneNumber,
  sex,
  statusLabel,
  tags,
}: PatientInfoCardProps): JSX.Element => {
  const hasNotes = (notes ?? "").trim() !== "";

  return (
    <section className="rounded-[18px] border border-slate-200 bg-white p-4 sm:p-5">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={sectionLabelClassName}>Fișa pacientului</p>
          <h2 className="mt-1 text-[17px] font-medium leading-tight text-ink">Date personale și medicale</h2>
        </div>
        <button
          aria-label="Editează fișa pacientului"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:border-emerald-300 hover:text-emerald-700 active:bg-emerald-50"
          onClick={onEdit}
          title="Editează fișa"
          type="button"
        >
          <PencilLine className="h-[18px] w-[18px]" />
        </button>
      </header>

      <dl className="mt-3 grid grid-cols-1 gap-x-6 sm:grid-cols-2">
        <Field label="Nume" value={name} />
        <Field label="CNP" value={valoare(cnp)} />
        <Field label="Status" value={statusLabel} />
        <Field label="Telefon" value={phoneNumber} />
        <Field label="Email" value={valoare(email)} />
        <Field label="Oraș" value={valoare(city)} />
        <Field label="Sex" value={valoare(sex)} />
        <Field label="Data nașterii" value={valoare(birthDate)} />
      </dl>

      <p className={`${sectionLabelClassName} mt-4`}>Context medical</p>
      <dl className="mt-1 grid grid-cols-1 gap-x-6 sm:grid-cols-2">
        <Field label="Grupă sanguină" value={valoare(bloodType, "Nespecificată")} />
        <Field label="Alergii" value={valoare(allergies, "Nespecificate")} />
        <Field label="Afecțiuni cronice" value={valoare(chronicConditions, "Nespecificate")} />
        <Field label="Medicație curentă" value={valoare(currentMedication, "Nespecificată")} />
      </dl>

      <p className={`${sectionLabelClassName} mt-4`}>Observații</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {tags.length > 0 ? (
          tags.map((tag) => (
            <span
              className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[14px] font-normal uppercase tracking-[0.1em] text-slate-600"
              key={tag}
            >
              {getObservationTagLabel(tag)}
            </span>
          ))
        ) : (
          <span className="text-[14px] text-slate-400">Fără etichete</span>
        )}
      </div>

      <p className={`mt-2 text-[14px] leading-6 ${hasNotes ? "text-slate-700" : "text-slate-400"}`}>
        {hasNotes ? notes : "Nicio observație salvată."}
      </p>
    </section>
  );
};
