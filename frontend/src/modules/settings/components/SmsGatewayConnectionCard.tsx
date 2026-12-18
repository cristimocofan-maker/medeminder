import { CheckCircle2, Radio, Save, Eye, EyeOff } from "lucide-react";
import { useEffect, useState } from "react";
import type { SmsGatewayConnectionConfig } from "../sms-gateway.types";
import { formatSmsTimestamp } from "../sms-gateway.local";

interface SmsGatewayConnectionCardProps {
  connection: SmsGatewayConnectionConfig;
  onSave: (connection: SmsGatewayConnectionConfig) => void;
  onCheckConnection: () => string;
}

export const SmsGatewayConnectionCard = ({
  connection,
  onSave,
  onCheckConnection,
}: SmsGatewayConnectionCardProps): JSX.Element => {
  const [draft, setDraft] = useState<SmsGatewayConnectionConfig>(connection);
  const [lastAction, setLastAction] = useState<string | null>(null);
  const [showToken, setShowToken] = useState(false);

  useEffect(() => {
    setDraft(connection);
  }, [connection]);

  return (
    <section className="rounded-[32px] border border-slate-200 bg-[linear-gradient(180deg,#ffffff_0%,#f7fafc_100%)] p-5 md:p-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <span className="badge-soft">SMS Gateway</span>
          <h3 className="mt-4 text-2xl font-medium text-ink">Conexiunea SMS într-un singur card clar</h3>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-500">
            Configurezi gateway-ul SMS folosit de clinică. Valorile salvate aici sunt citite din baza de date și
            folosite pentru testele reale de trimitere.
          </p>
        </div>

        <div className="rounded-3xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <p className="font-medium">Stare gateway</p>
          <p className="mt-1">
            {draft.provider_name.trim() === "" ? "Neconfigurat" : `Configurat: ${draft.provider_name}`}
          </p>
          {connection.last_checked_at !== null ? (
            <p className="mt-1 text-[14px] text-emerald-800">
              Ultima verificare: {formatSmsTimestamp(connection.last_checked_at)}
            </p>
          ) : null}
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div>
          <label className="mb-2 block text-sm font-medium text-ink" htmlFor="sms-provider-name">
            Provider SMS
          </label>
          <input
            className="input-base"
            id="sms-provider-name"
            onChange={(event) => setDraft((currentValue) => ({ ...currentValue, provider_name: event.target.value }))}
            placeholder="Ex. gateway-ul clinicii"
            value={draft.provider_name}
          />
        </div>

        <div>
          <label className="mb-2 block text-sm font-medium text-ink" htmlFor="sms-sender-name">
            Nume expeditor
          </label>
          <input
            className="input-base"
            id="sms-sender-name"
            onChange={(event) => setDraft((currentValue) => ({ ...currentValue, sender_name: event.target.value }))}
            placeholder="Ex. Clinica"
            value={draft.sender_name}
          />
        </div>
        <div>
          <label className="mb-2 block text-sm font-medium text-ink" htmlFor="sms-username">
            Username
          </label>
          <input
            className="input-base"
            id="sms-username"
            onChange={(event) => setDraft((currentValue) => ({ ...currentValue, username: event.target.value }))}
            placeholder="Username API"
            value={draft.username ?? ""}
          />
        </div>
        <div>
          <label className="mb-2 block text-sm font-medium text-ink" htmlFor="sms-test-number">
            Număr test
          </label>
          <input
            className="input-base"
            id="sms-test-number"
            onChange={(event) => setDraft((currentValue) => ({ ...currentValue, sms_test_number: event.target.value }))}
            placeholder="Ex: +407xxxxxxxx"
            value={draft.sms_test_number ?? ""}
          />
        </div>
        <div>
          <label className="mb-2 block text-sm font-medium text-ink" htmlFor="sms-token">
            Token provider
          </label>
          <div className="relative">
            <input
              className="input-base pr-10"
              id="sms-token"
              onChange={(event) => setDraft((currentValue) => ({ ...currentValue, token: event.target.value }))}
              placeholder="Introdu token-ul SMSsense aici"
              value={draft.token ?? ""}
              type={showToken ? "text" : "password"}
            />
            <button
              type="button"
              onClick={() => setShowToken((s) => !s)}
              aria-label={showToken ? "Ascunde token" : "Arată token"}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1"
            >
              {showToken ? <EyeOff className="h-5 w-5 text-ink/70" /> : <Eye className="h-5 w-5 text-ink/70" />}
            </button>
          </div>
        </div>
        <div>
          <label className="mb-2 block text-sm font-medium text-ink" htmlFor="sms-password">
            Parolă API
          </label>
          <div className="relative">
            <input
              className="input-base pr-10"
              id="sms-password"
              onChange={(event) => setDraft((currentValue) => ({ ...currentValue, password: event.target.value }))}
              placeholder="Parola API"
              value={draft.password ?? ""}
              type={showToken ? "text" : "password"}
            />
            <button
              type="button"
              onClick={() => setShowToken((s) => !s)}
              aria-label={showToken ? "Ascunde parola" : "Arată parola"}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1"
            >
              {showToken ? <EyeOff className="h-5 w-5 text-ink/70" /> : <Eye className="h-5 w-5 text-ink/70" />}
            </button>
          </div>
        </div>
        <div>
          <label className="mb-2 block text-sm font-medium text-ink" htmlFor="sms-action-base-path">
            Cale internă pentru linkurile pacientului
          </label>
          <input
            className="input-base"
            id="sms-action-base-path"
            onChange={(event) =>
              setDraft((currentValue) => ({ ...currentValue, patient_action_base_path: event.target.value }))
            }
            placeholder="/pacient/sms"
            value={draft.patient_action_base_path}
          />
        </div>
        <div className="md:col-span-2 xl:col-span-4">
          <label className="mb-2 block text-sm font-medium text-ink" htmlFor="sms-test-message">
            Mesaj test
          </label>
          <textarea
            className="input-base min-h-[80px]"
            id="sms-test-message"
            onChange={(event) =>
              setDraft((currentValue) => ({ ...currentValue, sms_test_message: event.target.value }))
            }
            placeholder="Mesajul de test care va fi salvat"
            value={draft.sms_test_message ?? ""}
          />
        </div>
      </div>

      <div className="mt-5 flex flex-col gap-3 rounded-3xl border border-slate-200 bg-white px-4 py-4 md:flex-row md:items-center md:justify-between">
        <label className="flex items-center gap-3 text-sm font-medium text-ink">
          <input
            checked={draft.is_primary_gateway}
            className="h-4 w-4"
            onChange={(event) =>
              setDraft((currentValue) => ({ ...currentValue, is_primary_gateway: event.target.checked }))
            }
            type="checkbox"
          />
          Folosește acest gateway ca gateway principal
        </label>

        <div className="flex flex-col gap-3 sm:flex-row">
          <button
            className="button-secondary gap-2"
            onClick={() => {
              const checkedAt = onCheckConnection();
              setLastAction(`Conexiunea a fost verificată la ${formatSmsTimestamp(checkedAt)}.`);
            }}
            type="button"
          >
            <Radio className="h-4 w-4" />
            Verifică conexiunea
          </button>
          <button
            className="button-primary gap-2"
            onClick={() => {
              onSave(draft);
              setLastAction("Configurația SMS a fost salvată.");
            }}
            type="button"
          >
            <Save className="h-4 w-4" />
            Salvează
          </button>
        </div>
      </div>

      {lastAction !== null ? (
        <div className="mt-4 flex items-center gap-2 rounded-3xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
          <CheckCircle2 className="h-4 w-4 text-primary" />
          {lastAction}
        </div>
      ) : null}
    </section>
  );
};
