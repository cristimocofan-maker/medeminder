import { randomBytes } from "node:crypto";
import type { AuthContext } from "../../../shared/auth/auth.types";
import type { ApiFieldError } from "../../../shared/types/api-response.types";
import { AppException } from "../../../shared/exceptions/app.exception";
import { SmsService } from "../../../shared/sms/sms.service";
import { SmsConfigService } from "../../../shared/sms/sms-config.service";
import { getClinicUsageService } from "../../../shared/billing/clinic-usage.service";
import { pickSingleSmsText, transliterateToGsm7, weekdayRo } from "../../../shared/sms/sms-text";
import {
  AppointmentAvailabilityService,
  AvailabilityRequestCache,
} from "../../appointment-availability/services/appointment-availability.service";
import { getLocalParts, isoWeekdayOfDate } from "../../appointment-availability/utils/clinic-time.utils";
import { describeScheduleRecurrenceRo } from "../../doctor-schedules/doctor-schedules.recurrence";
import { spokenDayRo, spokenTimeRo } from "../../../shared/text/ro-numbers";
import { AppointmentHoldsService } from "../../appointment-holds/services/appointment-holds.service";
import { AppointmentBookingService } from "../../appointments/services/appointment-booking.service";
import type { PatientShortLinkService } from "../../appointments/services/patient-short-link.service";
import { buildVoiceConfirmationSmsText } from "./voice-confirm-sms";
import { buildVoiceLocationSmsText } from "./voice-location-sms";
import { buildNavigationPageUrl } from "../../clinic-locations/services/location-navigation.service";
import { parseMapsUrl } from "../../../shared/locations/location-access.utils";
import type { VoiceService } from "../../voice/services/voice.service";
import type { GoogleCalendarEventService } from "../../google-calendar/services/google-calendar-event.service";
import { ClinicSettingsRepository } from "../../clinic-settings/repositories/clinic-settings.repository";
import {
  VOICE_AVAILABILITY_ALTERNATIVE_SLOTS,
  VOICE_AVAILABILITY_FALLBACK_DAYS,
  VOICE_AVAILABILITY_MAX_ADVANCE_DAYS,
  VOICE_AVAILABILITY_MAX_SLOTS,
  VOICE_AVAILABILITY_SCAN_SLOTS,
  VOICE_AVAILABILITY_WEEKDAY_MAX_OCCURRENCES,
  VOICE_BOOKING_APPOINTMENT_MARKER_PREFIX,
  VOICE_BOOKING_APPOINTMENT_MARKER_SUFFIX,
  VOICE_BOOKING_BOOKABLE_STATUSES,
  VOICE_BOOKING_CANCELLED_STATUSES,
  VOICE_BOOKING_DATE_PATTERN,
  VOICE_BOOKING_HOLD_KEY_PREFIX,
  VOICE_BOOKING_MIN_LEAD_MINUTES,
  VOICE_BOOKING_RESULT_POLL_ATTEMPTS,
  VOICE_BOOKING_RESULT_POLL_INTERVAL_MS,
  VOICE_CONFIRMATION_SMS_DELAY_MS,
} from "../constants/voice-booking.constants";
import { resolvePatientActionTokenExpiresAt } from "../../appointments/constants/appointments.constants";
import { addSendSmsJob } from "../../../shared/queue/sms.queue";
import { VoiceBookingRepository } from "../repositories/voice-booking.repository";
import {
  isCompleteRoPhone,
  isPlaceholderPhone,
  normalizePhoneDigits,
  patientPhoneOrEmpty,
  spokenPhoneWords,
} from "../utils/voice-phone.utils";
import { attachVoiceAttestation, issueVoiceAttestation, type VoiceAttestationScope } from "../security/voice-service-attestation";
import type {
  VoiceAvailabilityCalendarDayDto,
  VoiceAvailabilityCityDayDto,
  VoiceAvailabilityResponseDto,
  VoiceAvailabilitySlotDto,
  VoiceBookingAppointmentRecord,
  VoiceBookingIntentRecord,
  VoiceConfirmResponseDto,
  VoiceFinalizeResponseDto,
  VoiceHoldResponseDto,
  VoiceIntentResponseDto,
  VoiceLocationSmsResponseDto,
  VoiceReleaseResponseDto,
  VoiceAvailabilityFasterAlternativeDto,
  VoiceAvailabilityDoctorOptionDto,
  VoiceAvailabilityDoctorTimesDto,
  VoiceAvailabilityDoctorDayDto,
  VoiceAvailabilityConversationDto,
  VoiceAvailabilityScheduleEntryDto,
  VoiceAvailabilityWeekdayOptionDto,
  VoiceAvailabilityWeekdaySearchDto,
} from "../types/voice-booking.types";

export interface VoiceHoldInput {
  request_key: string;
  doctor_id: number;
  start_date_time: string;
  end_date_time: string;
  location_id?: number | null;
  /** MED-VOICE-HOLD-003: numele si telefonul pot veni direct pe HOLD; daca intentia nu
   * exista, se creeaza automat, ca rezervarea sa nu ceara un apel separat de intake. */
  caller_name?: string | null;
  caller_phone?: string | null;
  /** MED-VOICE-PHONE-006: numarul de pe care s-a primit apelul (system__caller_id). */
  caller_id?: string | null;
}

export interface VoiceConfirmInput {
  request_key: string;
  hold_id: number;
  patient_phone: string;
  confirmed: true;
  /** MED-VOICE-NAME-004: numele corectat, daca pacientul il schimba dupa rezervare. */
  caller_name?: string | null;
  /** MED-VOICE-PHONE-006: numarul de pe care s-a primit apelul (system__caller_id). */
  caller_id?: string | null;
}

export interface VoiceReleaseInput {
  request_key: string;
  hold_id: number;
}

/**
 * MED-CALLS-001: solicitare pentru receptie (callback), fara interval liber.
 * Apare in panoul "Cereri vocale" al clinicii, cu status `nou`.
 */
export interface VoiceCallbackInput {
  request_key: string;
  caller_name: string;
  caller_phone: string;
  reason?: string | null;
  doctor_id?: number | null;
  /** MED-VOICE-PHONE-006: numarul de pe care s-a primit apelul (system__caller_id). */
  caller_id?: string | null;
}

/**
 * MED-VOICE-LOC-001: trimiterea locatiei (link de harta) la cererea pacientului.
 * Locatia se ia, in ordine: location_id trimis, locatia programarii, locatia cererii vocale,
 * orasul trimis.
 */
export interface VoiceLocationSmsInput {
  request_key: string;
  location_id?: number | null;
  city?: string | null;
  caller_phone?: string | null;
  /** MED-VOICE-PHONE-006: numarul de pe care s-a primit apelul (system__caller_id). */
  caller_id?: string | null;
}

const sleep = async (milliseconds: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });

/**
 * MED-VOICE-PHONE-SPEAK-001: numarul spus cifra cu cifra, construit de server.
 * Modelul nu mai are ce sa calculeze - de aceea ajungea sa rosteasca numarul clinicii.
 */
const ZILE_SAPTAMANA_RO = ["", "luni", "marti", "miercuri", "joi", "vineri", "sambata", "duminica"];
/** PROCTOHELP-017: aceleasi zile, cu diacritice, pentru textul rostit de agent. */
const ZILE_SAPTAMANA_VORBITE = ["", "luni", "marți", "miercuri", "joi", "vineri", "sâmbătă", "duminică"];

/**
 * MED-VOICE-FALLBACK-001: ce primeste modelul cand calendarul unui medic nu poate fi citit.
 * In apelul real din 06.11.2026 (14:08) agentul a spus doar "problema tehnica" si a oferit
 * callback, desi in acelasi oras existau alti medici cu locuri libere. Textul de mai jos
 * obliga modelul sa ofere imediat o alternativa concreta, nu sa inchida apelul nefructuos.
 */
const CALENDAR_UNAVAILABLE_NOTE =
  "Nu pot confirma disponibilitatea pentru acest medic: calendarul lui extern nu a putut fi citit acum. "
  + "Nu este o eroare pentru pacient si NU inseamna ca medicul nu are locuri. "
  + "Nu spune doar \"eroare tehnica\". Ofera imediat 2 variante concrete si alege-o pe cea acceptata: "
  + "(1) alt medic din aceeasi specialitate si din acelasi oras, cu orele lui libere; "
  + "(2) aceeasi specialitate in alta zi cu locuri libere. "
  + "Doar daca pacientul refuza toate variantele, cere numele complet si numarul lui de telefon pentru "
  + "ca receptia sa il sune si inchide politicos apelul.";

/** Data locala a clinicii in format YYYY-MM-DD (fusul clinicii, nu al serverului). */
const toLocalIsoDate = (instantMs: number, timezone: string): string => {
  const parts = getLocalParts(instantMs, timezone);

  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
};

/**
 * Adaptor subtire Voice -> servicii canonice.
 * Nu contine logica proprie de booking si nu scrie programari direct:
 * HOLD-ul si bookingul rămân autoritatea de concurenta.
 */
export class VoiceBookingService {  constructor(
    private readonly voiceBookingRepository: VoiceBookingRepository,
    private readonly availabilityService: AppointmentAvailabilityService,
    private readonly appointmentHoldsService: AppointmentHoldsService,
    private readonly appointmentBookingService: AppointmentBookingService,
    private readonly clinicSettingsRepository: ClinicSettingsRepository,
    private readonly smsService: SmsService,
    private readonly voiceService: VoiceService,
    private readonly shortLinkService: PatientShortLinkService,
    private readonly googleCalendarEventService: GoogleCalendarEventService,
    private readonly smsConfigService: SmsConfigService,
  ) {}

  /**
   * MED-VOICE-PHONE-001 / -003: un numar este "al clinicii" doar cand este COMPLET si
   * coincide cu un numar al clinicii. Un numar incomplet nu se compara (altfel un numar
   * partial de-al pacientului putea fi confundat cu un numar al clinicii).
   */
  private async isClinicPhone(clinicId: number, phone: string | null): Promise<boolean> {
    const curat = (phone ?? "").trim();

    if (curat === "" || !isCompleteRoPhone(curat)) {
      return false;
    }

    const cifre = normalizePhoneDigits(curat);
    const numereleClinicii = await this.voiceBookingRepository.listClinicPhones(clinicId);

    return numereleClinicii.some((numar) => normalizePhoneDigits(numar) === cifre);
  }

  /**
   * MED-VOICE-PHONE-006/007: ce numar folosim pentru pacient.
   *
   * Numarul spus de pacient are prioritate, dar numai daca e complet si nu este al clinicii.
   * Daca modelul a trimis numarul clinicii (sau nimic), se foloseste numarul de pe care s-a primit
   * apelul — vine din telefonie si nu poate fi inventat de model.
   *
   * MED-VOICE-PHONE-007 (utilizator, 19.12.2026): cand apelul vine prin numarul clinicii deviat
   * catre agent, si numarul spus si caller_id sunt numere ale clinicii. Atunci NU se mai trimite
   * numarul clinicii mai departe (PATIENT_PHONE_IS_CLINIC bloca rezervarea); ramane gol, iar
   * agentul cere pacientului un numar personal.
   */
  private async resolvePatientPhone(
    clinicId: number,
    spokenPhone: string,
    callerId: string,
  ): Promise<string> {
    if (spokenPhone === "" && callerId === "") {
      return "";
    }

    const numereleClinicii = await this.voiceBookingRepository.listClinicPhones(clinicId);

    return patientPhoneOrEmpty(numereleClinicii, spokenPhone, callerId);
  }

  private async assertNotClinicPhone(clinicId: number, phone: string | null): Promise<void> {
    if (!(await this.isClinicPhone(clinicId, phone))) {
      return;
    }

    // MED-VOICE-PHONE-002: in apelurile reale modelul a completat caller_phone cu numarul
    // clinicii din catalog si a interpretat refuzul ca "interval ocupat" sau ca eroare
    // tehnica. Raspunsul spune explicit ce este interzis si ce trebuie cerut pacientului.
    throw new AppException(
      409,
      "PATIENT_PHONE_IS_CLINIC",
      "Numarul trimis este numarul clinicii din datele_clinicii, NU numarul pacientului. "
        + "Nu este o eroare tehnica si nu blocheaza programarea: intreaba pacientul pe ce numar "
        + "personal (mobil sau fix, 10 cifre) il putem contacta si reia creeaza_hold cu acel numar. "
        + "Nu folosi niciodata numarul clinicii si nu il recita ca numar al pacientului.",
      [{ field: "caller_phone", error_code: "INVALID", message: "Numarul este al clinicii, nu al pacientului." }],
    );
  }

  /**
   * GCAL-VOICE-001: o programare creata la telefon trebuie sa ajunga in calendarul
   * medicului exact ca una creata din aplicatie. Sincronizarea este best-effort:
   * o eroare Google se inregistreaza in appointment_google_sync si NU intarzie
   * raspunsul catre agent (programarea si SMS-ul rămân valide).
   */
  private async syncAppointmentToCalendar(appointment: VoiceBookingAppointmentRecord): Promise<void> {
    try {
      await this.googleCalendarEventService.syncAppointment({
        appointment_id: appointment.appointment_id,
        clinic_id: appointment.clinic_id,
        doctor_id: appointment.doctor_id,
        start_date_time: String(appointment.start_date_time),
        end_date_time: String(appointment.end_date_time),
        cancelled: false,
      });
    } catch {
      // calendarul nu blocheaza niciodata confirmarea vocala
    }
  }

  /** Confirma programarea si o oglindeste in calendarul medicului (un singur punct). */
  private async confirmWithCalendar(
    appointment: VoiceBookingAppointmentRecord,
    alreadyExisted: boolean,
    phoneCorrected = false,
  ): Promise<VoiceConfirmResponseDto> {
    await this.syncAppointmentToCalendar(appointment);

    return this.toConfirmResponse(appointment, alreadyExisted, phoneCorrected);
  }

  /**
   * MED-VOICE-LOC-001: medicul poate consulta in mai multe orase (ex. doctor Cătălin Dudu:
   * Craiova, Târgu Jiu, Slatina, Alexandria). Fiecare interval primeste numele locatiei si
   * orasul, iar eticheta rostita include orasul o singura data, ca agentul sa nu poata
   * propune o ora fara sa spuna unde este.
   */
  private async withLocationLabels(
    clinicId: number,
    slots: VoiceAvailabilitySlotDto[],
    preloadedLocations?: Array<{ location_id: number; name: string; city: string | null }>,
  ): Promise<VoiceAvailabilitySlotDto[]> {
    if (slots.length === 0) {
      return slots;
    }

    const locations = preloadedLocations ?? (await this.voiceBookingRepository.listLocations(clinicId));
    const byId = new Map(locations.map((item) => [item.location_id, item]));

    return slots.map((slot) => {
      const location = slot.location_id === null ? undefined : byId.get(slot.location_id);

      if (location === undefined) {
        return slot;
      }

      const eticheta = typeof (slot as { spoken_label?: string }).spoken_label === "string"
        ? String((slot as { spoken_label?: string }).spoken_label)
        : "";
      const oras = (location.city ?? "").trim();

      return {
        ...slot,
        location_name: location.name,
        location_city: location.city,
        ...({
          spoken_label: oras === "" ? eticheta : `${eticheta}, în ${oras}`,
        } as Record<string, string>),
      } as VoiceAvailabilitySlotDto;
    });
  }

  /**
   * MED-VOICE-CITY-001: rezumat pe orase, pentru fraza "avem locuri in Craiova ..., in Targu Jiu ...".
   * Se folosesc toate intervalele gasite (ziua ceruta + zilele alternative), primele doua ore pe oras.
   */
  private buildAvailabilityByCity(
    slots: VoiceAvailabilitySlotDto[],
    alternativeDays: Array<{ slots: VoiceAvailabilitySlotDto[] }>,
  ): Array<{ city: string | null; spoken_date: string; times: string[]; doctor_names: string[] }> {
    const toate = [...slots, ...alternativeDays.flatMap((day) => day.slots)];
    const peOras = new Map<string, { city: string | null; spoken_date: string; times: string[]; doctor_names: string[] }>();

    for (const slot of toate) {
      const city = (slot.location_city ?? "").trim();
      const cheie = city === "" ? "-" : city.toLowerCase();
      const spokenDate = String((slot as { spoken_date?: string }).spoken_date ?? "");
      const spokenTime = String((slot as { spoken_time?: string }).spoken_time ?? "");

      if (spokenTime === "") {
        continue;
      }

      const numeMedic = String(slot.doctor_name ?? "");
      const intrare = peOras.get(cheie);

      if (intrare === undefined) {
        peOras.set(cheie, {
          city: city === "" ? null : city,
          spoken_date: spokenDate,
          times: [spokenTime],
          doctor_names: numeMedic === "" ? [] : [numeMedic],
        });
        continue;
      }

      if (numeMedic !== "" && !intrare.doctor_names.includes(numeMedic)) {
        intrare.doctor_names.push(numeMedic);
      }

      if (intrare.times.length < 2 && intrare.spoken_date === spokenDate) {
        intrare.times.push(spokenTime);
      }
    }

    return [...peOras.values()].slice(0, 4);
  }

  /**
   * MED-PROCTOHELP-009: orele unei zile separate pe medic. Fara ele, un raspuns pe specialitate
   * amesteca orele mai multor medici intr-o singura lista si agentul le atribuie unui singur medic.
   */
  private groupTimesByDoctor(slots: VoiceAvailabilitySlotDto[]): VoiceAvailabilityDoctorTimesDto[] {
    const peMedic = new Map<number, VoiceAvailabilityDoctorTimesDto>();

    for (const slot of slots) {
      const doctorId = Number(slot.doctor_id ?? 0);

      if (doctorId <= 0) {
        continue;
      }

      const ora = String((slot as { spoken_time?: string | null }).spoken_time ?? "");

      if (ora === "") {
        continue;
      }

      const intrare = peMedic.get(doctorId);

      if (intrare === undefined) {
        peMedic.set(doctorId, {
          doctor_id: doctorId,
          doctor_name: String(slot.doctor_name ?? ""),
          times: [ora],
        });
        continue;
      }

      if (intrare.times.length < 2) {
        intrare.times.push(ora);
      }
    }

    return [...peMedic.values()];
  }

  /**
   * MED-PROCTOHELP-009: separa "nu are program in oras" de "are program, dar nu are loc liber".
   * Se bazeaza exclusiv pe doctor_schedules si pe zilele deja scanate.
   */
  private describeUnavailableDoctor(
    schedules: Array<{ doctor_id: number; weekday: number; city: string | null }>,
    doctorId: number,
    city: string,
  ): string {
    const oras = this.normalizeCityName(city);
    const programe = schedules.filter((intrare) => intrare.doctor_id === doctorId);

    if (programe.length === 0) {
      return "Medicul nu are program in clinica.";
    }

    if (oras !== "") {
      const inOras = programe.filter((intrare) => this.normalizeCityName(intrare.city ?? "") === oras);

      if (inOras.length === 0) {
        return `Medicul nu are program in ${city}.`;
      }
    }

    return oras === ""
      ? "Medicul are program, dar nu are locuri libere in orizontul verificat."
      : `Medicul are program in ${city}, dar nu are locuri libere in orizontul verificat.`;
  }

