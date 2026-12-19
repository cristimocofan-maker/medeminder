import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, FileSignature, LoaderCircle, Printer, ShieldCheck, Undo2 } from "lucide-react";
import { grantAppointmentConsent, getAppointmentConsent, revokeAppointmentConsent } from "./patient-consents.api";

/**
 * MED-FLOW-001: acordul GDPR la preluarea pacientului.
 * Varianta aprobata: se tipareste acordul si se semneaza pe hartie; in sistem ramane
 * consemnarea (cand, de catre cine, ce versiune de text).
 */

interface PatientConsentCardProps {
  appointmentId: number | null;
  clinicName: string;
  onGranted?: () => void;
  patientName: string;
  /** Cat timp datele obligatorii ale pacientului nu sunt complete, acordul nu poate fi consemnat. */
  isBlocked?: boolean;
  blockedHint?: string;
}

const GDPR_TEXT = [
  "Prin prezenta confirm ca am fost informat(a) cu privire la prelucrarea datelor mele cu caracter personal",
  "in scopul acordarii serviciilor medicale, al evidentei consultatiilor si al emiterii documentelor medicale.",
  "Am fost informat(a) despre drepturile prevazute de Regulamentul (UE) 2016/679 (GDPR): acces, rectificare,",
  "stergere, restrictionare, portabilitate si opozitie, precum si despre dreptul de a depune plangere la ANSPDCP.",
  "Datele sunt prelucrate de personalul autorizat al clinicii, cu confidentialitate, si nu sunt transmise",
  "in scopuri de marketing fara un acord separat.",
].join(" ");

const formatConsentDate = (value: string): string => {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
};

export const PatientConsentCard = ({
  appointmentId,
  clinicName,
  onGranted,
  patientName,
  isBlocked = false,
  blockedHint,
}: PatientConsentCardProps): JSX.Element => {
  const queryClient = useQueryClient();
  const consentQuery = useQuery({
    queryKey: ["appointment-consent", appointmentId],
    queryFn: async () => getAppointmentConsent(appointmentId as number),
    enabled: appointmentId !== null,
    staleTime: 30_000,
  });

  const consentState = consentQuery.data;

  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: ["appointment-consent", appointmentId] });
    onGranted?.();
  };

  const grantMutation = useMutation({
    mutationFn: async () => grantAppointmentConsent(appointmentId as number),
    onSuccess: invalidate,
  });

  const revokeMutation = useMutation({
    mutationFn: async () => revokeAppointmentConsent(appointmentId as number),
    onSuccess: invalidate,
  });

  const handlePrint = (): void => {
    const printWindow = window.open("", "_blank", "width=820,height=1000");

    if (printWindow === null) {
      return;
    }

    const grantedAt = consentState?.consent?.granted_at;
    const version = consentState?.consent?.consent_version ?? "1.0";

    printWindow.document.write(`<!DOCTYPE html>
<html lang="ro"><head><meta charset="utf-8" /><title>Acord GDPR - ${patientName}</title>
<style>
  @page { size: A4; margin: 18mm 16mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #0f1a1d; font-size: 12.5pt; line-height: 1.55; }
  h1 { font-size: 15pt; margin: 0 0 4mm; }
  .meta { font-size: 10.5pt; color: #46585f; margin-bottom: 8mm; }
  .box { border: 1px solid #d2d7cd; border-radius: 3mm; padding: 6mm; }
  .sign { margin-top: 16mm; display: flex; justify-content: space-between; gap: 10mm; }
  .line { border-top: 1px solid #0f1a1d; padding-top: 2mm; width: 45%; font-size: 10.5pt; }
  .note { margin-top: 6mm; font-size: 10pt; color: #46585f; }
</style></head><body>
  <h1>Acord privind prelucrarea datelor cu caracter personal</h1>
  <div class="meta">
    ${clinicName} &middot; Pacient: ${patientName} &middot; Versiune text: ${version}
    ${grantedAt === undefined ? "" : `&middot; Consemnat in sistem: ${formatConsentDate(grantedAt)}`}
  </div>
  <div class="box">${GDPR_TEXT}</div>
  <div class="sign">
    <div class="line">Data: ____________________</div>
    <div class="line">Semnatura pacientului</div>
  </div>
  <div class="note">Document tiparit din MedReminder. Exemplarul semnat se pastreaza in fisa pacientului.</div>
</body></html>`);
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
  };

  if (appointmentId === null) {
    return <></>;
  }

  const isGranted = consentState?.consented === true;
  const isBusy = grantMutation.isPending || revokeMutation.isPending || consentQuery.isPending;

  return (
    <div
      className={`rounded-2xl border p-3 ${isGranted ? "border-emerald-200 bg-emerald-50/60" : isBlocked ? "border-amber-200 bg-amber-50/60" : "border-[#E3E5DE] bg-[#F7F8F4]"}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-1.5 text-[14px] font-normal uppercase tracking-[0.14em] text-[#0F4C5C]">
            <ShieldCheck className="h-4 w-4" />
            Acord GDPR
          </p>
          <p className="mt-1 text-[14px] font-normal text-[#5C6A6E]">
            {isGranted && consentState?.consent !== null && consentState !== undefined
              ? `Consemnat la ${formatConsentDate(consentState.consent.granted_at)} · versiunea ${consentState.consent.consent_version}`
              : "Se tipareste acordul si se semneaza pe hartie, apoi se consemneaza aici."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E9ECE5] bg-white px-2.5 py-1.5 text-[14px] font-normal text-[#5C6A6E] transition hover:bg-[#FFFFFF] disabled:cursor-not-allowed disabled:opacity-60"
            disabled={isBlocked}
            onClick={handlePrint}
            title={isBlocked ? (blockedHint ?? "Completează întâi datele obligatorii.") : "Tipărește acordul"}
            type="button"
          >
            <Printer className="h-3.5 w-3.5" />
            Tipărește acordul
          </button>

          {isGranted ? (
            <button
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E9ECE5] bg-white px-2.5 py-1.5 text-[14px] font-normal text-[#5C6A6E] transition hover:bg-[#FFFFFF] disabled:opacity-60"
              disabled={isBusy}
              onClick={() => revokeMutation.mutate()}
              type="button"
            >
              {revokeMutation.isPending ? (
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Undo2 className="h-3.5 w-3.5" />
              )}
              Anuleaza consemnarea
            </button>
          ) : (
            <button
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-2.5 py-1.5 text-[14px] font-normal text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={isBusy || isBlocked}
              onClick={() => grantMutation.mutate()}
              title={isBlocked ? (blockedHint ?? "Completează întâi datele obligatorii.") : "Consemnează acordul"}
              type="button"
            >
              {grantMutation.isPending ? (
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileSignature className="h-3.5 w-3.5" />
              )}
              Consemnez acordul
            </button>
          )}
        </div>
      </div>

      {isBlocked && !isGranted ? (
        <p className="mt-2 inline-flex items-center gap-1.5 text-[14px] font-normal text-amber-800">
          <AlertTriangle className="h-3.5 w-3.5" />
          {blockedHint ?? "Completează întâi datele obligatorii ale pacientului."}
        </p>
      ) : null}

      {isGranted ? (
        <p className="mt-2 inline-flex items-center gap-1.5 text-[14px] font-normal text-emerald-700">
          <Check className="h-3.5 w-3.5" />
          Acord consemnat. Pastreaza exemplarul semnat in fisa pacientului.
        </p>
      ) : null}
    </div>
  );
};
