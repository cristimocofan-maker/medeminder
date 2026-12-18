import { X } from "lucide-react";
import type { SmsMessageContext, SmsTemplateKey } from "../../settings/sms-gateway.types";
import type { SmsHistoryItem } from "../../settings/sms-gateway.types";
import { SmsPatientCard } from "../../settings/components/SmsPatientCard";

interface SmsDrawerProps {
  defaultTemplateKey: SmsTemplateKey;
  isOpen: boolean;
  onClose: () => void;
  onSend: (payload: {
    patient_id: number;
    phone_number: string;
    type: SmsTemplateKey;
    message: string;
  }) => Promise<SmsHistoryItem>;
  patientId: number;
  phoneNumber: string;
  previewContext: SmsMessageContext;
  templates: Record<SmsTemplateKey, string>;
}

export const SmsDrawer = ({
  defaultTemplateKey,
  isOpen,
  onClose,
  onSend,
  patientId,
  phoneNumber,
  previewContext,
  templates,
}: SmsDrawerProps): JSX.Element | null => {
  if (!isOpen) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/30 ">
      <div className="flex h-full w-full max-w-[760px] flex-col overflow-y-auto border-l border-slate-200 bg-white p-5">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <p className="text-[14px] font-normal uppercase tracking-[0.16em] text-slate-400">SMS pacient</p>
            <h2 className="mt-2 text-2xl font-medium text-ink">Trimite notificare</h2>
          </div>
          <button
            className="rounded-full border border-slate-200 p-2 text-slate-500 transition hover:border-slate-300 hover:text-slate-700"
            onClick={onClose}
            type="button"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5">
          <SmsPatientCard
            defaultTemplateKey={defaultTemplateKey}
            onSend={async (payload) => {
              const result = await onSend(payload);
              onClose();
              return result;
            }}
            patientId={patientId}
            phoneNumber={phoneNumber}
            previewContext={previewContext}
            templates={templates}
            title="SMS pacient"
          />
        </div>
      </div>
    </div>
  );
};
