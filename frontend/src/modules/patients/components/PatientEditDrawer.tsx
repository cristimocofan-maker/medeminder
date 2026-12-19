import { AlertCircle, ArrowLeft, ChevronDown, ChevronRight, Save, X } from "lucide-react";
import { Select } from "../../../shared/ui/select";
import { FloatInput } from "../../../shared/ui/float-field";
import { AxiosError } from "axios";
import type { ReactNode } from "react";
import type { ApiErrorResponse } from "../../../shared/types/api";
import type { PatientFormValues } from "../patients.schema";

type FieldShellProps = {
  label: string;
  htmlFor: string;
  children: ReactNode;
  error?: string;
  required?: boolean;
};

const FieldShell = ({ children, error, htmlFor, label, required = false }: FieldShellProps): JSX.Element => {
  return (
    <label className="block space-y-2" htmlFor={htmlFor}>
      <span className="flex items-center gap-2 text-sm font-medium tracking-[0.01em] text-ink">
        {label}
        {required ? <span className="text-danger">*</span> : null}
      </span>
      {children}
      {error !== undefined ? <p className="text-sm font-medium text-danger">{error}</p> : null}
    </label>
  );
};

interface PatientEditDrawerProps {
  ageLabel: string;
  allergiesLength: number;
  bloodType: string | null;
  chronicConditionsLength: number;
  currentMedicationLength: number;
  derivedBirthDateDisplay: string;
  derivedSex: string;
  errors: Record<string, { message?: string } | undefined>;
  isObservationsCollapsed: boolean;
  isOpen: boolean;
  isPending: boolean;
  isSubmitting: boolean;
  mutationError: unknown;
  onBloodTypeChange: (value: string) => void;
  onClose: () => void;
  onSubmit: () => void;
  onToggleObservations: () => void;
  registerAllergies: any;
  registerChronicConditions: any;
  registerCurrentMedication: any;
  registerNotes: any;
  registerPatientDisplayName: any;
  registerCnp: any;
  registerCity: any;
  registerPhoneNumber: any;
  registerEmail: any;
  setValue: (fieldName: keyof PatientFormValues, value: boolean) => void;
  statusLabel: string;
  watchedIsActive: boolean;
  watchedNotesLength: number;
}

