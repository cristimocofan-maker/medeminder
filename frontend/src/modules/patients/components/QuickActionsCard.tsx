import { BellRing, CalendarPlus, Mail, MessageSquareText, NotebookPen, RefreshCcw } from "lucide-react";

interface QuickActionsCardProps {
  disableEmail?: boolean;
  onAddNote: () => void;
  onEmail: () => void;
  onFollowUp: () => void;
  onQuickAppointment: () => void;
  onReschedule: () => void;
  onSms: () => void;
}

const actions = [
  { key: "quick", label: "Programare rapidă", icon: CalendarPlus },
  { key: "reschedule", label: "Reprogramează", icon: RefreshCcw },
  { key: "sms", label: "Trimite SMS", icon: MessageSquareText },
  { key: "email", label: "Trimite Email", icon: Mail },
  { key: "follow-up", label: "Marchează follow-up", icon: BellRing },
  { key: "note", label: "Adaugă notiță", icon: NotebookPen },
] as const;

export const QuickActionsCard = ({
  disableEmail = false,
  onAddNote,
  onEmail,
  onFollowUp,
  onQuickAppointment,
  onReschedule,
  onSms,
}: QuickActionsCardProps): JSX.Element => {
  return (
    <section className="rounded-[18px] border border-slate-200 bg-white p-5">
      <div>
        <p className="text-[14px] font-normal uppercase tracking-[0.16em] text-slate-400">Acțiuni rapide</p>
        <h2 className="mt-2 text-xl font-medium text-ink">Comenzi principale</h2>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3">
        {actions
          /**
           * MED-UX-008: „Programare rapida / Trimite SMS / Reprogrameaza” sunt deja in antetul fisei
           * (disponibile pe orice tab). Le scoatem din card ca sa nu avem aceeasi actiune de doua ori
           * pe ecran; cardul rămâne cu actiunile complementare (email, revenire, nota).
           */
          .filter((action) => !["quick", "reschedule", "sms"].includes(action.key))
          .map((action) => {
            const Icon = action.icon;
            const onClick =
              action.key === "quick"
                ? onQuickAppointment
                : action.key === "reschedule"
                  ? onReschedule
                  : action.key === "sms"
                    ? onSms
                    : action.key === "email"
                      ? onEmail
                      : action.key === "follow-up"
                        ? onFollowUp
                        : onAddNote;
            const isDisabled = action.key === "email" && disableEmail;

            return (
              <button
                className={`flex min-h-[96px] flex-col items-start justify-between rounded-[16px] border px-4 py-4 text-left transition ${isDisabled ? "cursor-not-allowed border-slate-200 bg-slate-50 text-slate-300" : action.key === "quick" ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:border-emerald-300 hover:bg-emerald-100" : "border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-white"}`}
                disabled={isDisabled}
                key={action.key}
                onClick={onClick}
                type="button"
              >
                <Icon className="h-5 w-5" />
                <span className="text-sm font-medium leading-5">{action.label}</span>
              </button>
            );
          })}
      </div>
    </section>
  );
};
