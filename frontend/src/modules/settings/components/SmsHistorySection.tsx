import { RefreshCcw } from "lucide-react";
import type { SmsHistoryItem } from "../sms-gateway.types";

interface SmsHistorySectionProps {
  items: SmsHistoryItem[];
  onRetry: (historyId: string) => void;
}

const getStatusLabel = (status: SmsHistoryItem["status"]): string => {
  if (status === "sent") {
    return "trimis";
  }

  if (status === "failed") {
    return "eșuat";
  }

  return "în așteptare";
};

const getTypeLabel = (type: SmsHistoryItem["type"]): string => {
  switch (type) {
    case "confirmation":
      return "Confirmare";
    case "reminder":
      return "Reminder";
    case "reschedule":
      return "Reprogramare";
    case "cancel":
      return "Anulare";
    case "follow-up":
      return "Follow-up";
    default:
      return type;
  }
};

export const SmsHistorySection = ({ items, onRetry }: SmsHistorySectionProps): JSX.Element => {
  return (
    <section className="rounded-[28px] border border-slate-200 bg-white p-4 md:p-5">
      <div>
        <span className="badge-soft">Istoric SMS</span>
        <h3 className="mt-2 text-lg font-medium text-ink">Istoric SMS</h3>
      </div>

      {items.length === 0 ? (
        <div className="mt-4 rounded-[20px] border border-dashed border-slate-200 bg-slate-50 px-4 py-5 text-sm text-slate-500">
          Nu există încă SMS-uri trimise pentru acest pacient.
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-[20px] border border-slate-200 bg-slate-50">
          <table className="min-w-full border-separate border-spacing-0 text-left text-sm text-slate-600">
            <thead>
              <tr className="bg-slate-100/80 text-[14px] font-normal uppercase tracking-[0.14em] text-slate-500">
                <th className="rounded-tl-[20px] px-4 py-3">Tip</th>
                <th className="px-3 py-3">Ora</th>
                <th className="px-3 py-3">Data</th>
                <th className="px-3 py-3">Medic</th>
                <th className="px-3 py-3">Specialitate</th>
                <th className="px-3 py-3">Telefon</th>
                <th className="px-3 py-3">Mesaj</th>
                <th className="px-3 py-3">Status</th>
                <th className="rounded-tr-[20px] px-4 py-3 text-right">Acțiune</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, index) => (
                <tr className={index === items.length - 1 ? "" : "border-b border-slate-200/80"} key={item.id}>
                  <td className="whitespace-nowrap px-4 py-3 font-medium text-ink">{getTypeLabel(item.type)}</td>
                  <td className="whitespace-nowrap px-3 py-3">
                    {new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", hour: "2-digit", minute: "2-digit" }).format(
                      new Date(item.sent_at),
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3">
                    {new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", day: "2-digit", month: "2-digit", year: "numeric" }).format(
                      new Date(item.sent_at),
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 font-medium text-ink">
                    {item.doctor_name ?? "Medic nespecificat"}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3">
                    {item.specialization_name ?? "Specialitate nespecificată"}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3">{item.phone_number}</td>
                  <td className="min-w-[320px] max-w-[520px] px-3 py-3 text-slate-700">{item.message}</td>
                  <td className="whitespace-nowrap px-3 py-3">
                    <span
                      className={`rounded-full px-2.5 py-1 text-[14px] font-normal uppercase tracking-[0.14em] ${item.status === "sent" ? "bg-emerald-100 text-emerald-800" : item.status === "failed" ? "bg-rose-100 text-rose-800" : "bg-amber-100 text-amber-800"}`}
                    >
                      {getStatusLabel(item.status)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      className="button-secondary inline-flex gap-2 px-3 py-2 text-sm"
                      onClick={() => onRetry(item.id)}
                      type="button"
                    >
                      <RefreshCcw className="h-4 w-4" />
                      Retrimite
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
