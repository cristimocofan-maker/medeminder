import { Worker } from "bullmq";
import { createDatabaseClient } from "../shared/config/database.config";
import { SmsConfigService } from "../shared/sms/sms-config.service";
import { SmsService, type SmsSendResult } from "../shared/sms/sms.service";
import { smsSegmentInfo, transliterateToGsm7 } from "../shared/sms/sms-text";
import { PatientShortLinkService } from "../modules/appointments/services/patient-short-link.service";
import { ClinicUsageService } from "../shared/billing/clinic-usage.service";
import { OutboundGateService } from "../shared/outbound/outbound-gate.service";
import { REMINDER_SMS_TEMPLATE_KEYS } from "../shared/outbound/outbound.constants";

const connection = {
  host: process.env.REDIS_HOST ?? "127.0.0.1",
  port: Number(process.env.REDIS_PORT ?? 6379),
  password: process.env.REDIS_PASSWORD ?? undefined,
};

const db = createDatabaseClient();
const smsService = new SmsService();
// MED-SAAS-004: configurarea efectiva = override clinică -> setarea platformei -> mediu.
const smsConfigService = new SmsConfigService(db);
const shortLinkService = new PatientShortLinkService(db);
// MED-SAAS-001: fiecare SMS trimis este contorizat pentru raportul financiar al clinicii.
const clinicUsageService = new ClinicUsageService(db);
// MED-SAAS-008: platforma poate opri outbound-ul SMS (confirmare + memento) pe o clinica.
const outboundGateService = new OutboundGateService(db);
const REMINDER_SMS_KEYS = new Set<string>(REMINDER_SMS_TEMPLATE_KEYS);

/**
 * MED-SMS-LINK-001: un SMS cu diacritice romanești se trimite ca UCS-2 (70 caractere/segment).
 * Transliteram textele pentru SMS ca mesajul sa ramana in alfabetul GSM-7 (160 caractere).
 */
const toGsmText = (value: string): string =>
  value
    .replace(/[ăâ]/g, "a")
    .replace(/[ĂÂ]/g, "A")
    .replace(/[îí]/g, "i")
    .replace(/[ÎÍ]/g, "I")
    .replace(/[șş]/g, "s")
    .replace(/[ȘŞ]/g, "S")
    .replace(/[țţ]/g, "t")
    .replace(/[ȚŢ]/g, "T")
    .replace(/[–—]/g, "-")
    .replace(/[„”]/g, '"')
    .replace(/[’]/g, "'");

const fitsSingleSms = (value: string): boolean => smsSegmentInfo(value).segments === 1;

/**
 * MED-SAAS-004: fara nicio configurare de gateway nu mai raportam „sent" pe ascuns.
 * In dezvoltare simulam (ca sa nu blocam testarea locala), dar spunem explicit in raspuns;
 * in productie mesajul iese `failed`, ca un SMS neconfigurat sa nu treaca drept livrat.
 */
const simulateUnconfiguredSend = (phoneNumber: string, message: string, source: string): SmsSendResult => {
  if (process.env.NODE_ENV === "production") {
    return {
      status: "failed",
      providerResponse: `Gateway SMS neconfigurat (sursa: ${source}). Configureaza-l in Platforma > Setari platforma.`,
    };
  }

  if (phoneNumber.replace(/\D/g, "").length < 10 || message.trim() === "") {
    return { status: "failed", providerResponse: "Numar sau mesaj invalid (simulare dev)." };
  }

  return { status: "sent", providerResponse: "Simulated send (dev) - gateway SMS neconfigurat" };
};

/**
 * MED-SMS-SHORT-001: adresa prescurtata pentru SMS (fara paranteze, bloc, scara, apartament;
 * "numarul" -> "nr."), ca sablonul clinicii sa ramana intr-un singur SMS de 160 de caractere.
 */
