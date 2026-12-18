import type { ConsultationRow } from "./patient-command.helpers";
import { formatDateTimeLabel } from "./patient-command.helpers";
import { ScheduleGrid } from "./ScheduleGrid";
import { SmsHistorySection } from "../../settings/components/SmsHistorySection";
import type { SmsHistoryItem } from "../../settings/sms-gateway.types";

type PatientContentTab = "consultations" | "services" | "reschedules" | "sms" | "documents";
type ResultSubTab = "symptoms" | "diagnosis" | "treatment" | "follow-up";

interface TabsSectionProps {
  activeResultSubTab: ResultSubTab;
  activeTab: PatientContentTab;
  consultationRows: ConsultationRow[];
  documents: Array<{ date: string; fileName: string; sizeLabel: string }>;
  onResultSubTabChange: (tab: ResultSubTab) => void;
  onRetrySms: (historyId: string) => Promise<void>;
  onSelectReprogramSlot: (slot: { end: string; start: string }) => void;
  onSelectFirstAvailable: () => void;
  onShiftAvailabilityPeriod: (delta: number) => void;
  onToggleAvailabilityViewMode: () => void;
  availabilityPeriodLabel: string;
  availabilityViewMode: "week" | "month";
  selectedAvailabilitySlot: { end: string; start: string } | null;
  reprogramControls: JSX.Element;
  reprogramDays: Array<{
    dateLabel: string;
    dateValue: string;
    slots: Array<{ end: string; label: string; start: string; state: "available" | "unavailable" | "selected" }>;
  }>;
  resultDrafts: Record<ResultSubTab, string>;
  servicesContent: JSX.Element;
  smsHistory: SmsHistoryItem[];
  updateResultDraft: (tab: ResultSubTab, value: string) => void;
}

const resultSubTabs = [
  { key: "symptoms", label: "Simptome" },
  { key: "diagnosis", label: "Diagnostic" },
  { key: "treatment", label: "Tratament" },
  { key: "follow-up", label: "Follow-up" },
] as const;

export const TabsSection = ({
  activeResultSubTab,
  activeTab,
  availabilityPeriodLabel,
  availabilityViewMode,
  consultationRows,
  documents,
  onResultSubTabChange,
  onRetrySms,
  onSelectReprogramSlot,
  onSelectFirstAvailable,
  onShiftAvailabilityPeriod,
  onToggleAvailabilityViewMode,
  reprogramControls,
  reprogramDays,
  resultDrafts,
  selectedAvailabilitySlot,
  servicesContent,
  smsHistory,
  updateResultDraft,
}: TabsSectionProps): JSX.Element => {
  return (
    <section className="rounded-[20px] border border-[#EDF0E8] bg-[#FFFFFF] p-4">
      <div>
        {activeTab === "consultations" ? (
          <div className="space-y-6">
            <div className="overflow-x-auto rounded-[18px] border border-slate-200">
              <table className="min-w-full border-separate border-spacing-0 text-left text-sm">
                <thead>
                  <tr className="bg-slate-50 text-[14px] font-normal uppercase tracking-[0.14em] text-slate-400">
                    <th className="px-4 py-3">Data</th>
                    <th className="px-3 py-3">Specialitate</th>
                    <th className="px-3 py-3">Medic</th>
                    <th className="px-3 py-3">Diagnostic</th>
                    <th className="px-3 py-3">Recomandare</th>
                    <th className="px-3 py-3">Pas următor</th>
                  </tr>
                </thead>
                <tbody>
                  {consultationRows.length === 0 ? (
                    <tr>
                      <td className="px-4 py-6 text-sm text-slate-500" colSpan={6}>
                        Nu există consultații înregistrate pentru acest pacient.
                      </td>
                    </tr>
                  ) : (
                    consultationRows.map((row) => (
                      <tr key={row.id}>
                        <td className="border-t border-slate-200 px-4 py-3 text-slate-700">
                          {formatDateTimeLabel(row.date)}
                        </td>
                        <td className="border-t border-slate-200 px-3 py-3">{row.specialty ?? "Nespecificată"}</td>
                        <td className="border-t border-slate-200 px-3 py-3 font-medium text-ink">{row.doctor}</td>
                        <td className="border-t border-slate-200 px-3 py-3">{row.diagnosis ?? "Fără date în DB"}</td>
                        <td className="border-t border-slate-200 px-3 py-3">
                          {row.recommendation ?? "Fără recomandare salvată"}
                        </td>
                        <td className="border-t border-slate-200 px-3 py-3">{row.nextStep ?? row.status}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="rounded-[18px] border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-wrap gap-2">
                {resultSubTabs.map((subTab) => {
                  const isActive = activeResultSubTab === subTab.key;

                  return (
                    <button
                      className={`rounded-full px-4 py-2 text-sm font-medium transition ${isActive ? "bg-white text-ink" : "text-slate-500 hover:bg-white/70"}`}
                      key={subTab.key}
                      onClick={() => onResultSubTabChange(subTab.key)}
                      type="button"
                    >
                      {subTab.label}
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 rounded-[16px] border border-slate-200 bg-white p-4">
                <label
                  className="mb-2 block text-sm font-medium text-slate-500"
                  htmlFor={`result-${activeResultSubTab}`}
                >
                  {resultSubTabs.find((subTab) => subTab.key === activeResultSubTab)?.label}
                </label>
                <textarea
                  className="input-base min-h-[160px] resize-y"
                  id={`result-${activeResultSubTab}`}
                  onChange={(event) => updateResultDraft(activeResultSubTab, event.target.value)}
                  value={resultDrafts[activeResultSubTab]}
                />
              </div>
            </div>
          </div>
        ) : null}

        {activeTab === "services" ? servicesContent : null}

        {activeTab === "reschedules" ? (
          <div className="space-y-5">
            {reprogramControls}
            <ScheduleGrid
              days={reprogramDays}
              onPickFirstAvailable={onSelectFirstAvailable}
              onSelectSlot={onSelectReprogramSlot}
              onShiftPeriod={onShiftAvailabilityPeriod}
              onToggleViewMode={onToggleAvailabilityViewMode}
              periodLabel={availabilityPeriodLabel}
              selectedSlot={selectedAvailabilitySlot}
              viewMode={availabilityViewMode}
            />
          </div>
        ) : null}

        {activeTab === "sms" ? (
          <SmsHistorySection items={smsHistory} onRetry={(historyId) => void onRetrySms(historyId)} />
        ) : null}

        {activeTab === "documents" ? (
          <div className="rounded-[18px] border border-slate-200 bg-slate-50 p-4">
            {documents.length === 0 ? (
              <p className="text-sm text-slate-500">Nu există documente disponibile în DB pentru acest pacient.</p>
            ) : (
              <div className="space-y-3">
                {documents.map((document) => (
                  <div
                    className="rounded-[16px] border border-slate-200 bg-white px-4 py-3"
                    key={`${document.fileName}-${document.date}`}
                  >
                    <p className="text-sm font-medium text-ink">{document.fileName}</p>
                    <p className="mt-1 text-[14px] text-slate-500">
                      {document.sizeLabel} · {document.date}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
};