export const PatientEditDrawer = ({
  ageLabel,
  allergiesLength,
  bloodType,
  chronicConditionsLength,
  currentMedicationLength,
  derivedBirthDateDisplay,
  derivedSex,
  errors,
  isObservationsCollapsed,
  isOpen,
  isPending,
  isSubmitting,
  mutationError,
  onBloodTypeChange,
  onClose,
  onSubmit,
  onToggleObservations,
  registerAllergies,
  registerChronicConditions,
  registerCurrentMedication,
  registerNotes,
  registerPatientDisplayName,
  registerCnp,
  registerCity,
  registerPhoneNumber,
  registerEmail,
  setValue,
  watchedIsActive,
  watchedNotesLength,
}: PatientEditDrawerProps): JSX.Element | null => {
  if (!isOpen) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/30 ">
      <div className="flex h-full w-full max-w-[760px] flex-col overflow-y-auto border-l border-slate-200 bg-white p-5">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <p className="text-[14px] font-normal uppercase tracking-[0.16em] text-slate-400">Editare</p>
            <h2 className="mt-2 text-2xl font-medium text-ink">Actualizează profilul pacientului</h2>
          </div>
          <button
            className="rounded-full border border-slate-200 p-2 text-slate-500 transition hover:border-slate-300 hover:text-slate-700"
            onClick={onClose}
            type="button"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-2">
          {/* MED-UX-056: float label — eticheta stă în cîmp, fără rînd separat. */}
          <FloatInput
            error={errors.patient_display_name?.message ?? null}
            id="patient_display_name"
            label="Nume pacient"
            required
            {...registerPatientDisplayName}
          />
          <FloatInput
            error={errors.cnp?.message ?? null}
            hint="13 cifre"
            id="cnp"
            inputMode="numeric"
            label="CNP"
            maxLength={13}
            required
            {...registerCnp}
          />
          <FloatInput
            error={errors.phone_number?.message ?? null}
            id="phone_number"
            label="Telefon"
            required
            {...registerPhoneNumber}
          />
          <FloatInput
            error={errors.email?.message ?? null}
            id="email"
            label="Email"
            type="email"
            {...registerEmail}
          />
          <FloatInput
            error={errors.city?.message ?? null}
            id="city"
            label="Oraș"
            required
            {...registerCity}
          />
          <FieldShell error={errors.is_active?.message} htmlFor="is_active" label="Status pacient" required>
            <Select
              className="input-base"
              id="is_active"
              onChange={(next) => setValue("is_active", next === "true")}
              options={[
                { value: "true", label: "Activ" },
                { value: "false", label: "Inactiv" },
              ]}
              value={watchedIsActive ? "true" : "false"}
            />
          </FieldShell>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="rounded-[18px] border border-slate-200 bg-slate-50 px-3 py-2.5">
            <p className="text-[14px] font-normal uppercase tracking-[0.14em] text-slate-400">Sex</p>
            <p className="mt-1 text-sm font-medium text-ink">{derivedSex === "" ? "-" : derivedSex}</p>
          </div>
          <div className="rounded-[18px] border border-slate-200 bg-slate-50 px-3 py-2.5">
            <p className="text-[14px] font-normal uppercase tracking-[0.14em] text-slate-400">Data nașterii</p>
            <p className="mt-1 text-sm font-medium text-ink">
              {derivedBirthDateDisplay === "" ? "-" : derivedBirthDateDisplay}
            </p>
          </div>
          <div className="rounded-[18px] border border-slate-200 bg-slate-50 px-3 py-2.5">
            <p className="text-[14px] font-normal uppercase tracking-[0.14em] text-slate-400">Vârstă</p>
            <p className="mt-1 text-sm font-medium text-ink">{ageLabel}</p>
          </div>
        </div>

        <div className="mt-5 rounded-[18px] border border-slate-200 bg-slate-50/60 p-4">
          <div className="mb-4">
            <p className="text-[14px] font-normal uppercase tracking-[0.16em] text-slate-400">Fișa pacientului</p>
            <h3 className="mt-2 text-lg font-medium text-ink">Context medical</h3>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <FieldShell error={errors.blood_type?.message} htmlFor="blood_type" label="Grupă sanguină">
              <Select
                ariaLabel="Grupă sanguină"
                className="input-base"
                id="blood_type"
                onChange={onBloodTypeChange}
                options={[
                  { value: "", label: "Nespecificată" },
                  { value: "0 Rh+", label: "0 Rh+" },
                  { value: "0 Rh-", label: "0 Rh-" },
                  { value: "A Rh+", label: "A Rh+" },
                  { value: "A Rh-", label: "A Rh-" },
                  { value: "B Rh+", label: "B Rh+" },
                  { value: "B Rh-", label: "B Rh-" },
                  { value: "AB Rh+", label: "AB Rh+" },
                  { value: "AB Rh-", label: "AB Rh-" },
                ]}
                value={bloodType ?? ""}
              />
            </FieldShell>
            <div className="rounded-[18px] border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
              Completează aici datele medicale care trebuie văzute rapid în fișa pacientului.
            </div>
            <FieldShell error={errors.allergies?.message} htmlFor="allergies" label="Alergii">
              <textarea
                className="input-base min-h-[92px] resize-y"
                id="allergies"
                maxLength={500}
                {...registerAllergies}
              />
              <p className="text-[14px] font-normal text-slate-400">{allergiesLength} / 500</p>
            </FieldShell>
            <FieldShell
              error={errors.chronic_conditions?.message}
              htmlFor="chronic_conditions"
              label="Afecțiuni cronice"
            >
              <textarea
                className="input-base min-h-[92px] resize-y"
                id="chronic_conditions"
                maxLength={500}
                {...registerChronicConditions}
              />
              <p className="text-[14px] font-normal text-slate-400">{chronicConditionsLength} / 500</p>
            </FieldShell>
            <div className="md:col-span-2">
              <FieldShell
                error={errors.current_medication?.message}
                htmlFor="current_medication"
                label="Medicație curentă"
              >
                <textarea
                  className="input-base min-h-[92px] resize-y"
                  id="current_medication"
                  maxLength={500}
                  {...registerCurrentMedication}
                />
                <p className="text-[14px] font-normal text-slate-400">{currentMedicationLength} / 500</p>
              </FieldShell>
            </div>
          </div>
        </div>

        <div className="mt-4 rounded-[18px] border border-slate-200 bg-slate-50/70 px-4 py-3">
          <button
            className="flex w-full items-center justify-between gap-3 text-left"
            onClick={onToggleObservations}
            type="button"
          >
            <div>
              <p className="text-sm font-medium text-ink">Adaugă observații</p>
              <p className="mt-1 text-[14px] text-slate-500">
                Completează observațiile doar când sunt relevante pentru fluxul clinic.
              </p>
            </div>
            <span className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-[14px] font-normal text-slate-600">
              {watchedNotesLength} / 600
              {isObservationsCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </span>
          </button>

          {!isObservationsCollapsed ? (
            <div className="mt-3">
              <FieldShell error={errors.notes?.message} htmlFor="notes" label="Observații utile">
                <textarea className="input-base min-h-[88px] resize-y" id="notes" maxLength={600} {...registerNotes} />
              </FieldShell>
            </div>
          ) : null}
        </div>

        {mutationError !== null ? (
          <div className="mt-4 rounded-[20px] border border-danger/20 bg-orange-50 px-4 py-4 text-danger">
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 flex-none" />
              <div>
                <p className="font-medium">Nu am putut salva datele</p>
                <p className="mt-1 text-sm text-danger/90">
                  {mutationError instanceof AxiosError
                    ? (mutationError.response?.data.message ?? "Verifică datele introduse și încearcă din nou.")
                    : "A apărut o problemă temporară. Încearcă din nou."}
                </p>
              </div>
            </div>
          </div>
        ) : null}

        <div className="mt-6 flex flex-col gap-3 border-t border-slate-200 pt-4 sm:flex-row sm:justify-end">
          <button className="button-secondary gap-2" onClick={onClose} type="button">
            <ArrowLeft className="h-4 w-4" />
            Renunță
          </button>
          <button
            className="button-primary gap-2"
            disabled={isPending || isSubmitting}
            onClick={onSubmit}
            type="button"
          >
            {isPending ? "Salvăm..." : "Salvează modificările"}
            <Save className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