const shortSmsAddress = (value: string | null | undefined): string => {
  let text = (value ?? "").trim();

  if (text === "") {
    return "";
  }

  text = text.replace(/\([^)]*\)/g, " ");

  for (const marker of ["bl.", "bl ", "sc.", "sc ", "ap.", "ap ", "tronson", "et."]) {
    const index = text.toLowerCase().indexOf(marker);

    if (index > 0) {
      text = text.slice(0, index);
    }
  }

  return text
    .replace(/\bnumarul\b/gi, "nr.")
    .replace(/\bnumar\b/gi, "nr.")
    .replace(/\bStrada\b/gi, "Str.")
    .replace(/\s+/g, " ")
    .replace(/\s*,\s*/g, ", ")
    .trim()
    .replace(/[.,;]+$/, "");
};

/**
 * MED-FLOW-004: un token gol (de exemplu o programare fara locatie) lasa urme in text:
 * „Programarea din 26.11.2026 08:00 la , dr. Catalin Dudu...". Curatam DOAR urmele de
 * punctuatie ramase, fara sa schimbam cuvintele sablonului clinicii.
 */
const tidyRenderedMessage = (value: string): string =>
  value
    .replace(/\s*,\s*/g, ", ")
    .replace(/,\s*(?=,)/g, "")
    .replace(/\s*,\s*\./g, ".")
    .replace(/\bla\s*,\s*/gi, "la ")
    .replace(/\(\s*\)/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,;:!?])/g, "$1");

const CLINIC_TIMEZONE = process.env.CLINIC_TIMEZONE ?? "Europe/Bucharest";

interface SmsJobPayload {
  clinic_id: number;
  appointment_id?: number | null;
  patient_id?: number | null;
  phone_number: string;
  message: string;
  template_key?: string | null;
}

interface ClinicSettingsRow {
  sms_provider_name: string | null;
  sms_token: string | null;
  sms_username: string | null;
  sms_password: string | null;
  sms_sender_name: string | null;
  sms_template_confirmation: string | null;
  sms_template_reminder: string | null;
  sms_template_reschedule: string | null;
  sms_template_cancel: string | null;
  sms_template_follow_up: string | null;
  sms_patient_action_base_path: string | null;
}

/**
 * MED-SMS-TPL-001: fiecare tip de mesaj are sablonul lui din Setari.
 * Inainte doar sablonul de confirmare era citit, iar memento-ul, reprogramarea, anularea si
 * controlul periodic se scriau in interfata fara niciun efect (textul pleca din cod).
 */
const TEMPLATE_FIELD_BY_KEY: Record<string, keyof ClinicSettingsRow> = {
  confirmation: "sms_template_confirmation",
  appointment_24h: "sms_template_reminder",
  reminder: "sms_template_reminder",
  follow_up: "sms_template_follow_up",
  "follow-up": "sms_template_follow_up",
  reschedule: "sms_template_reschedule",
  cancel: "sms_template_cancel",
};

/**
 * La mementoare sablonul clinicii se foloseste doar daca incape intr-un singur SMS.
 * Altfel un text lung ar transforma 1 SMS in 2 (cost dublu) si ar pierde varianta adaptiva
 * construita de scheduler (cand, medic, locatie, adresa, link de confirmare).
 */
const ONE_SEGMENT_TEMPLATE_KEYS = new Set(["appointment_24h", "reminder", "follow_up", "follow-up"]);

interface AppointmentContextRow {
  patient_name: string | null;
  doctor_name: string | null;
  specialization_name: string | null;
  clinic_name: string | null;
  location_name: string | null;
  location_address: string | null;
  location_city: string | null;
  start_date_time: string | null;
  patient_action_token: string | null;
}

