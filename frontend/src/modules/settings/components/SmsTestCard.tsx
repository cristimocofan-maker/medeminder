import { SendHorizonal } from "lucide-react";
import { Select } from "../../../shared/ui/select";
import { useEffect, useMemo, useState } from "react";
import {
  DEFAULT_SMS_TEMPLATES,
  SMS_TEMPLATE_DEFINITIONS,
  formatSmsTimestamp,
  renderSmsMessage,
} from "../sms-gateway.local";
import type { SmsGatewayTestResult, SmsMessageContext, SmsTemplateKey } from "../sms-gateway.types";

interface SmsTestCardProps {
  templates: Record<SmsTemplateKey, string>;
  lastResult: SmsGatewayTestResult | null;
  defaultPhoneNumber?: string | null;
  defaultMessage?: string | null;
  onSend: (payload: {
    phone_number: string;
    template_key: SmsTemplateKey;
    message: string;
  }) => Promise<SmsGatewayTestResult>;
}

export const SmsTestCard = ({
  templates,
  lastResult,
  defaultPhoneNumber,
  defaultMessage,
  onSend,
}: SmsTestCardProps): JSX.Element => {
  const [phoneNumber, setPhoneNumber] = useState(defaultPhoneNumber ?? "");
  const [selectedTemplateKey, setSelectedTemplateKey] = useState<SmsTemplateKey>("confirmation");
  const [localResult, setLocalResult] = useState<SmsGatewayTestResult | null>(null);
  const [isSending, setIsSending] = useState(false);

  const testContext: SmsMessageContext = {
    confirmation_link: null,
    reschedule_link: null,
    cancel_link: null,
  };

  useEffect(() => {
    setPhoneNumber(defaultPhoneNumber ?? "");
  }, [defaultPhoneNumber]);

  const generatedMessage = useMemo(() => {
    const template = templates[selectedTemplateKey] ?? DEFAULT_SMS_TEMPLATES[selectedTemplateKey];

    return renderSmsMessage(template, testContext);
  }, [selectedTemplateKey, templates]);

  const effectiveMessage = defaultMessage?.trim() ? defaultMessage : generatedMessage;

  const result = localResult ?? lastResult;

  return (
    <section className="rounded-[32px] border border-slate-200 bg-white p-5 md:p-6">
      <div>
        <span className="badge-soft">Test SMS</span>
        <h3 className="mt-4 text-2xl font-medium text-ink">Testează trimiterea unui SMS</h3>
        <p className="mt-3 text-sm leading-6 text-slate-500">
          Trimite un SMS real folosind configurarea salvată pentru clinică. Numărul și mesajul de test pot fi preluate
          direct din setările gateway-ului.
        </p>
      </div>

      <div className="mt-6 space-y-4">
        <div>
          <label className="mb-2 block text-sm font-medium text-ink" htmlFor="sms-test-phone-number">
            Număr telefon
          </label>
          <input
            className="input-base"
            id="sms-test-phone-number"
            onChange={(event) => setPhoneNumber(event.target.value)}
            placeholder="07xxxxxxxx"
            value={phoneNumber}
          />
        </div>

        <div>
          <label className="mb-2 block text-sm font-medium text-ink" htmlFor="sms-test-template">
            Template
          </label>
          <Select
            className="input-base"
            id="sms-test-template"
            onChange={(next) => setSelectedTemplateKey(next as SmsTemplateKey)}
            options={SMS_TEMPLATE_DEFINITIONS.map((template) => ({ value: template.key, label: template.label }))}
            value={selectedTemplateKey}
          />
        </div>

        <div>
          <p className="mb-2 block text-sm font-medium text-ink">Mesaj trimis</p>
          <div className="rounded-[24px] border border-slate-200 bg-slate-50 px-4 py-4">
            <p className="whitespace-pre-wrap text-sm leading-7 text-ink">{effectiveMessage}</p>
          </div>
        </div>

        <button
          className="button-primary gap-2"
          disabled={isSending}
          onClick={async () => {
            setIsSending(true);

            try {
              const nextResult = await onSend({
                phone_number: phoneNumber,
                template_key: selectedTemplateKey,
                message: effectiveMessage,
              });
              setLocalResult(nextResult);
            } finally {
              setIsSending(false);
            }
          }}
          type="button"
        >
          <SendHorizonal className="h-4 w-4" />
          {isSending ? "Se trimite..." : "Trimite SMS de test"}
        </button>

        {result !== null ? (
          <div className="rounded-[24px] border border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-600">
            <p className="font-medium text-ink">Rezultat</p>
            <p className="mt-2">
              Status:{" "}
              {result.status === "sent" ? "trimis cu succes" : result.status === "failed" ? "eroare" : "în așteptare"}
            </p>
            <p className="mt-1">Timestamp: {formatSmsTimestamp(result.timestamp)}</p>
            <p className="mt-1 break-words">Răspuns provider: {result.provider_response}</p>
          </div>
        ) : null}
      </div>
    </section>
  );
};
