import { CalendarPlus, MessageSquareText, RefreshCcw } from "lucide-react";
import { useClinicBranding } from "../../../shared/branding/use-clinic-branding";

interface PatientHeaderProps {
  ageCity: string;
  initials: string;
  isActive: boolean;
  /** MED-UX-059: pe desktop acțiunile stau în cardul „Acțiuni rapide”, ca să nu fie dublate. */
  hideActionsOnDesktop?: boolean;
  name: string;
  onOpenSms: () => void;
  onQuickAppointment: () => void;
  onReschedule: () => void;
  phoneNumber: string;
}

const summaryItemClassName =
  "inline-flex items-center rounded-lg border border-[#EDF0E8] bg-[#F7F8F4] px-2.5 py-1 text-[14px] font-normal text-[#33454C]";

export const PatientHeader = ({
  ageCity,
  initials,
  isActive,
  hideActionsOnDesktop = false,
  name,
  onOpenSms,
  onQuickAppointment,
  onReschedule,
  phoneNumber,
}: PatientHeaderProps): JSX.Element => {
  // MED-BRAND-001: sigla clinicii pe fisa pacientului (documentul care se tipareste).
  const { branding } = useClinicBranding();
  const hasAgeCity = ageCity.trim() !== "";

  return (
    <section className="rounded-[20px] border border-[#EDF0E8] bg-[#FFFFFF] px-4 py-3">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          {branding?.logo_url === null || branding?.logo_url === undefined ? null : (
            <div className="hidden h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-2xl border border-[#EDF0E8] bg-white p-1 sm:grid">
              <img
                alt={branding.display_name}
                className="max-h-full max-w-full object-contain"
                src={branding.logo_url}
              />
            </div>
          )}
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#EFF2EA] text-base font-medium text-[#8A5A00]">
            {initials}
          </div>

          {/* MED-UX-066: telefonul sta pe acelasi rind cu numele; al doilea rind a disparut
              (si odata cu el pastila goala afisata cind pacientul nu are oras). */}
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <h1 className="min-w-0 truncate text-xl font-medium tracking-[-0.01em] text-ink md:text-2xl">{name}</h1>
            <span
              className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-[14px] font-normal uppercase tracking-[0.12em] ${
                isActive ? "bg-emerald-50 text-emerald-800" : "bg-[#F1F3ED] text-[#46585F]"
              }`}
            >
              {isActive ? "Activ" : "Inactiv"}
            </span>
            <span className={`${summaryItemClassName} shrink-0`}>{phoneNumber}</span>
            {hasAgeCity ? <span className={`${summaryItemClassName} shrink-0`}>{ageCity}</span> : null}
          </div>
        </div>

        {/* MED-UX-059: o singura actiune principala cu text; actiunile secundare devin butoane
            cu iconita pe mobil (44x44, eticheta pentru cititoarele de ecran). */}
        <div className={`flex flex-wrap items-center gap-2 xl:justify-end ${hideActionsOnDesktop ? "lg:hidden" : ""}`}>
          <button className="button-primary min-h-0 gap-2 px-3 py-2 text-sm" onClick={onQuickAppointment} type="button">
            <CalendarPlus className="h-4 w-4" />
            Programare rapidă
          </button>
          <button
            aria-label="Trimite SMS"
            className="grid h-11 w-11 place-items-center rounded-xl border border-[#d6dad2] bg-white text-[#33454C] transition hover:border-accent/50 hover:bg-primarySoft/60"
            onClick={onOpenSms}
            title="Trimite SMS"
            type="button"
          >
            <MessageSquareText className="h-4 w-4" />
          </button>
          <button
            aria-label="Reprogramează"
            className="grid h-11 w-11 place-items-center rounded-xl border border-[#d6dad2] bg-white text-[#33454C] transition hover:border-accent/50 hover:bg-primarySoft/60"
            onClick={onReschedule}
            title="Reprogramează"
            type="button"
          >
            <RefreshCcw className="h-4 w-4" />
          </button>
        </div>
      </div>
    </section>
  );
};
