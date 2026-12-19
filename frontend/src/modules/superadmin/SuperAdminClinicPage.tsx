import { Fragment, useEffect, useMemo, useState } from "react";
import { Select } from "../../shared/ui/select";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Download,
  ExternalLink,
  HeartPulse,
  Layers3,
  LogIn,
  MessageSquare,
  PhoneCall,
  RefreshCw,
  Save,
  ShieldCheck,
  Stethoscope,
  UserPlus,
  Users,
  Wallet,
  XCircle,
  Receipt,
  FileText,
  Printer,
  Ban,
  CheckCheck,
  Mail,
  Radio,
  Send,
  Smartphone,
} from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { RoDateInput, formatRoDate } from "../../shared/ui/float-field";
import { useToast } from "../../shared/ui/toast-provider";
import { useAuth } from "../../auth/auth-context";
import {
  createClinicUser,
  createInvoice,
  downloadUsageCsv,
  generateMonthlyInvoices,
  getClinic,
  getClinicFinancial,
  getClinicReadiness,
  getClinicSmsGateway,
  getInvoiceCoverage,
  getInvoiceDocument,
  getInvoiceLines,
  impersonateClinic,
  listClinicUsers,
  listInvoices,
  listVoiceAgents,
  sendClinicSmsTest,
  sendInvoiceEmail,
  syncVoiceUsage,
  updateClinic,
  updateClinicSmsGateway,
  updateClinicUser,
  updateClinicVoiceAgent,
  updateInvoiceStatus,
} from "./superadmin.api";
import { ClinicSubscriptionCard } from "./ClinicSubscriptionCard";
import { ClinicIntegrationsCard } from "./ClinicIntegrationsCard";
// MED-SAAS-009: setările tehnice ale clinicii se fac doar din platformă.
import { ClinicTechnicalSettingsCard } from "./ClinicTechnicalSettingsCard";
import type { ClinicUser, ClinicInvoice, InvoiceCoverageRow, UsageChannelTotal } from "./superadmin.types";
import { buildRegistryAddress, fetchCompanyByCui, readRegistryUrl, saveRegistryUrl } from "./company-registry";
import {
  buildPeriod,
  CHANNEL_STYLES,
  CHANNEL_UNITS,
  PERIOD_OPTIONS,
  formatDate,
  formatMoney,
  formatQuantity,
  type ReportPeriod,
} from "./reporting";

type TabKey = "settings" | "financial" | "invoices" | "team";

/**
 * MED-SAAS-006: harta punctelor din „Pregatire clinica" catre locul unde se rezolva fiecare.
 * Ancora = sectiune din pagina; tab = un tab al fisei; appPath = se configureaza in aplicatia clinicii.
 */
const READINESS_TARGETS: Record<string, { anchor?: string; tab?: TabKey; appPath?: string; action: string }> = {
  legal: { anchor: "date-clinica", action: "Completeaza datele clinicii" },
  plan: { anchor: "servicii-abonament", action: "Alege abonamentul si serviciile" },
  location: { appPath: "/setari/locatii", action: "Deschide locatiile in aplicatia clinicii" },
  team: { tab: "team", action: "Deschide tabul Echipa" },
  sms_gateway: { anchor: "gateway-sms", action: "Configureaza SMS" },
  sms_templates: { appPath: "/platforma/setari", action: "Editeaza sabloanele SMS" },
  sms_base_path: { anchor: "gateway-sms", action: "Vezi setarile SMS" },
  doctors: { appPath: "/doctori", action: "Deschide medicii in aplicatia clinicii" },
  services: { appPath: "/specializari", action: "Deschide specializarile si serviciile" },
  voice_agent: { anchor: "agent-vocal", action: "Leaga agentul vocal" },
};

const readinessActionLabel = (key: string): string => READINESS_TARGETS[key]?.action ?? "Vezi unde se rezolva";

const TABS: Array<{ key: TabKey; label: string; icon: typeof Wallet }> = [
  { key: "settings", label: "Setari clinica", icon: HeartPulse },
  { key: "financial", label: "Financiar", icon: Wallet },
  { key: "invoices", label: "Facturare", icon: Receipt },
  { key: "team", label: "Echipa & conturi", icon: Users },
];

/**
 * MED-SAAS-002: pagina unei clinici.
 *
 * Trei taburi clare pentru product manager: setari de baza (identitate + abonament),
 * raportul financiar complet si conturile de acces. Toate actiunile importante sunt
 * la un click distanta: deschide clinica, sincronizeaza voce, export CSV.
 */
