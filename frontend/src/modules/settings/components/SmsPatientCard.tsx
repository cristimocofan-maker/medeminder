import { CheckCircle2, ChevronDown, ChevronUp, SendHorizonal } from "lucide-react";
import { Select } from "../../../shared/ui/select";
import { useMemo, useState } from "react";
import {
  SMS_TEMPLATE_DEFINITIONS,
  formatSmsTimestamp,
  renderSmsMessage,
  transliterateSmsText,
} from "../sms-gateway.local";
import type { SmsHistoryItem, SmsMessageContext, SmsTemplateKey } from "../sms-gateway.types";

interface SmsPatientCardProps {
  title?: string;
  subtitle?: string;
  phoneNumber: string;
  patientId: number | null;
  templates: Record<SmsTemplateKey, string>;
  previewContext: SmsMessageContext;
  defaultTemplateKey?: SmsTemplateKey;
  collapsedByDefault?: boolean;
  onSend: (payload: {
    patient_id: number;
    phone_number: string;
    type: SmsTemplateKey;
    message: string;
  }) => Promise<SmsHistoryItem>;
}

export const SmsPatientCard = ({
  title = "SMS pacient",
  subtitle,
  phoneNumber,
  patientId,
  templates,
  previewContext,
  defaultTemplateKey = "confirmation",
  collapsedByDefault = false,
  onSend,
}: SmsPatientCardProps): JSX.Element => {
  const [selectedTemplateKey, setSelectedTemplateKey] = useState<SmsTemplateKey>(defaultTemplateKey);
  const [lastSent, setLastSent] = useState<SmsHistoryItem | null>(null);
  const [isCollapsed, setIsCollapsed] = useState(collapsedByDefault);
  const [isSending, setIsSending] = useState(false);

  // MED-SMS-008: preview-ul arata exact textul care pleaca (transliterat, ca sa incapa intr-un SMS).
  const generatedMessage = useMemo(
    () => transliterateSmsText(renderSmsMessage(templates[selectedTemplateKey], previewContext)),
    [previewContext, selectedTemplateKey, templates],
  );
  const hasUnresolvedTokens = useMemo(() => /\{[a-z_]+\}/i.test(generatedMessage), [generatedMessage]);

  const canSend = patientId !== null && patientId > 0 && phoneNumber.trim() !== "" && !hasUnresolvedTokens;
  const selectedTemplateLabel =
    SMS_TEMPLATE_DEFINITIONS.find((template) => template.key === selectedTemplateKey)?.label ?? selectedTemplateKey;
  const lastSentStatusLabel =
    lastSent === null
      ? null
      : lastSent.status === "sent"
        ? "trimis"
        : lastSent.status === "failed"
          ? "eșuat"
          : "în așteptare";

  const sendWithType = async (type: SmsTemplateKey): Promise<void> => {
    if (patientId === null || patientId <= 0) {
      return;
    }

    const message = transliterateSmsText(renderSmsMessage(templates[type], previewContext));

    if (/\{[a-z_]+\}/i.test(message)) {
      return;
    }

    setIsSending(true);

    try {
      const nextHistoryItem = await onSend({
        patient_id: patientId,
        phone_number: phoneNumber,
        type,
        message,
      });

      setSelectedTemplateKey(type);
      setLastSent(nextHistoryItem);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <section className="rounded-[32px] border border-slate-200 bg-white p-5 md:p-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <span className="badge-soft">SMS pacient</span>
          <h3 className="mt-4 text-2xl font-medium text-ink">{title}</h3>
        </div>

        <button
          aria-expanded={!isCollapsed}
          className="button-secondary gap-2 self-start px-4 py-2 text-sm"
          onClick={() => setIsCollapsed((currentValue) => !currentValue)}
          type="button"
        >
          {isCollapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
          {isCollapsed ? "Deschide zona SMS" : "Restrânge zona SMS"}
        </button>
      </div>

      {isCollapsed ? (
        <div className="mt-5 flex flex-wrap items-center gap-3 rounded-[24px] border border-slate-200 bg-slate-50 px-4 py-3">
          <span className="text-sm font-medium text-slate-700">
            {phoneNumber.trim() === "" ? "Fără număr pacient" : phoneNumber}
          </span>
          <span className="rounded-full bg-white px-3 py-1 text-[14px] font-normal text-slate-600">
            Template: {selectedTemplateLabel}
          </span>
          <span
            className={`rounded-full px-3 py-1 text-[14px] font-normal ${canSend ? "bg-emerald-50 text-emerald-700" : "bg-slate-200 text-slate-600"}`}
          >
            {canSend ? "Pregătit pentru trimitere" : "Inactiv până la salvarea pacientului"}
          </span>
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-1 gap-4 lg:items-start lg:grid-cols-[minmax(280px,0.9fr)_minmax(0,1.1fr)]">
          <div className="space-y-4 rounded-[28px] border border-slate-200 bg-slate-50 p-4">
            <div>
              <p className="text-[14px] font-normal uppercase tracking-[0.16em] text-slate-500">Numărul pacientului</p>
              <p className="mt-1 text-lg font-medium text-ink">
                {phoneNumber.trim() === "" ? "Lipseaște numărul pacientului" : phoneNumber}
              </p>
            </div>

            <div>
              <label className="mb-2 block text-sm font-medium text-ink" htmlFor={`sms-template-${title}`}>
                Template selectat
              </label>
              <Select
                className="input-base"
                id={`sms-template-${title}`}
                onChange={(next) => setSelectedTemplateKey(next as SmsTemplateKey)}
                options={SMS_TEMPLATE_DEFINITIONS.map((template) => ({ value: template.key, label: template.label }))}
                value={selectedTemplateKey}
              />
            </div>

            <button
              className="button-primary gap-2"
              disabled={!canSend || isSending}
              onClick={() => void sendWithType(selectedTemplateKey)}
              type="button"
            >
              <SendHorizonal className="h-4 w-4" />
              {isSending ? "Se trimite..." : "Trimite acum"}
            </button>

            {!canSend ? (
              <p className="text-sm leading-6 text-slate-500">
                {hasUnresolvedTokens
                  ? "Template-ul selectat are încă variabile nerezolvate. Completează contextul programării înainte de trimitere."
                  : "Pentru trimitere este necesar un pacient real cu patient_id numeric și un număr de telefon complet."}
              </p>
            ) : null}

            {lastSent !== null && lastSentStatusLabel !== null ? (
              <div className="rounded-[22px] border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
                <div className="flex flex-wrap items-center gap-2 font-medium">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Ultima acțiune SMS</span>
                  <span className="rounded-full bg-white/80 px-2.5 py-1 text-[14px] font-normal text-emerald-800">
                    {lastSentStatusLabel}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                  <span>{selectedTemplateLabel}</span>
                  <span>{formatSmsTimestamp(lastSent.sent_at)}</span>
                </div>
              </div>
            ) : null}
          </div>

          <div className="rounded-[28px] border border-slate-200 bg-[linear-gradient(180deg,#ffffff_0%,#fbfcfd_100%)] p-4">
            <p className="text-[14px] font-normal uppercase tracking-[0.16em] text-slate-500">Preview mesaj</p>
            <div className="mt-3 rounded-[24px] border border-slate-200 bg-slate-50 px-4 py-4">
              <p className="whitespace-pre-wrap text-sm leading-6 text-ink">{generatedMessage}</p>
            </div>

            {hasUnresolvedTokens ? (
              <p className="mt-3 text-sm leading-6 text-amber-700">
                Mesajul conține încă tokeni precum doctor, dată sau link. Trimiterea rămâne blocată până când contextul
                este complet.
              </p>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
};