const dateFormatter = new Intl.DateTimeFormat("ro-RO", {
  timeZone: CLINIC_TIMEZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const timeFormatter = new Intl.DateTimeFormat("ro-RO", {
  timeZone: CLINIC_TIMEZONE,
  hour: "2-digit",
  minute: "2-digit",
});

/** MED-SMS-CLINIC-001: data scurta (ZZ.LL) lasa loc pentru numele clinicii in 160 de caractere. */
const shortDateFormatter = new Intl.DateTimeFormat("ro-RO", {
  timeZone: CLINIC_TIMEZONE,
  day: "2-digit",
  month: "2-digit",
});

/** Inlocuieste placeholderele de forma {nume} (cele folosite in sabloanele clinicii). */
const renderTemplate = (template: string, values: Record<string, string>): string =>
  Object.entries(values).reduce(
    (content, [key, value]) => content.replace(new RegExp(`\\{\\s*${key}\\s*\\}`, "g"), value),
    template,
  );

/**
 * MED-SMS-VARS-003: ziua relativa a programarii, in fusul clinicii: „azi”, „maine”, „poimaine”.
 * Peste 3 zile nu se pune eticheta (ramane data exacta din sablon).
 */
const relativeDayLabel = (start: Date, timeZone: string): string => {
  const isoDay = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const startDay = Date.parse(isoDay.format(start));
  const todayDay = Date.parse(isoDay.format(new Date()));

  if (Number.isNaN(startDay) || Number.isNaN(todayDay)) {
    return "";
  }

  const days = Math.round((startDay - todayDay) / 86_400_000);

  if (days === 0) {
    return "azi";
  }

  if (days === 1) {
    return "maine";
  }

  return days === 2 ? "poimaine" : "";
};

const resolvePublicBaseUrl = (): string => (process.env.PUBLIC_APP_URL ?? "").trim().replace(/\/+$/, "");

/**
 * Textul SMS-ului: sablonul clinicii pentru tipul mesajului (sms_template_*) + datele reale
 * ale programarii. Fara sablon (sau daca sablonul nu poate fi folosit), se trimite mesajul
 * primit in job, ca pana acum.
 */
const buildMessage = async (payload: SmsJobPayload, settings: ClinicSettingsRow): Promise<string> => {
  const fallback = transliterateToGsm7(payload.message);
  const templateKey = (payload.template_key ?? "").trim();
  const field = TEMPLATE_FIELD_BY_KEY[templateKey];
  const template = field === undefined ? "" : String(settings[field] ?? "").trim();

  if (payload.appointment_id == null) {
    // MED-SMS-004: si mesajul scris manual iese tot fara diacritice (GSM-7, un singur SMS).
    return fallback;
  }

  const context = await db.query<AppointmentContextRow>(
    `SELECT p.display_name AS patient_name,
            d.display_name AS doctor_name,
            s.display_name AS specialization_name,
            c.display_name AS clinic_name,
            l.name AS location_name,
            l.address AS location_address,
            l.city AS location_city,
            a.start_date_time::text AS start_date_time,
            a.patient_action_token
       FROM appointments a
       JOIN clinics c ON c.clinic_id = a.clinic_id
       LEFT JOIN patients p ON p.patient_id = a.patient_id AND p.clinic_id = a.clinic_id
       LEFT JOIN doctors d ON d.doctor_id = a.doctor_id AND d.clinic_id = a.clinic_id
       LEFT JOIN specializations s ON s.specialization_id = d.specialization_id
       LEFT JOIN clinic_locations l ON l.location_id = a.location_id AND l.clinic_id = a.clinic_id
      WHERE a.appointment_id = $1 AND a.clinic_id = $2`,
    [payload.appointment_id, payload.clinic_id],
  );

  const row = context.rows[0];

  if (row === undefined) {
    return fallback;
  }

  const startDate = row.start_date_time === null ? null : new Date(row.start_date_time);
  const hasValidDate = startDate !== null && !Number.isNaN(startDate.getTime());
  const basePath = (settings.sms_patient_action_base_path ?? "").trim();

  // Linkuri scurte (ex. https://med.agentok.ro/s/Ab3xY9Zq), ca mesajul sa incapa in 160 caractere.
  const buildLink = async (action: "confirm" | "cancel" | "reschedule"): Promise<string> => {
    if (payload.appointment_id == null) {
      return "";
    }

    try {
      return await shortLinkService.buildShortLink(payload.clinic_id, payload.appointment_id, action);
    } catch {
      return "";
    }
  };

  const values: Record<string, string> = {
    patient_name: row.patient_name ?? "",
    patient_display_name: row.patient_name ?? "",
    // MED-SMS-CLINIC-001: prenumele + data scurta permit ca sablonul sa inceapa cu numele
    // clinicii si sa rămâna totusi intr-un singur SMS (160 caractere GSM-7).
    patient_first_name: (row.patient_name ?? "").trim().split(/\s+/)[0] ?? "",
    doctor_name: row.doctor_name ?? "",
    doctor_display_name: row.doctor_name ?? "",
    specialization: row.specialization_name ?? "",
    specialization_display_name: row.specialization_name ?? "",
    clinic_name: row.clinic_name ?? "",
    // locatia programarii (clinicile cu mai multe locatii au nevoie de adresa in SMS).
    // MED-SMS-SHORT-001: adresa se scurteaza (fara paranteze/bloc/scara, "numarul" -> "nr."),
    // altfel sablonul depaseste 160 de caractere si cade pe textul adaptiv.
    location_name: row.location_name ?? "",
    location_address: shortSmsAddress(row.location_address),
    location_city: row.location_city ?? "",
    patient_action_base_path: basePath,
    appointment_date: hasValidDate ? dateFormatter.format(startDate) : "",
    appointment_date_short: hasValidDate ? shortDateFormatter.format(startDate) : "",
    appointment_time: hasValidDate ? timeFormatter.format(startDate) : "",
    appointment_date_time: hasValidDate
      ? `${dateFormatter.format(startDate)} ${timeFormatter.format(startDate)}`
      : "",
    /**
     * MED-SMS-VARS-003: „mâine” era scris fix in sablon, deci un memento trimis pentru o
     * programare de AZI spunea „mâine”. Acum ziua relativa se calculeaza din data programarii.
     */
    relative_day: hasValidDate ? relativeDayLabel(startDate, CLINIC_TIMEZONE) : "",
    confirmation_link: await buildLink("confirm"),
    confirm_link: await buildLink("confirm"),
    cancel_link: await buildLink("cancel"),
    reschedule_link: await buildLink("reschedule"),
  };

  // MED-SMS-VARS-002: placeholderele se inlocuiesc MEREU cand avem datele programarii, inclusiv
  // cand clinica nu are sablon propriu (altfel pleca spre pacient text cu „{location_address}, {location_city}”).
  const rendered = tidyRenderedMessage(renderTemplate(template === "" ? fallback : template, values)).trim();
  const gsmText = toGsmText(rendered).trim();

  if (gsmText === "") {
    return fallback;
  }

  if (ONE_SEGMENT_TEMPLATE_KEYS.has(templateKey) && !fitsSingleSms(gsmText)) {
    console.log(JSON.stringify({
      tag: "sms-template-prelung",
      appointment_id: payload.appointment_id,
      template_key: templateKey,
      lungime: gsmText.length,
      folosit: "textul adaptiv al platformei (ca sa rămâna un singur SMS)",
    }));
    return fallback;
  }

  console.log(JSON.stringify({
    tag: "sms-render",
    appointment_id: payload.appointment_id,
    template_key: templateKey,
    lungime: gsmText.length,
    un_singur_sms: fitsSingleSms(gsmText),
  }));

  return gsmText;
};

const worker = new Worker(
  "smsQueue",
  async (job: any) => {
    const payload = job.data as SmsJobPayload;

    const settingsRes = await db.query<ClinicSettingsRow>(
      `SELECT sms_provider_name, sms_token, sms_username, sms_password, sms_sender_name,
              sms_template_confirmation, sms_template_reminder, sms_template_reschedule,
              sms_template_cancel, sms_template_follow_up, sms_patient_action_base_path
         FROM clinic_settings WHERE clinic_id = $1 LIMIT 1`,
      [payload.clinic_id],
    );

    const row: ClinicSettingsRow = settingsRes.rows[0] ?? {
      sms_provider_name: null,
      sms_token: null,
      sms_username: null,
      sms_password: null,
      sms_sender_name: null,
      sms_template_confirmation: null,
      sms_template_reminder: null,
      sms_template_reschedule: null,
      sms_template_cancel: null,
      sms_template_follow_up: null,
      sms_patient_action_base_path: null,
    };

    const message = await buildMessage(payload, row);

    // MED-SAAS-004: configurarea efectiva vine din clinica (override), platforma sau mediu.
    const smsConfig = await smsConfigService.resolveForClinic(payload.clinic_id);

    // MED-SMS-IDEMP-001: jobul poate fi reincercat de BullMQ (attempts: 3). Fara aceasta
    // verificare, orice eroare dupa apelul furnizorului retrimitea ACELASI SMS (s-a intamplat
    // in teste: 3 SMS identice din 3 incercari). Un mesaj legat de o programare si de un tip
    // de sablon se trimite o singura data.
    const tipMesaj = (payload.template_key ?? "").trim();

    // MED-SAAS-008: daca platforma a oprit outbound-ul SMS pe clinica, mesajul de confirmare/
    // memento nu pleaca si nu se factureaza. Eticheta „oprit" este doar in platforma, executia
    // se face aici, ca sa nu existe cai ocolitoare (programare noua, scheduler, agent vocal).
    if (REMINDER_SMS_KEYS.has(tipMesaj) && !(await outboundGateService.isAddonEnabled(payload.clinic_id, "reminder_sms"))) {
      if (payload.appointment_id != null) {
        await db.query(
          `UPDATE appointment_reminders
              SET status = 'skipped', last_error = $4, updated_at = now()
            WHERE clinic_id = $1 AND appointment_id = $2 AND reminder_type = $3`,
          [
            payload.clinic_id,
            payload.appointment_id,
            tipMesaj,
            "Outbound SMS oprit pentru aceasta clinica (setare de platforma).",
          ],
        );
      }

      console.log(JSON.stringify({
        tag: "sms-outbound-oprit",
        clinic_id: payload.clinic_id,
        appointment_id: payload.appointment_id ?? null,
        template_key: tipMesaj,
        motiv: "serviciul outbound (confirmare + reminder SMS) este oprit pe clinica",
      }));

      return { ok: true, skipped: true, reason: "outbound_disabled" };
    }

    if (payload.appointment_id != null && tipMesaj !== "") {
      // MED-SMS-FLOW-003: o programare poate fi mutata de mai multe ori (sau anulata dupa o mutare).
      // Pentru aceste notificari deduplicam doar reincercarile foarte apropiate (acelasi val), nu si o
      // noua mutare de mai tarziu - altfel al doilea anunt nu mai ajungea niciodata la pacient.
      const esteNotificareDeSchimbare = tipMesaj === "reschedule" || tipMesaj === "cancel";
      const dejaTrimis = await db.query<{ id: string }>(
        esteNotificareDeSchimbare
          ? `SELECT id FROM sms_history
              WHERE clinic_id = $1 AND appointment_id = $2 AND template_key = $3 AND status = 'sent'
                AND created_at > now() - interval '10 minutes'
              LIMIT 1`
          : `SELECT id FROM sms_history
              WHERE clinic_id = $1 AND appointment_id = $2 AND template_key = $3 AND status = 'sent'
              LIMIT 1`,
        [payload.clinic_id, payload.appointment_id, tipMesaj],
      );

      if (dejaTrimis.rows[0] !== undefined) {
        console.log(JSON.stringify({
          tag: "sms-deja-trimis",
          clinic_id: payload.clinic_id,
          appointment_id: payload.appointment_id,
          template_key: tipMesaj,
          motiv: "mesajul a plecat deja; reincercarea nu il mai trimite",
        }));
        return { ok: true, skipped: true };
      }
    }

    const result: SmsSendResult = smsConfig.is_configured
      ? await smsService.sendSmsViaProvider(payload.phone_number, message, {
          token: smsConfig.token === "" ? undefined : smsConfig.token,
          username: smsConfig.username === "" ? undefined : smsConfig.username,
          password: smsConfig.password === "" ? undefined : smsConfig.password,
          providerName: smsConfig.provider_name,
          senderName: smsConfig.sender_name === "" ? undefined : smsConfig.sender_name,
        })
      : simulateUnconfiguredSend(payload.phone_number, message, smsConfig.source);

    // insert into sms_history
    const historyRes = await db.query<{ id: string }>(
      `
        INSERT INTO sms_history (
          clinic_id,
          patient_id,
          appointment_id,
          phone_number,
          message,
          template_key,
          status,
          provider_response,
          doctor_display_name,
          specialization_display_name
        )
        SELECT
          $1,
          $2,
          $3,
          $4,
          $5,
          $6,
          $7,
          $8,
          d.display_name,
          s.display_name
        FROM (SELECT 1) seed
        LEFT JOIN appointments a ON a.appointment_id = $3 AND a.clinic_id = $1
        LEFT JOIN doctors d ON d.doctor_id = a.doctor_id AND d.clinic_id = $1
        LEFT JOIN specializations s ON s.specialization_id = d.specialization_id
        RETURNING id
      `,
      [
        payload.clinic_id,
        payload.patient_id ?? null,
        payload.appointment_id ?? null,
        payload.phone_number,
        message,
        payload.template_key ?? null,
        result.status,
        result.providerResponse ?? null,
      ],
    );

    const historyId = historyRes.rows[0]?.id;

    if (historyId !== undefined) {
      await clinicUsageService.recordSms({
        clinic_id: payload.clinic_id,
        provider: smsConfig.provider_name || row.sms_provider_name || "sms",
        message,
        status: result.status,
        sms_id: historyId,
        metadata: { appointment_id: payload.appointment_id ?? null, template_key: payload.template_key ?? null },
      });
    }

    // MED-REMINDERS-002: memento-ul primeste starea reala (inainte rămânea vesnic 'queued').
    // Un memento cazut este reincercat de scheduler de maxim 3 ori.
    // Statusul se scrie ca literala SQL (nu ca parametru): altfel PostgreSQL deduce tipuri
    // diferite pentru acelasi parametru folosit si in atribuire si in comparatie (42P08).
    if (payload.appointment_id != null && (payload.template_key ?? "") !== "") {
      if (result.status === "sent") {
        await db.query(
          `UPDATE appointment_reminders
              SET status = 'sent', sent_at = now(), last_error = NULL, updated_at = now()
            WHERE clinic_id = $1 AND appointment_id = $2 AND reminder_type = $3`,
          [payload.clinic_id, payload.appointment_id, payload.template_key],
        );
      } else {
        await db.query(
          `UPDATE appointment_reminders
              SET status = $4, last_error = $5, updated_at = now()
            WHERE clinic_id = $1 AND appointment_id = $2 AND reminder_type = $3`,
          [
            payload.clinic_id,
            payload.appointment_id,
            payload.template_key,
            result.status === "pending" ? "pending" : "failed",
            (result.providerResponse ?? "fara raspuns de la furnizor").slice(0, 500),
          ],
        );
      }
    }

    return { ok: true };
  },
  { connection },
);

worker.on("failed", (job: any, err: any) => {
  console.error(`SMS job failed ${job.id}`, err);
});

export default worker;