  /**
   * MED-VOICE-NAME-005: agentul a trimis literal "client" ca nume de pacient, iar programarea
   * a ramas pe numele "client". Orice nume care nu identifica o persoana este refuzat, ca
   * modelul sa fie obligat sa il intrebe pe pacient cum il cheama.
   */
  private isNotAPersonName(value: string): boolean {
    const curat = value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z ]+/g, " ")
      .trim()
      .replace(/\s+/g, " ");

    if (curat.length < 2) {
      return true;
    }

    const generice = new Set([
      "client",
      "clienta",
      "pacient",
      "pacienta",
      "apelant",
      "apelanta",
      "anonim",
      "anonima",
      "necunoscut",
      "necunoscuta",
      "utilizator",
      "persoana",
      "domn",
      "doamna",
      "domnul",
      "dna",
      "dl",
      "nume",
      "test",
      "fara",
      "nu",
      "stiu",
    ]);

    return curat.split(" ").every((cuvant) => generice.has(cuvant));
  }

  /** MED-VOICE-CITY-002: compara orase fara diacritice si fara formele alternative (Tirgu/Targu). */  private normalizeCityName(value: string): string {
    return value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z]+/g, " ")
      .trim()
      .replace(/^tirgu/, "targu")
      .replace(/^tg /, "targu ")
      .replace(/\btirgu\b/g, "targu");
  }

  /**
   * MED-VOICE-CITY-002: zilele urmatoare cu locuri in orasul cerut de client.
   * Se foloseste doar cand orasul lipseste din availability_by_city, ca agentul sa nu
   * spuna "nu avem locuri in <oras>" doar pentru ca rezumatul zilei nu continea orasul.
   */
  private async findCityDays(
    clinicId: number,
    doctorId: number,
    locationId: number | null,
    timezone: string,
    orasNormalizat: string,
      cache?: AvailabilityRequestCache,
  ): Promise<VoiceAvailabilityCityDayDto[]> {
    const zile: VoiceAvailabilityCityDayDto[] = [];

    for (let offset = 0; offset <= VOICE_AVAILABILITY_FALLBACK_DAYS && zile.length < 2; offset += 1) {
      const candidat = toLocalIsoDate(Date.now() + offset * 24 * 60 * 60 * 1000, timezone);
      const rezultat = await this.availabilityService.listSlots(
        clinicId,
        doctorId,
        candidat,
        locationId,
        VOICE_AVAILABILITY_ALTERNATIVE_SLOTS,
        VOICE_BOOKING_MIN_LEAD_MINUTES,
       cache);

      if (rezultat.slots.length === 0) {
        continue;
      }

      const etichetate = await this.withLocationLabels(clinicId, rezultat.slots);
      const inOras = etichetate.filter(
        (slot) => this.normalizeCityName(slot.location_city ?? "") === orasNormalizat,
      );

      if (inOras.length === 0) {
        continue;
      }

      zile.push({
        city: inOras[0].location_city ?? null,
        date: candidat,
        spoken_date: String((inOras[0] as { spoken_date?: string }).spoken_date ?? candidat),
        times: inOras
          .map((slot) => String((slot as { spoken_time?: string }).spoken_time ?? ""))
          .filter((ora) => ora !== "")
          .slice(0, 2),
      });
    }

    return zile;
  }

  /** Adauga in raspuns zilele orasului cerut, daca orasul nu apare deja in rezumat. */
  private async attachCityAvailability(
    clinicId: number,
    doctorId: number,
    locationId: number | null,
    timezone: string,
    response: VoiceAvailabilityResponseDto,
    city: string | null,
    doctorDisplayName: string | null = null,
      cache?: AvailabilityRequestCache,
    skipCalendar = false,
  ): Promise<VoiceAvailabilityResponseDto> {
    const cerut = (city ?? "").trim();
    const numeMedic = doctorDisplayName ?? (response as { doctor_name?: string | null }).doctor_name ?? String(doctorId);

    // MED-VOICE-CALENDAR-001: calendarul de doua saptamani merge mereu, ca agentul sa nu
    // ghiceasca "nu mai sunt locuri" pentru zile pe care nu le-a intrebat.
    // MED-VOICE-LAT-007: cu exceptia cererii pe ora exacta (`from_time`), unde raspunsul trebuie
    // sa fie instant: acolo calendarul de 15 zile nu ajuta si costa 15 citiri Google.
    const calendarBrut = skipCalendar
      ? []
      : await this.buildCalendar(clinicId, doctorId, locationId, timezone, cache);
    const calendar = calendarBrut.map((zi) => ({
      ...zi,
      times_by_doctor: [
        { doctor_id: doctorId, doctor_name: numeMedic, times: zi.times.map((ora) => ora) },
      ],
    }));
    const cuCalendar = { ...response, calendar } as VoiceAvailabilityResponseDto;

    if (cerut === "") {
      return cuCalendar;
    }

    const normalizat = this.normalizeCityName(cerut);

    // MED-VOICE-LAT-006: zilele orasului cerut se iau din calendarul deja construit
    // (are times_by_city). Inainte se rescana toate cele 14 zile cu cate o interogare fiecare,
    // ceea ce dubla timpul uneltei (1,9 s masurat in productie).
    const zile: VoiceAvailabilityCityDayDto[] = calendar
      .map((zi): VoiceAvailabilityCityDayDto | null => {
        const intrare = (zi.times_by_city ?? []).find(
          (element) => this.normalizeCityName(element.city) === normalizat,
        );

        return intrare === undefined
          ? null
          : {
              city: intrare.city,
              date: zi.date,
              spoken_date: zi.spoken_date,
              times: intrare.times,
              times_by_doctor: [
                { doctor_id: doctorId, doctor_name: numeMedic, times: intrare.times.map((ora) => ora) },
              ],
            };
      })
      .filter((zi): zi is VoiceAvailabilityCityDayDto => zi !== null)
      .slice(0, 2);

    // MED-VOICE-CITY-004: daca in orasul cerut nu are program, spunem si UNDE are.
    // Altfel modelul interpreta "nu sunt locuri" ca pe un refuz si inventa alt oras.
    const oraseCalendar = [
      ...new Set(calendar.flatMap((zi) => zi.cities).filter((oras) => (oras ?? "").trim() !== "")),
    ];

    // MED-MASTER-014: orasul cerut limiteaza lista principala de ore. Alt oras nu se
    // propune decat daca pacientul il accepta explicit.
    const sloturiOras = (response.slots ?? []).filter(
      (slot) => this.normalizeCityName(slot.location_city ?? "") === normalizat,
    );
    let slotsOras = sloturiOras;
    let ziOras: string | null = null;

    if (slotsOras.length === 0 && zile.length > 0) {
      const primaZi = zile[0];
      const rezultatZi = await this.availabilityService.listSlots(
        clinicId,
        doctorId,
        primaZi.date,
        locationId,
        VOICE_AVAILABILITY_MAX_SLOTS,
        VOICE_BOOKING_MIN_LEAD_MINUTES,
       cache);
      const etichetate = await this.withLocationLabels(clinicId, rezultatZi.slots);
      const filtrate = etichetate.filter(
        (slot) => this.normalizeCityName(slot.location_city ?? "") === normalizat,
      );

      if (filtrate.length > 0) {
        slotsOras = filtrate;
        ziOras = primaZi.date;
      }
    }

    // MED-MASTER-014: alternative STRICT mai devreme decat prima ora libera din orasul cerut.
    // Acelasi medic, doar alte locatii eligibile, ordonate cronologic.
    let fasterAlternatives: VoiceAvailabilityFasterAlternativeDto[] = [];
    const ancora = slotsOras[0];

    if (ancora !== undefined && ziOras !== null) {
      const ancoraMs = Date.parse(ancora.start_date_time);
      const ancoraDurata = Math.round((Date.parse(ancora.end_date_time) - ancoraMs) / 60_000);
      const gasite: Array<{
        city: string | null;
        location_id: number | null;
        date: string;
        spoken_date: string;
        start_time_label: string;
        spoken_time: string;
        start_date_time: string;
        duration_minutes: number;
        start_ms: number;
        aceeasi_durata: boolean;
      }> = [];

      for (let offset = 0; offset < 14; offset += 1) {
        const zi = toLocalIsoDate(Date.now() + offset * 24 * 60 * 60 * 1000, timezone);

        if (zi >= ziOras) {
          break;
        }

        const rezultatZi = await this.availabilityService.listSlots(
          clinicId,
          doctorId,
          zi,
          locationId,
          VOICE_AVAILABILITY_MAX_SLOTS,
          VOICE_BOOKING_MIN_LEAD_MINUTES,
         cache);

        if (rezultatZi.slots.length === 0) {
          continue;
        }

        const etichetate = (await this.withLocationLabels(clinicId, rezultatZi.slots)) as Array<
          VoiceAvailabilitySlotDto & {
            spoken_date?: string | null;
            spoken_time?: string | null;
            start_time_label?: string | null;
          }
        >;

        for (const slot of etichetate) {
          const startMs = Date.parse(slot.start_date_time);

          if (!Number.isFinite(startMs) || startMs >= ancoraMs) {
            continue;
          }

          if (this.normalizeCityName(slot.location_city ?? "") === normalizat) {
            continue;
          }

          const durata = Math.round((Date.parse(slot.end_date_time) - startMs) / 60_000);

          gasite.push({
            city: slot.location_city ?? null,
            location_id: slot.location_id ?? null,
            date: zi,
            spoken_date: slot.spoken_date ?? zi,
            start_time_label: slot.start_time_label ?? "",
            spoken_time: slot.spoken_time ?? "",
            start_date_time: slot.start_date_time,
            duration_minutes: durata,
            start_ms: startMs,
            aceeasi_durata: durata === ancoraDurata,
          });
        }
      }

      gasite.sort(
        (left, right) => left.start_ms - right.start_ms || Number(right.aceeasi_durata) - Number(left.aceeasi_durata),
      );
      const cuAceeasiDurata = gasite.filter((intrare) => intrare.aceeasi_durata);
      const sursa = cuAceeasiDurata.length > 0 ? cuAceeasiDurata : gasite;

      fasterAlternatives = sursa.slice(0, 3).map((intrare) => ({
        city: intrare.city,
        location_id: intrare.location_id,
        doctor_id: doctorId,
        date: intrare.date,
        spoken_date: intrare.spoken_date,
        start_time_label: intrare.start_time_label,
        spoken_time: intrare.spoken_time,
        start_date_time: intrare.start_date_time,
        duration_minutes: intrare.duration_minutes,
      }));
    }

    // MED-PROCTOHELP-009: acelasi status al orasului si pe calea pe medic unic.
    const locatiiClinica = await this.voiceBookingRepository.listLocations(clinicId);
    const existaOrasulInClinica = locatiiClinica.some(
      (locatie) => this.normalizeCityName(locatie.city ?? "") === normalizat,
    );

    return {
      ...cuCalendar,
      slots: slotsOras,
      requested_city_status:
        slotsOras.length > 0 ? "are_locuri" : existaOrasulInClinica ? "fara_locuri_libere" : "nu_exista_locatie_in_oras",
      faster_alternatives: fasterAlternatives,
      // MED-VOICE-DAYFIX-001: cand ziua ceruta nu are locuri in orasul cerut, raspunsul trece pe
      // prima zi libera din acel oras - dar pana acum `note_ro` devenea null, deci agentul nu afla
      // NICIODATA ca ziua ceruta e plina. In apelul din 08.11.2026 (07:08) a intrebat de marti,
      // a primit orele de vineri fara nicio explicatie si a spus „marti sunt complet ocupate”.
      // Acum schimbarea zilei este spusa explicit, cu ziua ceruta si ziua oferita.
      note_ro:
        ziOras === null
          ? cuCalendar.note_ro
          : `Ziua ceruta${
              cuCalendar.requested_date ? ` (${cuCalendar.requested_date})` : ""
            } nu are intervale libere in ${cerut}. Orele din "slots" sunt pentru ${
              zile.find((zi) => zi.date === ziOras)?.spoken_date ?? ziOras
            }: spune pacientului ziua exact asa cum apare in raspuns, nu ziua ceruta.`,
      date: ziOras ?? cuCalendar.date,
      matched_date: ziOras ?? cuCalendar.matched_date,
      weekday: ziOras === null ? cuCalendar.weekday : isoWeekdayOfDate(ziOras) ?? cuCalendar.weekday,
      requested_city: cerut,
      requested_city_days: zile,
      availability_by_city: this.buildAvailabilityByCity(slotsOras, []).map((intrare) => ({
        ...intrare,
        doctor_names: intrare.doctor_names.length > 0 ? intrare.doctor_names : [numeMedic],
      })),
      city_note_ro:
        slotsOras.length > 0
          ? ziOras === null
            ? null
            : `In ${cerut} sunt locuri: ${zile
                .filter((zi) => zi.date === ziOras)
                .map((zi) => zi.spoken_date)
                .join("; ") || cerut}.`
          : zile.length > 0
            ? `In ${cerut} sunt locuri: ${zile.map((zi) => zi.spoken_date).join("; ")}. Spune care zi intereseaza si verific orele.`
            : oraseCalendar.length === 0
              ? `Doctorul nu are intervale libere in urmatoarele doua saptamani.`
              : `In ${cerut} doctorul nu are program. Are locuri in: ${oraseCalendar.join(", ")}.`,
    } as VoiceAvailabilityResponseDto;
  }

  /**
   * MED-VOICE-CALENDAR-001: toate zilele cu locuri in urmatoarele doua saptamani, pe orase.
   * Se calculeaza in paralel, ca sa nu creasca timpul de raspuns.
   */
  private async buildCalendar(
    clinicId: number,
    doctorId: number,
    locationId: number | null,
    timezone: string,
      cache?: AvailabilityRequestCache,
  ): Promise<VoiceAvailabilityCalendarDayDto[]> {
    const zile = Array.from({ length: VOICE_AVAILABILITY_FALLBACK_DAYS + 1 }, (_, offset) =>
      toLocalIsoDate(Date.now() + offset * 24 * 60 * 60 * 1000, timezone),
    );

    // O singura citire a locatiilor pentru tot calendarul (inainte: una per zi).
    const locations = await this.voiceBookingRepository.listLocations(clinicId);

    const rezultate = await Promise.all(
      zile.map(async (candidat) => {
        const rezultat = await this.availabilityService.listSlots(
          clinicId,
          doctorId,
          candidat,
          locationId,
          VOICE_AVAILABILITY_ALTERNATIVE_SLOTS,
          VOICE_BOOKING_MIN_LEAD_MINUTES,
         cache);

        if (rezultat.slots.length === 0) {
          return null;
        }

        const etichetate = await this.withLocationLabels(clinicId, rezultat.slots, locations);
        const prima = etichetate[0] as { spoken_date?: string; spoken_time?: string };

        return {
          date: candidat,
          spoken_date: String(prima.spoken_date ?? candidat),
          weekday: Number(rezultat.weekday ?? 0),
          times: etichetate
            .map((slot) => String((slot as { spoken_time?: string }).spoken_time ?? ""))
            .filter((ora) => ora !== "")
            .slice(0, 2),
          cities: [
            ...new Set(
              etichetate
                .map((slot) => (slot.location_city ?? "").trim())
                .filter((oras) => oras !== ""),
            ),
          ],
          // MED-VOICE-CALENDAR-002: orele pe oras, ca agentul sa nu ia orele altui oras.
          times_by_city: [
            ...new Set(etichetate.map((slot) => (slot.location_city ?? "").trim())),
          ]
            .filter((oras) => oras !== "")
            .map((oras) => ({
              city: oras,
              times: etichetate
                .filter((slot) => (slot.location_city ?? "").trim() === oras)
                .map((slot) => String((slot as { spoken_time?: string }).spoken_time ?? ""))
                .filter((ora) => ora !== "")
                .slice(0, 2),
            })),
        } as VoiceAvailabilityCalendarDayDto;
      }),
    );

    return rezultate.filter((zi): zi is VoiceAvailabilityCalendarDayDto => zi !== null);
  }

  /** Potrivirea specialitatii fara diacritice; accepta si forma partiala ("proctolog"). */
  private matchesSpecialization(ceruta: string, disponibila: string): boolean {
    const a = this.normalizeCityName(ceruta);
    const b = this.normalizeCityName(disponibila);

    if (a === "" || b === "") {
      return false;
    }

    return a === b || b.includes(a) || a.includes(b);
  }

  /** Ora primeste numele medicului, ca rezervarea sa nu mai depinda de memoria modelului. */
  private labelSlotsForDoctor(
    slots: VoiceAvailabilitySlotDto[],
    doctor: { doctor_id: number; display_name: string },
  ): VoiceAvailabilitySlotDto[] {
    return slots.map((slot) => ({
      ...slot,
      doctor_id: doctor.doctor_id,
      doctor_name: doctor.display_name,
      spoken_doctor: `doctor ${doctor.display_name}`,
    }));
  }

  /**
   * MED-MASTER-019: pentru fiecare medic eligibil, prima disponibilitate reala in orasul cerut.
   * Medicii fara locuri in orizontul verificat raman in lista, marcati explicit.
   */
  private buildDoctorOptions(
    clinicId: number,
    doctors: Array<{ doctor_id: number; display_name: string; specialization_name: string }>,
    zile: Array<{ date: string; slots: VoiceAvailabilitySlotDto[] }>,
    city: string,
  ): VoiceAvailabilityDoctorOptionDto[] {
    const oras = this.normalizeCityName(city);
    const toate = zile.flatMap((zi) => zi.slots.map((slot) => ({ date: zi.date, slot })));

    return doctors.map((doctor) => {
      const aleMedicului = toate
        .filter((intrare) => Number(intrare.slot.doctor_id ?? 0) === doctor.doctor_id)
        .filter((intrare) => oras === "" || this.normalizeCityName(intrare.slot.location_city ?? "") === oras)
        .sort((left, right) => left.slot.start_date_time.localeCompare(right.slot.start_date_time));
      const baza = {
        doctor_id: doctor.doctor_id,
        doctor_name: doctor.display_name,
        spoken_doctor: `doctor ${doctor.display_name}`,
        specialization: doctor.specialization_name,
        clinic_id: clinicId,
        slot_id: null,
      };
      const prima = aleMedicului[0];

      if (prima === undefined) {
        return {
          ...baza,
          location_id: null,
          location_name: null,
          city: oras === "" ? null : city,
          available: false,
          date: null,
          date_label: null,
          start_time_label: null,
          spoken_date: null,
          spoken_time: null,
          start_date_time: null,
          end_date_time: null,
          duration_minutes: null,
          note_ro:
            oras === ""
              ? "Fara disponibilitate in orizontul verificat."
              : `Fara disponibilitate in ${city} in orizontul verificat.`,
        } as VoiceAvailabilityDoctorOptionDto;
      }

      const slotExtins = prima.slot as VoiceAvailabilitySlotDto & {
        spoken_date?: string | null;
        spoken_time?: string | null;
        start_time_label?: string | null;
      };
      const startMs = Date.parse(prima.slot.start_date_time);
      const endMs = Date.parse(prima.slot.end_date_time);

      return {
        ...baza,
        location_id: prima.slot.location_id ?? null,
        location_name: prima.slot.location_name ?? null,
        city: prima.slot.location_city ?? null,
        available: true,
        date: prima.date,
        date_label: slotExtins.spoken_date ?? prima.date,
        start_time_label: slotExtins.start_time_label ?? null,
        spoken_date: slotExtins.spoken_date ?? null,
        spoken_time: slotExtins.spoken_time ?? null,
        start_date_time: prima.slot.start_date_time,
        end_date_time: prima.slot.end_date_time,
        duration_minutes:
          Number.isFinite(startMs) && Number.isFinite(endMs) ? Math.round((endMs - startMs) / 60_000) : null,
        note_ro: null,
      } as VoiceAvailabilityDoctorOptionDto;
    });
  }

  /** Toate intervalele libere ale unei zile, la TOTI medicii ceruti, sortate dupa ora. */
  private async slotsForDoctors(
    clinicId: number,
    doctors: Array<{ doctor_id: number; display_name: string }>,
    date: string,
    locationId: number | null,
    locations: Array<{ location_id: number; name: string; city: string | null }>,
    maxSlotsPerDoctor: number,
      cache?: AvailabilityRequestCache,
  ): Promise<{
    slots: VoiceAvailabilitySlotDto[];
    calendarStatuses: Array<{ doctor_id: number; status: "ok" | "not_connected" | "unavailable" }>;
  }> {
    const calendarStatuses: Array<{ doctor_id: number; status: "ok" | "not_connected" | "unavailable" }> = [];
    const perMedic = await Promise.all(
      doctors.map(async (doctor) => {
        const rezultat = await this.availabilityService.listSlots(
          clinicId,
          doctor.doctor_id,
          date,
          locationId,
          maxSlotsPerDoctor,
          VOICE_BOOKING_MIN_LEAD_MINUTES,
         cache);

        // PROCTOHELP-011: stare explicita per medic.
        const statusCalendar =
          rezultat.calendar_status === "unavailable"
            ? "unavailable"
            : rezultat.calendar_status === "ok"
              ? "ok"
              : "not_connected";
        calendarStatuses.push({ doctor_id: doctor.doctor_id, status: statusCalendar });

        // Calendar extern neverificabil -> medicul nu produce sloturi "libere".
        if (statusCalendar === "unavailable") {
          return [] as VoiceAvailabilitySlotDto[];
        }

        if (rezultat.slots.length === 0) {
          return [] as VoiceAvailabilitySlotDto[];
        }

        const etichetate = await this.withLocationLabels(clinicId, rezultat.slots, locations);

        return this.labelSlotsForDoctor(etichetate, doctor);
      }),
    );

    return {
      slots: perMedic
        .flat()
        .sort((left, right) => left.start_date_time.localeCompare(right.start_date_time)),
      calendarStatuses,
    };
  }

  /**
   * MED-VOICE-DOC-002: disponibilitate pe specialitate (sau pe toata clinica, cand nici
   * specialitatea nu e cunoscuta).
   *
   * Inainte, "vreau la proctologie" obliga agentul sa aleaga un singur doctor_id; daca acel
   * medic nu avea locuri, agentul spunea "nu sunt locuri" desi alt medic avea, in alt oras.
   * Aici se intreaba TOTI medicii potriviti si fiecare ora vine cu numele medicului.
   */
  private async getGroupAvailability(
    clinicId: number,
    date: string | null,
    locationId: number | null,
    fromTime: string | null,
    city: string | null,
    specialization: string | null,
      cache?: AvailabilityRequestCache,
  ): Promise<VoiceAvailabilityResponseDto> {
    await this.assertClinicGuard(clinicId);

    const timezone = await this.availabilityService.getClinicTimezone(clinicId);
    const toate = await this.voiceBookingRepository.listDoctors(clinicId);
    const ceruta = (specialization ?? "").trim();
    const potriviti =
      ceruta === ""
        ? toate
        : toate.filter((doctor) => this.matchesSpecialization(ceruta, doctor.specialization_name));

    const todayIso = toLocalIsoDate(Date.now(), timezone);
    const requested = (date ?? "").trim();
    const requestedHasValidFormat = VOICE_BOOKING_DATE_PATTERN.test(requested);
    const requestedIsPast = requestedHasValidFormat && requested < todayIso;
    const requestedIsBeyondHorizon =
      requestedHasValidFormat &&
      requested >
        toLocalIsoDate(Date.now() + VOICE_AVAILABILITY_MAX_ADVANCE_DAYS * 24 * 60 * 60 * 1000, timezone);
    const isUsableDate = requestedHasValidFormat && !requestedIsPast && !requestedIsBeyondHorizon;

    if (potriviti.length === 0) {
      return {
        clinic_id: clinicId,
        doctor_id: null,
        specialization: ceruta === "" ? null : ceruta,
        doctors_checked: 0,
        date: isUsableDate ? requested : todayIso,
        timezone,
        weekday: 0,
        duration_minutes: 0,
        location_id: locationId,
        slots: [],
        requested_date: requested === "" ? null : requested,
        matched_date: null,
        note_ro:
          ceruta === ""
            ? "Clinica nu are medici activi pentru programari."
            : `Nu avem medic pentru specialitatea ${ceruta}.`,
      } as VoiceAvailabilityResponseDto;
    }

    // Cat de multe zile se citesc: pe specialitate merita o saptamana (putini medici), pe
    // toata clinica doar trei zile, ca raspunsul sa ramana rapid la telefon.
    // MED-MASTER-014: cand se cere un oras, fereastra se extinde catre limita fallback-ului,
    // altfel un program care exista doar intr-o zi a saptamanii (ex. sambata) nu este vazut.
    const zileDeCitit = ceruta === "" ? 3 : (city ?? "").trim() === "" ? 7 : VOICE_AVAILABILITY_FALLBACK_DAYS;
    const locations = await this.voiceBookingRepository.listLocations(clinicId);
    const zile: Array<{ date: string; slots: VoiceAvailabilitySlotDto[] }> = [];
    // MED-MASTER-012: cand orasul este cerut, stringem mai multe ore per medic inaintea
    // plafonului global, ca un oras sa nu fie declarat gol din cauza unei alte locatii.
    const maxSlotsPerDoctor =
      city !== null && city.trim() !== ""
        ? VOICE_AVAILABILITY_SCAN_SLOTS
        : VOICE_AVAILABILITY_ALTERNATIVE_SLOTS;
    const statusCalendar = new Map<number, "ok" | "not_connected" | "unavailable">();
    // PROCTOHELP-011: statusul calendarului extern se acumuleaza per medic, pe toate zilele citite.
    const citesteZi = (zi: string): Promise<{ date: string; slots: VoiceAvailabilitySlotDto[] }> =>
      this.slotsForDoctors(clinicId, potriviti, zi, locationId, locations, maxSlotsPerDoctor, cache).then(
        (rezultat) => {
          for (const intrare of rezultat.calendarStatuses) {
            if (statusCalendar.get(intrare.doctor_id) !== "unavailable") {
              statusCalendar.set(intrare.doctor_id, intrare.status);
            }
          }

          return { date: zi, slots: rezultat.slots };
        },
      );

    // MED-MASTER-012: cu data exacta se citeste DOAR acea zi, fara zilele intermediare.
    const zileDeRulat = isUsableDate
      ? [requested]
      : Array.from({ length: zileDeCitit }, (_, offset) =>
          toLocalIsoDate(Date.now() + offset * 24 * 60 * 60 * 1000, timezone),
        );

    const rezultate = await Promise.all(zileDeRulat.map(citesteZi));

    if (isUsableDate && rezultate.every((zi) => zi.slots.length === 0)) {
      const bazaMs = Date.parse(`${requested}T12:00:00Z`);

      if (Number.isFinite(bazaMs)) {
        const urmatoarele = await Promise.all(
          Array.from({ length: 7 }, (_, offset) =>
            citesteZi(toLocalIsoDate(bazaMs + (offset + 1) * 24 * 60 * 60 * 1000, timezone)),
          ),
        );

        rezultate.push(...urmatoarele);
      }
    }

    for (const zi of rezultate) {
      if (zi.slots.length > 0) {
        zile.push(zi);
      }
    }

    const ziCeruta = isUsableDate
      ? zile.find((zi) => zi.date === requested) ?? null
      : null;
    // MED-MASTER-014: daca pacientul a cerut un oras, ziua principala este prima zi cu locuri
    // IN ACEL ORAS; alte orase nu se propun automat.
    const orasCerut = this.normalizeCityName(city ?? "");
    const ziOras =
      orasCerut === ""
        ? null
        : zile.find((zi) =>
            zi.slots.some((slot) => this.normalizeCityName(slot.location_city ?? "") === orasCerut),
          ) ?? null;
    const ziPrincipala = ziCeruta ?? ziOras ?? zile[0] ?? null;
    const oraCeruta = (fromTime ?? "").trim();
    const dupaOra = (slots: VoiceAvailabilitySlotDto[]): VoiceAvailabilitySlotDto[] =>
      oraCeruta === ""
        ? slots
        : slots.filter((slot) => String((slot as { start_time_label?: string }).start_time_label ?? "") >= oraCeruta);

    // MED-VOICE-AVAIL-003: aceeasi regula ca pe calea pe medic unic - primele 5 intervale libere
    // ale zilei se aleg INAINTE de filtrarea pe `from_time`; `from_time` doar verifica o ora in
    // acea lista (nu mai sare peste primele intervale).
    // Cand clientul a cerut un oras, orele din acel oras se pun primele: modelul citeste
    // lista de sus in jos si altfel ar propune o ora din alt oras.
    const orasNormalizat = this.normalizeCityName(city ?? "");
    // MED-MASTER-014: orasul cerut limiteaza lista principala de ore; alte orase se pot
    // propune doar ca alternative STRICT mai devreme (faster_alternatives), dupa acordul pacientului.
    const primeleZilei = (ziPrincipala === null ? [] : ziPrincipala.slots)
      .filter(
        (slot) => orasNormalizat === "" || this.normalizeCityName(slot.location_city ?? "") === orasNormalizat,
      )
      .slice(0, VOICE_AVAILABILITY_MAX_SLOTS);
    const slotsFinale = dupaOra(primeleZilei);
    const ancoraOras = slotsFinale[0];
    const fasterAlternatives: VoiceAvailabilityFasterAlternativeDto[] = [];

    if (ancoraOras !== undefined && orasNormalizat !== "") {
      const ancoraMs = Date.parse(ancoraOras.start_date_time);
      const ancoraDurata = Math.round((Date.parse(ancoraOras.end_date_time) - ancoraMs) / 60_000);
      const candidati = zile
        .flatMap((zi) => zi.slots.map((slot) => ({ zi, slot })))
        .filter((intrare) => {
          const startMs = Date.parse(intrare.slot.start_date_time);

          return (
            Number.isFinite(startMs) &&
            startMs < ancoraMs &&
            this.normalizeCityName(intrare.slot.location_city ?? "") !== orasNormalizat
          );
        })
        .map((intrare) => {
          const startMs = Date.parse(intrare.slot.start_date_time);
          const durata = Math.round((Date.parse(intrare.slot.end_date_time) - startMs) / 60_000);
          const slotExtins = intrare.slot as VoiceAvailabilitySlotDto & {
            spoken_date?: string | null;
            spoken_time?: string | null;
            start_time_label?: string | null;
          };

          return {
            city: intrare.slot.location_city ?? null,
            location_id: intrare.slot.location_id ?? null,
            doctor_id: Number(intrare.slot.doctor_id ?? 0),
            date: intrare.zi.date,
            spoken_date: slotExtins.spoken_date ?? intrare.zi.date,
            start_time_label: slotExtins.start_time_label ?? "",
            spoken_time: slotExtins.spoken_time ?? "",
            start_date_time: intrare.slot.start_date_time,
            duration_minutes: durata,
            start_ms: startMs,
            aceeasi_durata: durata === ancoraDurata,
          };
        })
        .sort(
          (left, right) =>
            left.start_ms - right.start_ms || Number(right.aceeasi_durata) - Number(left.aceeasi_durata),
        );
      const cuAceeasiDurata = candidati.filter((intrare) => intrare.aceeasi_durata);

      for (const intrare of (cuAceeasiDurata.length > 0 ? cuAceeasiDurata : candidati).slice(0, 3)) {
        fasterAlternatives.push({
          city: intrare.city,
          location_id: intrare.location_id,
          doctor_id: intrare.doctor_id,
          date: intrare.date,
          spoken_date: intrare.spoken_date,
          start_time_label: intrare.start_time_label,
          spoken_time: intrare.spoken_time,
          start_date_time: intrare.start_date_time,
          duration_minutes: intrare.duration_minutes,
        });
      }
    }    const alternativeDaysLocate = zile
      .filter((zi) => ziPrincipala === null || zi.date !== ziPrincipala.date)
      .slice(0, 2)
      .map((zi) => ({
        date: zi.date,
        date_label: String((zi.slots[0] as { spoken_date?: string }).spoken_date ?? zi.date),
        slots: dupaOra(zi.slots).slice(0, VOICE_AVAILABILITY_ALTERNATIVE_SLOTS),
      }))
      .filter((zi) => zi.slots.length > 0);

    const ziCerutaNormalizat = this.normalizeCityName(city ?? "");
    const zileOras: VoiceAvailabilityCityDayDto[] =
      ziCerutaNormalizat === ""
        ? []
        : zile
            .map((zi) => {
              const inOras = zi.slots.filter(
                (slot) => this.normalizeCityName(slot.location_city ?? "") === ziCerutaNormalizat,
              );

              return { zi, inOras };
            })
            .filter((intrare) => intrare.inOras.length > 0)
            .slice(0, 2)
            .map((intrare) => ({
              city: intrare.inOras[0].location_city ?? null,
              date: intrare.zi.date,
              spoken_date: String((intrare.inOras[0] as { spoken_date?: string }).spoken_date ?? intrare.zi.date),
              times: intrare.inOras
                .map((slot) => String((slot as { spoken_time?: string }).spoken_time ?? ""))
                .filter((ora) => ora !== "")
                .slice(0, 2),
              times_by_doctor: this.groupTimesByDoctor(intrare.inOras),
            }));

    // MED-MASTER-019: lista medicilor vine din catalog, nu din primele sloturi libere.
    const doctorOptions = this.buildDoctorOptions(clinicId, potriviti, zile, city ?? "");

    // MED-PROCTOHELP-009: programul recurent real, ca sa se poata separa "nu are program"
    // de "are program, dar nu are loc liber". O singura interogare pentru toti medicii.
    const programe = await this.voiceBookingRepository.listDoctorSchedules(
      clinicId,
      potriviti.map((medic) => medic.doctor_id),
    );
    const schedules: VoiceAvailabilityScheduleEntryDto[] = programe.map((intrare) => ({
      doctor_id: intrare.doctor_id,
      doctor_name:
        potriviti.find((medic) => medic.doctor_id === intrare.doctor_id)?.display_name ?? String(intrare.doctor_id),
      weekday: intrare.weekday,
      start_time: intrare.start_time,
      end_time: intrare.end_time,
      duration_minutes: intrare.duration_minutes,
      location_id: intrare.location_id,
      location_name: intrare.location_name,
      city: intrare.city,
      // MED-SCHED-REC-001: programul recurent are acum si intervalul lui (saptamanal / la N
      // saptamani / lunar), ca agentul sa nu spuna „in fiecare luni” cand medicul vine doar
      // din 2 in 2 saptamani.
      recurrence_weeks: intrare.recurrence_weeks,
      recurrence_anchor_date: intrare.recurrence_anchor_date,
      recurrence_month_week: intrare.recurrence_month_week,
      recurrence_ro: describeScheduleRecurrenceRo(intrare),
    }));
    const orasCerutNormalizat = this.normalizeCityName(city ?? "");
    const existaOrasulInClinica =
      orasCerutNormalizat === ""
        ? true
        : locations.some((locatie) => this.normalizeCityName(locatie.city ?? "") === orasCerutNormalizat);
    const doctorOptionsCuMotiv = doctorOptions.map((optiune) => {
      if (optiune.available) {
        return optiune;
      }

      // PROCTOHELP-011: "nu pot verifica" nu este "nu are program" si nici "nu are locuri".
      if (statusCalendar.get(optiune.doctor_id) === "unavailable") {
        return {
          ...optiune,
          note_ro:
            "Calendarul extern al medicului nu a putut fi citit acum; disponibilitatea nu poate fi confirmata.",
        };
      }

      return { ...optiune, note_ro: this.describeUnavailableDoctor(programe, optiune.doctor_id, city ?? "") };
    });

    const calendar: VoiceAvailabilityCalendarDayDto[] = zile.map((zi) => ({
      date: zi.date,
      spoken_date: String((zi.slots[0] as { spoken_date?: string }).spoken_date ?? zi.date),
      weekday: isoWeekdayOfDate(zi.date) ?? 0,
      times: zi.slots
        .map((slot) => String((slot as { spoken_time?: string }).spoken_time ?? ""))
        .filter((ora) => ora !== "")
        .slice(0, 2),
      cities: [
        ...new Set(
          zi.slots
            .map((slot) => (slot.location_city ?? "").trim())
            .filter((oras) => oras !== ""),
        ),
      ],
      // MED-PROCTOHELP-009: aceeasi zi poate avea mai multi medici; orele se atribuie explicit.
      times_by_doctor: this.groupTimesByDoctor(zi.slots),
      // MED-VOICE-CALENDAR-002: orele pe oras (Craiova si Targu Jiu pot fi in aceeasi zi).
      times_by_city: [...new Set(zi.slots.map((slot) => (slot.location_city ?? "").trim()))]
        .filter((oras) => oras !== "")
        .map((oras) => ({
          city: oras,
          times: zi.slots
            .filter((slot) => (slot.location_city ?? "").trim() === oras)
            .map((slot) => String((slot as { spoken_time?: string }).spoken_time ?? ""))
            .filter((ora) => ora !== "")
            .slice(0, 2),
        })),
    }));

    const rezultat: VoiceAvailabilityResponseDto = {
      clinic_id: clinicId,
      doctor_id: null,
      specialization: ceruta === "" ? null : potriviti[0].specialization_name,
      doctors_checked: potriviti.length,
      date: ziPrincipala?.date ?? (requestedHasValidFormat ? requested : todayIso),
      timezone,
      weekday: isoWeekdayOfDate(ziPrincipala?.date ?? (requestedHasValidFormat ? requested : todayIso)) ?? 0,
      duration_minutes: 0,
      location_id: locationId,
      slots: slotsFinale,
      requested_date: requested === "" ? null : requested,
      matched_date: ziPrincipala?.date ?? null,
      schedules,
      requested_city_status:
        city === null || city.trim() === ""
          ? null
          : zileOras.length > 0
            ? "are_locuri"
            : existaOrasulInClinica
              ? "fara_locuri_libere"
              : "nu_exista_locatie_in_oras",
      from_time: oraCeruta === "" ? null : oraCeruta,
      note_ro: [...statusCalendar.values()].includes("unavailable")
        ? CALENDAR_UNAVAILABLE_NOTE
        : !requestedHasValidFormat && requested !== ""
        ? "Data ceruta nu are formatul corect (YYYY-MM-DD)."
        : requestedIsPast
          ? `Data ceruta (${requested}) a trecut.`
          : requestedIsBeyondHorizon
            ? `Data ceruta (${requested}) este peste orizontul de programare de ${VOICE_AVAILABILITY_MAX_ADVANCE_DAYS} zile.`
            : slotsFinale.length === 0 && alternativeDaysLocate.length > 0 && (city ?? "").trim() === ""
              ? `Ziua ceruta nu are intervale libere${oraCeruta === "" ? "" : ` dupa ora ${oraCeruta}`}. Zile cu locuri: ${alternativeDaysLocate
                  .map((zi) => zi.date_label)
                  .join("; ")}.`
              : slotsFinale.length === 0 && isUsableDate
                ? "Ziua ceruta nu are intervale libere si nu am gasit zile apropiate cu locuri."
                : null,
      alternative_days: alternativeDaysLocate,
      availability_by_city: this.buildAvailabilityByCity(slotsFinale, alternativeDaysLocate),
      faster_alternatives: fasterAlternatives,
      doctor_options: doctorOptionsCuMotiv,
      calendar_status: [...statusCalendar.values()].includes("unavailable")
        ? "unavailable"
        : [...statusCalendar.values()].includes("ok")
          ? "ok"
          : "not_connected",
      calendar_unavailable_doctors: [...statusCalendar.entries()]
        .filter(([, status]) => status === "unavailable")
        .map(([doctorId]) => doctorId),
      requested_city: city === null || city.trim() === "" ? null : city,
      requested_city_days: zileOras,
      city_note_ro:
        city === null || city.trim() === ""
          ? null
          : zileOras.length === 0 && !existaOrasulInClinica
            ? `Clinica nu are locatie in ${city}. Consultatiile se tin in: ${[
                ...new Set(locations.map((locatie) => (locatie.city ?? locatie.name).trim())),
              ]
                .filter((nume) => nume !== "")
                .join(", ")}.`
            : zileOras.length === 0
            ? `In ${city} nu sunt intervale libere in zilele verificate.`
            : `In ${city} sunt locuri: ${zileOras.map((zi) => zi.spoken_date).join("; ")}.`,
      calendar,
    };

    return rezultat;
  }

  /**
   * PROCTOHELP-017: backendul este autoritatea. Fiecare raspuns primeste `conversation`:
   * medicul, zilele recurente, data si ora propuse, mesajul complet de rostit si pasul permis.
   */
  async getAvailability(
    clinicId: number,
    doctorId: number | null,
    date: string | null,
    locationId: number | null = null,
    fromTime: string | null = null,
    city: string | null = null,
    specialization: string | null = null,
    doctorName: string | null = null,
    weekday: number | null = null,
    dateRaw: string | null = null,
    dateInvalid = false,
  ): Promise<VoiceAvailabilityResponseDto> {
    const raspuns = await this.getAvailabilityCore(
      clinicId,
      doctorId,
      date,
      locationId,
      fromTime,
      city,
      specialization,
      doctorName,
      weekday,
      dateRaw,
      dateInvalid,
    );

    const cityProvided = (city ?? "").trim() !== "";
    const conversation = this.buildConversationReply(raspuns, cityProvided);

    // MED-VOICE-CITY-006: daca specialitatea ceruta exista intr-un singur oras, intrebarea
    // "in ce oras?" este inutila; raspunsul se recalculeaza direct pentru acel oras.
    if (conversation.status === "needs_city") {
      const oraseDisponibile = this.consultationCities(raspuns);

      if (oraseDisponibile.length === 1) {
        return this.getAvailability(
          clinicId,
          doctorId,
          date,
          locationId,
          fromTime,
          oraseDisponibile[0],
          specialization,
          doctorName,
          weekday,
          dateRaw,
          dateInvalid,
        );
      }
    }

    // MED-VOICE-CITY-005: cand lipseste orasul, raspunsul nu mai contine ore. In apelul din
    // 01.11 ora 14:34 modelul a rostit prima disponibilitate din raspunsul fara oras (sloturile
    // orasului implicit), desi regulamentul ii cerea sa ceara intai orasul.
    if (conversation.status === "needs_city") {
      return {
        ...raspuns,
        slots: [],
        alternative_days: [],
        calendar: [],
        faster_alternatives: [],
        availability_by_city: [],
        requested_city_days: [],
        doctor_options: (raspuns.doctor_options ?? []).map((optiune) => ({
          ...optiune,
          available: false,
          date: null,
          date_label: null,
          start_time_label: null,
          spoken_date: null,
          spoken_time: null,
          start_date_time: null,
          end_date_time: null,
          duration_minutes: null,
        })),
        conversation,
      };
    }

    return { ...raspuns, conversation };
  }

  private async getAvailabilityCore(
    clinicId: number,
    doctorId: number | null,
    date: string | null,
    locationId: number | null = null,
    fromTime: string | null = null,
    city: string | null = null,
    specialization: string | null = null,
    doctorName: string | null = null,
    weekday: number | null = null,
    dateRaw: string | null = null,
    dateInvalid = false,
  ): Promise<VoiceAvailabilityResponseDto> {
    const marcaInceput = Date.now();
    // MED-MASTER-019: numele cerut de pacient se rezolva in catalogul clinicii, iar un
    // doctor_id incompatibil cu specialitatea ceruta este refuzat explicit.
    // PROCTOHELP-010: memoizare valabila doar pentru aceasta cerere (nu se refoloseste intre apeluri).
    const cache = new AvailabilityRequestCache();
    const ceruta = (specialization ?? "").trim();
    const nume = (doctorName ?? "").trim();
    const rezolvat =
      nume !== "" || (doctorId !== null && ceruta !== "")
        ? await this.resolveRequestedDoctor(clinicId, doctorId, nume, ceruta, date, locationId, fromTime, city, cache)
        : null;

    if (rezolvat !== null && rezolvat.raspuns !== null) {
      return rezolvat.raspuns;
    }

    const doctorIdEfectiv = rezolvat === null ? doctorId : rezolvat.doctor_id;

    // PROCTOHELP-010: o data imposibila nu devine tacit "prima zi libera". Se spune exact ce e greșit,
    // iar calendarul real rămane in raspuns ca agentul sa poata oferi zile reale, verificate.
    if (dateInvalid) {
      const baza =
        doctorIdEfectiv === null
          ? await this.getGroupAvailability(clinicId, null, locationId, fromTime, city, specialization, cache)
          : await this.getDoctorAvailability(clinicId, doctorIdEfectiv, null, locationId, fromTime, city, cache);

      return {
        ...baza,
        date_status: "invalid_format",
        requested_date: dateRaw,
        matched_date: null,
        slots: [],
        alternative_days: [],
        requested_city_days: [],
        faster_alternatives: [],
        city_note_ro: null,
        note_ro: `Data ceruta${dateRaw === null ? "" : ` (${dateRaw})`} nu este o data calendaristica valida. Formatul corect este YYYY-MM-DD.`,
      } as VoiceAvailabilityResponseDto;
    }

    // PROCTOHELP-010: preferinta de zi a saptamanii se rezolva integral in backend.
    // PROCTOHELP-012: medicul ales primeste intr-un singur raspuns zilele recurente si prima ora libera
    // din fiecare. Se calculeaza doar pentru medicul ales, ca sa nu creasca numarul de interogari.
    if (weekday === null && doctorIdEfectiv !== null) {
      const marcaBaza = Date.now();
      const bazaMedic = await this.getDoctorAvailability(
        clinicId,
        doctorIdEfectiv,
        date,
        locationId,
        fromTime,
        city,
        cache,
      );
      const marcaZile = Date.now();
      // MED-VOICE-LAT-008: verificarea tintita (zi + ora ceruta) NU mai scaneaza zilele
      // recurente. Scanarea face pana la 105 interogari de zi si adauga ~10 s la fiecare apel
      // (masurat 06.11.2026, 20:43: baza zilei 11 ms, scanarea 10.391 ms).
      // Agentul primeste orele zilei cerute; daca vrea alte zile, cheama unealta fara ora.
      const zile =
        fromTime !== null && date !== null
          ? { days: [] as VoiceAvailabilityDoctorDayDto[], calendarUnavailable: false }
          : await this.buildDoctorDays(
              clinicId,
              doctorIdEfectiv,
              String(bazaMedic.doctor_name ?? doctorIdEfectiv),
              city,
              locationId,
              fromTime,
              cache,
            );

      // MED-VOICE-TIMING-001: se jurnalizeaza DOAR cererile lente (> 1,5 s), ca sa stim
      // exact unde se duc secundele: baza zilei cerute sau scanarea zilelor recurente.
      const totalMs = Date.now() - marcaInceput;
      if (totalMs > 1500) {
        console.log(
          JSON.stringify({
            tag: "MED-VOICE-TIMING",
            faza: "getAvailabilityCore",
            clinic_id: clinicId,
            doctor_id: doctorIdEfectiv,
            from_time: fromTime,
            date,
            baza_ms: marcaZile - marcaBaza,
            zile_ms: Date.now() - marcaZile,
            total_ms: totalMs,
            zile_gasite: zile.days.length,
          }),
        );
      }

      if (zile.calendarUnavailable) {
        return {
          ...bazaMedic,
          slots: [],
          doctor_days: [],
          calendar_status: "unavailable",
          calendar_unavailable_doctors: [doctorIdEfectiv],
          note_ro:
            CALENDAR_UNAVAILABLE_NOTE,
        } as VoiceAvailabilityResponseDto;
      }

      return { ...bazaMedic, doctor_days: zile.days } as VoiceAvailabilityResponseDto;
    }

    if (weekday !== null) {
      return this.buildWeekdayResponse(
        clinicId,
        doctorIdEfectiv,
        weekday,
        locationId,
        fromTime,
        city,
        specialization,
        date,
        cache,
      );
    }

    // MED-VOICE-DOC-002: fara doctor_id se intreaba toti medicii specialitatii.
    if (doctorIdEfectiv === null) {
      return this.getGroupAvailability(clinicId, date, locationId, fromTime, city, specialization, cache);
    }

    try {
      return await this.getDoctorAvailability(clinicId, doctorIdEfectiv, date, locationId, fromTime, city, cache);
    } catch (error) {
      // MED-VOICE-DOC-003: daca medicul cerut nu exista in clinica, modelul primea un 404 si il
      // traducea prin "nu are locuri", apoi inventa alt oras. Aici primeste un raspuns clar.
      if (error instanceof AppException && error.errorCode === "FK_NOT_FOUND") {
        const timezone = await this.availabilityService.getClinicTimezone(clinicId);

        return {
          clinic_id: clinicId,
          doctor_id: null,
          specialization: null,
          doctors_checked: 0,
          date: toLocalIsoDate(Date.now(), timezone),
          timezone,
          weekday: 0,
          duration_minutes: 0,
          location_id: locationId,
          slots: [],
          note_ro: "Medicul cerut nu exista in clinica. Alege un medic din spoken_doctors_by_city.",
        } as VoiceAvailabilityResponseDto;
      }

      throw error;
    }
  }

  /**
   * MED-MASTER-019: rezolva un nume de medic in catalogul clinicii si refuza un doctor_id care
   * nu face parte din specialitatea ceruta. Cand raspunsul nu poate fi folosit, intoarce
   * varianta explicita pentru agent, impreuna cu medicii eligibili.
   */
  private async resolveRequestedDoctor(
    clinicId: number,
    doctorId: number | null,
    nume: string,
    specialization: string,
    date: string | null,
    locationId: number | null,
    fromTime: string | null,
    city: string | null,
      cache?: AvailabilityRequestCache,
  ): Promise<{ doctor_id: number | null; raspuns: VoiceAvailabilityResponseDto | null }> {
    const medici = await this.voiceBookingRepository.listDoctors(clinicId);
    const specialitate = specialization === "" ? null : specialization;

    if (nume !== "") {
      const dupaNume = this.matchDoctorsByName(medici, nume);
      // PROCTOHELP-016: numele se rezolva intre medicii eligibili pentru specialitatea ceruta
      // (ex. "Dudu" + Proctologie => doar Catalin Dudu, nu si Oana Dudu din alta specialitate).
      const dupaSpecialitate =
        specialitate === null
          ? dupaNume
          : dupaNume.filter((medic) => this.matchesSpecialization(specialitate, medic.specialization_name));
      const potriviti = dupaSpecialitate.length > 0 ? dupaSpecialitate : dupaNume;

      if (potriviti.length === 0) {
        return {
          doctor_id: null,
          raspuns: await this.buildDoctorClarification(
            clinicId,
            date,
            locationId,
            fromTime,
            city,
            specialitate,
            `Nu avem medic cu numele ${nume} in clinica.`,
            { requested_name: nume, status: "not_found", doctor_id: null, candidates: [] },
           cache),
        };
      }

      if (potriviti.length > 1) {
        return {
          doctor_id: null,
          raspuns: await this.buildDoctorClarification(
            clinicId,
            date,
            locationId,
            fromTime,
            city,
            specialitate,
            `Numele ${nume} se potriveste la ${potriviti.length} medici: ${potriviti
              .map((medic) => medic.display_name)
              .join(", ")}. Cere clarificarea.`,
            {
              requested_name: nume,
              status: "ambiguous",
              doctor_id: null,
              candidates: potriviti.map((medic) => medic.display_name),
            },
           cache),
        };
      }

      return { doctor_id: potriviti[0].doctor_id, raspuns: null };
    }

    if (doctorId === null || specialization === "") {
      return { doctor_id: doctorId, raspuns: null };
    }

    const medic = medici.find((intrare) => intrare.doctor_id === doctorId);

    if (medic === undefined || this.matchesSpecialization(specialization, medic.specialization_name)) {
      return { doctor_id: doctorId, raspuns: null };
    }

    return {
      doctor_id: null,
      raspuns: await this.buildDoctorClarification(
        clinicId,
        date,
        locationId,
        fromTime,
        city,
        specialization,
        `doctor_id ${doctorId} (${medic.display_name}) nu face parte din specialitatea ${specialization}; orele din raspuns sunt ale medicilor eligibili.`,
        {
          requested_name: medic.display_name,
          status: "specialization_mismatch",
          doctor_id: null,
          candidates: [medic.display_name],
        },
       cache),
    };
  }

  /**
   * PROCTOHELP-017: construieste oferta canonica pentru voce. Aici se muta deciziile care inainte
   * cadeau pe LLM: ce medic, ce zile recurente, ce data si ora se propun si ce pas urmeaza.
   */
  /**
   * MED-VOICE-CITY-004: orasele in care medicii verificati au program, asa cum vin din
   * `schedules`. Se foloseste cand pacientul nu a spus orasul, ca sa il intrebam corect.
   */
  private consultationCities(raspuns: VoiceAvailabilityResponseDto): string[] {
    const vazute = new Set<string>();
    const rezultat: string[] = [];

    for (const program of raspuns.schedules ?? []) {
      const oras = (program.city ?? "").trim();
      const cheie = this.normalizeCityName(oras);

      if (cheie === "" || vazute.has(cheie)) {
        continue;
      }

      vazute.add(cheie);
      rezultat.push(oras);
    }

    return rezultat;
  }

  /**
   * MED-VOICE-CITY-003: medicii oferiti sunt doar cei care au program in orasul cerut.
   * Filtrare pe date (schedules), fara nicio regula pentru un medic anume.
   */
  private doctorsConsultingInCity(
    optiuni: VoiceAvailabilityDoctorOptionDto[],
    raspuns: VoiceAvailabilityResponseDto,
  ): VoiceAvailabilityDoctorOptionDto[] {
    const oras = this.normalizeCityName(raspuns.requested_city ?? "");

    if (oras === "") {
      return optiuni;
    }

    const idsCuProgram = new Set<number>();

    for (const program of raspuns.schedules ?? []) {
      if (this.normalizeCityName(program.city ?? "") === oras) {
        idsCuProgram.add(program.doctor_id);
      }
    }

    // Fara informatii de program nu filtram: preferam o lista mai larga decat una gresit de scurta.
    if (idsCuProgram.size === 0) {
      return optiuni;
    }

    const rezultat = optiuni.filter(
      (optiune) => optiune.available || idsCuProgram.has(optiune.doctor_id),
    );

    return rezultat.length > 0 ? rezultat : optiuni;
  }

  private buildConversationReply(
    raspuns: VoiceAvailabilityResponseDto,
    cityProvided = true,
  ): VoiceAvailabilityConversationDto {
    const oras = raspuns.requested_city ?? raspuns.slots[0]?.location_city ?? null;
    const numeMedic = raspuns.doctor_name ?? null;
    const doctorId = raspuns.doctor_id ?? null;
    const baza = {
      doctor_id: doctorId,
      doctor_name: numeMedic,
      city: oras,
      weekdays: [] as Array<{ weekday: number; weekday_name: string }>,
      proposal: null,
    };

    if (raspuns.calendar_status === "unavailable") {
      return {
        ...baza,
        status: "technical_error",
        next_action: "none",
        message_ro:
          "Nu pot verifica acum disponibilitatea în sistem. Vă rog să sunați la recepție și vă ajutăm imediat.",
      };
    }

    const rezolvare = raspuns.doctor_name_resolution;

    if (rezolvare !== null && rezolvare !== undefined && rezolvare.status !== "resolved") {
      const lista = rezolvare.candidates.join(", ");
      const optiuni = raspuns.doctor_options ?? [];
      const specialitati = new Set<string>();
      const variante = rezolvare.candidates.map((nume) => {
        const specialitate = optiuni.find((optiune) => optiune.doctor_name === nume)?.specialization ?? "";

        if (specialitate !== "") {
          specialitati.add(specialitate);
        }

        return specialitate === "" ? nume : `${nume} la ${specialitate}`;
      });
      const enumerare =
        specialitati.size === 1
          ? `${this.joinSpokenList(rezolvare.candidates, "sau")} la ${[...specialitati][0]}`
          : this.joinSpokenList(variante, "sau");
      const mesaj =
        rezolvare.status === "ambiguous"
          ? `Avem ${enumerare}. Pe care îl doriți?`
          : rezolvare.status === "specialization_mismatch"
            ? `Medicul ${lista} nu face parte din specialitatea cerută. Vă pot oferi medicii eligibili din această specialitate.`
            : `Nu avem medic cu numele ${rezolvare.requested_name}.`;

      return { ...baza, status: "needs_clarification", next_action: "clarify_doctor", message_ro: mesaj };
    }

    if (raspuns.date_status === "invalid_format") {
      return {
        ...baza,
        status: "needs_clarification",
        next_action: "clarify_date",
        message_ro: "Nu am înțeles data. Îmi spuneți, vă rog, ziua și luna dorite?",
      };
    }

    // MED-VOICE-CITY-004: daca pacientul nu a spus orasul, oferta nu are voie sa presupuna
    // unul (inainte raspunsul intrind pe Craiova si agentul oferea medici din Craiova).
    if (!cityProvided && doctorId === null) {
      const orase = this.consultationCities(raspuns);

      return {
        ...baza,
        city: null,
        status: "needs_city",
        next_action: "ask_city",
        message_ro:
          orase.length > 0
            ? `În ce oraș doriți programarea? Avem consultații în ${this.joinSpokenList(orase)}.`
            : "În ce oraș doriți programarea?",
      };
    }

    const primaZi = raspuns.first_free_on_weekday ?? null;

    if (primaZi !== null && primaZi !== undefined) {
      const zile = raspuns.doctor_days ?? [];
      const recurente = zile
        .filter((zi) => zi.doctor_id === primaZi.doctor_id)
        .map((zi) => ({ weekday: zi.weekday, weekday_name: zi.weekday_name }));
      const ziGasita = zile.find((zi) => zi.date === primaZi.date && zi.doctor_id === primaZi.doctor_id);
      const numeZi =
        ZILE_SAPTAMANA_VORBITE[raspuns.weekday_requested ?? ziGasita?.weekday ?? 0] ?? ziGasita?.weekday_name ?? "ziua cerută";

      return {
        ...baza,
        status: "weekday_offer",
        next_action: "accept_offer",
        weekdays: recurente,
        proposal: {
          doctor_id: primaZi.doctor_id,
          doctor_name: primaZi.doctor_name,
          city: primaZi.city ?? oras,
          date: primaZi.date,
          start_time_label: primaZi.start_time_label,
          spoken_date: primaZi.spoken_date,
          spoken_time: primaZi.spoken_time,
          duration_minutes: primaZi.duration_minutes,
        },
        message_ro: `Prima ${numeZi} liberă pentru doctorul ${primaZi.doctor_name} în ${primaZi.city ?? oras} este ${primaZi.spoken_date}, la ${primaZi.spoken_time}. Vi se potrivește?`,
        message_ro_short: `Prima ${numeZi} liberă în ${primaZi.city ?? oras} este ${primaZi.spoken_date}, la ${primaZi.spoken_time}. Vi se potrivește?`,
      };
    }

    const sloturi = raspuns.slots ?? [];
    const dataCeruta = raspuns.requested_date ?? null;
    const dataExactaCuLocuri =
      dataCeruta !== null && sloturi.length > 0 && (raspuns.matched_date ?? null) === dataCeruta;

    // PROCTOHELP-017: cand pacientul a ales deja o data exacta, oferta este pe orele acelei date,
    // nu pe zilele recurente ale medicului.
    if (dataExactaCuLocuri) {
      const primeleOre = sloturi.slice(0, 2);
      const ore = this.joinSpokenList(primeleOre.map((slot) => slot.spoken_time ?? slot.start_date_time));
      const primul = primeleOre[0];

      return {
        ...baza,
        status: "times_offer",
        next_action: "choose_time",
        proposal: {
          doctor_id: primul.doctor_id ?? doctorId ?? 0,
          doctor_name: primul.doctor_name ?? numeMedic ?? "",
          city: primul.location_city ?? oras,
          date: dataCeruta,
          start_time_label: primul.start_time_label ?? primul.start_date_time,
          spoken_date: primul.spoken_date ?? dataCeruta,
          spoken_time: primul.spoken_time ?? primul.start_date_time,
          duration_minutes: raspuns.duration_minutes,
        },
        message_ro: `Doctorul ${primul.doctor_name ?? numeMedic ?? ""} are locuri libere ${primul.spoken_date ?? dataCeruta}, la ${ore}, în ${primul.location_city ?? oras ?? ""}. Care oră este mai potrivită pentru dumneavoastră?`,
        message_ro_short: `Sunt locuri libere ${primul.spoken_date ?? dataCeruta}, la ${ore}, în ${primul.location_city ?? oras ?? ""}. Care oră este mai potrivită pentru dumneavoastră?`,
      };
    }

    const zileDoctor = raspuns.doctor_days ?? [];

    if (doctorId !== null && zileDoctor.length > 0) {
      const prima = zileDoctor[0];
      const recurente: Array<{ weekday: number; weekday_name: string }> = [];

      for (const zi of zileDoctor) {
        if (!recurente.some((intrare) => intrare.weekday === zi.weekday)) {
          recurente.push({ weekday: zi.weekday, weekday_name: zi.weekday_name });
        }
      }

      const numeZile = this.joinSpokenList(recurente.map((zi) => ZILE_SAPTAMANA_VORBITE[zi.weekday] ?? zi.weekday_name));
      const alternative = recurente
        .slice(1)
        .map((zi) => ZILE_SAPTAMANA_VORBITE[zi.weekday] ?? zi.weekday_name);
      const intrebare =
        alternative.length === 0
          ? " Vi se potrivește?"
          : ` Preferați această variantă sau ${this.joinSpokenList(alternative)}?`;

      return {
        ...baza,
        status: "doctor_offer",
        next_action: "accept_offer",
        weekdays: recurente,
        proposal: {
          doctor_id: prima.doctor_id,
          doctor_name: prima.doctor_name,
          city: prima.city ?? oras,
          date: prima.date,
          start_time_label: prima.start_time_label,
          spoken_date: prima.spoken_date,
          spoken_time: prima.spoken_time,
          duration_minutes: prima.duration_minutes,
        },
        message_ro: `Doctorul ${prima.doctor_name} consultă în ${prima.city ?? oras} ${numeZile}. Prima disponibilitate este ${prima.spoken_date}, la ${prima.spoken_time}.${intrebare}`,
        message_ro_short: `Consultațiile sunt în ${prima.city ?? oras} ${numeZile}. Prima disponibilitate este ${prima.spoken_date}, la ${prima.spoken_time}.${intrebare}`,
      };
    }

    const optiuni = raspuns.doctor_options ?? [];

    if (doctorId === null && optiuni.length > 0) {
      // MED-VOICE-CITY-003: se ofera doar medicii care au program in orasul cerut; inainte
      // erau enumerati toti medicii specialitatii (ex. toti cei trei pentru Targu Jiu,
      // desi acolo consulta doar unul).
      const lista = this.doctorsConsultingInCity(optiuni, raspuns);
      const numeMedici = this.joinSpokenList(lista.map((optiune) => optiune.doctor_name));
      const orasVorbit = oras ?? "clinică";

      return {
        ...baza,
        status: "doctors_list",
        next_action: "choose_doctor",
        message_ro:
          lista.length === 1
            ? `În ${orasVorbit} vă poate consulta ${numeMedici}. Doriți prima disponibilitate?`
            : `În ${orasVorbit} vă pot consulta ${numeMedici}. Aveți un medic preferat sau doriți prima disponibilitate?`,
      };
    }

    if (sloturi.length > 0) {
      const primele = sloturi.slice(0, 2);
      const ore = this.joinSpokenList(primele.map((slot) => slot.spoken_time ?? slot.start_date_time));
      const vineri = primele[0];

      return {
        ...baza,
        status: "times_offer",
        next_action: "choose_time",
        proposal: {
          doctor_id: vineri.doctor_id ?? doctorId ?? 0,
          doctor_name: vineri.doctor_name ?? numeMedic ?? "",
          city: vineri.location_city ?? oras,
          date: vineri.date_label ?? vineri.start_date_time,
          start_time_label: vineri.start_time_label ?? vineri.start_date_time,
          spoken_date: vineri.spoken_date ?? vineri.start_date_time,
          spoken_time: vineri.spoken_time ?? vineri.start_date_time,
          duration_minutes: raspuns.duration_minutes,
        },
        message_ro: `Doctorul ${vineri.doctor_name ?? numeMedic ?? ""} are locuri libere ${vineri.spoken_date ?? vineri.start_date_time}, la ${ore}, în ${vineri.location_city ?? oras ?? ""}. Care oră este mai potrivită pentru dumneavoastră?`,
        message_ro_short: `Sunt locuri libere ${vineri.spoken_date ?? vineri.start_date_time}, la ${ore}, în ${vineri.location_city ?? oras ?? ""}. Care oră este mai potrivită pentru dumneavoastră?`,
      };
    }

    return {
      ...baza,
      status: "no_slots",
      next_action: "choose_other_date",
      message_ro:
        raspuns.note_ro !== null && raspuns.note_ro !== undefined && raspuns.note_ro !== ""
          ? raspuns.note_ro
          : "Nu sunt locuri libere în intervalul verificat.",
    };
  }

  /** PROCTOHELP-017: enumerare vorbita corecta ("marți și vineri", "luni, marți și vineri"). */
  private joinSpokenList(valori: string[], separator = "și"): string {
    const curatate = valori.filter((valoare) => valoare !== "" && valoare !== null && valoare !== undefined);

    if (curatate.length === 0) {
      return "";
    }

    if (curatate.length === 1) {
      return curatate[0];
    }

    return `${curatate.slice(0, -1).join(", ")} ${separator} ${curatate[curatate.length - 1]}`;
  }

  /** MED-MASTER-019: potrivire pe nume fara diacritice ("lazar" -> "Lazar Marius Cosmin"). */
  private matchDoctorsByName(
    medici: Array<{ doctor_id: number; display_name: string; specialization_name: string }>,
    nume: string,
  ): Array<{ doctor_id: number; display_name: string; specialization_name: string }> {
    const cerut = this.normalizeCityName(nume);

    if (cerut === "") {
      return [];
    }

    const exacte = medici.filter((medic) => this.normalizeCityName(medic.display_name) === cerut);

    if (exacte.length > 0) {
      return exacte;
    }

    const cuvinte = cerut.split(" ").filter((cuvant) => cuvant.length > 1);

    if (cuvinte.length === 0) {
      return [];
    }

    return medici.filter((medic) => {
      const numeMedic = ` ${this.normalizeCityName(medic.display_name)} `;

      return cuvinte.every((cuvant) => numeMedic.includes(` ${cuvant}`));
    });
  }

  /** Raspuns explicit cand numele sau doctor_id nu pot fi folosite: medicii eligibili raman in lista. */
  private async buildDoctorClarification(
    clinicId: number,
    date: string | null,
    locationId: number | null,
    fromTime: string | null,
    city: string | null,
    specialization: string | null,
    noteRo: string,
    rezolutie: NonNullable<VoiceAvailabilityResponseDto["doctor_name_resolution"]>,
      cache?: AvailabilityRequestCache,
  ): Promise<VoiceAvailabilityResponseDto> {
    const baza = await this.getGroupAvailability(clinicId, date, locationId, fromTime, city, specialization, cache);
    const candidati = rezolutie.status === "ambiguous" ? new Set(rezolutie.candidates) : null;

    return {
      ...baza,
      doctor_id: null,
      note_ro: noteRo,
      slots: candidati === null ? baza.slots : [],
      doctor_options:
        candidati === null
          ? baza.doctor_options
          : (baza.doctor_options ?? []).filter((optiune) => candidati.has(optiune.doctor_name)),
      doctor_name_resolution: rezolutie,
    } as VoiceAvailabilityResponseDto;
  }

  /**
   * PROCTOHELP-010: cauta prima disponibilitate care respecta ziua saptamanii ceruta.
   * Se bazeaza pe programul recurent (doctor_schedules) si verifica doar aparitiile acelei zile,
   * cronologic, in orizontul maxim configurat. Rezultatul este determinist si gata de rostit.
   */
  private async buildWeekdayResponse(
    clinicId: number,
    doctorId: number | null,
    weekday: number,
    locationId: number | null,
    fromTime: string | null,
    city: string | null,
    specialization: string | null,
    date: string | null,
    cache: AvailabilityRequestCache,
  ): Promise<VoiceAvailabilityResponseDto> {
    // PROCTOHELP-010: garda pentru apeluri directe (validatorul acopera doar HTTP).
    if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7) {
      throw new AppException(
        400,
        "VALIDATION_ERROR",
        "Campul weekday trebuie sa fie un numar intre 1 (luni) si 7 (duminica).",
        [],
      );
    }

    const baza =
      doctorId === null
        ? await this.getGroupAvailability(clinicId, date, locationId, fromTime, city, specialization, cache)
        : await this.getDoctorAvailability(clinicId, doctorId, date, locationId, fromTime, city, cache);

    const medici =
      doctorId === null
        ? (baza.doctor_options ?? []).map((optiune) => ({
            doctor_id: optiune.doctor_id,
            display_name: optiune.doctor_name,
          }))
        : [{ doctor_id: doctorId, display_name: String(baza.doctor_name ?? doctorId) }];
    const programe =
      baza.schedules !== undefined && baza.schedules.length > 0
        ? baza.schedules
        : await this.voiceBookingRepository.listDoctorSchedules(
            clinicId,
            medici.map((medic) => medic.doctor_id),
          );
    const oras = this.normalizeCityName(city ?? "");
    const mediciCuZiua = medici.filter((medic) =>
      programe.some(
        (intrare) =>
          intrare.doctor_id === medic.doctor_id &&
          intrare.weekday === weekday &&
          (oras === "" || this.normalizeCityName(intrare.city ?? "") === oras),
      ),
    );
    if (baza.calendar_status === "unavailable") {
      return {
        ...baza,
        weekday_requested: weekday,
        weekday_status: "eroare_tehnica",
        first_free_on_weekday: null,
        weekday_search: { weekday, from_date: baza.date ?? "", to_date: baza.date ?? "", occurrences_checked: 0, skipped_dates: [] },
        slots: [],
        matched_date: null,
        note_ro:
          CALENDAR_UNAVAILABLE_NOTE,
      } as VoiceAvailabilityResponseDto;
    }

    const timezone = baza.timezone;
    const todayIso = toLocalIsoDate(Date.now(), timezone);
    const limitaIso = toLocalIsoDate(
      Date.now() + VOICE_AVAILABILITY_MAX_ADVANCE_DAYS * 24 * 60 * 60 * 1000,
      timezone,
    );
    const adaugaZile = (iso: string, zile: number): string =>
      new Date(Date.parse(`${iso}T00:00:00Z`) + zile * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    // PROCTOHELP-012: daca primim o data, cautarea continua STRICT dupa ea ("alta vineri"),
    // ca sa nu propunem aceeasi zi de doua ori.
    let primaAparitie = date !== null && date >= todayIso ? adaugaZile(date, 1) : todayIso;

    while (isoWeekdayOfDate(primaAparitie) !== weekday) {
      primaAparitie = adaugaZile(primaAparitie, 1);
    }

    const ziRostita = ZILE_SAPTAMANA_RO[weekday] ?? `ziua ${weekday}`;

    if (mediciCuZiua.length === 0) {
      return {
        ...baza,
        weekday_requested: weekday,
        weekday_status: "nu_are_program_in_ziua_ceruta",
        first_free_on_weekday: null,
        weekday_search: {
          weekday,
          from_date: primaAparitie,
          to_date: limitaIso,
          occurrences_checked: 0,
          skipped_dates: [],
        },
        slots: [],
        matched_date: null,
        note_ro:
          doctorId === null
            ? `Niciun medic nu are program ${ziRostita}${oras === "" ? "" : ` in ${city}`}.`
            : `Medicul nu are program ${ziRostita}${oras === "" ? "" : ` in ${city}`}.`,
      } as VoiceAvailabilityResponseDto;
    }

    const sarite: string[] = [];
    let verificate = 0;

    for (
      let cursor = primaAparitie;
      cursor <= limitaIso && verificate < VOICE_AVAILABILITY_WEEKDAY_MAX_OCCURRENCES;
      cursor = adaugaZile(cursor, 7), verificate += 1
    ) {
      for (const medic of mediciCuZiua) {
        let rezultat;

        try {
          rezultat = await this.availabilityService.listSlots(
            clinicId,
            medic.doctor_id,
            cursor,
            locationId,
            VOICE_AVAILABILITY_MAX_SLOTS,
            VOICE_BOOKING_MIN_LEAD_MINUTES,
            cache,
          );
        } catch {
          return {
            ...baza,
            calendar_status: "unavailable",
            calendar_unavailable_doctors: medici.map((medic) => medic.doctor_id),
            weekday_requested: weekday,
            weekday_status: "eroare_tehnica",
            first_free_on_weekday: null,
            weekday_search: {
              weekday,
              from_date: primaAparitie,
              to_date: limitaIso,
              occurrences_checked: verificate,
              skipped_dates: sarite,
            },
            slots: [],
            matched_date: null,
            note_ro: "Nu am putut verifica disponibilitatea acum. Este o eroare tehnica, nu lipsa locurilor.",
          } as VoiceAvailabilityResponseDto;
        }

        // PROCTOHELP-011: in timpul cautarii pe zi, un calendar neverificabil opreste cautarea
        // cu stare tehnica (nu se raporteaza "fara locuri").
        if (rezultat.calendar_status === "unavailable") {
          return {
            ...baza,
            calendar_status: "unavailable",
            calendar_unavailable_doctors: medici.map((medic) => medic.doctor_id),
            weekday_requested: weekday,
            weekday_status: "eroare_tehnica",
            first_free_on_weekday: null,
            weekday_search: {
              weekday,
              from_date: primaAparitie,
              to_date: limitaIso,
              occurrences_checked: verificate,
              skipped_dates: sarite,
            },
            slots: [],
            matched_date: null,
            note_ro:
              CALENDAR_UNAVAILABLE_NOTE,
          } as VoiceAvailabilityResponseDto;
        }

        if (rezultat.slots.length === 0) {
          continue;
        }

        const etichetate = await this.withLocationLabels(clinicId, rezultat.slots);
        const candidati = etichetate
          .filter((slot) => oras === "" || this.normalizeCityName(slot.location_city ?? "") === oras)
          .filter((slot) => fromTime === null || String((slot as { start_time_label?: string | null }).start_time_label ?? "") >= fromTime)
          .sort((stanga, dreapta) => stanga.start_date_time.localeCompare(dreapta.start_date_time));
        const ales = candidati[0];

        if (ales === undefined) {
          continue;
        }

        const startMs = Date.parse(ales.start_date_time);
        const endMs = Date.parse(ales.end_date_time);
        const extins = ales as VoiceAvailabilitySlotDto & {
          spoken_date?: string | null;
          spoken_time?: string | null;
          start_time_label?: string | null;
          location_name?: string | null;
        };
        const optiune: VoiceAvailabilityWeekdayOptionDto = {
          doctor_id: medic.doctor_id,
          doctor_name: medic.display_name,
          location_id: ales.location_id ?? null,
          location_name: extins.location_name ?? null,
          city: ales.location_city ?? null,
          date: cursor,
          spoken_date: extins.spoken_date ?? cursor,
          start_time_label: extins.start_time_label ?? "",
          spoken_time: extins.spoken_time ?? "",
          start_date_time: ales.start_date_time,
          end_date_time: ales.end_date_time,
          duration_minutes:
            Number.isFinite(startMs) && Number.isFinite(endMs) ? Math.round((endMs - startMs) / 60_000) : 0,
        };

        return {
          ...baza,
          weekday_requested: weekday,
          weekday_status: "are_locuri",
          first_free_on_weekday: optiune,
          weekday_search: {
            weekday,
            from_date: primaAparitie,
            to_date: limitaIso,
            occurrences_checked: verificate + 1,
            skipped_dates: sarite,
          },
          slots: this.labelSlotsForDoctor(candidati, medic),
          date: cursor,
          matched_date: cursor,
          weekday,
          note_ro: null,
        } as VoiceAvailabilityResponseDto;
      }

      sarite.push(cursor);
    }

    return {
      ...baza,
      weekday_requested: weekday,
      weekday_status: "fara_locuri_in_orizont",
      first_free_on_weekday: null,
      weekday_search: {
        weekday,
        from_date: primaAparitie,
        to_date: limitaIso,
        occurrences_checked: verificate,
        skipped_dates: sarite,
      },
      slots: [],
      matched_date: null,
      note_ro: `Are program ${ziRostita}${oras === "" ? "" : ` in ${city}`}, dar nu are locuri libere in urmatoarele ${VOICE_AVAILABILITY_MAX_ADVANCE_DAYS} zile (verificat ${primaAparitie} - ${limitaIso}).`,
    } as VoiceAvailabilityResponseDto;
  }

  /**
   * PROCTOHELP-012: pentru medicul ales, prima disponibilitate pe fiecare zi recurenta de consultatie
   * (in orasul cerut). Se calculeaza DOAR pentru medicul ales, ca raspunsul sa fie direct utilizabil.
   */
  private async buildDoctorDays(
    clinicId: number,
    doctorId: number,
    doctorName: string,
    city: string | null,
    locationId: number | null,
    fromTime: string | null,
    cache: AvailabilityRequestCache,
  ): Promise<{ days: VoiceAvailabilityDoctorDayDto[]; calendarUnavailable: boolean }> {
    const marcaZile = Date.now();
    let interogariZile = 0;
    const programe = await this.voiceBookingRepository.listDoctorSchedules(clinicId, [doctorId]);
    const oras = this.normalizeCityName(city ?? "");
    const zileRecurente = [
      ...new Set(
        programe
          .filter((intrare) => oras === "" || this.normalizeCityName(intrare.city ?? "") === oras)
          .map((intrare) => intrare.weekday),
      ),
    ].sort((stanga, dreapta) => stanga - dreapta);

    if (zileRecurente.length === 0) {
      return { days: [], calendarUnavailable: false };
    }

    const timezone = await this.availabilityService.getClinicTimezone(clinicId);
    const todayIso = toLocalIsoDate(Date.now(), timezone);
    const limitaIso = toLocalIsoDate(
      Date.now() + VOICE_AVAILABILITY_MAX_ADVANCE_DAYS * 24 * 60 * 60 * 1000,
      timezone,
    );
    const adaugaZile = (iso: string, zile: number): string =>
      new Date(Date.parse(`${iso}T00:00:00Z`) + zile * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const rezultate: VoiceAvailabilityDoctorDayDto[] = [];

    for (const ziRecurenta of zileRecurente) {
      let cursor = todayIso;

      while (isoWeekdayOfDate(cursor) !== ziRecurenta) {
        cursor = adaugaZile(cursor, 1);
      }

      for (
        let verificari = 0;
        cursor <= limitaIso && verificari < VOICE_AVAILABILITY_WEEKDAY_MAX_OCCURRENCES;
        cursor = adaugaZile(cursor, 7), verificari += 1
      ) {
        interogariZile += 1;
        const rezultat = await this.availabilityService.listSlots(
          clinicId,
          doctorId,
          cursor,
          locationId,
          VOICE_AVAILABILITY_MAX_SLOTS,
          VOICE_BOOKING_MIN_LEAD_MINUTES,
          cache,
        );

        // PROCTOHELP-011/012: calendar extern neverificabil -> nu raportam ore si nu mai scanam inutil.
        if (rezultat.calendar_status === "unavailable") {
          return { days: [], calendarUnavailable: true };
        }

        if (rezultat.slots.length === 0) {
          continue;
        }

        const etichetate = await this.withLocationLabels(clinicId, rezultat.slots);
        const candidati = etichetate
          .filter((slot) => oras === "" || this.normalizeCityName(slot.location_city ?? "") === oras)
          .filter(
            (slot) =>
              fromTime === null ||
              String((slot as { start_time_label?: string | null }).start_time_label ?? "") >= fromTime,
          )
          .sort((stanga, dreapta) => stanga.start_date_time.localeCompare(dreapta.start_date_time));
        const ales = candidati[0];

        if (ales === undefined) {
          continue;
        }

        const startMs = Date.parse(ales.start_date_time);
        const endMs = Date.parse(ales.end_date_time);
        const extins = ales as VoiceAvailabilitySlotDto & {
          spoken_date?: string | null;
          spoken_time?: string | null;
          start_time_label?: string | null;
          location_name?: string | null;
        };

        rezultate.push({
          doctor_id: doctorId,
          doctor_name: doctorName,
          weekday: ziRecurenta,
          weekday_name: ZILE_SAPTAMANA_RO[ziRecurenta] ?? String(ziRecurenta),
          location_id: ales.location_id ?? null,
          location_name: extins.location_name ?? null,
          city: ales.location_city ?? null,
          date: cursor,
          spoken_date: extins.spoken_date ?? cursor,
          start_time_label: extins.start_time_label ?? "",
          spoken_time: extins.spoken_time ?? "",
          start_date_time: ales.start_date_time,
          end_date_time: ales.end_date_time,
          duration_minutes:
            Number.isFinite(startMs) && Number.isFinite(endMs) ? Math.round((endMs - startMs) / 60_000) : 0,
        });
        break;
      }
    }

    // MED-VOICE-TIMING-001: scanarea zilelor recurente se jurnalizeaza doar cand e lenta.
    const totalZileMs = Date.now() - marcaZile;
    if (totalZileMs > 1000) {
      console.log(
        JSON.stringify({
          tag: "MED-VOICE-TIMING",
          faza: "buildDoctorDays",
          clinic_id: clinicId,
          doctor_id: doctorId,
          from_time: fromTime,
          interogari_zile: interogariZile,
          total_ms: totalZileMs,
          zile_gasite: rezultate.length,
        }),
      );
    }

    return { days: rezultate, calendarUnavailable: false };
  }

  private async getDoctorAvailability(
    clinicId: number,
    doctorId: number,
    date: string | null,
    locationId: number | null = null,
    fromTime: string | null = null,
    city: string | null = null,
      cache?: AvailabilityRequestCache,
  ): Promise<VoiceAvailabilityResponseDto> {
    await this.assertClinicGuard(clinicId);

    // MED-GCAL-WARM-002: medicul este deja identificat la acest punct, deci cerem sincronizarea
    // calendarului lui in fundal. Verificarea de disponibilitate care urmeaza (sau urmatoarea
    // tura a agentului) lucreaza astfel pe date proaspete, fara sa astepte Google in apel.
    this.googleCalendarEventService.warmDoctor(clinicId, doctorId);

    // MED-VOICE-DOC-001: numele medicului intra in raspuns si in fiecare ora, ca agentul sa
    // nu il piarda intre verificare si rezervare.
    const doctorName = await this.voiceBookingRepository.getDoctorDisplayName(clinicId, doctorId);
    const cuMedic = (raspuns: VoiceAvailabilityResponseDto): VoiceAvailabilityResponseDto => {
      const doctor = { doctor_id: doctorId, display_name: doctorName ?? String(doctorId) };

      return {
        ...raspuns,
        doctor_name: doctorName,
        slots: this.labelSlotsForDoctor(raspuns.slots, doctor),
        alternative_days: (raspuns.alternative_days ?? []).map((zi) => ({
          ...zi,
          slots: this.labelSlotsForDoctor(zi.slots, doctor),
        })),
      } as VoiceAvailabilityResponseDto;
    };

    const timezone = await this.availabilityService.getClinicTimezone(clinicId);
    const todayIso = toLocalIsoDate(Date.now(), timezone);
    const requested = (date ?? "").trim();
    const requestedHasValidFormat = VOICE_BOOKING_DATE_PATTERN.test(requested);
    const requestedIsPast = requestedHasValidFormat && requested < todayIso;
    const requestedIsBeyondHorizon =
      requestedHasValidFormat &&
      requested >
        toLocalIsoDate(Date.now() + VOICE_AVAILABILITY_MAX_ADVANCE_DAYS * 24 * 60 * 60 * 1000, timezone);
    const isUsableDate = requestedHasValidFormat && !requestedIsPast && !requestedIsBeyondHorizon;

    // Data lipsa sau invalida: nu intoarcem eroare (ajunge la pacient ca "problema tehnica"),
    // ci primele zile cu intervale libere, ca agentul sa poata oferi imediat o varianta.
    if (!isUsableDate) {
      const fallback = await this.findNextDayWithSlots(clinicId, doctorId, locationId, timezone, cache);
      const alternatives = await this.findAlternativeDays(clinicId, doctorId, locationId, timezone, fallback.date, cache);
      const fallbackSlots = await this.withLocationLabels(clinicId, fallback.result.slots);
      const alternativeDaysLocate = await Promise.all(
        alternatives.map(async (day) => ({
          ...day,
          slots: await this.withLocationLabels(clinicId, day.slots),
        })),
      );

      return cuMedic(
        await this.attachCityAvailability(
          clinicId,
          doctorId,
          locationId,
          timezone,
          {
            ...fallback.result,
            slots: fallbackSlots,
            requested_date: requested === "" ? null : requested,
            matched_date: fallback.date,
            note_ro:
              fallback.date === null
                ? "Nu am gasit intervale libere in urmatoarele doua saptamani pentru acest medic."
                : requested === ""
                  ? `Primele intervale libere sunt in ${fallback.result.date}.`
                  : !requestedHasValidFormat
                    ? "Data ceruta nu are formatul corect (YYYY-MM-DD)."
                  : requestedIsPast
                    ? `Data ceruta (${requested}) a trecut.`
                    : requestedIsBeyondHorizon
                      ? `Data ceruta (${requested}) este peste orizontul de programare de ${VOICE_AVAILABILITY_MAX_ADVANCE_DAYS} zile.`
                      : `Ziua ceruta nu era valida. Prima zi cu intervale libere este ${fallback.result.date}.`,
            alternative_days: alternativeDaysLocate,
            availability_by_city: this.buildAvailabilityByCity(fallbackSlots, alternativeDaysLocate),
            calendar_status:
              fallback.result.calendar_status === "ok" ? "ok" : fallback.result.calendar_status === "unavailable" ? "unavailable" : "not_connected",
          } as VoiceAvailabilityResponseDto,
          city,
          doctorName,
         cache),
      );
    }
    const result = await this.availabilityService.listSlots(
      clinicId,
      doctorId,
      requested,
      locationId,
      // MED-VOICE-NODEDUCE-001: se citesc mereu toate intervalele zilei (max 48), ca sa putem
      // spune exact daca lista afisata este partiala. Inainte se citeau doar 8, iar agentul
      // deducea gresit "programul se termina la ora asta".
      VOICE_AVAILABILITY_SCAN_SLOTS,
      VOICE_BOOKING_MIN_LEAD_MINUTES,
     cache);

    // MED-VOICE-AVAIL-003: limita de intervale se aplica pe ZI (primele 5 intervale libere ale
    // zilei), INAINTE de filtrarea pe `from_time`. Altfel `from_time` ar sari peste disc si ar
    // aduce ore tarzii (ex. 19:45 dintr-o zi goala), ceea ce este exact ce nu se vrea.
    const primeleIntervale = result.slots.slice(0, VOICE_AVAILABILITY_MAX_SLOTS);
    // MED-VOICE-AVAIL-002: daca agentul a cerut "de la ora HH:MM", se filtreaza orele si se
    // pastreaza doar cele de dupa ora ceruta. Asa poate verifica o ora anume inainte de a
    // spune pacientului ca nu exista locuri.
    const slotsFiltrate =
      fromTime === null
        ? primeleIntervale
        : primeleIntervale.filter((slot) => (slot.start_time_label ?? "") >= fromTime);
    const slotsFinale = await this.withLocationLabels(clinicId, slotsFiltrate);
    // MED-VOICE-NODEDUCE-001: lista afisata e partiala? Atunci raspunsul o spune explicit, iar
    // agentul are voie sa spuna doar ce primeste (nu sa deduca sfarsitul programului).
    // MED-VOICE-AVAIL-003: `has_more_slots` se raporteaza fata de toata ziua (`result.slots`),
    // nu fata de lista deja filtrata pe `from_time`.
    const hasMoreSlots = result.slots.length > primeleIntervale.length;
    const ultimaOraAfisata = slotsFinale.length > 0
      ? String(slotsFinale[slotsFinale.length - 1].start_time_label ?? "")
      : "";
    const statusCalendarMedic: "ok" | "not_connected" | "unavailable" =
      result.calendar_status === "unavailable" ? "unavailable" : result.calendar_status === "ok" ? "ok" : "not_connected";
    const rezultat = {
      ...result,
      slots: slotsFinale,
      calendar_status: statusCalendarMedic,
      has_more_slots: hasMoreSlots,
    };

    // PROCTOHELP-011: acelasi fail-safe si pe calea pe medic unic.
    if (result.calendar_status === "unavailable") {
      return {
        ...cuMedic({
          ...rezultat,
          slots: [],
          requested_date: requested,
          matched_date: result.date,
          from_time: fromTime,
          note_ro:
            CALENDAR_UNAVAILABLE_NOTE,
          alternative_days: [],
          availability_by_city: [],
          calendar_status: "unavailable",
          calendar_unavailable_doctors: [doctorId],
        } as VoiceAvailabilityResponseDto),
        calendar_status: "unavailable",
        calendar_unavailable_doctors: [doctorId],
      } as VoiceAvailabilityResponseDto;
    }

    // MED-VOICE-ALT-001: daca ziua ceruta nu are niciun loc liber, trimitem si zilele urmatoare.
    // MED-VOICE-LAT-007: cand se filtreaza dupa `from_time`, putinele ore ramase sunt NORMALE
    // (ex. 17:30-17:50 = 3), deci nu se mai scaneaza 14 zile: scanarea aceea a produs 504 la
    // 06.11.2026, 20:02, exact pe cererea "marți la 17:30".
    const alternativeDays =
      slotsFinale.length === 0 && fromTime === null
        ? await this.findAlternativeDays(clinicId, doctorId, locationId, timezone, requested, cache)
        : [];
    const alternativeDaysLocate = await Promise.all(
      alternativeDays.map(async (day) => ({
        ...day,
        slots: await this.withLocationLabels(clinicId, day.slots),
      })),
    );

    return cuMedic(
      await this.attachCityAvailability(
        clinicId,
        doctorId,
        locationId,
        timezone,
        {
          ...rezultat,
          requested_date: requested,
          matched_date: result.date,
          from_time: fromTime,
          note_ro:
            slotsFinale.length === 0 && alternativeDaysLocate.length > 0
              ? `Ziua ceruta nu are intervale libere${fromTime === null ? "" : ` dupa ora ${fromTime}`}. Zile cu locuri: ${alternativeDaysLocate
                  .map((day) => day.date_label)
                  .join("; ")}.`
              : slotsFinale.length === 0 && fromTime !== null && result.slots.length === 0
                ? `Ziua ceruta nu are niciun interval liber${fromTime === null ? "" : ` dupa ora ${fromTime}`}. Propune alta zi sau alt medic.`
                : slotsFinale.length === 0 && fromTime !== null
                  // MED-VOICE-AVAIL-003: ora ceruta nu e printre primele intervale ale zilei.
                  ? `Ora ceruta (${fromTime}) nu este printre primele ${VOICE_AVAILABILITY_MAX_SLOTS} intervale libere ale zilei. Nu oferi alte ore din aceeasi zi; cheama verifica_disponibilitate FARA from_time pentru primele intervale sau propune alta zi.`
                  : hasMoreSlots
                    // MED-VOICE-AVAIL-003: lista e limitata la primele 5 ale zilei, nu la toata ziua.
                    ? `Lista este PARTIALA: sunt afisate doar primele ${VOICE_AVAILABILITY_MAX_SLOTS} intervale libere ale zilei (mai sunt locuri in aceeasi zi dupa ora ${ultimaOraAfisata}). Nu spune ca programul se termina la ${ultimaOraAfisata}. Ofera DOAR orele din "slots"; nu propune ore care nu apar in lista.`
                    : null,
          alternative_days: alternativeDaysLocate,
          availability_by_city: this.buildAvailabilityByCity(slotsFinale, alternativeDaysLocate),
        } as VoiceAvailabilityResponseDto,
        city,
        doctorName,
       cache,
        fromTime !== null),
    );
  }
  /** Urmatoarele zile (dupa `afterDate`) care au cel putin un interval liber, maximum doua. */
  private async findAlternativeDays(
    clinicId: number,
    doctorId: number,
    locationId: number | null,
    timezone: string,
    afterDate: string | null,
      cache?: AvailabilityRequestCache,
  ): Promise<Array<{ date: string; date_label: string; slots: VoiceAvailabilitySlotDto[] }>> {
    const days: Array<{ date: string; date_label: string; slots: VoiceAvailabilitySlotDto[] }> = [];

    for (let offset = 0; offset <= VOICE_AVAILABILITY_FALLBACK_DAYS && days.length < 2; offset += 1) {
      const candidate = toLocalIsoDate(Date.now() + offset * 24 * 60 * 60 * 1000, timezone);

      if (afterDate !== null && candidate <= afterDate) {
        continue;
      }

      const result = await this.availabilityService.listSlots(
        clinicId,
        doctorId,
        candidate,
        locationId,
        VOICE_AVAILABILITY_ALTERNATIVE_SLOTS,
        VOICE_BOOKING_MIN_LEAD_MINUTES,
       cache);

      if (result.slots.length > 0) {
        days.push({
          date: candidate,
          date_label: result.slots[0]?.date_label ?? candidate,
          slots: result.slots,
        });
      }
    }

    return days;
  }

  /** Prima zi (azi sau in urmatoarele doua saptamani) care are cel putin un interval liber. */
  private async findNextDayWithSlots(
    clinicId: number,
    doctorId: number,
    locationId: number | null,
    timezone: string,
      cache?: AvailabilityRequestCache,
  ): Promise<{ date: string | null; result: VoiceAvailabilityResponseDto }> {
    for (let offset = 0; offset <= VOICE_AVAILABILITY_FALLBACK_DAYS; offset += 1) {
      const candidate = toLocalIsoDate(Date.now() + offset * 24 * 60 * 60 * 1000, timezone);
      const result = await this.availabilityService.listSlots(
        clinicId,
        doctorId,
        candidate,
        locationId,
        VOICE_AVAILABILITY_MAX_SLOTS,
        VOICE_BOOKING_MIN_LEAD_MINUTES,
       cache);

      if (result.slots.length > 0) {
        return { date: candidate, result: { ...result } as VoiceAvailabilityResponseDto };
      }
    }

    return {
      date: null,
      result: {
        clinic_id: clinicId,
        doctor_id: doctorId,
        date: toLocalIsoDate(Date.now(), timezone),
        timezone,
        weekday: 0,
        duration_minutes: 0,
        location_id: locationId,
        slots: [],
        requested_date: null,
        matched_date: null,
        note_ro: "Nu am gasit intervale libere in urmatoarele doua saptamani pentru acest medic.",
      } as VoiceAvailabilityResponseDto,
    };
  }

  async createHold(authContext: AuthContext, input: VoiceHoldInput): Promise<VoiceHoldResponseDto> {
    const clinicId = authContext.clinic_id;
    await this.assertClinicGuard(clinicId);

    // MED-VOICE-PHONE-003/006: numarul clinicii se respinge INAINTE de a fi scris in cererea vocala.
    // Daca modelul il trimite totusi, folosim numarul de pe care s-a primit apelul (caller_id din
    // telefonie), ca pacientul sa nu fie intrebat din nou si sa nu i se spuna "intervalul s-a ocupat".
    const telefonTrimis = await this.resolvePatientPhone(
      clinicId,
      (input.caller_phone ?? "").trim(),
      (input.caller_id ?? "").trim(),
    );

    if (telefonTrimis !== "") {
      await this.assertNotClinicPhone(clinicId, telefonTrimis);
    }

    let intent = await this.getOrCreateIntent(
      authContext,
      telefonTrimis === (input.caller_phone ?? "").trim() ? input : { ...input, caller_phone: telefonTrimis },
    );

    // MED-VOICE-NAME-005: si cand cererea exista deja (creata la disponibilitate), un nume
    // generic precum "client" nu are voie sa ajunga in programare.
    if (this.isNotAPersonName((input.caller_name ?? "").trim()) && this.isNotAPersonName(intent.caller_name)) {
      throw new AppException(
        400,
        "CALLER_IDENTITY_REQUIRED",
        "Nu pot rezerva fara numele pacientului. Intreaba-l cum il cheama, apoi reia creeaza_hold cu numele spus de el.",
        [{ field: "caller_name", error_code: "REQUIRED", message: "Lipseste numele pacientului spus de el." }],
      );
    }

    // MED-VOICE-MULTI-001: in acelasi apel pot fi doua programari. Agentul reia aceeasi cheie,
    // iar cererea are deja o programare. Daca intervalul/medicul difera, este o rezervare NOUA
    // (cerere derivata), nu un conflict. Daca este exact aceeasi programare, oprim duplicarea.
    if (intent.appointment_id !== null) {
      const dejaFacuta = await this.voiceBookingRepository.getAppointmentById(clinicId, intent.appointment_id);
      const aceeasiProgramare =
        dejaFacuta !== null
        && Number(dejaFacuta.doctor_id) === Number(input.doctor_id)
        && Date.parse(dejaFacuta.start_date_time) === Date.parse(input.start_date_time)
        && Date.parse(dejaFacuta.end_date_time) === Date.parse(input.end_date_time);

      if (aceeasiProgramare) {
        throw new AppException(
          409,
          "VOICE_INTENT_ALREADY_BOOKED",
          "Aceasta programare este deja facuta si confirmata. Nu o repeta; intreaba pacientul daca mai doreste altceva.",
          [],
        );
      }

      intent = await this.startExtraIntent(authContext, input, intent);
    } else {
      // MED-VOICE-MULTI-001b: cheia de hold este derivata din request_key, deci acelasi apel
      // care schimba intervalul (sau medicul) loveste un hold activ pe alt interval. Este o
      // rezervare noua in aceeasi conversatie, nu un conflict.
      const holdCurent = await this.voiceBookingRepository.getHoldByKey(clinicId, this.holdKeyFor(intent.request_key));
      const holdIncompatibil =
        holdCurent !== null
        && holdCurent.status === "active"
        && (
          Number(holdCurent.doctor_id) !== Number(input.doctor_id)
          || Date.parse(holdCurent.start_date_time) !== Date.parse(input.start_date_time)
          || Date.parse(holdCurent.end_date_time) !== Date.parse(input.end_date_time)
        );

      if (holdIncompatibil) {
        intent = await this.startExtraIntent(authContext, input, intent);
      }
    }

    // MED-VOICE-PHONE-004: telefonul cererii se sincronizeaza la fiecare hold. Fara asta,
    // cererea rămânea pe numarul vechi (chiar numarul clinicii), iar confirmarea cu numarul
    // corect al pacientului era refuzata cu PATIENT_PHONE_MISMATCH.
    intent = await this.syncIntentPhone(clinicId, intent, telefonTrimis);

    this.ensureIntentBookable(intent);
    this.ensureIntentPayloadMatches(intent, input.doctor_id, input.start_date_time, input.end_date_time);

    // MED-VOICE-NAME-003: daca pacientul isi corecteaza numele si agentul reia hold-ul pe aceeasi
    // cerere, numele corectat trebuie sa ajunga in fisa (altfel programarea rămâne pe numele gresit).
    const numeCorectat = (input.caller_name ?? "").trim();

    if (numeCorectat !== "" && intent.appointment_id === null && numeCorectat !== intent.caller_name.trim()) {
      await this.voiceBookingRepository.updateCallerName(clinicId, intent.voice_request_id, numeCorectat);
      intent.caller_name = numeCorectat;
    }

    // MED-VOICE-MULTI-001c: cheia hold-ului vine din cererea FOLOSITA (poate fi derivata :2),
    // nu din cheia trimisa de model, altfel a doua rezervare loveste hold-ul primei.
    const holdKey = this.holdKeyFor(intent.request_key);

    // MED-VOICE-HOLD-004: propriul hold nu blocheaza propriul hold. In apelurile reale,
    // corectarea numelui sau a telefonului dupa un hold reusit trimitea din nou creeaza_hold
    // pe ACELASI interval, iar pre-verificarea de disponibilitate răspundea
    // SLOT_UNAVAILABLE (occupied) - agentul intelegea ca intervalul s-a ocupat si renunta.
    const holdExistent = await this.voiceBookingRepository.getHoldByKey(clinicId, holdKey);
    const holdPropriu = holdExistent !== null
      && holdExistent.status === "active"
      && Number(holdExistent.doctor_id) === Number(input.doctor_id)
      && Date.parse(holdExistent.start_date_time) === Date.parse(input.start_date_time)
      && Date.parse(holdExistent.end_date_time) === Date.parse(input.end_date_time);

    if (!holdPropriu) {
      const availability = await this.availabilityService.checkInterval(
        clinicId,
        input.doctor_id,
        input.start_date_time,
        input.end_date_time,
        intent.location_id ?? null,
        VOICE_BOOKING_MIN_LEAD_MINUTES,
      );
      if (!availability.available) {
        throw new AppException(
          409,
          "SLOT_UNAVAILABLE",
          availability.reason === "past"
            ? "Programarile la telefon se fac cu cel putin o ora inainte. Alegeti o ora mai tarzie."
            : availability.reason === "non_working_day"
              ? "In ziua aleasa clinica nu lucreaza (sarbatoare legala sau zi inchisa). Alegeti alta zi."
              : availability.reason === "doctor_day_off"
                ? "Medicul nu consulta in ziua aleasa (zi libera / concediu). Alegeti alta zi."
                : `Intervalul nu este disponibil (${availability.reason ?? "unknown"}).`,
          [],
        );
      }

      // MED-VOICE-AVAIL-003: agentul primeste si poate alege DOAR primele 5 intervale libere ale
      // zilei. Chiar daca modelul incearca un hold pe o ora din afara listei (ex. 19:45 intr-o zi
      // goala), serverul il refuza. Fail-safe: daca lista nu se poate calcula (eroare tehnica sau
      // calendar indisponibil), nu blocam - disponibilitatea a fost verificata deja mai sus.
      await this.assertSlotInFirstOffered(clinicId, input.doctor_id, input.start_date_time, intent.location_id ?? null);
    }

    const token = this.requireAttestation(clinicId, {
      kind: "create",
      request_key: holdKey,
      doctor_id: input.doctor_id,
      start_date_time: input.start_date_time,
      end_date_time: input.end_date_time,
    });

    const hold = await this.appointmentHoldsService.createHold(
      attachVoiceAttestation(authContext, token),
      holdKey,
      {
        doctor_id: input.doctor_id,
        start_date_time: input.start_date_time,
        end_date_time: input.end_date_time,
      },
    );

    return this.toHoldResponse(
      clinicId,
      hold.hold.hold_id,
      hold.hold.doctor_id,
      hold.hold.start_date_time,
      hold.hold.end_date_time,
      hold.hold.expires_at,
      intent.location_id ?? input.location_id ?? null,
      intent.caller_name,
      // MED-VOICE-PHONE-SPEAK-002: se rosteste doar numarul valid al pacientului.
      // Un numar incomplet sau al clinicii nu se recita niciodata.
      await this.spokenPhoneForIntent(clinicId, intent),
    );
  }

  /**
   * MED-VOICE-AVAIL-003: ora cerută la hold trebuie să fie printre primele
   * `VOICE_AVAILABILITY_MAX_SLOTS` intervale libere ale zilei pentru medicul cerut. Orice altă oră
   * din aceeași zi este refuzată, ca agentul să nu poată ocoli lista primită de la
   * `verifica_disponibilitate` (ex.: 19:45 într-o zi goală).
   * Fail-safe: dacă lista nu se poate calcula (eroare tehnică / calendar indisponibil), nu blocăm —
   * disponibilitatea a fost verificată deja de `checkInterval`.
   */
  private async assertSlotInFirstOffered(
    clinicId: number,
    doctorId: number,
    startIso: string,
    locationId: number | null,
  ): Promise<void> {
    const startMs = Date.parse(startIso);

    if (!Number.isFinite(startMs)) {
      return;
    }

    try {
      const timezone = await this.availabilityService.getClinicTimezone(clinicId);
      const dataLocala = toLocalIsoDate(startMs, timezone);
      const variante: Array<number | null> = locationId === null ? [null] : [locationId, null];

      for (const loc of variante) {
        const rezultat = await this.availabilityService.listSlots(
          clinicId,
          doctorId,
          dataLocala,
          loc,
          VOICE_AVAILABILITY_MAX_SLOTS,
          VOICE_BOOKING_MIN_LEAD_MINUTES,
        );

        if (rezultat.calendar_status === "unavailable") {
          return;
        }

        const oferite = new Set(rezultat.slots.map((slot) => Date.parse(slot.start_date_time)));

        if (oferite.has(startMs)) {
          return;
        }
      }
    } catch {
      return;
    }

    throw new AppException(
      409,
      "SLOT_NOT_OFFERED",
      "Intervalul cerut nu este printre primele intervale libere oferite pentru ziua respectiva. Ofera doar orele din lista primita (slots) sau propune alta zi.",
      [],
    );
  }

  /**
   * MED-VOICE-PHONE-004: telefonul cererii urmeaza ultimul numar valid trimis de agent.
   * Un numar incomplet nu se salveaza, iar un numar al clinicii salvat anterior (din apelurile
   * in care modelul completa caller_phone din catalog) este sters, ca sa nu fie folosit la
   * confirmare sau rostit pacientului.
   */
  private async syncIntentPhone(
    clinicId: number,
    intent: VoiceBookingIntentRecord,
    phone: string | null | undefined,
  ): Promise<VoiceBookingIntentRecord> {
    if (intent.appointment_id !== null) {
      return intent;
    }

    const trimis = (phone ?? "").trim();

    if (trimis !== "") {
      if (isPlaceholderPhone(trimis)) {
        return intent;
      }

      if (normalizePhoneDigits(trimis) === normalizePhoneDigits(intent.caller_phone)) {
        return intent;
      }

      await this.voiceBookingRepository.updateCallerPhone(clinicId, intent.voice_request_id, trimis);
      intent.caller_phone = trimis;

      return intent;
    }

    if (await this.isClinicPhone(clinicId, intent.caller_phone)) {
      await this.voiceBookingRepository.updateCallerPhone(clinicId, intent.voice_request_id, "");
      intent.caller_phone = "";
    }

    return intent;
  }

  /** Numarul care poate fi rostit ca numar de contact al pacientului (sau null). */
  private async spokenPhoneForIntent(
    clinicId: number,
    intent: VoiceBookingIntentRecord,
  ): Promise<string | null> {
    const telefon = (intent.caller_phone ?? "").trim();

    if (telefon === "" || isPlaceholderPhone(telefon) || (await this.isClinicPhone(clinicId, telefon))) {
      return null;
    }

    return telefon;
  }

  /**
   * MED-CALLS-001: cerere pentru receptie, cand programarea nu se poate face in apel
   * (calendar indisponibil, pacientul nu vrea acum, medicul cerut nu are locuri).
   *
   * Inainte, agentul promitea verbal "va suna un coleg" si nu ramanea nimic in sistem:
   * in apelurile din 06.11.2026 doua astfel de promisiuni nu au lasat nicio urma.
   * Cererea intra ca `voice_requests` cu status `nou` si apare in panoul receptiei.
   */
  async createCallback(
    authContext: AuthContext,
    input: VoiceCallbackInput,
  ): Promise<{ voice_request_id: number; status: string; note_ro: string }> {
    const clinicId = authContext.clinic_id;
    await this.assertClinicGuard(clinicId);

    const nume = (input.caller_name ?? "").trim();

    if (this.isNotAPersonName(nume)) {
      throw new AppException(
        400,
        "CALLER_IDENTITY_REQUIRED",
        "Nu pot nota solicitarea fara numele pacientului. Intreaba-l cum il cheama, apoi reia creeaza_solicitare.",
        [{ field: "caller_name", error_code: "REQUIRED", message: "Lipseste numele pacientului spus de el." }],
      );
    }

    // MED-VOICE-PHONE-006: si la cererea de callback, daca modelul trimite numarul clinicii,
    // folosim numarul de pe care s-a primit apelul.
    const telefon = await this.resolvePatientPhone(
      clinicId,
      (input.caller_phone ?? "").trim(),
      (input.caller_id ?? "").trim(),
    );

    if (telefon === "" || isPlaceholderPhone(telefon)) {
      throw new AppException(
        400,
        "PATIENT_PHONE_INVALID",
        "Numarul de telefon al pacientului nu este valid (10 cifre). Cere-i numarul complet si reia creeaza_solicitare.",
        [{ field: "caller_phone", error_code: "INVALID", message: "Numar de telefon invalid." }],
      );
    }

    await this.assertNotClinicPhone(clinicId, telefon);

    await this.voiceService.voiceIntakeCreate(authContext, input.request_key, {
      caller_name: nume,
      caller_phone: telefon,
      requested_doctor_id: input.doctor_id ?? undefined,
      notes: input.reason ?? undefined,
    });

    const intent = await this.getIntentOrThrow(clinicId, input.request_key);

    return {
      voice_request_id: intent.voice_request_id,
      status: intent.status,
      note_ro:
        "Solicitarea este inregistrata si apare la receptie. Spune-i pacientului ca un coleg il va suna "
        + "in cel mai scurt timp si ca nu mai este nevoie sa sune din nou.",
    };
  }

  async confirm(authContext: AuthContext, input: VoiceConfirmInput): Promise<VoiceConfirmResponseDto> {
    const clinicId = authContext.clinic_id;
    await this.assertClinicGuard(clinicId);

    const intent = await this.resolveIntentForHold(clinicId, input.hold_id ?? null, input.request_key);

    // MED-VOICE-NAME-004: numele corectat la confirmare trebuie sa ajunga in fisa,
    // inclusiv cand programarea a fost deja creata (agentul reia confirmarea).
    const numeCorectat = (input.caller_name ?? "").trim();
    const numeSchimbat = numeCorectat.length >= 2 && numeCorectat !== intent.caller_name.trim()
      ? numeCorectat
      : null;

    if (numeSchimbat !== null) {
      await this.voiceBookingRepository.updateCallerName(clinicId, intent.voice_request_id, numeSchimbat);
      intent.caller_name = numeSchimbat;
    }

    if (intent.appointment_id !== null) {
      const existing = await this.voiceBookingRepository.getAppointmentById(clinicId, intent.appointment_id);

      if (existing !== null) {
        if (numeSchimbat !== null) {
          await this.voiceBookingRepository.updatePatientName(clinicId, existing.patient_id, numeSchimbat);
          // Raspunsul trebuie sa contina numele nou, altfel agentul il rosteste pe cel vechi.
          existing.patient_display_name = numeSchimbat;
        }

        await this.closePendingSiblings(clinicId, intent.caller_phone, existing.appointment_id);

        return this.confirmWithCalendar(existing, false);
      }
    }

    // Recovery dupa crash/timeout intre COMMIT si legarea appointment_id:
    // markerul este determinist (cheia intentiei), deci nu poate produce dubluri.
    const marker = this.markerFor(intent.request_key);
    const alreadyCreated = await this.voiceBookingRepository.findAppointmentByMarker(clinicId, marker);

    if (alreadyCreated !== null) {
      await this.voiceBookingRepository.linkAppointment(
        clinicId,
        intent.voice_request_id,
        alreadyCreated.appointment_id,
      );
      await this.closePendingSiblings(clinicId, intent.caller_phone, alreadyCreated.appointment_id);

      return this.confirmWithCalendar(alreadyCreated, true);
    }

    this.ensureIntentBookable(intent);

    // MED-VOICE-PHONE-006: la confirmare, daca modelul a trimis iar numarul clinicii, folosim
    // numarul de pe care s-a primit apelul (caller_id), nu blocam programarea.
    const telefonConfirmare = await this.resolvePatientPhone(
      clinicId,
      (input.patient_phone ?? "").trim(),
      (input.caller_id ?? "").trim(),
    );

    await this.assertNotClinicPhone(clinicId, telefonConfirmare);

    // MED-VOICE-PHONE-005: telefonul spus de pacient la confirmare este adevarul.
    // In apelurile din 05.11 cererea rămăsese pe numarul clinicii (trimis de model la hold),
    // iar confirmarea cu numarul corect era blocata cu PATIENT_PHONE_MISMATCH: agentul spunea
    // "eroare tehnica", iar programarea nu se mai facea. Acum telefonul se corecteaza si
    // raspunsul ii spune agentului sa il rosteasca din nou.
    if (isPlaceholderPhone(telefonConfirmare) || !isCompleteRoPhone(telefonConfirmare)) {
      throw new AppException(
        400,
        "PATIENT_PHONE_INVALID",
        "Numarul de telefon al pacientului nu este valid (trebuie 10 cifre, ex. 07xx xxx xxx). "
          + "Cere-i din nou numarul complet si reia confirmarea.",
        [{ field: "patient_phone", error_code: "INVALID", message: "Numar de telefon invalid." }],
      );
    }

    const storedPhone = normalizePhoneDigits(intent.caller_phone);
    const confirmedPhone = normalizePhoneDigits(telefonConfirmare);
    let bookingPhone = intent.caller_phone;
    let phoneCorectat = false;

    if (storedPhone !== confirmedPhone) {
      await this.voiceBookingRepository.updateCallerPhone(clinicId, intent.voice_request_id, telefonConfirmare);
      bookingPhone = telefonConfirmare;
      intent.caller_phone = telefonConfirmare;
      phoneCorectat = true;
    }

    // MED-VOICE-IDENTITY-005C: identitatea NU se mai decide aici. Pre-check-ul pe telefon
    // (care refuza 2+ pacienti) a fost eliminat; numele declarat si telefonul de contact
    // merg INTOTDEAUNA la resolver, care aplica potrivirea determinista sau creeaza fisa.
    const declaredName = intent.caller_name.trim();

    if (declaredName.length === 0) {
      throw new AppException(
        409,
        "PATIENT_NAME_MISSING",
        "Solicitarea vocala nu contine numele pacientului. Solicitarea rămâne pentru receptie.",
        [],
      );
    }

    const newVoicePatient = {
      patient_display_name: declaredName,
      phone_number: bookingPhone,
    };

    const hold = await this.voiceBookingRepository.getHoldById(clinicId, input.hold_id);
    this.ensureHoldBelongsToIntent(hold, intent, input.hold_id);
    this.ensureIntentPayloadMatches(intent, hold!.doctor_id, hold!.start_date_time, hold!.end_date_time);

    if (hold!.status !== "active" || new Date(hold!.expires_at).getTime() <= Date.now()) {
      throw new AppException(
        409,
        "APPOINTMENT_HOLD_EXPIRED",
        "Rezervarea temporara a expirat. Initiato o rezervare noua.",
        [],
      );
    }

    const claimed = await this.voiceBookingRepository.claimIntent(clinicId, intent.voice_request_id);

    if (!claimed) {
      const recovered = await this.waitForIntentResult(clinicId, intent.voice_request_id);

      if (recovered !== null) {
        return recovered;
      }

      throw new AppException(
        409,
        "VOICE_BOOKING_IN_PROGRESS",
        "Rezervarea acestei solicitari este deja in curs. Reincercati dupa cateva secunde.",
        [],
      );
    }

    try {
      const currentIntent = await this.voiceBookingRepository.getIntentById(clinicId, intent.voice_request_id);

      if (currentIntent !== null && currentIntent.appointment_id !== null) {
        const existing = await this.voiceBookingRepository.getAppointmentById(clinicId, currentIntent.appointment_id);

        if (existing !== null) {
          return this.confirmWithCalendar(existing, true);
        }
      }

      const markerAfterClaim = this.markerFor(intent.request_key);
      const recoveredAppointment = await this.voiceBookingRepository.findAppointmentByMarker(
        clinicId,
        markerAfterClaim,
      );

      // MED-VOICE-LOC-002: locatia din programul medicului, ca memento-ul si SMS-ul sa aiba clinica + adresa.
      const resolvedLocationId = await this.availabilityService
        .resolveLocationForSlot(clinicId, hold!.doctor_id, hold!.start_date_time)
        .catch(() => null);

      if (recoveredAppointment !== null) {
        await this.voiceBookingRepository.linkAppointment(
          clinicId,
          intent.voice_request_id,
          recoveredAppointment.appointment_id,
        );

      // MED-VOICE-SMS-AFTER-001: confirmarea pe SMS se programeaza chiar aici, cu intarziere,
      // deci agentul nu mai face un pas separat dupa confirma_programare. Un tur de model mai
      // putin = ~2 s de pauza mai putin (soft timeout-ul platformei de 6 s nu mai apuca sa apara).
      await this.queueVoiceConfirmationSms(clinicId, recoveredAppointment, bookingPhone);

        return this.confirmWithCalendar(recoveredAppointment, true);
      }

      const booking = await this.appointmentBookingService.createBooking({
        clinic_id: clinicId,
        user_id: authContext.user_id,
        doctor_id: hold!.doctor_id,
        patient_id: null,
        new_patient: null,
        new_patient_voice: newVoicePatient,
        start_date_time: hold!.start_date_time,
        end_date_time: hold!.end_date_time,
        appointment_notes: marker,
        hold_id: hold!.hold_id,
        location_id: intent.location_id ?? resolvedLocationId,
        patient_action_token: randomBytes(32).toString("hex"),
        // MED-SMS-LINK-005: aceeasi regula ca la programarea din clinica (linkul expira cu 1h inainte de consultatie).
        patient_action_token_expires_at: resolvePatientActionTokenExpiresAt(hold!.start_date_time),
      });

      await this.voiceBookingRepository.linkAppointment(
        clinicId,
        intent.voice_request_id,
        booking.appointment_id,
      );

      const appointment = await this.voiceBookingRepository.getAppointmentById(clinicId, booking.appointment_id);

      if (appointment === null) {
        throw new AppException(
          500,
          "VOICE_BOOKING_RESULT_MISSING",
          "Programarea a fost creata dar nu poate fi citita.",
          [],
        );
      }

      // MED-VOICE-SMS-END-001: SMS-ul NU pleaca in acest moment (pacientul poate schimba in
      // ultimele secunde). MED-VOICE-SMS-AFTER-001: se programeaza in coada cu intarziere, deci
      // pleaca dupa apel, iar agentul nu mai are nevoie de un pas separat pentru el.
      await this.queueVoiceConfirmationSms(clinicId, appointment, bookingPhone);

      await this.closePendingSiblings(clinicId, bookingPhone, appointment.appointment_id);

      // GCAL-VOICE-001: evenimentul din calendarul medicului, imediat dupa programarea noua.
      return this.confirmWithCalendar(appointment, false, phoneCorectat);
    } catch (error) {
      await this.voiceBookingRepository.releaseClaim(clinicId, intent.voice_request_id);
      throw error;
    }
  }

  /**
   * MED-VOICE-SMS-END-001: pasul de final, dupa ce clientul a spus ca nu mai vrea nimic.
   *
   * Agentul cheama acest pas DUPA ce programarea a ramas definitiva. SMS-ul de confirmare se
   * trimite o singura data per programare (verificare in sms_history), deci reluarea apelului
   * sau o programare mutata nu produc SMS-uri in plus.
   */
  async finalize(authContext: AuthContext, input: { request_key: string }): Promise<VoiceFinalizeResponseDto> {
    const clinicId = authContext.clinic_id;
    await this.assertClinicGuard(clinicId);

    const intent = await this.resolveFinalizeIntent(clinicId, input.request_key);

    if (intent.appointment_id === null) {
      return {
        request_key: input.request_key,
        appointment_id: null,
        sms_sent: false,
        sms_already_sent: false,
        reason: "no_appointment",
        spoken_ro: "Nu am încă o programare înregistrată, deci nu am ce confirma prin SMS.",
      };
    }

    const appointment = await this.voiceBookingRepository.getAppointmentById(clinicId, intent.appointment_id);

    if (appointment === null) {
      return {
        request_key: input.request_key,
        appointment_id: null,
        sms_sent: false,
        sms_already_sent: false,
        reason: "no_appointment",
        spoken_ro: "Nu am încă o programare înregistrată, deci nu am ce confirma prin SMS.",
      };
    }

    if (VOICE_BOOKING_CANCELLED_STATUSES.includes(appointment.appointment_status)) {
      return {
        request_key: input.request_key,
        appointment_id: appointment.appointment_id,
        sms_sent: false,
        sms_already_sent: false,
        reason: "appointment_cancelled",
        spoken_ro: "Programarea nu mai este activă, deci nu trimit confirmare prin SMS.",
      };
    }

    const dejaTrimis = await this.voiceBookingRepository.confirmationSmsExists(
      clinicId,
      appointment.appointment_id,
    );

    if (dejaTrimis) {
      return {
        request_key: input.request_key,
        appointment_id: appointment.appointment_id,
        sms_sent: false,
        sms_already_sent: true,
        reason: null,
        spoken_ro: "Confirmarea a fost deja trimisă prin SMS.",
      };
    }

    const phone = intent.caller_phone;
    await this.assertNotClinicPhone(clinicId, phone);

    // MED-VOICE-SMS-AFTER-001: SMS-ul NU pleaca in timpul apelului. Se pune in coada cu
    // intarziere, ca sa iasa dupa ce pacientul a inchis; daca intre timp schimba sau anuleaza
    // ceva, mesajul inca nu a plecat. Worker-ul deduplica pe (clinica, programare, template_key).
    const settings = await this.clinicSettingsRepository.getByClinicId(clinicId);
    const clinicName = await this.voiceBookingRepository.getClinicDisplayName(clinicId);
    const mesaj =
      settings === null
        ? ""
        : this.buildVoiceConfirmationSmsMessage(settings.timezone, appointment, clinicName, "");
    let trimis = false;

    if (mesaj !== "") {
      try {
        await addSendSmsJob(
          {
            clinic_id: clinicId,
            appointment_id: appointment.appointment_id,
            patient_id: appointment.patient_id ?? null,
            phone_number: phone,
            message: mesaj,
            // MED-SMS-IDEMP-001: aceeasi cheie ca in sms_history ('confirmation'), ca
            // confirmationSmsExists si deduplicarea din worker sa recunoasca mesajul.
            template_key: "confirmation",
          },
          { delay_ms: VOICE_CONFIRMATION_SMS_DELAY_MS },
        );
        trimis = true;
      } catch {
        // Coada indisponibila: trimitem pe loc, ca pacientul sa primeasca totusi confirmarea.
        const rezultat = await this.sendVoiceConfirmationSms(clinicId, appointment, phone);
        trimis = rezultat.sent;
      }
    }

    return {
      request_key: input.request_key,
      appointment_id: appointment.appointment_id,
      sms_sent: trimis,
      sms_already_sent: false,
      reason: trimis ? null : "provider_missing",
      // MED-VOICE-SMS-AFTER-001: nu se anunta SMS-ul in apel. Confirmarea pleaca singura, dupa.
      spoken_ro: "Programarea este confirmată.",
      // MED-VOICE-CLOSE-001: in apelul din 01.11 ora 14:17 agentul a pus intrebarea
      // "Va mai pot ajuta cu ceva?" si a chemat end_call in aceeasi replica, fara sa
      // astepte raspunsul. Pasul urmator este explicit, ca sa nu mai inchida brusc.
      next_action: "ask_more_help",
      note_ro:
        "Nu vorbi despre SMS si nu spune ca ai trimis ceva: confirmarea pleaca automat, dupa apel. " +
        "Intreaba «Va mai pot ajuta cu ceva?» O SINGURA DATA in tot apelul, imediat dupa aceasta confirmare, " +
        "si ASTEPTA raspunsul; nu repeta aceeasi formulare — daca mai verifici o data (dupa o noua intrebare " +
        "a pacientului), foloseste alta formulare, scurta (ex. «Mai aveti nevoie de ceva?», «Doriti sa va " +
        "mai ajut cu ceva?»). Cheama end_call abia dupa ce pacientul spune ca nu mai vrea sau isi ia la " +
        "revedere. Nu inchide in aceeasi replica in care ai pus intrebarea si nu adauga nicio intrebare " +
        "dupa raspunsurile informative (pret, asigurare, program, adresa).",
    };
  }

  /**
   * MED-VOICE-LOC-001: trimite pacientului, la cerere, linkul locatiei prin SMS.
   *
   * Locatia se ia in ordine: cea trimisa de agent, cea a programarii, cea a cererii vocale, orasul.
   * Textul este construit din baza (nume, adresa, oras, `maps_url`); daca locatia nu are link,
   * agentul primeste adresa si instructiunea de a nu inventa repere.
   */
  async sendLocationSms(authContext: AuthContext, input: VoiceLocationSmsInput): Promise<VoiceLocationSmsResponseDto> {
    const clinicId = authContext.clinic_id;
    await this.assertClinicGuard(clinicId);

    // Un apel care cere doar "cum ajung" nu are o cerere vocala: atunci cheia lipseste si
    // locatia se ia din `location_id` sau din orasul spus de pacient.
    const intent =
      input.request_key === "" ? null : await this.voiceBookingRepository.getIntentByKey(clinicId, input.request_key);
    const phone = await this.resolvePatientPhone(
      clinicId,
      (input.caller_phone ?? "").trim(),
      (input.caller_id ?? "").trim(),
    );

    if (phone === "" || isPlaceholderPhone(phone)) {
      throw new AppException(
        400,
        "PATIENT_PHONE_INVALID",
        "Numarul de telefon al pacientului nu este valid (10 cifre). Cere-i numarul complet si reia trimite_locatie.",
        [{ field: "caller_phone", error_code: "INVALID", message: "Numar de telefon invalid." }],
      );
    }

    await this.assertNotClinicPhone(clinicId, phone);

    const appointment =
      intent === null || intent.appointment_id === null
        ? null
        : await this.voiceBookingRepository.getAppointmentById(clinicId, intent.appointment_id);
    const locationId = input.location_id ?? appointment?.location_id ?? intent?.location_id ?? null;
    const location = await this.voiceBookingRepository.getLocationForSms(clinicId, locationId, input.city ?? null);

    if (location === null) {
      return {
        request_key: input.request_key,
        location_id: null,
        sent: false,
        already_sent: false,
        reason: "location_not_found",
        spoken_ro: "Nu știu încă la ce locație este programarea. Îmi spuneți în ce oraș ați făcut-o?",
        note_ro:
          "Intreaba orasul si reia trimite_locatie cu city (sau cu location_id). Nu inventa o adresa " +
          "si nu spune ca ai trimis ceva.",
      };
    }

    const adresaRostita = [location.address, location.city]
      .map((parte) => (parte ?? "").trim())
      .filter((parte) => parte !== "")
      .join(", ");

    if (adresaRostita === "") {
      return {
        request_key: input.request_key,
        location_id: location.location_id,
        sent: false,
        already_sent: false,
        reason: "no_maps_url",
        spoken_ro: "Nu am adresa acestei locații.",
        note_ro:
          "Spune doar adresa primita aici. Daca pacientul cere indicatii sau repere, foloseste " +
          "creeaza_solicitare; nu inventa borne, statii sau parcari.",
      };
    }

    // MED-VOICE-NAV-001: linkul din SMS deschide pagina de navigatie a clinicii, care porneste
    // Waze daca aplicatia exista si cade pe Google Maps daca nu. Nu depinde de `maps_url`.
    const mapsUrl = buildNavigationPageUrl(
      (process.env.PUBLIC_APP_URL ?? "https://med.agentok.ro").trim(),
      location.location_id,
    );

    if (await this.voiceBookingRepository.locationSmsRecentlySent(clinicId, phone)) {
      return {
        request_key: input.request_key,
        location_id: location.location_id,
        sent: false,
        already_sent: true,
        reason: "already_sent",
        spoken_ro: "V-am trimis deja linkul cu locația.",
        note_ro: "Nu retrimite si nu promite alt mesaj.",
      };
    }

    const clinicName = await this.voiceBookingRepository.getClinicDisplayName(clinicId);
    const mesaj = buildVoiceLocationSmsText({
      clinicName,
      locationName: location.name,
      locationAddress: location.address,
      locationCity: location.city,
      mapsUrl,
    });
    let trimis = false;

    try {
      // Linkul cerut in apel pleaca imediat (fara intarziere): pacientul il poate deschide
      // in timp ce vorbeste. Deduplicarea pe (numar, template 'location', 10 minute) opreste
      // dublurile daca modelul cheama unealta de doua ori.
      await addSendSmsJob({
        clinic_id: clinicId,
        appointment_id: intent?.appointment_id ?? null,
        patient_id: appointment?.patient_id ?? null,
        phone_number: phone,
        message: mesaj,
        template_key: "location",
      });
      trimis = true;
    } catch {
      trimis = false;
    }

    return {
      request_key: input.request_key,
      location_id: location.location_id,
      sent: trimis,
      already_sent: false,
      reason: trimis ? "sent" : null,
      spoken_ro: trimis
        ? "V-am trimis linkul cu locația pe telefon."
        : `Nu am putut trimite linkul acum. Adresa este ${adresaRostita}.`,
      note_ro: trimis
        ? "Spune doar ca ai trimis linkul. Nu citi linkul si nu repeta adresa."
        : "Nu promite ca vei trimite mai tarziu; spune adresa si ofera o solicitare pentru receptie.",
    };
  }

  async release(authContext: AuthContext, input: VoiceReleaseInput): Promise<VoiceReleaseResponseDto> {
    const clinicId = authContext.clinic_id;
    await this.assertClinicGuard(clinicId);
    const intent = await this.resolveIntentForHold(clinicId, input.hold_id, input.request_key);
    const hold = await this.voiceBookingRepository.getHoldById(clinicId, input.hold_id);
    this.ensureHoldBelongsToIntent(hold, intent, input.hold_id);

    if (hold!.status !== "active") {
      return { hold_id: hold!.hold_id, released: false, status: hold!.status };
    }

    const token = this.requireAttestation(clinicId, { kind: "manage", hold_id: hold!.hold_id });
    const released = await this.appointmentHoldsService.releaseHold(
      attachVoiceAttestation(authContext, token),
      hold!.hold_id,
    );

    return { hold_id: released.hold_id, released: released.status === "abandoned", status: released.status };
  }

  async getIntent(authContext: AuthContext, requestKey: string): Promise<VoiceIntentResponseDto> {
    const clinicId = authContext.clinic_id;
    await this.assertClinicGuard(clinicId);

    const intent = await this.getIntentOrThrow(clinicId, requestKey);
    const appointment = intent.appointment_id === null
      ? null
      : await this.voiceBookingRepository.getAppointmentById(clinicId, intent.appointment_id);

    return {
      request_key: intent.request_key,
      status: intent.status,
      appointment_id: intent.appointment_id,
      appointment: appointment === null ? null : this.toConfirmResponse(appointment, true),
    };
  }

  private async waitForIntentResult(
    clinicId: number,
    voiceRequestId: number,
  ): Promise<VoiceConfirmResponseDto | null> {
    for (let attempt = 0; attempt < VOICE_BOOKING_RESULT_POLL_ATTEMPTS; attempt += 1) {
      await sleep(VOICE_BOOKING_RESULT_POLL_INTERVAL_MS);
      const intent = await this.voiceBookingRepository.getIntentById(clinicId, voiceRequestId);

      if (intent !== null && intent.appointment_id !== null) {
        const appointment = await this.voiceBookingRepository.getAppointmentById(clinicId, intent.appointment_id);

        if (appointment !== null) {
          return this.toConfirmResponse(appointment, true);
        }
      }
    }

    return null;
  }

  private async getIntentOrThrow(clinicId: number, requestKey: string): Promise<VoiceBookingIntentRecord> {
    const intent = await this.voiceBookingRepository.getIntentByKey(clinicId, requestKey);

    if (intent === null) {
      throw new AppException(
        404,
        "VOICE_INTENT_NOT_FOUND",
        "Solicitarea vocala nu exista pentru aceasta clinica.",
        [],
      );
    }

    return intent;
  }

  /**
   * MED-VOICE-HOLD-003: HOLD-ul isi poate crea singur cererea vocala atunci cand primeste
   * numele si telefonul. Astfel rezervarea are nevoie de un singur instrument in loc de doua,
   * iar numele ajunge in cerere exact in momentul in care pacientul il da.
   */
  private async getOrCreateIntent(
    authContext: AuthContext,
    input: VoiceHoldInput,
  ): Promise<VoiceBookingIntentRecord> {
    const clinicId = authContext.clinic_id;
    const existent = await this.voiceBookingRepository.getIntentByKey(clinicId, input.request_key);

    if (existent !== null) {
      return existent;
    }

    const callerName = (input.caller_name ?? "").trim();
    const callerPhone = (input.caller_phone ?? "").trim();

    if (this.isNotAPersonName(callerName) || callerPhone.replace(/\D/g, "").length < 9) {
      // MED-VOICE-NEXT-002: in apelul real din 01.11 agentul a chemat hold-ul fara nume si fara
      // telefon; un 404 ("nu exista") l-a facut sa inchida apelul. Raspunsul trebuie sa ii spuna
      // exact ce sa ceara pacientului.
      const lipsuri: ApiFieldError[] = [];

      if (this.isNotAPersonName(callerName)) {
        lipsuri.push({
          field: "caller_name",
          error_code: "REQUIRED",
          message: "Lipseste numele pacientului spus de el.",
        });
      }

      if (callerPhone.replace(/\D/g, "").length < 9) {
        lipsuri.push({
          field: "caller_phone",
          error_code: "REQUIRED",
          message: "Lipseste numarul de telefon personal al pacientului.",
        });
      }

      throw new AppException(
        400,
        "CALLER_IDENTITY_REQUIRED",
        "Nu pot rezerva fara numele si telefonul personal al pacientului. Intreaba-l cum il cheama (nu folosi «client» sau alt nume generic), cere-i un numar de telefon personal (10 cifre; numarul clinicii nu se foloseste, inclusiv cand apelul vine prin numarul clinicii), apoi reia creeaza_hold cu numele si telefonul.",
        lipsuri,
      );
    }

    await this.voiceService.voiceIntakeCreate(authContext, input.request_key, {
      caller_name: callerName,
      caller_phone: callerPhone,
      requested_doctor_id: input.doctor_id,
      location_id: input.location_id ?? undefined,
    });

    return this.getIntentOrThrow(clinicId, input.request_key);
  }

  /**
   * MED-VOICE-MULTI-001: a doua (si a treia) programare din aceeasi conversatie primeste o
   * cerere vocala derivata — `<request_key>:2`, `:3` — pentru ca o cerere are un singur
   * appointment_id. Datele pacientului se mostenesc din cererea anterioara.
   */
  private async startExtraIntent(
    authContext: AuthContext,
    input: VoiceHoldInput,
    anterior: VoiceBookingIntentRecord,
  ): Promise<VoiceBookingIntentRecord> {
    const clinicId = authContext.clinic_id;
    const nume = (input.caller_name ?? "").trim() === "" ? anterior.caller_name : (input.caller_name ?? "").trim();
    const telefon = (input.caller_phone ?? "").trim() === "" ? anterior.caller_phone : (input.caller_phone ?? "").trim();

    for (let suffix = 2; suffix <= 10; suffix += 1) {
      const cheie = `${input.request_key}:${suffix}`;
      const existent = await this.voiceBookingRepository.getIntentByKey(clinicId, cheie);

      if (existent !== null) {
        if (existent.appointment_id !== null) {
          continue;
        }

        // Cererea libera poate avea deja un hold activ pe ALT interval (pacientul a schimbat
        // ora de doua ori); atunci trecem la urmatoarea cheie.
        const holdExistent = await this.voiceBookingRepository.getHoldByKey(clinicId, this.holdKeyFor(cheie));
        const holdIncompatibil =
          holdExistent !== null
          && holdExistent.status === "active"
          && (
            Number(holdExistent.doctor_id) !== Number(input.doctor_id)
            || Date.parse(holdExistent.start_date_time) !== Date.parse(input.start_date_time)
            || Date.parse(holdExistent.end_date_time) !== Date.parse(input.end_date_time)
          );

        if (!holdIncompatibil) {
          return existent;
        }

        continue;
      }

      await this.voiceService.voiceIntakeCreate(authContext, cheie, {
        caller_name: nume,
        caller_phone: telefon,
        requested_doctor_id: input.doctor_id,
        location_id: input.location_id ?? undefined,
      });

      return this.getIntentOrThrow(clinicId, cheie);
    }

    throw new AppException(
      409,
      "VOICE_INTENT_NOT_BOOKABLE",
      "Nu pot deschide o cerere noua pentru aceasta conversatie. Preia programarea la receptie.",
      [],
    );
  }

  /**
   * MED-VOICE-MULTI-002: cererea care detine hold-ul este autoritatea. Agentul reia aceeasi
   * cheie pentru toate rezervarile din apel, deci fara asta a doua confirmare ar returna
   * prima programare.
   */
  private async resolveIntentForHold(
    clinicId: number,
    holdId: number | null,
    requestKey: string,
  ): Promise<VoiceBookingIntentRecord> {
    if (holdId !== null) {
      const hold = await this.voiceBookingRepository.getHoldById(clinicId, holdId);
      const prefix = VOICE_BOOKING_HOLD_KEY_PREFIX;

      if (hold !== null && hold.hold_key.startsWith(prefix)) {
        const cheie = hold.hold_key.slice(prefix.length);
        const intent = await this.voiceBookingRepository.getIntentByKey(clinicId, cheie);

        if (intent !== null) {
          return intent;
        }
      }
    }

    return this.getIntentOrThrow(clinicId, requestKey);
  }

  /**
   * MED-VOICE-MULTI-003: SMS-ul de confirmare se trimite pentru programarea cea mai recenta
   * din conversatie care nu are inca SMS, nu pentru prima.
   */
  private async resolveFinalizeIntent(
    clinicId: number,
    requestKey: string,
  ): Promise<VoiceBookingIntentRecord> {
    const familie = await this.voiceBookingRepository.getIntentFamily(clinicId, requestKey);
    const cuProgramare = familie.filter((intent) => intent.appointment_id !== null);

    if (cuProgramare.length === 0) {
      return this.getIntentOrThrow(clinicId, requestKey);
    }

    for (let index = cuProgramare.length - 1; index >= 0; index -= 1) {
      const intent = cuProgramare[index];

      if (intent.appointment_id === null) {
        continue;
      }

      const dejaTrimis = await this.voiceBookingRepository.confirmationSmsExists(clinicId, intent.appointment_id);

      if (!dejaTrimis) {
        return intent;
      }
    }

    return cuProgramare[cuProgramare.length - 1];
  }

  /**
   * MED-VOICE-REQ-001: dupa o programare confirmata, cererile "nou" ale aceluiasi numar (din acelasi
   * apel, cu numele corectat de mai multe ori) se inchid si se leaga de programare.
   */
  private async closePendingSiblings(clinicId: number, callerPhone: string, appointmentId: number): Promise<void> {
    await this.voiceBookingRepository.closePendingSiblings(clinicId, callerPhone, appointmentId).catch(() => undefined);
  }

  private ensureIntentBookable(intent: VoiceBookingIntentRecord): void {
    if (intent.appointment_id !== null) {
      throw new AppException(
        409,
        "VOICE_INTENT_ALREADY_BOOKED",
        "Solicitarea are deja o programare.",
        [],
      );
    }

    if (!(VOICE_BOOKING_BOOKABLE_STATUSES as readonly string[]).includes(intent.status)) {
      throw new AppException(
        409,
        "VOICE_INTENT_NOT_BOOKABLE",
        `Solicitarea are statusul '${intent.status}' si nu mai poate fi rezervata.`,
        [],
      );
    }
  }

  private ensureIntentPayloadMatches(
    intent: VoiceBookingIntentRecord,
    doctorId: number,
    startIso: string,
    endIso: string,
  ): void {
    if (intent.requested_doctor_id !== null && intent.requested_doctor_id !== doctorId) {
      throw new AppException(
        409,
        "VOICE_INTENT_PAYLOAD_MISMATCH",
        "Medicul nu corespunde solicitarii vocale initiale.",
        [],
      );
    }

    const startMs = new Date(startIso).getTime();
    const endMs = new Date(endIso).getTime();

    if (intent.preferred_from !== null && startMs < new Date(intent.preferred_from).getTime()) {
      throw new AppException(
        409,
        "VOICE_INTENT_PAYLOAD_MISMATCH",
        "Intervalul nu este in fereastra solicitata initial.",
        [],
      );
    }

    if (intent.preferred_to !== null && endMs > new Date(intent.preferred_to).getTime()) {
      throw new AppException(
        409,
        "VOICE_INTENT_PAYLOAD_MISMATCH",
        "Intervalul nu este in fereastra solicitata initial.",
        [],
      );
    }
  }

  private ensureHoldBelongsToIntent(
    hold: { hold_key: string; clinic_id: number } | null,
    intent: VoiceBookingIntentRecord,
    holdId: number,
  ): void {
    const expectedKey = this.holdKeyFor(intent.request_key);

    if (hold === null || hold.clinic_id !== intent.clinic_id || hold.hold_key !== expectedKey) {
      throw new AppException(
        409,
        "VOICE_HOLD_NOT_BOUND_TO_INTENT",
        `Rezervarea temporara ${holdId} nu apartine acestei solicitari.`,
        [],
      );
    }
  }

  private async assertClinicGuard(clinicId: number): Promise<void> {
    const guard = await this.voiceBookingRepository.getClinicGuard(clinicId);

    if (guard === null) {
      throw new AppException(403, "FORBIDDEN", "Clinica nu este configurata pentru programari vocale.", []);
    }

    if (guard.clinic_is_active !== true) {
      throw new AppException(403, "FORBIDDEN", "Clinica este dezactivata.", []);
    }

    if (guard.voice_enabled !== true) {
      throw new AppException(403, "FORBIDDEN", "Agentul vocal nu este activat pentru aceasta clinica.", []);
    }
  }

  private requireAttestation(clinicId: number, scope: VoiceAttestationScope): string {
    const token = issueVoiceAttestation(clinicId, scope);

    if (token === null) {
      throw new AppException(
        503,
        "VOICE_ATTESTATION_UNAVAILABLE",
        "Serviciul de programari vocale nu este configurat (secret lipsa).",
        [],
      );
    }

    return token;
  }

  private holdKeyFor(requestKey: string): string {
    return `${VOICE_BOOKING_HOLD_KEY_PREFIX}${requestKey}`;
  }

  private markerFor(requestKey: string): string {
    return `${VOICE_BOOKING_APPOINTMENT_MARKER_PREFIX}${requestKey}${VOICE_BOOKING_APPOINTMENT_MARKER_SUFFIX}`;
  }

  private async toHoldResponse(
    clinicId: number,
    holdId: number,
    doctorId: number,
    startIso: string,
    endIso: string,
    expiresAt: string,
    locationId: number | null = null,
    patientName: string | null = null,
    patientPhone: string | null = null,
  ): Promise<VoiceHoldResponseDto> {
    const doctorName = (await this.voiceBookingRepository.getDoctorDisplayName(clinicId, doctorId)) ?? "";
    const clinicName = (await this.voiceBookingRepository.getClinicDisplayName(clinicId)) ?? "";
    const timezone = await this.availabilityService.getClinicTimezone(clinicId);
    const local = getLocalParts(new Date(startIso).getTime(), timezone);
    const pad = (value: number): string => String(value).padStart(2, "0");

    // MED-VOICE-TEXT-002: recapitularea este construita de server, ca numele si data sa fie rostite
    // exact ca in aplicatie (modelul nu are voie sa le reordoneze sau sa le reformuleze).
    const weekdayName = new Intl.DateTimeFormat("ro-RO", { timeZone: timezone, weekday: "long" }).format(
      new Date(startIso),
    );
    const monthName = new Intl.DateTimeFormat("ro-RO", { timeZone: timezone, month: "long" }).format(
      new Date(startIso),
    );
    const location = await this.voiceBookingRepository.getLocationLabel(clinicId, locationId);
    const where =
      location === null
        ? clinicName
        : location.city === null || location.city.trim() === ""
          ? location.name
          : `${location.name} din ${location.city}`;
    const who = patientName === null || patientName.trim() === "" ? "" : `Programare pentru ${patientName.trim()}, `;
    const spokenSummary =
      `${who}la doctor ${doctorName}, la ${where}, ` +
      `${spokenDayRo(local.day)} ${monthName}, ${spokenTimeRo(local.hour, local.minute)}.`.replace(
        /^Programare/,
        "Programare",
      );
    const spokenSummaryFinal = `${who}la doctor ${doctorName}, la ${where}, ${weekdayName}, ${spokenDayRo(
      local.day,
    )} ${monthName}, ${spokenTimeRo(local.hour, local.minute)}.`;

    // MED-VOICE-PHONE-SPEAK-002: daca nu avem un numar valid al pacientului, recapitularea
    // nu mai contine niciun numar (inainte rostea numarul clinicii sau un numar incomplet).
    const telefonRostit = spokenPhoneWords(patientPhone);

    return {
      hold_id: holdId,
      expires_at: expiresAt,
      remaining_seconds: Math.max(0, Math.round((new Date(expiresAt).getTime() - Date.now()) / 1000)),
      clinic_id: clinicId,
      doctor_id: doctorId,
      doctor_display_name: doctorName,
      start_date_time: startIso,
      end_date_time: endIso,
      read_back: `${clinicName}, ${doctorName}, ${pad(local.day)}.${pad(local.month)}.${local.year} ora ${pad(local.hour)}:${pad(local.minute)}`,
      spoken_summary: spokenSummaryFinal,
      // MED-VOICE-PHONE-SPEAK-001: numarul de contact spus in cuvinte de catre server.
      // Modelul il rostea singur si ajungea sa spuna numarul clinicii.
      caller_phone_spoken: telefonRostit,
      spoken_read_back:
        telefonRostit === ""
          ? spokenSummaryFinal
          : `${spokenSummaryFinal} Vă pot contacta pe numărul ${telefonRostit}?`,
      // MED-VOICE-NEXT-001: in apelurile reale modelul rostea recapitularea si inchidea apelul
      // fara confirma_programare, lasand hold-ul sa expire. Pasul urmator este explicit aici.
      next_action: "confirma_programare",
      note_ro:
        "Nu mai intreba numele din nou: il ai deja. Dupa ce pacientul confirma ca recapitularea este corecta, " +
        "apeleaza confirma_programare cu request_key si hold_id. Apoi trimite_sms. " +
        "Nu inchide apelul cat timp programarea nu este confirmata sau pacientul nu refuza explicit." +
        (telefonRostit === ""
          ? " ATENTIE: nu ai inca numarul de telefon al pacientului. Cere-i numarul lui personal "
            + "(10 cifre, mobil sau fix) si reia creeaza_hold cu el inainte de confirmare."
          : ""),
    };
  }

  /**
   * MED-VOICE-E2E-004I - SMS real de confirmare pe calea sincrona existenta:
   * SmsService.sendSmsViaProvider + clinic_settings (SMS Sense) + sms_history.
   * Nu foloseste coada/Redis/worker si nu poate anula programarea deja comisa:
   * orice eroare este prinsa si lasata in evidenta durabila din sms_history/log.
   */
  private async sendVoiceConfirmationSms(
    clinicId: number,
    appointment: VoiceBookingAppointmentRecord,
    phoneNumber: string,
  ): Promise<{ sent: boolean; reason: "provider_missing" | null }> {
    let message = "";
    let status = "failed";
    let providerResponse: string | null = null;
    let motiv: "provider_missing" | null = null;

    try {
      const settings = await this.clinicSettingsRepository.getByClinicId(clinicId);

      if (settings === null) {
        message = "(mesaj negenerat: setari clinica lipsa)";
        throw new Error("Setari clinica lipsa (clinic_settings).");
      }

      const clinicName = await this.voiceBookingRepository.getClinicDisplayName(clinicId);
      const config = await this.smsConfigService.resolveForClinic(clinicId);

      // MED-SMS-CONFIRM-002: confirmarea nu contine link (linkul se trimite in memento-ul de 24h),
      // deci nu se mai creeaza un link scurt pentru ea.
      message = buildVoiceConfirmationSmsText({
        timezone: settings.timezone,
        appointment,
        clinicName,
      });

      if (!config.is_configured) {
        providerResponse = "Gateway SMS neconfigurat (nici clinica, nici platforma, nici mediul).";
        motiv = "provider_missing";
        console.error("Voice confirmation SMS skipped: SMS gateway not configured", {
          clinic_id: clinicId,
          appointment_id: appointment.appointment_id,
          sursa: config.source,
        });
      } else {
        // MED-SMS-GATEWAY-001: acelasi gateway ca memento-urile (clinic -> platforma -> mediu),
        // nu doar setarile clinicii. Inainte, clinicile fara provider propriu raportau
        // "provider_missing" desi platforma avea gateway configurat.
        const result = await this.smsService.sendSmsViaProvider(phoneNumber, message, {
          token: config.token === "" ? undefined : config.token,
          username: config.username === "" ? undefined : config.username,
          password: config.password === "" ? undefined : config.password,
          providerName: config.provider_name === "" ? undefined : config.provider_name,
          senderName: config.sender_name === "" ? undefined : config.sender_name,
        });

        status = this.resolveSmsStatus(result.status, result.providerResponse ?? null);
        providerResponse = result.providerResponse ?? null;
      }
    } catch (error) {
      providerResponse = error instanceof Error ? error.message : String(error);
    }

    try {
      await this.clinicSettingsRepository.insertSmsHistory({
        clinic_id: clinicId,
        patient_id: appointment.patient_id,
        appointment_id: appointment.appointment_id,
        phone_number: phoneNumber,
        message,
        template_key: "confirmation",
        status,
        provider_response: providerResponse,
      });

      // MED-BILL-002: SMS-ul de confirmare vocala pleaca pe calea sincrona, ocolind coada,
      // deci il inregistram aici pentru facturare (o singura data per programare).
      await getClinicUsageService()?.recordSms({
        clinic_id: clinicId,
        provider: (await this.clinicSettingsRepository.getByClinicId(clinicId))?.sms_provider_name ?? "sms",
        message,
        status,
        sms_id: `voice-confirm:${appointment.appointment_id}`,
        metadata: { appointment_id: appointment.appointment_id, source: "voice_booking" },
      });
    } catch (error) {
      console.error("Voice confirmation SMS history write failed", {
        clinic_id: clinicId,
        appointment_id: appointment.appointment_id,
        error: error instanceof Error ? error.message : String(error),
      });
    }

    return { sent: status === "sent", reason: motiv };
  }

  /**
   * "sent" este acceptat numai daca raspunsul providerului contine un identificator real
   * de mesaj (SMS Sense: message_id). Raspunsurile simulate sau cele care indica eroare
   * rămân "failed", ca sa nu produca dovezi false de livrare.
   */
  private resolveSmsStatus(rawStatus: string, providerResponse: string | null): string {
    if (rawStatus !== "sent") {
      return rawStatus;
    }

    if (providerResponse === null || providerResponse.trim() === "") {
      return "failed";
    }

    let parsed: unknown;

    try {
      parsed = JSON.parse(providerResponse);
    } catch {
      return "failed";
    }

    const entries = Array.isArray(parsed) ? parsed : [parsed];
    const hasMessageId = entries.some((entry) => {
      if (entry === null || typeof entry !== "object") {
        return false;
      }

      const record = entry as Record<string, unknown>;
      const identifier = record.message_id ?? record.messageId;

      return typeof identifier === "string" && identifier.trim() !== "";
    });

    return hasMessageId ? "sent" : "failed";
  }

  private buildVoiceConfirmationSmsMessage(
    timezone: string,
    appointment: VoiceBookingAppointmentRecord,
    clinicName: string | null,
    shortLink: string,
  ): string {
    return buildVoiceConfirmationSmsText({ timezone, appointment, clinicName, shortLink });
  }

  /**
   * MED-VOICE-SMS-AFTER-001: programeaza confirmarea pe SMS, cu intarziere, ca sa pleaca DUPA apel.
   *
   * Se cheama imediat dupa rezervare (confirm), ca agentul sa nu mai aiba un pas separat de
   * unealta: fiecare pas in plus inseamna un tur de model, adica ~2 s de pauza si, uneori,
   * filler-ul "O clipa, va rog" al platformei. Worker-ul deduplica pe
   * (clinica, programare, template_key = confirmation_voice), deci o reluare nu dubleaza mesajul.
   */
  private async queueVoiceConfirmationSms(
    clinicId: number,
    appointment: VoiceBookingAppointmentRecord,
    phoneNumber: string,
  ): Promise<boolean> {
    try {
      const dejaTrimis = await this.voiceBookingRepository.confirmationSmsExists(clinicId, appointment.appointment_id);

      if (dejaTrimis) {
        return true;
      }

      const settings = await this.clinicSettingsRepository.getByClinicId(clinicId);

      if (settings === null) {
        return false;
      }

      const clinicName = await this.voiceBookingRepository.getClinicDisplayName(clinicId);
      const mesaj = this.buildVoiceConfirmationSmsMessage(settings.timezone, appointment, clinicName, "");

      if (mesaj === "") {
        return false;
      }

      await addSendSmsJob(
        {
          clinic_id: clinicId,
          appointment_id: appointment.appointment_id,
          patient_id: appointment.patient_id ?? null,
          phone_number: phoneNumber,
          message: mesaj,
          // Aceeasi cheie ca in sms_history: 'confirmation'.
          template_key: "confirmation",
        },
        { delay_ms: VOICE_CONFIRMATION_SMS_DELAY_MS },
      );

      return true;
    } catch {
      // Coada indisponibila: trimitem pe loc, ca pacientul sa primeasca totusi confirmarea.
      try {
        const rezultat = await this.sendVoiceConfirmationSms(clinicId, appointment, phoneNumber);

        return rezultat.sent;
      } catch {
        return false;
      }
    }
  }

  private toConfirmResponse(
    appointment: VoiceBookingAppointmentRecord,
    recovered: boolean,
    phoneCorrected = false,
  ): VoiceConfirmResponseDto {
    return {
      appointment_id: appointment.appointment_id,
      appointment_status: appointment.appointment_status,
      clinic_id: appointment.clinic_id,
      doctor_id: appointment.doctor_id,
      doctor_display_name: appointment.doctor_display_name,
      patient_id: appointment.patient_id,
      patient_display_name: appointment.patient_display_name,
      start_date_time: appointment.start_date_time,
      end_date_time: appointment.end_date_time,
      recovered,
      // MED-VOICE-ONCE-001: singura propozitie de rostit dupa inregistrare. Rezumatul se spune
      // inainte, o singura data; aici nu mai exista date pe care modelul sa le repeata.
      spoken_ro: "Bine, mulțumim!",
      ...(phoneCorrected
        ? {
          phone_corrected: true,
          note_ro: "Telefonul pacientului a fost actualizat cu numarul spus la confirmare. "
            + "Nu mai este nevoie de nimic: programarea este facuta.",
        }
        : {}),
    };
  }
}