export const SuperAdminClinicPage = (): JSX.Element => {
  const params = useParams<{ clinicId: string }>();
  const navigate = useNavigate();
  const clinicId = Number(params.clinicId);
  const [tab, setTab] = useState<TabKey>("settings");
  const [period, setPeriod] = useState<ReportPeriod>(() => buildPeriod("current_month"));
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const { impersonateClinic } = useAuth();

  const clinicQuery = useQuery({
    queryKey: ["superadmin-clinic", clinicId, period.from, period.to],
    queryFn: async () => getClinic(clinicId, period.from, period.to),
    enabled: Number.isInteger(clinicId) && clinicId > 0,
  });

  const financialQuery = useQuery({
    queryKey: ["superadmin-clinic-financial", clinicId, period.from, period.to],
    queryFn: async () => getClinicFinancial(clinicId, period.from, period.to, 150),
    enabled: (tab === "financial" || tab === "invoices") && clinicId > 0,
  });

  const usersQuery = useQuery({
    queryKey: ["superadmin-clinic-users", clinicId],
    queryFn: async () => listClinicUsers(clinicId),
    enabled: (tab === "team" || tab === "settings") && clinicId > 0,
  });
  const clinicUsers = usersQuery.data?.users ?? [];
  const clinicDoctors = usersQuery.data?.doctors ?? [];

  /** MED-SAAS-010: platforma alocă un cont de medic unui utilizator (ex. managerul clinicii). */
  const setUserDoctorMutation = useMutation({
    mutationFn: async (payload: { user: ClinicUser; doctorId: number | null }) =>
      updateClinicUser(clinicId, payload.user.user_id, {
        email: payload.user.email,
        user_role_label: payload.user.user_role_label,
        is_active: payload.user.is_active,
        doctor_id: payload.doctorId,
      }),
    onSuccess: async () => {
      showToast({ title: "Contul de medic a fost salvat", variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["superadmin-clinic-users", clinicId] });
    },
    onError: () => {
      showToast({ title: "Contul de medic nu a putut fi salvat", variant: "error" });
    },
  });

  // MED-SAAS-006: cate conturi are clinica pe fiecare rol (administrator / receptie / medic).
  const roleCounts = (() => {
    const counts = new Map<string, number>();

    for (const user of usersQuery.data?.users ?? []) {
      const label = (user.user_role_label ?? "").trim() === "" ? "fara rol" : user.user_role_label.trim();
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }

    return Array.from(counts.entries())
      .sort((first, second) => second[1] - first[1])
      .map(([label, count]) => ({ label, count }));
  })();

  // MED-ONB-001: checklist-ul "gata de pacienti" (calculat din baza, nu bifat manual).
  const readinessQuery = useQuery({
    queryKey: ["superadmin-clinic-readiness", clinicId],
    queryFn: async () => getClinicReadiness(clinicId),
    enabled: Number.isInteger(clinicId) && clinicId > 0,
  });

  // MED-VOICE-PICK-001: lista agentilor din contul ElevenLabs (se alege din lista, nu se scrie ID-ul).
  const voiceAgentsQuery = useQuery({
    queryKey: ["superadmin-voice-agents"],
    queryFn: async () => listVoiceAgents(),
    staleTime: 5 * 60 * 1000,
    enabled: Number.isInteger(clinicId) && clinicId > 0,
  });

  const invoicesQuery = useQuery({
    queryKey: ["superadmin-clinic-invoices", clinicId],
    queryFn: async () => listInvoices(clinicId),
    enabled: tab === "invoices" && clinicId > 0,
  });

  /** MED-BILL-019: deschide factura ca document tiparibil (Ctrl+P -> Save as PDF). */
  const openInvoiceDocument = async (invoiceId: number): Promise<void> => {
    // Fereastra se deschide sincron, altfel browserul blocheaza popup-ul dupa await.
    const preview = window.open("", "_blank");

    try {
      const document = await getInvoiceDocument(clinicId, invoiceId);
      const blob = new Blob([document.html], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);

      if (preview === null) {
        window.location.assign(url);
      } else {
        preview.location.replace(url);
      }

      window.setTimeout(() => URL.revokeObjectURL(url), 120_000);
    } catch {
      preview?.close();
      showToast({ title: "Factura nu a putut fi deschisa", variant: "error" });
    }
  };

  // Data scadenta implicita: 14 zile de la azi (calculata, nu hardcodata in baza).
  const defaultDueDate = useMemo(() => {
    const date = new Date();

    date.setDate(date.getDate() + 14);

    return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Bucharest" }).format(date);
  }, []);
  const [invoiceDueDate, setInvoiceDueDate] = useState(defaultDueDate);
  const [invoiceNotes, setInvoiceNotes] = useState("");

  const [form, setForm] = useState({
    display_name: "",
    is_active: true,
    plan_name: "Standard",
    monthly_fee: "0",
    currency: "RON",
    billing_contact_email: "",
    billing_notes: "",
    is_billing_active: true,
    // MED-REG-003: datele legale (se pot completa si prin import din registru)
    legal_name: "",
    registration_number: "",
    legal_representative: "",
    address: "",
    phone: "",
    email: "",
  });

  const [registryUrl, setRegistryUrl] = useState(() => readRegistryUrl());
  const [registryCui, setRegistryCui] = useState("");
  const [registryBusy, setRegistryBusy] = useState(false);
  const [registryMessage, setRegistryMessage] = useState<string | null>(null);

  /** MED-REG-003: importa datele legale ale firmei dupa CUI (registrul local). */
  const importaDateLegale = async (): Promise<void> => {
    const cui = registryCui.replace(/\D/g, "");

    if (cui === "") {
      setRegistryMessage("Scrie CUI-ul (doar cifre) in caseta de import.");
      return;
    }

    setRegistryBusy(true);
    setRegistryMessage(null);
    saveRegistryUrl(registryUrl);

    const rezultat = await fetchCompanyByCui(registryUrl, cui);
    setRegistryBusy(false);

    if (rezultat.status === "unreachable") {
      setRegistryMessage(rezultat.message);
      return;
    }

    if (rezultat.status === "not_found") {
      setRegistryMessage("CUI-ul nu exista in registru. Poti scrie datele manual.");
      return;
    }

    const company = rezultat.company;

    setForm((current) => ({
      ...current,
      legal_name: company.denumire,
      registration_number: company.cui,
      legal_representative: company.administratori,
      address: buildRegistryAddress(company),
      phone: company.telefon === "" ? current.phone : company.telefon,
      email: current.email.trim() === "" && company.emailuri.length > 0 ? company.emailuri[0] : current.email,
    }));
    setRegistryMessage(
      company.radiat
        ? `ATENTIE: firma apare ca radiata in ONRC (${company.stare}). Verifica inainte sa o folosesti.`
        : `Gasit: ${company.denumire}. Apasa "Salveaza modificarile" ca sa rămâna in platforma.`,
    );
  };

  /** MED-VOICE-ASSIGN-001: datele agentului vocal al clinicii. */
  const [voiceForm, setVoiceForm] = useState({
    agent_id: "",
    agent_name: "",
    phone_number: "",
    phone_number_id: "",
    is_active: false,
  });

  useEffect(() => {
    const clinic = clinicQuery.data;

    if (clinic === undefined) {
      return;
    }

    // MED-VOICE-ASSIGN-002: formularul de voce pornea gol, deci se putea salva peste
    // valorile bune cu un numar scris greșit (ex. +04... in loc de +40...). Acum se
    // completeaza din ce este salvat pe clinica.
    setVoiceForm({
      agent_id: clinic.voice_agent_id ?? "",
      agent_name: clinic.voice_agent_name ?? "",
      phone_number: clinic.voice_phone_number ?? "",
      phone_number_id: clinic.voice_phone_number_id ?? "",
      is_active: clinic.voice_agent_active === true,
    });
  }, [clinicQuery.data]);

  useEffect(() => {
    const clinic = clinicQuery.data;

    if (clinic === undefined) {
      return;
    }

    setForm({
      display_name: clinic.display_name,
      is_active: clinic.is_active,
      plan_name: clinic.plan_name,
      monthly_fee: String(clinic.monthly_fee),
      currency: clinic.currency,
      billing_contact_email: clinic.billing_contact_email,
      billing_notes: clinic.billing_notes,
      is_billing_active: clinic.is_billing_active,
      legal_name: clinic.legal_name ?? "",
      registration_number: clinic.registration_number ?? "",
      legal_representative: clinic.legal_representative ?? "",
      address: clinic.address ?? "",
      phone: clinic.phone ?? "",
      email: clinic.email ?? "",
    });
  }, [clinicQuery.data]);

  const saveVoiceAgentMutation = useMutation({
    mutationFn: async () =>
      updateClinicVoiceAgent(clinicId, {
        agent_id: voiceForm.agent_id.trim(),
        agent_name: voiceForm.agent_name.trim(),
        phone_number: voiceForm.phone_number.trim(),
        phone_number_id: voiceForm.phone_number_id.trim(),
        is_active: voiceForm.is_active,
      }),
    onSuccess: async () => {
      showToast({ title: "Agentul vocal a fost salvat", variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["superadmin-clinic", clinicId] });
      await queryClient.invalidateQueries({ queryKey: ["superadmin-overview"] });
    },
    onError: (error: unknown) => {
      const message =
        typeof error === "object" && error !== null && "response" in error
          ? ((error as { response?: { data?: { message?: string } } }).response?.data?.message ?? "")
          : "";

      showToast({
        title: "Agentul vocal nu a putut fi salvat",
        description: message || "Verifica ID-urile introduse.",
        variant: "error",
      });
    },
  });

  /** MED-SAAS-003: gateway-ul SMS al clinicii se configureaza EXCLUSIV din platforma. */
  const smsGatewayQuery = useQuery({
    queryKey: ["superadmin-clinic-sms-gateway", clinicId],
    queryFn: async () => getClinicSmsGateway(clinicId),
    enabled: tab === "settings" && Number.isInteger(clinicId) && clinicId > 0,
  });

  const [smsForm, setSmsForm] = useState({
    sender_name: "",
    patient_action_base_path: "/pacient/sms",
  });
  const [clearClinicCredentials, setClearClinicCredentials] = useState(false);
  const [smsTest, setSmsTest] = useState({ phone_number: "", message: "" });
  const [smsTestResult, setSmsTestResult] = useState<string | null>(null);

  useEffect(() => {
    const gateway = smsGatewayQuery.data;

    if (gateway === undefined) {
      return;
    }

    setSmsForm({
      sender_name: gateway.sender_name,
      patient_action_base_path: gateway.patient_action_base_path,
    });
    // MED-SMS-CLINIC-001: testul arata exact ce vede pacientul (numele clinicii ca expeditor).
    setSmsTest((current) => ({
      phone_number: current.phone_number,
      message:
        current.message === ""
          ? `${gateway.sender_name === "" ? "Clinica" : gateway.sender_name}: mesaj de test, programarea functioneaza.`
          : current.message,
    }));
  }, [smsGatewayQuery.data]);

  const describeError = (error: unknown): string =>
    typeof error === "object" && error !== null && "response" in error
      ? ((error as { response?: { data?: { message?: string } } }).response?.data?.message ?? "")
      : "";

  /**
   * MED-SAAS-006: fiecare punct din „Pregatire clinica" duce exact acolo unde se rezolva:
   * o ancora din pagina (evidentiata), un tab sau — pentru ce tine de clinica — aplicatia clinicii.
   */
  const goToReadinessTarget = (key: string): void => {
    const target = READINESS_TARGETS[key];

    if (target === undefined) {
      return;
    }

    if (target.tab !== undefined) {
      setTab(target.tab);
      return;
    }

    if (target.anchor !== undefined) {
      const anchor = target.anchor;

      setTab("settings");
      window.setTimeout(() => {
        const section = document.getElementById(anchor);

        if (section === null) {
          return;
        }

        section.scrollIntoView({ behavior: "smooth", block: "start" });
        section.classList.add("sa-panel-highlight");
        window.setTimeout(() => section.classList.remove("sa-panel-highlight"), 2400);
      }, 150);
      return;
    }

    if (target.appPath !== undefined) {
      const appPath = target.appPath;

      if (window.confirm(`Deschizi aplicatia clinicii la ${appPath}? Contul de platforma intra in spatiul clinicii.`)) {
        void impersonateClinic(clinicId).then(() => navigate(appPath));
      }
    }
  };

  const saveSmsGatewayMutation = useMutation({
    mutationFn: async (markChecked: boolean) =>
      updateClinicSmsGateway(clinicId, {
        sender_name: smsForm.sender_name.trim(),
        patient_action_base_path: smsForm.patient_action_base_path.trim(),
        clear_clinic_credentials: clearClinicCredentials,
      }),
    onSuccess: async (_data, markChecked) => {
      showToast({
        title: markChecked ? "Gateway verificat si salvat" : "Expeditorul SMS a fost salvat",
        variant: "success",
      });
      setClearClinicCredentials(false);
      await queryClient.invalidateQueries({ queryKey: ["superadmin-clinic-sms-gateway", clinicId] });
    },
    onError: (error: unknown) => {
      showToast({
        title: "Gateway-ul SMS nu a putut fi salvat",
        description: describeError(error) || "Verifica providerul si credentialele.",
        variant: "error",
      });
    },
  });

  const sendSmsTestMutation = useMutation({
    mutationFn: async () =>
      sendClinicSmsTest(clinicId, {
        phone_number: smsTest.phone_number.trim(),
        message: smsTest.message.trim(),
      }),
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

  const saveClinicMutation = useMutation({
    mutationFn: async () =>
      updateClinic(clinicId, {
        display_name: form.display_name.trim(),
        is_active: form.is_active,
        plan_name: form.plan_name.trim() === "" ? undefined : form.plan_name.trim(),
        monthly_fee: Number(form.monthly_fee.replace(",", ".")) || 0,
        currency: form.currency.trim() === "" ? "RON" : form.currency.trim(),
        billing_contact_email: form.billing_contact_email,
        billing_notes: form.billing_notes,
        is_billing_active: form.is_billing_active,
        legal_name: form.legal_name.trim(),
        registration_number: form.registration_number.trim(),
        legal_representative: form.legal_representative.trim(),
        address: form.address.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
      }),
    onSuccess: async () => {
      showToast({ title: "Modificarile au fost salvate", variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["superadmin-clinic", clinicId] });
      await queryClient.invalidateQueries({ queryKey: ["superadmin-overview"] });
    },
    onError: () => {
      showToast({ title: "Salvarea a esuat", description: "Verifica datele introduse.", variant: "error" });
    },
  });

  const syncVoiceMutation = useMutation({
    mutationFn: async () => syncVoiceUsage(14),
    onSuccess: async (result) => {
      showToast({
        title: result.configured ? "Consum vocal sincronizat" : "ElevenLabs nu este configurat",
        description: `${result.recorded} convorbiri inregistrate, ${result.skipped} deja existente.`,
        variant: result.configured ? "success" : "error",
      });
      await queryClient.invalidateQueries({ queryKey: ["superadmin-clinic-financial", clinicId] });
    },
    onError: () => {
      showToast({ title: "Sincronizarea a esuat", variant: "error" });
    },
  });

  const openClinicMutation = useMutation({
    mutationFn: async () => impersonateClinic(clinicId),
    onSuccess: () => {
      window.location.assign("/programari");
    },
    onError: () => {
      showToast({ title: "Nu am putut deschide clinica", variant: "error" });
    },
  });

  const createInvoiceMutation = useMutation({
    mutationFn: async () =>
      createInvoice(clinicId, {
        period_from: period.from,
        period_to: period.to,
        due_date: invoiceDueDate === "" ? undefined : invoiceDueDate,
        notes: invoiceNotes === "" ? undefined : invoiceNotes,
      }),
    onSuccess: async () => {
      showToast({
        title: "Factura a fost emisa",
        description: "Sumele au fost calculate din consumul din baza.",
        variant: "success",
      });
      setInvoiceNotes("");
      await queryClient.invalidateQueries({ queryKey: ["superadmin-clinic-invoices", clinicId] });
      await queryClient.invalidateQueries({ queryKey: ["superadmin-clinic-financial", clinicId] });
      await queryClient.invalidateQueries({ queryKey: ["superadmin-overview"] });
    },
    onError: (error: unknown) => {
      const message =
        typeof error === "object" && error !== null && "response" in error
          ? ((error as { response?: { data?: { message?: string } } }).response?.data?.message ?? "")
          : "";

      showToast({
        title: "Factura nu a putut fi emisa",
        description: message || "Exista deja o factura pe perioada sau nu este nimic de facturat.",
        variant: "error",
      });
    },
  });

  const invoiceStatusMutation = useMutation({
    mutationFn: async (input: { invoiceId: number; status: "paid" | "cancelled" | "issued" }) =>
      updateInvoiceStatus(clinicId, input.invoiceId, input.status),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["superadmin-clinic-invoices", clinicId] });
      await queryClient.invalidateQueries({ queryKey: ["superadmin-clinic-financial", clinicId] });
      await queryClient.invalidateQueries({ queryKey: ["superadmin-overview"] });
    },
    onError: () => {
      showToast({ title: "Statusul facturii nu a putut fi schimbat", variant: "error" });
    },
  });

  // MED-BILL-010: liniile facturii, la cerere
  const [openInvoiceId, setOpenInvoiceId] = useState<number | null>(null);
  const invoiceLinesQuery = useQuery({
    queryKey: ["superadmin-invoice-lines", clinicId, openInvoiceId],
    queryFn: async () => getInvoiceLines(clinicId, openInvoiceId as number),
    enabled: openInvoiceId !== null && clinicId > 0,
  });

  const toggleInvoiceLines = (invoiceId: number): void => {
    setOpenInvoiceId((current) => (current === invoiceId ? null : invoiceId));
  };

  // MED-BILL-024: trimiterea facturii pe email, la cerere (nu automat)
  const [emailInvoiceId, setEmailInvoiceId] = useState<number | null>(null);
  const [emailAddress, setEmailAddress] = useState("");

  const invoiceEmailMutation = useMutation({
    mutationFn: async (input: { invoiceId: number; to: string }) =>
      sendInvoiceEmail(clinicId, input.invoiceId, input.to.trim()),
    onSuccess: async (result) => {
      setEmailInvoiceId(null);

      if (result.delivery.sent) {
        showToast({
          title: "Factura a plecat pe email",
          description: `${result.invoice_number} → ${result.to}`,
          variant: "success",
        });
      } else {
        showToast({
          title: "Factura NU a plecat",
          description: result.delivery.error ?? "Furnizorul de email a refuzat trimiterea.",
          variant: "error",
        });
      }

      await queryClient.invalidateQueries({ queryKey: ["superadmin-clinic-invoices", clinicId] });
    },
    onError: (error) => {
      const message =
        typeof error === "object" && error !== null && "response" in error
          ? ((error as { response?: { data?: { message?: string } } }).response?.data?.message ?? "")
          : "";

      showToast({
        title: "Factura nu a putut fi trimisa",
        description: message || "Verifica adresa de email.",
        variant: "error",
      });
    },
  });

  // MED-BILL-011 / MED-BILL-020: acoperirea facturarii DOAR pentru clinica din fisa
  // (inainte tabelul arata facturarea tuturor clinicilor, ceea ce incurca).
  const coverageQuery = useQuery({
    queryKey: ["superadmin-invoice-coverage", clinicId, period.from, period.to],
    queryFn: async () => getInvoiceCoverage(period.from, period.to, clinicId),
    enabled: tab === "invoices" && clinicId > 0,
  });

  const monthlyInvoicesMutation = useMutation({
    mutationFn: async () => generateMonthlyInvoices(undefined, clinicId),
    onSuccess: async (data) => {
      const created = data.created[0];
      const skipped = data.skipped[0];

      showToast({
        title:
          created === undefined
            ? "Nu s-a emis nicio factura pentru aceasta clinica"
            : `Factura ${created.invoice_number} emisa pentru ${created.clinic_name}`,
        description:
          created !== undefined
            ? `${formatRoDate(data.period.from)} - ${formatRoDate(data.period.to)} · ${formatMoney(created.gross_total)}`
            : skipped === undefined
              ? `${formatRoDate(data.period.from)} - ${formatRoDate(data.period.to)}`
              : `Motiv: ${skipped.reason}`,
        variant: created === undefined ? "error" : "success",
      });
      await queryClient.invalidateQueries({ queryKey: ["superadmin-clinic-invoices", clinicId] });
      await queryClient.invalidateQueries({ queryKey: ["superadmin-invoice-coverage"] });
      await queryClient.invalidateQueries({ queryKey: ["superadmin-clinic", clinicId] });
    },
    onError: () => {
      showToast({ title: "Factura nu a putut fi emisa", variant: "error" });
    },
  });

  const [newUser, setNewUser] = useState({ email: "", password: "", user_role_label: "administrator" });

  const createUserMutation = useMutation({
    mutationFn: async () => createClinicUser(clinicId, newUser),
    onSuccess: async () => {
      showToast({ title: "Cont creat", variant: "success" });
      setNewUser({ email: "", password: "", user_role_label: "administrator" });
      await queryClient.invalidateQueries({ queryKey: ["superadmin-clinic-users", clinicId] });
      await queryClient.invalidateQueries({ queryKey: ["superadmin-clinic", clinicId] });
    },
    onError: () => {
      showToast({
        title: "Contul nu a putut fi creat",
        description: "Email duplicat sau date invalide.",
        variant: "error",
      });
    },
  });

  const toggleUserMutation = useMutation({
    mutationFn: async (user: ClinicUser) =>
      updateClinicUser(clinicId, user.user_id, {
        email: user.email,
        user_role_label: user.user_role_label,
        is_active: !user.is_active,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["superadmin-clinic-users", clinicId] });
    },
    onError: () => {
      showToast({ title: "Contul nu a putut fi actualizat", variant: "error" });
    },
  });

  const [resetUserId, setResetUserId] = useState<number | null>(null);
  const [resetPassword, setResetPassword] = useState("");

  const resetPasswordMutation = useMutation({
    mutationFn: async (user: ClinicUser) =>
      updateClinicUser(clinicId, user.user_id, {
        email: user.email,
        user_role_label: user.user_role_label,
        is_active: user.is_active,
        password: resetPassword,
      }),
    onSuccess: async () => {
      showToast({ title: "Parola a fost schimbata", variant: "success" });
      setResetUserId(null);
      setResetPassword("");
      await queryClient.invalidateQueries({ queryKey: ["superadmin-clinic-users", clinicId] });
    },
    onError: () => {
      showToast({ title: "Parola nu a putut fi schimbata", description: "Minim 8 caractere.", variant: "error" });
    },
  });

  const clinic = clinicQuery.data;
  const financial = financialQuery.data;
  const counters = financial?.counters;

  const channelCountLabel = (channel: UsageChannelTotal): string => {
    const total = Number.isFinite(channel.count) ? channel.count : 0;

    if (channel.channel.startsWith("voice")) {
      return `${total} ${total === 1 ? "apel" : "apeluri"} · ${formatQuantity(channel.quantity, "minute")}`;
    }

    if (channel.channel === "sms") {
      return `${total} SMS · ${formatQuantity(channel.quantity, "segment")}`;
    }

    return `${total} ${total === 1 ? "mesaj" : "mesaje"}`;
  };

  const dailyRows = useMemo(() => {
    if (financial === undefined) {
      return [];
    }

    const map = new Map<
      string,
      { day: string; amount: number; channels: Array<{ channel: string; quantity: number; amount: number }> }
    >();

    for (const row of financial.daily) {
      const entry = map.get(row.day) ?? { day: row.day, amount: 0, channels: [] };

      entry.amount += row.amount;
      entry.channels.push({ channel: row.channel, quantity: row.quantity, amount: row.amount });
      map.set(row.day, entry);
    }

    return Array.from(map.values()).sort((left, right) => (left.day < right.day ? 1 : -1));
  }, [financial]);

  if (clinicQuery.isError) {
    return (
      <div className="sa-panel p-6">
        <p className="text-sm text-rose-300">Clinica nu a putut fi incarcata.</p>
        <Link className="sa-btn sa-btn-ghost mt-4" to="/platforma">
          <ArrowLeft className="h-4 w-4" />
          Inapoi la dashboard
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link
            className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-[0.16em] text-slate-400 hover:text-white"
            to="/platforma"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Dashboard
          </Link>
          <h1 className="mt-2 flex flex-wrap items-center gap-2 text-2xl font-medium text-white">
            {clinic?.display_name ?? "Se incarca..."}
            {clinic === undefined ? null : (
              <span className={`sa-badge ${clinic.is_active ? "sa-badge-ok" : "sa-badge-off"}`}>
                {clinic.is_active ? "activa" : "dezactivata"}
              </span>
            )}
            {clinic === undefined || clinic.is_billing_active ? null : (
              <span className="sa-badge sa-badge-warn">nefacturabila</span>
            )}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            {clinic === undefined
              ? ""
              : `${clinic.doctors_count} medici · ${clinic.specializations_count} specializari · ${clinic.patients_count} pacienti · ${clinic.users_count} conturi`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="sa-segment">
            {PERIOD_OPTIONS.map((option) => (
              <button
                className={`sa-segment-button ${period.preset === option.value ? "sa-segment-button-active" : ""}`}
                key={option.value}
                onClick={() => setPeriod(buildPeriod(option.value))}
                type="button"
              >
                {option.label}
              </button>
            ))}
          </div>
          <button
            className="sa-btn sa-btn-primary"
            onClick={() => {
              if (window.confirm(`Deschizi spatiul clinicii ${clinic?.display_name ?? ""}?`)) {
                openClinicMutation.mutate();
              }
            }}
            type="button"
          >
            <LogIn className="h-4 w-4" />
            {openClinicMutation.isPending ? "Se deschide..." : "Deschide clinica"}
          </button>
        </div>
      </div>

      <div className="sa-panel flex flex-wrap items-center gap-1 p-2">
        {TABS.map((item) => {
          const Icon = item.icon;

          return (
            <button
              className={`sa-tab flex items-center gap-2 ${tab === item.key ? "sa-tab-active" : ""}`}
              key={item.key}
              onClick={() => setTab(item.key)}
              type="button"
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* MED-SAAS-007: checklist-ul are sens doar cand lucrezi in setarile clinicii, nu si pe Financiar/Facturare/Echipa. */}
      {readinessQuery.data !== undefined && tab === "settings" ? (
        <div className="sa-panel p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-medium text-white">Pregatire clinica</h2>
              <p className="mt-1 text-xs text-slate-400">
                Calculat din datele reale. Un punct rosu inseamna ca ceva nu functioneaza cap-coada (SMS-uri, programari
                sau factura), nu doar ca lipseste o bifa.
              </p>
            </div>
            <span
              className={`rounded-full px-3 py-1 text-xs font-medium ${
                readinessQuery.data.ready ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-300"
              }`}
            >
              {readinessQuery.data.required_done}/{readinessQuery.data.required_total} obligatorii
              {readinessQuery.data.ready ? " · gata de pacienti" : " · neterminat"}
            </span>
          </div>
          <ul className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2">
            {readinessQuery.data.items.map((item) => (
              <li
                className="flex items-start gap-2 rounded-2xl border border-white/10 bg-white/[0.04] p-3"
                key={item.key}
              >
                <span
                  className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-medium ${
                    item.ok
                      ? "bg-emerald-500/20 text-emerald-300"
                      : item.required
                        ? "bg-rose-500/20 text-rose-300"
                        : "bg-slate-500/20 text-slate-300"
                  }`}
                >
                  {item.ok ? "OK" : "!"}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white">
                    <button
                      className="text-left underline decoration-dotted decoration-slate-500 underline-offset-4 transition hover:text-emerald-300"
                      onClick={() => goToReadinessTarget(item.key)}
                      title={readinessActionLabel(item.key)}
                      type="button"
                    >
                      {item.label}
                    </button>
                    {item.required ? null : (
                      <span className="ml-2 text-[11px] font-normal text-slate-400">optional</span>
                    )}
                  </p>
                  <p className="text-xs text-slate-400">{item.detail}</p>
                  {item.ok ? null : <p className="mt-1 text-[11px] text-slate-500">{item.fix_hint}</p>}
                  <button
                    className="mt-1 text-[11px] font-medium text-emerald-300/90 transition hover:text-emerald-200"
                    onClick={() => goToReadinessTarget(item.key)}
                    type="button"
                  >
                    {readinessActionLabel(item.key)} →
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {tab === "settings" ? (
        <div className="flex flex-col gap-3">
          {/* MED-SAAS-006: prima intrebare cand deschizi o clinica: ce abonament si ce servicii are. */}
          <ClinicSubscriptionCard clinicId={clinicId} />
          {/* MED-INTEG-001: conexiunea API a clinicii (MedSoft - programari online). */}
          <ClinicIntegrationsCard clinicId={clinicId} />
          {/* MED-SAAS-009: fus orar, canal implicit, memento, revenire - doar aici, pe clinica aleasa. */}
          <ClinicTechnicalSettingsCard clinicId={clinicId} />

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.15fr)_minmax(280px,0.85fr)]">
            <form
              className="sa-panel sa-anchor grid gap-3 p-5"
              id="date-clinica"
              onSubmit={(event) => {
                event.preventDefault();
                saveClinicMutation.mutate();
              }}
            >
              <div>
                <h2 className="text-lg font-medium text-white">2. Date clinica si facturare</h2>
                <p className="mt-1 text-sm text-slate-400">
                  Identitatea clinicii, datele legale pentru factura si regimul de facturare. Abonamentul si serviciile
                  se aleg in cardul de mai sus; medicii, programul si specializarile se configureaza in aplicatia
                  clinicii.
                </p>
              </div>

              <label className="flex flex-col gap-1 text-xs font-medium uppercase tracking-[0.1em] text-slate-400">
                Nume clinica
                <input
                  className="sa-input"
                  onChange={(event) => setForm((current) => ({ ...current, display_name: event.target.value }))}
                  value={form.display_name}
                />
              </label>

              {/* MED-REG-003: datele legale se pot importa din registrul de firme dupa CUI. */}
              <div className="rounded-2xl border border-sky-400/25 bg-sky-400/5 p-3">
                <p className="text-xs font-medium uppercase tracking-[0.1em] text-sky-200">Date legale (factura)</p>
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400">
                    CUI pentru import
                    <input
                      className="sa-input w-[160px]"
                      onChange={(event) => setRegistryCui(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          void importaDateLegale();
                        }
                      }}
                      placeholder="ex. 53000842"
                      value={registryCui}
                    />
                  </label>
                  <button
                    className="sa-btn sa-btn-ghost"
                    disabled={registryBusy}
                    onClick={() => void importaDateLegale()}
                    type="button"
                  >
                    {registryBusy ? "Se cauta..." : "Importa datele firmei"}
                  </button>
                  <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-500">
                    Serviciu registru
                    <input
                      className="sa-input w-[200px]"
                      onChange={(event) => setRegistryUrl(event.target.value)}
                      value={registryUrl}
                    />
                  </label>
                </div>
                {registryMessage === null ? null : (
                  <p
                    className={`mt-2 text-xs ${
                      registryMessage.startsWith("Gasit") ? "text-emerald-300" : "text-rose-300"
                    }`}
                  >
                    {registryMessage}
                  </p>
                )}
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400">
                    Denumire legala
                    <input
                      className="sa-input"
                      onChange={(event) => setForm((current) => ({ ...current, legal_name: event.target.value }))}
                      value={form.legal_name}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400">
                    CUI / Reg. Com.
                    <input
                      className="sa-input"
                      onChange={(event) =>
                        setForm((current) => ({ ...current, registration_number: event.target.value }))
                      }
                      value={form.registration_number}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400">
                    Reprezentant legal
                    <input
                      className="sa-input"
                      onChange={(event) =>
                        setForm((current) => ({ ...current, legal_representative: event.target.value }))
                      }
                      value={form.legal_representative}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400">
                    Telefon
                    <input
                      className="sa-input"
                      onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))}
                      value={form.phone}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400 sm:col-span-2">
                    Adresa sediu
                    <input
                      className="sa-input"
                      onChange={(event) => setForm((current) => ({ ...current, address: event.target.value }))}
                      value={form.address}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400 sm:col-span-2">
                    Email clinica
                    <input
                      className="sa-input"
                      onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))}
                      type="email"
                      value={form.email}
                    />
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-xs font-medium uppercase tracking-[0.1em] text-slate-400">
                  Plan
                  <input
                    className="sa-input"
                    onChange={(event) => setForm((current) => ({ ...current, plan_name: event.target.value }))}
                    value={form.plan_name}
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium uppercase tracking-[0.1em] text-slate-400">
                  Abonament lunar
                  <input
                    className="sa-input"
                    onChange={(event) => setForm((current) => ({ ...current, monthly_fee: event.target.value }))}
                    value={form.monthly_fee}
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium uppercase tracking-[0.1em] text-slate-400">
                  Moneda
                  <input
                    className="sa-input"
                    onChange={(event) => setForm((current) => ({ ...current, currency: event.target.value }))}
                    value={form.currency}
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium uppercase tracking-[0.1em] text-slate-400">
                  Email facturare
                  <input
                    className="sa-input"
                    onChange={(event) =>
                      setForm((current) => ({ ...current, billing_contact_email: event.target.value }))
                    }
                    type="email"
                    value={form.billing_contact_email}
                  />
                </label>
              </div>

              <label className="flex flex-col gap-1 text-xs font-medium uppercase tracking-[0.1em] text-slate-400">
                Observatii financiare
                <textarea
                  className="sa-textarea min-h-[90px]"
                  onChange={(event) => setForm((current) => ({ ...current, billing_notes: event.target.value }))}
                  value={form.billing_notes}
                />
              </label>

              <div className="flex flex-wrap items-center gap-4 text-sm text-slate-300">
                <label className="flex items-center gap-2">
                  <input
                    checked={form.is_active}
                    onChange={(event) => setForm((current) => ({ ...current, is_active: event.target.checked }))}
                    type="checkbox"
                  />
                  Clinica activa
                </label>
                <label className="flex items-center gap-2">
                  <input
                    checked={form.is_billing_active}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, is_billing_active: event.target.checked }))
                    }
                    type="checkbox"
                  />
                  Abonament facturabil
                </label>
              </div>

              <div className="flex justify-end">
                <button className="sa-btn sa-btn-primary" disabled={saveClinicMutation.isPending} type="submit">
                  <Save className="h-4 w-4" />
                  {saveClinicMutation.isPending ? "Se salveaza..." : "Salveaza modificarile"}
                </button>
              </div>
            </form>

            <div className="flex flex-col gap-3">
              <div className="sa-panel sa-anchor p-4" id="sumar">
                <p className="text-xs font-medium uppercase tracking-[0.12em] text-slate-400">4. Sumar</p>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.1em] text-slate-500">Medici</p>
                    <p className="text-xl font-medium text-white">{clinic?.doctors_count ?? 0}</p>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.1em] text-slate-500">Specializari</p>
                    <p className="text-xl font-medium text-white">{clinic?.specializations_count ?? 0}</p>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.1em] text-slate-500">Pacienti</p>
                    <p className="text-xl font-medium text-white">{clinic?.patients_count ?? 0}</p>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.1em] text-slate-500">Programari</p>
                    <p className="text-xl font-medium text-white">{clinic?.appointments_total ?? 0}</p>
                  </div>
                </div>
                <div className="sa-divider my-3" />
                <p className="text-xs text-slate-400">
                  Cost perioada:{" "}
                  <span className="font-medium text-white">
                    {formatMoney(clinic?.usage_amount_period ?? 0, clinic?.currency)}
                  </span>
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Ultimul consum: <span className="text-slate-200">{formatDate(clinic?.last_usage_at ?? null)}</span>
                </p>
              </div>

              {/* MED-SAAS-006: echipa si rolurile fac parte din setarile clinicii - rezumat compact aici,
                administrarea completa rămâne in tabul Echipa & conturi. */}
              <div className="sa-panel sa-anchor p-4" id="echipa-roluri">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium uppercase tracking-[0.12em] text-slate-400">3. Echipa si roluri</p>
                  <span className="text-[11px] text-slate-500">{usersQuery.data?.users.length ?? 0} conturi</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-slate-300">
                  {roleCounts.length === 0 ? (
                    <span className="text-slate-500">Se incarca...</span>
                  ) : (
                    roleCounts.map((role) => (
                      <span className="rounded-full bg-white/10 px-2 py-0.5" key={role.label}>
                        {role.label}: {role.count}
                      </span>
                    ))
                  )}
                </div>
                <button className="sa-btn sa-btn-ghost mt-3 w-full" onClick={() => setTab("team")} type="button">
                  <Users className="h-4 w-4" />
                  Vezi conturile si rolurile
                </button>
              </div>

              <div className="sa-panel sa-anchor p-4" id="agent-vocal">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium uppercase tracking-[0.12em] text-slate-400">5. Agent vocal</p>
                  <span
                    className={`sa-badge ${clinic?.voice_agent_active && clinic?.voice_agent_id ? "sa-badge-ok" : "sa-badge-off"}`}
                  >
                    {clinic?.voice_agent_active && clinic?.voice_agent_id ? "alocat" : "nealocat"}
                  </span>
                </div>

                <p className="mt-2 text-xs text-slate-400">
                  Agent ElevenLabs: <span className="font-medium text-white">{clinic?.voice_agent_name || "-"}</span>
                </p>
                <p className="mt-1 break-all text-xs text-slate-400">
                  ID agent: <span className="text-slate-200">{clinic?.voice_agent_id || "-"}</span>
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Numar agent: <span className="font-medium text-white">{clinic?.voice_phone_number || "-"}</span>
                </p>
                <p className="mt-1 break-all text-xs text-slate-400">
                  ID numar: <span className="text-slate-200">{clinic?.voice_phone_number_id || "-"}</span>
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Cheie API agent in clinica:{" "}
                  <span className="text-slate-200">{clinic?.voice_enabled ? "generata" : "negenerata"}</span>
                </p>

                <div className="sa-divider my-3" />

                <div className="grid gap-2">
                  <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400">
                    Nume agent
                    <input
                      className="sa-input"
                      onChange={(event) => setVoiceForm((current) => ({ ...current, agent_name: event.target.value }))}
                      placeholder="ex. Proctohelp Craiova"
                      value={voiceForm.agent_name}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400">
                    Agent vocal din contul ElevenLabs
                    <Select
                      ariaLabel="Agent vocal din contul ElevenLabs"
                      className="sa-select"
                      onChange={(next) => {
                        const ales = voiceAgentsQuery.data?.agents.find((agent) => agent.agent_id === next);

                        setVoiceForm((current) => ({
                          ...current,
                          agent_id: next,
                          agent_name: ales === undefined ? current.agent_name : ales.name,
                        }));
                      }}
                      options={[
                        { value: "", label: "- alege agentul -" },
                        ...(voiceAgentsQuery.data?.agents ?? []).map((agent) => ({
                          value: agent.agent_id,
                          label: agent.name,
                        })),
                        ...(voiceForm.agent_id !== "" &&
                        !(voiceAgentsQuery.data?.agents ?? []).some((agent) => agent.agent_id === voiceForm.agent_id)
                          ? [{ value: voiceForm.agent_id, label: `${voiceForm.agent_id} (nu este in lista)` }]
                          : []),
                      ]}
                      tone="dark"
                      value={voiceForm.agent_id}
                    />
                    {voiceAgentsQuery.data?.message === null || voiceAgentsQuery.data?.message === undefined ? null : (
                      <span className="text-[11px] font-normal normal-case text-amber-300">
                        {voiceAgentsQuery.data.message} Poti scrie ID-ul manual in campul urmator.
                      </span>
                    )}
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400">
                    ID agent (se completeaza automat din lista)
                    <input
                      className="sa-input"
                      onChange={(event) => setVoiceForm((current) => ({ ...current, agent_id: event.target.value }))}
                      placeholder="agent_xxxxxxxx"
                      value={voiceForm.agent_id}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400">
                    Numar de telefon
                    <input
                      className="sa-input"
                      onChange={(event) =>
                        setVoiceForm((current) => ({ ...current, phone_number: event.target.value }))
                      }
                      placeholder="+40351060014"
                      value={voiceForm.phone_number}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400">
                    ID numar (phnum_...)
                    <input
                      className="sa-input"
                      onChange={(event) =>
                        setVoiceForm((current) => ({ ...current, phone_number_id: event.target.value }))
                      }
                      placeholder="phnum_xxxxxxxx"
                      value={voiceForm.phone_number_id}
                    />
                  </label>
                  <label className="flex items-center gap-2 text-sm text-slate-300">
                    <input
                      checked={voiceForm.is_active}
                      onChange={(event) => setVoiceForm((current) => ({ ...current, is_active: event.target.checked }))}
                      type="checkbox"
                    />
                    Agent activ (preia apeluri)
                  </label>
                </div>

                <button
                  className="sa-btn sa-btn-primary mt-3 w-full"
                  disabled={saveVoiceAgentMutation.isPending}
                  onClick={() => saveVoiceAgentMutation.mutate()}
                  type="button"
                >
                  <Save className="h-4 w-4" />
                  {saveVoiceAgentMutation.isPending ? "Se salveaza..." : "Salveaza agentul vocal"}
                </button>
              </div>

              <div className="sa-panel sa-anchor p-4" id="gateway-sms">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium uppercase tracking-[0.12em] text-slate-400">
                    <Smartphone className="mr-1 inline h-3.5 w-3.5" /> 6. SMS si expeditor
                  </p>
                  <span
                    className={`sa-badge ${
                      smsGatewayQuery.data?.is_configured === true ? "sa-badge-ok" : "sa-badge-off"
                    }`}
                  >
                    {smsGatewayQuery.data?.source === "clinic"
                      ? "cont propriu"
                      : smsGatewayQuery.data?.source === "platform"
                        ? "platforma"
                        : smsGatewayQuery.data?.source === "environment"
                          ? "server"
                          : "neconfigurat"}
                  </span>
                </div>

                {smsGatewayQuery.isLoading ? (
                  <p className="mt-2 text-xs text-slate-400">Se incarca configurarea gateway-ului...</p>
                ) : null}

                <p className="mt-2 text-xs text-slate-400">
                  Gateway folosit:{" "}
                  <span className="font-medium text-white">
                    {smsGatewayQuery.data?.provider_name === "" || smsGatewayQuery.data?.provider_name === undefined
                      ? "-"
                      : smsGatewayQuery.data.provider_name}
                  </span>
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Expeditor efectiv: <span className="text-slate-200">{smsGatewayQuery.data?.sender_name || "-"}</span>
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Gateway-ul (provider + credentiale) este comun tuturor clinicilor si se configureaza in{" "}
                  <Link className="underline" to="/platforma/setari">
                    Platforma → Setari platforma
                  </Link>
                  . Aici se schimba doar expeditorul acestei clinici.
                </p>

                <div className="sa-divider my-3" />

                <div className="grid gap-2">
                  <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400">
                    Expeditor pentru aceasta clinica (gol = expeditorul platformei)
                    <input
                      className="sa-input"
                      onChange={(event) => setSmsForm((current) => ({ ...current, sender_name: event.target.value }))}
                      placeholder="ex. Proctohelp"
                      value={smsForm.sender_name}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400">
                    Cale interna pentru linkurile pacientului
                    <input
                      className="sa-input"
                      onChange={(event) =>
                        setSmsForm((current) => ({ ...current, patient_action_base_path: event.target.value }))
                      }
                      placeholder="/pacient/sms"
                      value={smsForm.patient_action_base_path}
                    />
                  </label>
                  <label className="flex items-center gap-2 text-sm text-slate-300">
                    <input
                      checked={clearClinicCredentials}
                      onChange={(event) => setClearClinicCredentials(event.target.checked)}
                      type="checkbox"
                    />
                    Foloseste gateway-ul platformei (sterge credentialele acestei clinici)
                  </label>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    className="sa-btn sa-btn-ghost"
                    disabled={saveSmsGatewayMutation.isPending}
                    onClick={() => saveSmsGatewayMutation.mutate(true)}
                    type="button"
                  >
                    <Radio className="h-4 w-4" />
                    Verifica conexiunea
                  </button>
                  <button
                    className="sa-btn sa-btn-primary"
                    disabled={saveSmsGatewayMutation.isPending}
                    onClick={() => saveSmsGatewayMutation.mutate(false)}
                    type="button"
                  >
                    <Save className="h-4 w-4" />
                    {saveSmsGatewayMutation.isPending ? "Se salveaza..." : "Salveaza expeditorul"}
                  </button>
                </div>

                <div className="sa-divider my-3" />

                <p className="text-xs font-medium uppercase tracking-[0.12em] text-slate-400">Trimite SMS de test</p>
                <div className="mt-2 grid gap-2">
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
                      className="sa-textarea min-h-[70px]"
                      onChange={(event) => setSmsTest((current) => ({ ...current, message: event.target.value }))}
                      placeholder="Textul SMS-ului de test"
                      value={smsTest.message}
                    />
                  </label>
                </div>

                <button
                  className="sa-btn sa-btn-primary mt-3 w-full"
                  disabled={sendSmsTestMutation.isPending}
                  onClick={() => sendSmsTestMutation.mutate()}
                  type="button"
                >
                  <Send className="h-4 w-4" />
                  {sendSmsTestMutation.isPending ? "Se trimite..." : "Trimite SMS de test"}
                </button>

                {smsTestResult === null ? null : (
                  <p className="mt-2 break-words text-xs text-slate-300">{smsTestResult}</p>
                )}
              </div>

              <div className="sa-panel p-4">
                <p className="text-xs font-medium uppercase tracking-[0.12em] text-slate-400">
                  7. Ce configurezi in clinica
                </p>
                <ul className="mt-2 space-y-2 text-sm text-slate-300">
                  <li className="flex items-center gap-2">
                    <Stethoscope className="h-4 w-4 text-slate-500" /> medici si program de lucru
                  </li>
                  <li className="flex items-center gap-2">
                    <Layers3 className="h-4 w-4 text-slate-500" /> specializari si servicii
                  </li>
                  <li className="flex items-center gap-2">
                    <CalendarDays className="h-4 w-4 text-slate-500" /> agenda si programari
                  </li>
                  <li className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-slate-500" /> accesul echipei (tab Echipa)
                  </li>
                </ul>
                <button
                  className="sa-btn sa-btn-ghost mt-3 w-full"
                  onClick={() => {
                    if (window.confirm(`Deschizi spatiul clinicii ${clinic?.display_name ?? ""}?`)) {
                      openClinicMutation.mutate();
                    }
                  }}
                  type="button"
                >
                  <ExternalLink className="h-4 w-4" />
                  Intra in aplicatia clinicii
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {tab === "financial" ? (
        <div className="flex flex-col gap-3">
          {financial !== undefined && financial.unconfigured_prices.length > 0 ? (
            <div className="rounded-2xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm text-amber-200">
              Tarife incomplete pentru: {financial.unconfigured_prices.join(", ")}.{" "}
              <Link className="underline" to="/platforma/tarife">
                Deschide Tarife
              </Link>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="sa-kpi sa-kpi-blue">
              <div className="relative z-10">
                <p className="sa-kpi-label">Consum real (cost platforma)</p>
                <p className="sa-kpi-value mt-2">{formatMoney(financial?.usage_total ?? 0, financial?.currency)}</p>
                <p className="sa-kpi-hint mt-1">
                  cat ne costa pe noi {formatRoDate(financial?.from ?? period.from)} -{" "}
                  {formatRoDate(financial?.to ?? period.to)}
                </p>
              </div>
            </div>
            <div className="sa-kpi sa-kpi-emerald">
              <div className="relative z-10">
                <p className="sa-kpi-label">Abonament lunar</p>
                <p className="sa-kpi-value mt-2">{formatMoney(financial?.monthly_fee ?? 0, financial?.currency)}</p>
                <p className="sa-kpi-hint mt-1">plan {clinic?.plan_name ?? "Standard"}</p>
              </div>
            </div>
            <div className="sa-kpi sa-kpi-amber">
              <div className="relative z-10">
                <p className="sa-kpi-label">Depasiri si add-on-uri</p>
                <p className="sa-kpi-value mt-2">
                  {formatMoney(
                    (financial?.billing?.overage_total ?? 0) + (financial?.billing?.addon_total ?? 0),
                    financial?.currency,
                  )}
                </p>
                <p className="sa-kpi-hint mt-1">
                  depasiri {formatMoney(financial?.billing?.overage_total ?? 0, financial?.currency)} · add-on-uri{" "}
                  {formatMoney(financial?.billing?.addon_total ?? 0, financial?.currency)}
                </p>
              </div>
            </div>
            <div className="sa-kpi sa-kpi-violet">
              <div className="relative z-10">
                <p className="sa-kpi-label">Total de facturat (cu TVA)</p>
                <p className="sa-kpi-value mt-2">
                  {formatMoney(financial?.billing?.gross_total ?? 0, financial?.currency)}
                </p>
                <p className="sa-kpi-hint mt-1">
                  net {formatMoney(financial?.billing?.net_total ?? 0, financial?.currency)} + TVA{" "}
                  {financial?.billing?.vat_rate ?? 0}%{" "}
                  {formatMoney(financial?.billing?.vat_amount ?? 0, financial?.currency)}
                </p>
              </div>
            </div>
          </div>

          <div className="sa-panel p-4">
            <h2 className="text-lg font-medium text-white">Ce se factureaza in perioada</h2>
            <p className="mt-1 text-xs text-slate-400">
              Abonamentul include minutele PRIMITE (apeluri preluate de agent) si cotele de SMS/email din plan.
              Apelurile de reconfirmare (in iesire) se vand prin add-on, deci minutele lor nu se factureaza din nou ca
              depasire. Cifrele sunt calculate cu aceeasi functie folosita la emiterea facturii.
            </p>
            <ul className="mt-3 flex flex-wrap gap-2 text-[11px] text-slate-300">
              <li className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1">
                voce inclusa: {financial?.billing?.included.voice_minutes ?? 0} min
              </li>
              <li className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1">
                SMS inclus: {financial?.billing?.included.sms_segments ?? 0} segmente
              </li>
              <li className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1">
                email inclus: {financial?.billing?.included.email_messages ?? 0}
              </li>
              <li className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1">
                WhatsApp inclus: {financial?.billing?.included.whatsapp_messages ?? 0}
              </li>
            </ul>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-[11px] uppercase tracking-[0.12em] text-slate-400">
                  <tr>
                    <th className="py-2 pr-3">Linie</th>
                    <th className="py-2 pr-3">Cantitate</th>
                    <th className="py-2 pr-3">Pret unitar</th>
                    <th className="py-2 text-right">Net</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-slate-200">
                  {(financial?.billing?.lines ?? []).length === 0 ? (
                    <tr>
                      <td className="py-3 text-slate-400" colSpan={4}>
                        Nimic de facturat in aceasta perioada (consum in cota abonamentului).
                      </td>
                    </tr>
                  ) : null}
                  {(financial?.billing?.lines ?? []).map((line, index) => (
                    <tr key={`${line.line_kind}-${index}`}>
                      <td className="py-2 pr-3">
                        <span className="mr-2 rounded-full bg-white/10 px-2 py-0.5 text-[10px] uppercase tracking-[0.1em] text-slate-300">
                          {line.line_kind}
                        </span>
                        {line.description}
                      </td>
                      <td className="py-2 pr-3 text-slate-400">
                        {line.quantity} {line.unit}
                      </td>
                      <td className="py-2 pr-3 text-slate-400">{formatMoney(line.unit_price, financial?.currency)}</td>
                      <td className="py-2 text-right font-medium text-white">
                        {formatMoney(line.net_amount, financial?.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="text-slate-200">
                  <tr className="border-t border-white/10">
                    <td className="py-2 font-medium" colSpan={3}>
                      Total net
                    </td>
                    <td className="py-2 text-right font-medium text-white">
                      {formatMoney(financial?.billing?.net_total ?? 0, financial?.currency)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1 text-slate-400" colSpan={3}>
                      TVA {financial?.billing?.vat_rate ?? 0}%
                    </td>
                    <td className="py-1 text-right text-slate-300">
                      {formatMoney(financial?.billing?.vat_amount ?? 0, financial?.currency)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 font-medium" colSpan={3}>
                      Total de plata
                    </td>
                    <td className="py-2 text-right font-medium text-white">
                      {formatMoney(financial?.billing?.gross_total ?? 0, financial?.currency)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          <div className="sa-panel p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-medium text-white">Cost pe canale</h2>
              <div className="flex flex-wrap gap-2">
                <button
                  className="sa-btn sa-btn-ghost"
                  disabled={syncVoiceMutation.isPending}
                  onClick={() => syncVoiceMutation.mutate()}
                  type="button"
                >
                  <RefreshCw className={`h-4 w-4 ${syncVoiceMutation.isPending ? "animate-spin" : ""}`} />
                  Sincronizeaza voce
                </button>
                <button
                  className="sa-btn sa-btn-ghost"
                  onClick={() => {
                    void downloadUsageCsv(clinicId, period.from, period.to);
                  }}
                  type="button"
                >
                  <Download className="h-4 w-4" />
                  Export CSV
                </button>
              </div>
            </div>

            {financialQuery.isLoading ? <p className="mt-3 text-sm text-slate-400">Se incarca...</p> : null}

            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {(financial?.channels ?? []).map((channel) => (
                <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3" key={channel.channel}>
                  <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.12em] text-slate-300">
                    {channel.channel.startsWith("voice") ? (
                      <PhoneCall className="h-4 w-4 text-amber-300" />
                    ) : (
                      <MessageSquare className="h-4 w-4 text-sky-300" />
                    )}
                    {CHANNEL_STYLES[channel.channel]?.label ?? channel.channel_label}
                  </p>
                  <p className="mt-1 text-xl font-medium text-white">
                    {formatMoney(channel.amount, financial?.currency)}
                  </p>
                  <p className="text-sm font-medium text-slate-200">{channelCountLabel(channel)}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {channel.providers
                      .map((provider) => `${provider.provider}: ${formatMoney(provider.amount, financial?.currency)}`)
                      .join(" · ")}
                    {channel.failed_events > 0 ? ` · ${channel.failed_events} fara cost` : ""}
                  </p>
                </div>
              ))}
              {(financial?.channels ?? []).length === 0 && !financialQuery.isLoading ? (
                <p className="text-sm text-slate-400">Nu exista consum inregistrat in perioada aleasa.</p>
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div className="sa-panel overflow-hidden">
              <h2 className="border-b border-white/10 px-4 py-3 text-sm font-medium text-white">Pe zile</h2>
              <div className="max-h-[340px] overflow-y-auto">
                <table className="sa-table">
                  <thead>
                    <tr>
                      <th>Zi</th>
                      <th>Detaliu</th>
                      <th className="text-right">Valoare</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dailyRows.map((row) => (
                      <tr key={row.day}>
                        <td className="font-medium text-white">{row.day}</td>
                        <td className="text-xs text-slate-400">
                          {row.channels
                            .map(
                              (item) =>
                                `${CHANNEL_STYLES[item.channel]?.label ?? item.channel} ${formatQuantity(
                                  item.quantity,
                                  CHANNEL_UNITS[item.channel] ?? "",
                                )}`,
                            )
                            .join(" · ")}
                        </td>
                        <td className="text-right font-medium text-white">
                          {formatMoney(row.amount, financial?.currency)}
                        </td>
                      </tr>
                    ))}
                    {dailyRows.length === 0 ? (
                      <tr>
                        <td className="py-6 text-center text-sm text-slate-400" colSpan={3}>
                          Fara consum in perioada.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="sa-panel overflow-hidden">
              <h2 className="border-b border-white/10 px-4 py-3 text-sm font-medium text-white">Ultimele evenimente</h2>
              <div className="max-h-[340px] overflow-y-auto">
                <table className="sa-table">
                  <thead>
                    <tr>
                      <th>Cand</th>
                      <th>Canal</th>
                      <th>Cantitate</th>
                      <th className="text-right">Cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(financial?.events ?? []).map((event) => (
                      <tr key={event.usage_id}>
                        <td className="text-xs text-slate-400">{formatDate(event.occurred_at)}</td>
                        <td>
                          <span className="text-xs font-medium text-white">
                            {CHANNEL_STYLES[event.channel]?.label ?? event.channel}
                          </span>
                          <span className="ml-1 text-[11px] text-slate-500">{event.provider}</span>
                          {event.status === "failed" ? (
                            <XCircle className="ml-1 inline h-3.5 w-3.5 text-rose-400" />
                          ) : null}
                        </td>
                        <td className="text-xs text-slate-400">{formatQuantity(event.quantity, event.unit)}</td>
                        <td className="text-right font-medium text-white">
                          {formatMoney(event.amount, event.currency)}
                        </td>
                      </tr>
                    ))}
                    {(financial?.events ?? []).length === 0 ? (
                      <tr>
                        <td className="py-6 text-center text-sm text-slate-400" colSpan={4}>
                          Fara evenimente.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="sa-panel grid grid-cols-2 gap-3 p-4 sm:grid-cols-4">
            <div>
              <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Programari</p>
              <p className="text-lg font-medium text-white">{counters?.appointments_created_period ?? 0}</p>
              <p className="text-[11px] text-slate-500">
                {counters?.appointments_period ?? 0} cu data in perioada
                {(counters?.appointments_cancelled_period ?? 0) > 0
                  ? ` · ${counters?.appointments_cancelled_period} anulate`
                  : ""}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">SMS</p>
              <p className="text-lg font-medium text-white">{counters?.sms_sent_period ?? 0}</p>
              <p className="text-[11px] text-slate-500">
                din {counters?.sms_period ?? 0} inregistrate
                {(counters?.sms_gateway_configured ?? 0) === 0 ? " · gateway neconfigurat" : ""}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Apeluri</p>
              <p className="text-lg font-medium text-white">{counters?.calls_period ?? 0}</p>
              <p className="text-[11px] text-slate-500">
                {formatQuantity(counters?.voice_minutes_period ?? 0, "minute")} · {counters?.calls_billed_period ?? 0}{" "}
                in consum
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-[0.12em] text-slate-500">Mesaje (email)</p>
              <p className="text-lg font-medium text-white">{counters?.messages_sent_period ?? 0}</p>
              <p className="text-[11px] text-slate-500">din {counters?.messages_period ?? 0} inregistrate</p>
            </div>
          </div>
        </div>
      ) : null}

      {tab === "invoices" ? (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sa-kpi sa-kpi-blue">
              <div className="relative z-10">
                <p className="sa-kpi-label">De incasat</p>
                <p className="sa-kpi-value mt-2">
                  {formatMoney(invoicesQuery.data?.summary.outstanding ?? 0, invoicesQuery.data?.currency)}
                </p>
                <p className="sa-kpi-hint mt-1">
                  {invoicesQuery.data?.summary.outstanding_count ?? 0} facturi emise
                  {(invoicesQuery.data?.summary.overdue_count ?? 0) > 0
                    ? ` · ${invoicesQuery.data?.summary.overdue_count} restante`
                    : ""}
                </p>
              </div>
            </div>
            <div className="sa-kpi sa-kpi-emerald">
              <div className="relative z-10">
                <p className="sa-kpi-label">Incasat (total)</p>
                <p className="sa-kpi-value mt-2">
                  {formatMoney(invoicesQuery.data?.summary.paid_total ?? 0, invoicesQuery.data?.currency)}
                </p>
                <p className="sa-kpi-hint mt-1">
                  {invoicesQuery.data?.summary.invoices_total ?? 0} facturi emise in total
                </p>
              </div>
            </div>
            <div className="sa-kpi sa-kpi-violet">
              <div className="relative z-10">
                <p className="sa-kpi-label">De facturat in perioada</p>
                <p className="sa-kpi-value mt-2">{formatMoney(financial?.total ?? 0, financial?.currency)}</p>
                <p className="sa-kpi-hint mt-1">
                  consum {formatMoney(financial?.usage_total ?? 0, financial?.currency)} + abonament{" "}
                  {formatMoney(financial?.monthly_fee ?? 0, financial?.currency)}
                </p>
              </div>
            </div>
          </div>

          <form
            className="sa-panel grid grid-cols-1 gap-3 p-4 md:grid-cols-[1fr_1fr_1.4fr_auto]"
            onSubmit={(event) => {
              event.preventDefault();
              createInvoiceMutation.mutate();
            }}
          >
            <label className="flex flex-col gap-1 text-xs font-medium uppercase tracking-[0.1em] text-slate-400">
              Perioada
              <input
                className="sa-input"
                readOnly
                value={`${formatRoDate(period.from)} - ${formatRoDate(period.to)}`}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium uppercase tracking-[0.1em] text-slate-400">
              Scadenta
              <RoDateInput className="sa-input" onChange={setInvoiceDueDate} value={invoiceDueDate} />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium uppercase tracking-[0.1em] text-slate-400">
              Observatii (optional)
              <input
                className="sa-input"
                onChange={(event) => setInvoiceNotes(event.target.value)}
                placeholder="ex. factura lunara"
                value={invoiceNotes}
              />
            </label>
            <div className="flex items-end">
              <button className="sa-btn sa-btn-primary w-full" disabled={createInvoiceMutation.isPending} type="submit">
                <FileText className="h-4 w-4" />
                {createInvoiceMutation.isPending ? "Se emite..." : "Emite factura"}
              </button>
            </div>
          </form>

          <div className="sa-panel overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
              <div>
                <h2 className="text-sm font-medium text-white">Facturare automata si acoperire (aceasta clinica)</h2>
                <p className="mt-1 text-xs text-slate-500">
                  Facturile lunii anterioare se emit automat pe 1 ale lunii (verificare la fiecare 6 ore). Aici vezi
                  daca a ramas consum nefacturat la aceasta clinica in perioada{" "}
                  {formatRoDate(coverageQuery.data?.from ?? period.from)} -{" "}
                  {formatRoDate(coverageQuery.data?.to ?? period.to)}. Restul clinicilor le vezi in â€žFacturiâ€ din
                  meniul de platforma.
                </p>
              </div>
              <button
                className="sa-btn"
                disabled={monthlyInvoicesMutation.isPending}
                onClick={() => monthlyInvoicesMutation.mutate()}
                type="button"
              >
                <RefreshCw className={`h-4 w-4 ${monthlyInvoicesMutation.isPending ? "animate-spin" : ""}`} />
                Emite factura acestei clinici (luna trecuta)
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="sa-table min-w-[820px]">
                <thead>
                  <tr>
                    <th>Clinica</th>
                    <th>Abonament</th>
                    <th className="text-right">Consum in perioada</th>
                    <th className="text-right">Facturat (net)</th>
                    <th>Stare</th>
                  </tr>
                </thead>
                <tbody>
                  {(coverageQuery.data?.rows ?? []).map((row: InvoiceCoverageRow) => (
                    <tr key={row.clinic_id}>
                      <td className="font-medium text-white">{row.clinic_name}</td>
                      <td className="text-slate-300">{row.plan_name || "-"}</td>
                      <td className="text-right text-slate-300">
                        {formatMoney(row.usage_amount, financial?.currency ?? clinic?.currency)}
                      </td>
                      <td className="text-right text-slate-200">
                        {formatMoney(row.invoiced_net, financial?.currency ?? clinic?.currency)}
                      </td>
                      <td>
                        <span className={`sa-badge ${row.missing ? "sa-badge-warn" : "sa-badge-ok"}`}>
                          {row.missing ? "nefacturat" : row.invoices > 0 ? "facturat" : "fara consum"}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {(coverageQuery.data?.rows ?? []).length === 0 ? (
                    <tr>
                      <td className="py-6 text-center text-sm text-slate-400" colSpan={5}>
                        Nu exista date de facturare pentru aceasta clinica.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            {(coverageQuery.data?.unbilled_clinics ?? 0) > 0 ? (
              <p className="border-t border-white/10 px-4 py-2 text-xs text-amber-300">
                Consum sau abonament nefacturat in perioada pentru aceasta clinica.
              </p>
            ) : null}
          </div>

          <div className="sa-panel overflow-hidden">
            <h2 className="border-b border-white/10 px-4 py-3 text-sm font-medium text-white">Facturi emise</h2>
            <div className="overflow-x-auto">
              <table className="sa-table min-w-[1080px]">
                <thead>
                  <tr>
                    <th>Numar</th>
                    <th>Perioada</th>
                    <th>Emisa</th>
                    <th>Scadenta</th>
                    <th className="text-right">Consum</th>
                    <th className="text-right">Abonament</th>
                    <th className="text-right">Net</th>
                    <th className="text-right">TVA</th>
                    <th className="text-right">Total de plata</th>
                    <th>Status</th>
                    <th className="text-right">Actiuni</th>
                  </tr>
                </thead>
                <tbody>
                  {(invoicesQuery.data?.invoices ?? []).map((invoice: ClinicInvoice) => (
                    <Fragment key={invoice.invoice_id}>
                      <tr>
                        <td className="font-medium text-white">{invoice.invoice_number}</td>
                        <td className="text-slate-300">
                          {formatRoDate(invoice.period_from)} - {formatRoDate(invoice.period_to)}
                        </td>
                        <td className="text-slate-400">{formatRoDate(invoice.issue_date)}</td>
                        <td className="text-slate-400">{invoice.due_date ?? "-"}</td>
                        <td className="text-right text-slate-300">
                          {formatMoney(invoice.usage_total, invoice.currency)}
                        </td>
                        <td className="text-right text-slate-300">
                          {formatMoney(invoice.monthly_fee, invoice.currency)}
                        </td>
                        <td className="text-right text-slate-200">
                          {formatMoney(invoice.net_total, invoice.currency)}
                        </td>
                        <td className="text-right text-slate-400">
                          {formatMoney(invoice.vat_amount, invoice.currency)}
                          <span className="block text-[10px]">TVA {invoice.vat_rate}%</span>
                        </td>
                        <td className="text-right font-medium text-white">
                          {formatMoney(invoice.gross_total, invoice.currency)}
                          {invoice.last_sent_at === null || invoice.last_sent_at === undefined ? null : (
                            <span className="block text-[10px] font-normal text-emerald-300">
                              trimisa {new Date(invoice.last_sent_at).toLocaleDateString("ro-RO", { timeZone: "Europe/Bucharest" })}
                            </span>
                          )}
                        </td>
                        <td>
                          <span
                            className={`sa-badge ${
                              invoice.status === "paid"
                                ? "sa-badge-ok"
                                : invoice.status === "issued"
                                  ? "sa-badge-warn"
                                  : "sa-badge-off"
                            }`}
                          >
                            {invoice.status === "paid"
                              ? "incasata"
                              : invoice.status === "issued"
                                ? "emisa"
                                : invoice.status === "cancelled"
                                  ? "anulata"
                                  : "ciorna"}
                          </span>
                        </td>
                        <td>
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              className="sa-icon-button"
                              onClick={() => toggleInvoiceLines(invoice.invoice_id)}
                              title="Vezi liniile facturii"
                              type="button"
                            >
                              <FileText className="h-4 w-4 text-sky-300" />
                            </button>
                            <button
                              className="sa-icon-button"
                              onClick={() => void openInvoiceDocument(invoice.invoice_id)}
                              title="Deschide factura (tiparire / salvare PDF)"
                              type="button"
                            >
                              <Printer className="h-4 w-4 text-slate-300" />
                            </button>
                            <button
                              className="sa-icon-button"
                              disabled={invoice.status === "cancelled"}
                              onClick={() => {
                                setEmailInvoiceId((current) =>
                                  current === invoice.invoice_id ? null : invoice.invoice_id,
                                );
                                setEmailAddress(invoice.last_sent_to ?? "");
                              }}
                              title={
                                invoice.status === "cancelled"
                                  ? "Factura este anulata si nu se trimite"
                                  : "Trimite factura pe email"
                              }
                              type="button"
                            >
                              <Mail
                                className={`h-4 w-4 ${invoice.status === "cancelled" ? "text-slate-600" : "text-sky-300"}`}
                              />
                            </button>
                            {invoice.status === "issued" ? (
                              <>
                                <button
                                  className="sa-icon-button"
                                  onClick={() =>
                                    invoiceStatusMutation.mutate({ invoiceId: invoice.invoice_id, status: "paid" })
                                  }
                                  title="Marcheaza ca incasata"
                                  type="button"
                                >
                                  <CheckCheck className="h-4 w-4 text-emerald-300" />
                                </button>
                                <button
                                  className="sa-icon-button"
                                  onClick={() =>
                                    invoiceStatusMutation.mutate({ invoiceId: invoice.invoice_id, status: "cancelled" })
                                  }
                                  title="Anuleaza factura"
                                  type="button"
                                >
                                  <Ban className="h-4 w-4" />
                                </button>
                              </>
                            ) : (
                              <button
                                className="sa-btn sa-btn-ghost px-2 py-1 text-xs"
                                onClick={() =>
                                  invoiceStatusMutation.mutate({ invoiceId: invoice.invoice_id, status: "issued" })
                                }
                                type="button"
                              >
                                Redeschide
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {emailInvoiceId === invoice.invoice_id ? (
                        <tr>
                          <td className="bg-white/[0.02]" colSpan={11}>
                            <div className="flex flex-wrap items-end gap-3 p-3">
                              <div className="min-w-[260px] flex-1">
                                <p className="text-xs font-medium uppercase tracking-[0.12em] text-slate-400">
                                  Trimite factura {invoice.invoice_number} pe email
                                </p>
                                <p className="mt-1 text-[11px] text-slate-500">
                                  Pleaca doar cand apesi Trimite. Factura se trimite ca document complet, in corpul
                                  mesajului, si poate fi tiparita sau salvata ca PDF de catre client.
                                  {invoice.last_sent_to === null || invoice.last_sent_to === undefined
                                    ? ""
                                    : ` Ultima trimitere: ${invoice.last_sent_to}.`}
                                </p>
                                <input
                                  className="sa-input mt-2 w-full"
                                  onChange={(event) => setEmailAddress(event.target.value)}
                                  placeholder="adresa@client.ro"
                                  type="email"
                                  value={emailAddress}
                                />
                              </div>
                              <button
                                className="sa-btn sa-btn-primary"
                                disabled={invoiceEmailMutation.isPending || emailAddress.trim() === ""}
                                onClick={() =>
                                  invoiceEmailMutation.mutate({ invoiceId: invoice.invoice_id, to: emailAddress })
                                }
                                type="button"
                              >
                                {invoiceEmailMutation.isPending ? "Se trimite..." : "Trimite"}
                              </button>
                              <button
                                className="sa-btn sa-btn-ghost"
                                onClick={() => setEmailInvoiceId(null)}
                                type="button"
                              >
                                Renunta
                              </button>
                            </div>
                          </td>
                        </tr>
                      ) : null}
                      {openInvoiceId === invoice.invoice_id ? (
                        <tr>
                          <td className="bg-white/[0.02]" colSpan={11}>
                            <div className="p-3">
                              <p className="text-xs font-medium uppercase tracking-[0.12em] text-slate-400">
                                Linii factura {invoice.invoice_number}
                              </p>
                              {invoiceLinesQuery.isLoading ? (
                                <p className="mt-2 text-xs text-slate-500">Se incarca...</p>
                              ) : (
                                <table className="sa-table mt-2 min-w-[720px]">
                                  <thead>
                                    <tr>
                                      <th>#</th>
                                      <th>Descriere</th>
                                      <th>UM</th>
                                      <th className="text-right">Cantitate</th>
                                      <th className="text-right">Pret unitar</th>
                                      <th className="text-right">Net</th>
                                      <th className="text-right">TVA</th>
                                      <th className="text-right">Total</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {(invoiceLinesQuery.data?.lines ?? []).map((line) => (
                                      <tr key={line.line_no}>
                                        <td className="text-slate-500">{line.line_no}</td>
                                        <td className="text-slate-200">{line.description}</td>
                                        <td className="text-slate-400">{line.unit}</td>
                                        <td className="text-right text-slate-300">
                                          {formatQuantity(line.quantity, line.unit)}
                                        </td>
                                        <td className="text-right text-slate-300">
                                          {formatMoney(line.unit_price, invoice.currency)}
                                        </td>
                                        <td className="text-right text-slate-200">
                                          {formatMoney(line.net_amount, invoice.currency)}
                                        </td>
                                        <td className="text-right text-slate-400">
                                          {formatMoney(line.vat_amount, invoice.currency)} ({line.vat_rate}%)
                                        </td>
                                        <td className="text-right font-medium text-white">
                                          {formatMoney(line.gross_amount, invoice.currency)}
                                        </td>
                                      </tr>
                                    ))}
                                    {(invoiceLinesQuery.data?.lines ?? []).length === 0 ? (
                                      <tr>
                                        <td className="py-4 text-center text-xs text-slate-500" colSpan={8}>
                                          Factura nu are linii inregistrate (emisa inainte de actualizarea sistemului).
                                        </td>
                                      </tr>
                                    ) : null}
                                  </tbody>
                                </table>
                              )}
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  ))}
                  {(invoicesQuery.data?.invoices ?? []).length === 0 ? (
                    <tr>
                      <td className="py-6 text-center text-sm text-slate-400" colSpan={11}>
                        Nu exista facturi. Emite prima factura pentru perioada afisata.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {tab === "team" ? (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(280px,0.8fr)]">
          <div className="sa-panel overflow-hidden">
            <h2 className="border-b border-white/10 px-4 py-3 text-sm font-medium text-white">Conturi clinicii</h2>
            <div className="overflow-x-auto">
              <table className="sa-table min-w-[560px]">
                <thead>
                  <tr>
                    <th>Email</th>
                    <th>Rol</th>
                    <th>Cont medic</th>
                    <th>Stare</th>
                    <th className="text-right">Actiuni</th>
                  </tr>
                </thead>
                <tbody>
                  {clinicUsers.map((user) => (
                    <tr key={user.user_id}>
                      <td className="font-medium text-white">
                        {user.email}
                        {resetUserId === user.user_id ? (
                          <input
                            autoFocus
                            className="sa-input mt-1"
                            onChange={(event) => setResetPassword(event.target.value)}
                            placeholder="Parola noua (min. 8)"
                            type="password"
                            value={resetPassword}
                          />
                        ) : null}
                      </td>
                      <td className="text-slate-300">{user.user_role_label}</td>
                      <td>
                        {/* MED-SAAS-010: ce cont de medic este alocat acestui utilizator. */}
                        <select
                          className="sa-input min-w-[160px] text-xs"
                          disabled={setUserDoctorMutation.isPending}
                          onChange={(event) =>
                            setUserDoctorMutation.mutate({
                              user,
                              doctorId: event.target.value === "" ? null : Number(event.target.value),
                            })
                          }
                          title="Contul de medic alocat acestui utilizator"
                          value={user.doctor_id === null ? "" : String(user.doctor_id)}
                        >
                          <option value="">— fără medic —</option>
                          {clinicDoctors.map((doctor) => (
                            <option key={doctor.doctor_id} value={doctor.doctor_id}>
                              {doctor.display_name}
                              {doctor.is_active ? "" : " (inactiv)"}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <span className={`sa-badge ${user.is_active ? "sa-badge-ok" : "sa-badge-off"}`}>
                          {user.is_active ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
                          {user.is_active ? "activ" : "blocat"}
                        </span>
                      </td>
                      <td>
                        <div className="flex items-center justify-end gap-1.5">
                          {resetUserId === user.user_id ? (
                            <>
                              <button
                                className="sa-btn sa-btn-primary px-2 py-1 text-xs"
                                disabled={resetPasswordMutation.isPending}
                                onClick={() => resetPasswordMutation.mutate(user)}
                                type="button"
                              >
                                Salveaza
                              </button>
                              <button
                                className="sa-btn sa-btn-ghost px-2 py-1 text-xs"
                                onClick={() => {
                                  setResetUserId(null);
                                  setResetPassword("");
                                }}
                                type="button"
                              >
                                Renunta
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                className="sa-btn sa-btn-ghost px-2 py-1 text-xs"
                                onClick={() => {
                                  setResetUserId(user.user_id);
                                  setResetPassword("");
                                }}
                                type="button"
                              >
                                Parola
                              </button>
                              <button
                                className="sa-btn sa-btn-ghost px-2 py-1 text-xs"
                                onClick={() => toggleUserMutation.mutate(user)}
                                type="button"
                              >
                                {user.is_active ? "Blocheaza" : "Activeaza"}
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {clinicUsers.length === 0 ? (
                    <tr>
                      <td className="py-6 text-center text-sm text-slate-400" colSpan={5}>
                        Clinica nu are inca niciun cont.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </div>

          <form
            className="sa-panel flex flex-col gap-3 p-4"
            onSubmit={(event) => {
              event.preventDefault();
              createUserMutation.mutate();
            }}
          >
            <h2 className="flex items-center gap-2 text-base font-medium text-white">
              <UserPlus className="h-4 w-4 text-indigo-300" />
              Cont nou pentru clinica
            </h2>
            <label className="flex flex-col gap-1 text-xs font-medium uppercase tracking-[0.1em] text-slate-400">
              Email
              <input
                className="sa-input"
                onChange={(event) => setNewUser((current) => ({ ...current, email: event.target.value }))}
                required
                type="email"
                value={newUser.email}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium uppercase tracking-[0.1em] text-slate-400">
              Parola (min. 8 caractere)
              <input
                className="sa-input"
                minLength={8}
                onChange={(event) => setNewUser((current) => ({ ...current, password: event.target.value }))}
                required
                type="password"
                value={newUser.password}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium uppercase tracking-[0.1em] text-slate-400">
              Rol
              <Select
                ariaLabel="Rol utilizator"
                className="sa-select"
                onChange={(next) => setNewUser((current) => ({ ...current, user_role_label: next }))}
                options={[
                  { value: "administrator", label: "administrator" },
                  { value: "receptie", label: "receptie" },
                  { value: "medic", label: "medic" },
                ]}
                tone="dark"
                value={newUser.user_role_label}
              />
            </label>
            <button className="sa-btn sa-btn-primary" disabled={createUserMutation.isPending} type="submit">
              <UserPlus className="h-4 w-4" />
              {createUserMutation.isPending ? "Se creeaza..." : "Creeaza cont"}
            </button>
            <p className="text-xs text-slate-500">
              Conturile de clinica nu vad setarile de SMS, apeluri sau template-urile. Acestea raman in platforma.
            </p>
            <Link className="sa-btn sa-btn-ghost" to="/platforma/tarife">
              <Wallet className="h-4 w-4" />
              Vezi tarifele platformei
              <ArrowRight className="h-4 w-4" />
            </Link>
          </form>
        </div>
      ) : null}
    </div>
  );
};
