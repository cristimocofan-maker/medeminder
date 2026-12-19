import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, Mail, MessageCircle, RefreshCw, Save, Send, Smartphone } from "lucide-react";
import { useToast } from "../../shared/ui/toast-provider";
import { getEmailStatus, sendTestEmail } from "../clinic-settings/email.api";
import { getWhatsAppStatus, sendTestWhatsApp } from "../clinic-settings/whatsapp.api";
import { getPlatformSmsMessaging, sendPlatformTestSms, updatePlatformSmsMessaging } from "./superadmin.api";
import { SuperAdminSmsTemplatesCard } from "./SuperAdminSmsTemplatesCard";

/**
 * MED-SAAS-004: „Setari platforma" - mesageria comuna tuturor clinicilor.
 *
 * SMS-ul, emailul si WhatsApp sunt infrastructura platformei (un singur cont/furnizor pentru
 * toate clinicile), deci se configureaza o singura data aici. Per clinica se mai schimba doar
 * expeditorul SMS (pe pagina clinicii) si sabloanele de mesaje.
 */
export const SuperAdminMessagingPage = (): JSX.Element => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const smsQuery = useQuery({
    queryKey: ["superadmin-messaging-sms"],
    queryFn: async () => getPlatformSmsMessaging(),
  });
  const emailQuery = useQuery({
    queryKey: ["superadmin-messaging-email"],
    queryFn: async () => getEmailStatus(),
  });
  const whatsAppQuery = useQuery({
    queryKey: ["superadmin-messaging-whatsapp"],
    queryFn: async () => getWhatsAppStatus(),
  });

  const [smsForm, setSmsForm] = useState({
    provider_name: "",
    sender_name: "",
    username: "",
    password: "",
    token: "",
  });
  const [showSecrets, setShowSecrets] = useState(false);
  const [smsTest, setSmsTest] = useState({ phone_number: "", message: "" });
  const [smsTestResult, setSmsTestResult] = useState<string | null>(null);
  const [emailTest, setEmailTest] = useState("");
  const [whatsAppTest, setWhatsAppTest] = useState("");

  useEffect(() => {
    const sms = smsQuery.data;

    if (sms === undefined) {
      return;
    }

    setSmsForm({
      provider_name: sms.provider_name,
      sender_name: sms.sender_name,
      username: sms.username,
      password: "",
      token: "",
    });
    // MED-SMS-CLINIC-001: mesajul de test arata cum ajunge expeditorul la pacient.
    setSmsTest((current) => ({
      phone_number: current.phone_number,
      message:
        current.message === ""
          ? `${sms.sender_name === "" ? "Mesaj" : sms.sender_name}: mesaj de test, gateway-ul functioneaza.`
          : current.message,
    }));
  }, [smsQuery.data]);

  const describeError = (error: unknown): string =>
    typeof error === "object" && error !== null && "response" in error
      ? ((error as { response?: { data?: { message?: string } } }).response?.data?.message ?? "")
      : "";

  const saveSmsMutation = useMutation({
    mutationFn: async () =>
      updatePlatformSmsMessaging({
        provider_name: smsForm.provider_name.trim(),
        sender_name: smsForm.sender_name.trim(),
        username: smsForm.username.trim(),
        password: smsForm.password.trim() === "" ? null : smsForm.password.trim(),
        token: smsForm.token.trim() === "" ? null : smsForm.token.trim(),
      }),
    onSuccess: async () => {
      showToast({ title: "Gateway-ul SMS al platformei a fost salvat", variant: "success" });
      setSmsForm((current) => ({ ...current, password: "", token: "" }));
      await queryClient.invalidateQueries({ queryKey: ["superadmin-messaging-sms"] });
    },
    onError: (error: unknown) => {
      showToast({
        title: "Setarile nu au putut fi salvate",
        description: describeError(error) || "Verifica providerul si credentialele.",
        variant: "error",
      });
    },
  });

  const testSmsMutation = useMutation({
    mutationFn: async () =>
      sendPlatformTestSms({ phone_number: smsTest.phone_number.trim(), message: smsTest.message.trim() }),
    onSuccess: (result) => {
      setSmsTestResult(`${result.status.toUpperCase()} · ${result.provider_response ?? "fara raspuns de la provider"}`);
      showToast({
        title: result.status === "sent" ? "SMS de test trimis" : "SMS de test in asteptare",
        description: result.provider_response ?? result.phone_number,
        variant: result.status === "failed" ? "error" : "success",
      });
    },
    onError: (error: unknown) => {
      setSmsTestResult(null);
      showToast({
        title: "SMS-ul de test nu a putut fi trimis",
        description: describeError(error) || "Verifica numarul si configurarea gateway-ului.",
        variant: "error",
      });
    },
  });

  const testEmailMutation = useMutation({
    mutationFn: async () => sendTestEmail(emailTest.trim()),
    onSuccess: (result) => {
      showToast({
        title: result.sent ? "Email de test trimis" : "Emailul de test a esuat",
        description: result.error ?? `${result.provider} → ${result.to}`,
        variant: result.sent ? "success" : "error",
      });
    },
    onError: (error: unknown) => {
      showToast({ title: "Emailul de test nu a putut fi trimis", description: describeError(error), variant: "error" });
    },
  });

  const testWhatsAppMutation = useMutation({
    mutationFn: async () => sendTestWhatsApp(whatsAppTest.trim()),
    onSuccess: (result) => {
      showToast({
        title: result.status === "sent" ? "Mesaj WhatsApp trimis" : "WhatsApp: mesaj in asteptare",
        description: result.error ?? `${result.to} · ${result.message_id ?? ""}`,
        variant: result.error === null ? "success" : "error",
      });
    },
    onError: (error: unknown) => {
      showToast({
        title: "Mesajul WhatsApp nu a putut fi trimis",
        description: describeError(error),
        variant: "error",
      });
    },
  });

  const sms = smsQuery.data;
  const email = emailQuery.data;
  const whatsApp = whatsAppQuery.data;

  return (
    <div className="flex flex-col gap-3">
      <div className="sa-panel p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-medium text-white">Setari platforma</h1>
            <p className="mt-1 max-w-3xl text-sm text-slate-400">
              Mesageria comuna tuturor clinicilor: gateway-ul SMS, transportul de email si WhatsApp Business. Se
              configureaza o singura data aici; per clinica se schimba doar expeditorul SMS si sabloanele.
            </p>
          </div>
          <button
            className="sa-btn sa-btn-ghost"
            onClick={() => {
              void queryClient.invalidateQueries({ queryKey: ["superadmin-messaging-sms"] });
              void queryClient.invalidateQueries({ queryKey: ["superadmin-messaging-email"] });
              void queryClient.invalidateQueries({ queryKey: ["superadmin-messaging-whatsapp"] });
            }}
            type="button"
          >
            <RefreshCw className="h-4 w-4" />
            Reincarca starea
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.05fr)_minmax(280px,0.95fr)]">
        <div className="sa-panel p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-[0.12em] text-slate-400">
              <Smartphone className="mr-1 inline h-3.5 w-3.5" /> Gateway SMS (toate clinicile)
            </p>
            <span className={`sa-badge ${sms?.is_configured === true ? "sa-badge-ok" : "sa-badge-off"}`}>
              {sms?.is_configured === true ? "configurat" : "neconfigurat"}
            </span>
          </div>

          <p className="mt-2 text-xs text-slate-400">
            Un singur cont pentru toate clinicile. Expeditorul poate fi schimbat per clinica din pagina clinicii.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Ultima modificare:{" "}
            {sms?.updated_at === null || sms?.updated_at === undefined
              ? "-"
              : new Date(sms.updated_at).toLocaleString("ro-RO", { timeZone: "Europe/Bucharest" })}
          </p>

          <div className="sa-divider my-3" />

          <div className="grid gap-2">
            <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400">
              Provider / URL gateway
              <input
                className="sa-input"
                onChange={(event) => setSmsForm((current) => ({ ...current, provider_name: event.target.value }))}
                placeholder="https://rest.smsense.com/rest/send_sms"
                value={smsForm.provider_name}
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400">
              Expeditor implicit
              <input
                className="sa-input"
                onChange={(event) => setSmsForm((current) => ({ ...current, sender_name: event.target.value }))}
                placeholder="ex. AgentOK"
                value={smsForm.sender_name}
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400">
              Username API
              <input
                className="sa-input"
                onChange={(event) => setSmsForm((current) => ({ ...current, username: event.target.value }))}
                placeholder="user gateway"
                value={smsForm.username}
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400">
              Parola API {sms?.password_set === true ? "(setata - lasă gol ca sa o pastrezi)" : ""}
              <div className="relative">
                <input
                  className="sa-input pr-9"
                  onChange={(event) => setSmsForm((current) => ({ ...current, password: event.target.value }))}
                  placeholder={sms?.password_set === true ? "••••••••" : "parola gateway"}
                  type={showSecrets ? "text" : "password"}
                  value={smsForm.password}
                />
                <button
                  aria-label={showSecrets ? "Ascunde credentialele" : "Arata credentialele"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1"
                  onClick={() => setShowSecrets((current) => !current)}
                  type="button"
                >
                  {showSecrets ? (
                    <EyeOff className="h-4 w-4 text-slate-400" />
                  ) : (
                    <Eye className="h-4 w-4 text-slate-400" />
                  )}
                </button>
              </div>
            </label>
            <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400">
              Token API {sms?.token_set === true ? "(setat - lasă gol ca sa il pastrezi)" : ""}
              <input
                className="sa-input"
                onChange={(event) => setSmsForm((current) => ({ ...current, token: event.target.value }))}
                placeholder={sms?.token_set === true ? "••••••••" : "token gateway"}
                type={showSecrets ? "text" : "password"}
                value={smsForm.token}
              />
            </label>
          </div>

          <button
            className="sa-btn sa-btn-primary mt-3 w-full"
            disabled={saveSmsMutation.isPending}
            onClick={() => saveSmsMutation.mutate()}
            type="button"
          >
            <Save className="h-4 w-4" />
            {saveSmsMutation.isPending ? "Se salveaza..." : "Salveaza gateway-ul platformei"}
          </button>
        </div>

        <div className="sa-panel p-5">
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-slate-400">Trimite SMS de test</p>
          <p className="mt-2 text-xs text-slate-400">
            Testul foloseste exact gateway-ul de mai sus. Nu intra in istoricul niciunei clinici.
          </p>

          <div className="mt-3 grid gap-2">
            <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400">
              Numar destinatar
              <input
                className="sa-input"
                onChange={(event) => setSmsTest((current) => ({ ...current, phone_number: event.target.value }))}
                placeholder="+40xxxxxxxxx"
                value={smsTest.phone_number}
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400">
              Mesaj
              <textarea
                className="sa-textarea min-h-[80px]"
                onChange={(event) => setSmsTest((current) => ({ ...current, message: event.target.value }))}
                placeholder="Textul SMS-ului de test"
                value={smsTest.message}
              />
            </label>
          </div>

          <button
            className="sa-btn sa-btn-primary mt-3 w-full"
            disabled={testSmsMutation.isPending}
            onClick={() => testSmsMutation.mutate()}
            type="button"
          >
            <Send className="h-4 w-4" />
            {testSmsMutation.isPending ? "Se trimite..." : "Trimite SMS de test"}
          </button>

          {smsTestResult === null ? null : <p className="mt-2 break-words text-xs text-slate-300">{smsTestResult}</p>}

          <div className="sa-divider my-3" />

          <p className="text-xs leading-relaxed text-slate-500">
            Fara gateway configurat, SMS-urile nu mai sunt raportate fals ca trimise: in productie ies cu status
            „failed" si mesajul „Gateway SMS neconfigurat".
          </p>
        </div>
      </div>

      <SuperAdminSmsTemplatesCard />

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="sa-panel p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-[0.12em] text-slate-400">
              <Mail className="mr-1 inline h-3.5 w-3.5" /> Email
            </p>
            <span className={`sa-badge ${email?.configured === true ? "sa-badge-ok" : "sa-badge-off"}`}>
              {email?.configured === true ? "configurat" : "neconfigurat"}
            </span>
          </div>

          {email?.configured === true ? (
            <p className="mt-2 text-xs text-slate-400">
              Expeditor: <span className="text-slate-200">{email.from === "" ? "-" : email.from}</span>
            </p>
          ) : (
            <p className="mt-2 text-xs text-slate-400">Emailul catre pacienti nu este configurat.</p>
          )}
          <p className="mt-1 text-xs text-slate-500">
            Se foloseste pentru confirmari de programare, fise si notificari.
          </p>

          <div className="sa-divider my-3" />

          <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400">
            Trimite email de test la
            <input
              className="sa-input"
              onChange={(event) => setEmailTest(event.target.value)}
              placeholder="adresa@exemplu.ro"
              value={emailTest}
            />
          </label>
          <button
            className="sa-btn sa-btn-primary mt-3 w-full"
            disabled={testEmailMutation.isPending || emailTest.trim() === ""}
            onClick={() => testEmailMutation.mutate()}
            type="button"
          >
            <Send className="h-4 w-4" />
            {testEmailMutation.isPending ? "Se trimite..." : "Trimite email de test"}
          </button>
        </div>

        <div className="sa-panel p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-[0.12em] text-slate-400">
              <MessageCircle className="mr-1 inline h-3.5 w-3.5" /> WhatsApp Business
            </p>
            <span className={`sa-badge ${whatsApp?.configured === true ? "sa-badge-ok" : "sa-badge-off"}`}>
              {whatsApp?.configured === true ? "configurat" : "neconfigurat"}
            </span>
          </div>

          {whatsApp?.configured === true ? (
            <p className="mt-2 text-xs text-slate-400">
              Numar: <span className="text-slate-200">{whatsApp.from === "" ? "-" : whatsApp.from}</span>
            </p>
          ) : (
            <p className="mt-2 text-xs text-slate-400">WhatsApp catre pacienti nu este configurat.</p>
          )}
          <p className="mt-1 text-xs text-slate-500">
            Se foloseste pentru mesaje catre pacientii care scriu pe WhatsApp.
          </p>

          <div className="sa-divider my-3" />

          <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400">
            Trimite mesaj de test la
            <input
              className="sa-input"
              onChange={(event) => setWhatsAppTest(event.target.value)}
              placeholder="+40xxxxxxxxx"
              value={whatsAppTest}
            />
          </label>
          <button
            className="sa-btn sa-btn-primary mt-3 w-full"
            disabled={testWhatsAppMutation.isPending || whatsAppTest.trim() === ""}
            onClick={() => testWhatsAppMutation.mutate()}
            type="button"
          >
            <Send className="h-4 w-4" />
            {testWhatsAppMutation.isPending ? "Se trimite..." : "Trimite mesaj WhatsApp"}
          </button>
        </div>
      </div>
    </div>
  );
};
