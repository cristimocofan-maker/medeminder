import { AppException } from "../../../shared/exceptions/app.exception";
import { buildSpokenAccess, parseMapsUrl } from "../../../shared/locations/location-access.utils";
import { describeScheduleRecurrenceRo } from "../../doctor-schedules/doctor-schedules.recurrence";
import {
  SPOKEN_WEEKDAYS,
  VOICE_CATALOG_MAX_SEARCH_MATCHES,
  VOICE_CATALOG_MAX_SERVICES,
} from "../constants/voice-catalog.constants";
import type {
  CatalogScheduleRow,
  CatalogServiceRow,
  VoiceCatalogRepository,
} from "../repositories/voice-catalog.repository";

/**
 * MED-VOICE-CATALOG-001
 *
 * Agentul vocal nu mai are datele clinicii scrise in prompt: locatiile, medicii,
 * serviciile cu preturi si programul se citesc la fiecare apel din aplicatie,
 * deci o modificare facuta in MedReminder se aude corect la urmatorul apel.
 */

export interface VoiceCatalogLocationView {
  location_id: number;
  name: string;
  city: string | null;
  address: string | null;
  phone: string | null;
  specializations: string[];
  /** Cati medici au program aici. 0 = nu se pot face programari la aceasta locatie. */
  doctors_available: number;
  can_book: boolean;
  spoken_label: string;
  /**
   * MED-LOC-003: orientarea pentru pacienti, scrisa de clinica. `spoken_access` este propozitia
   * gata de rostit, construita de server; `maps_url` se foloseste doar de unealta
   * `trimite_locatie`, niciodata rostit.
   */
  access_landmarks: string | null;
  access_transport: string | null;
  access_parking: string | null;
  access_entrance: string | null;
  maps_url: string | null;
  spoken_access: string | null;
}

export interface VoiceCatalogDoctorView {
  doctor_id: number;
  name: string;
  /** Numele gata de rostit, construit de server (fara gen ghicit de model). */
  spoken_name: string;
  specialization: string;
  location_ids: number[];
  /** MED-VOICE-CAS-001: contractul cu Casa de Asigurari este PE MEDIC, nu pe clinica. */
  accepts_cas: boolean;
  /** Propozitia gata de rostit pentru acest medic (cu sau fara CAS). */
  spoken_insurance: string;
  /**
   * MED-VOICE-DOC-CITY-001: orasele in care medicul ARE program.
   * Agentul nu are voie sa propuna un oras care nu apare aici (ex. Oana Dudu
   * consulta doar in Craiova, desi proctologia exista si in Targu Jiu).
   */
  cities: string[];
  /** Propozitia gata de rostit: "doctor X, Proctologie, in Craiova si Targu Jiu". */
  spoken_cities: string;
}

export interface VoiceCatalogOverviewView {
  clinic_name: string;
  clinic_phone: string | null;
  /**
   * MED-VOICE-TTS-001: numarul de telefon spus cifra cu cifra, construit de server.
   * Fara el, modelul citea uneori numarul ca pe o cifra mare ("sapte sute douazeci si unu
   * de milioane...") sau grupa cifrele gresit.
   */
  spoken_phone: string | null;
  clinic_email: string | null;
  clinic_website: string | null;
  clinic_address: string | null;
  /**
   * MED-VOICE-GREET-001: ora locala a clinicii si formulele potrivite momentului zilei.
   * Agentul primea "buna ziua" fix si il rostea si la 23:30. Acum primeste de la server ce
   * sa spuna, ca sa nu deduca el (si ca sa foloseasca si la inchiderea apelului).
   */
  local_time: string;
  part_of_day: "dimineata" | "ziua" | "seara";
  spoken_greeting: string;
  spoken_farewell: string;
  /**
   * MED-VOICE-CLOSE-002: propozitia completa de inchidere, construita de server.
   *
   * In apelurile din 22.11.2026 (dupa rescrierea promptului) agentul rostea doar „O zi bună!”,
   * pentru ca `spoken_farewell` este un fragment. Acum primeste tot ce trebuie spus, ca sa nu
   * poata scurta formula.
   */
  spoken_goodbye: string;
  /** false = clinica nu are program activ, deci agentul nu promite programari. */
  can_accept_appointments: boolean;
  /** Doar locatiile unde exista medic cu program: acestea se ofera pacientului. */
  locations: VoiceCatalogLocationView[];
  /** Locatii fara niciun medic cu program: NU se ofera, doar se explică daca intreaba. */
  unavailable_locations: Array<{ name: string; city: string | null }>;
  doctors: VoiceCatalogDoctorView[];
  specializations: string[];
  /**
   * MED-VOICE-SPOKEN-001: propozitii gata de rostit, ca modelul sa nu compuna liste.
   * "Proctologie: in Alexandria, Craiova, Slatina si Targu Jiu." /
   * "Proctologie, Craiova: doctor Bica Marius, doctor Catalin Dudu, doctor Lazar Marius Cosmin"
   */
  spoken_cities_by_specialization: string[];
  spoken_doctors_by_city: string[];
  /**
   * MED-VOICE-CITY-003: pentru fiecare specialitate, orasele in care exista medic cu program.
   * Agentul ofera DOAR aceste orase; altfel propunea orase fara serviciul cerut.
   */
  specialization_cities: Array<{
    specialization: string;
    cities: string[];
    /** Propozitia gata de rostit: "Proctologie: in Alexandria, Craiova, Slatina si Targu Jiu." */
    spoken: string;
    /** Medicii care consulta in fiecare oras, la aceasta specialitate. */
    by_city: Array<{
      city: string;
      doctors: string[];
      /** true = un singur medic in acel oras; agentul nu mai intreaba pe cine vrea. */
      only_one: boolean;
      spoken: string;
    }>;
  }>;
  /** MED-VOICE-CAS-001: conventia cu Casa de Asigurari de Sanatate, pe medic. */
  insurance: {
    /** Propozitia generala, pentru intrebarea pusa inainte de alegerea medicului. */
    spoken_default: string;
    /** Medici care lucreaza cu CAS (nume gata de rostit). */
    doctors_with_cas: string[];
    /** Medici care NU lucreaza cu CAS. */
    doctors_without_cas: string[];
    /** Instructiune pentru model (nu se rosteste). */
    note_ro: string;
  } | null;
  /**
   * MED-VOICE-PRICE-001: pretul consultatiei pe specializare, ca agentul sa nu mai
   * raspunda "se verifica la receptie" la intrebarea "cat costa?".
   * Date statice, luate o singura data la inceputul apelului.
   */
  consultation_prices: Array<{
    specialization: string;
    service: string;
    price_label: string;
    duration_minutes: number | null;
  }>;
  /**
   * MED-VOICE-PRICE-002: lista completa de servicii cu pret, ca agentul sa poata spune
   * orice pret din catalog (clinica are putine servicii, incape in raspuns).
   */
  services: Array<{
    specialization: string;
    name: string;
    price_label: string;
  }>;
}

export interface VoiceCatalogServiceView {
  name: string;
  price: number | null;
  price_label: string;
  duration_minutes: number | null;
}

export interface VoiceCatalogServiceGroupView {
  specialization: string;
  services: VoiceCatalogServiceView[];
}

export interface VoiceCatalogServicesView {
  location_id: number | null;
  groups: VoiceCatalogServiceGroupView[];
}

export interface VoiceCatalogServiceSearchView {
  /** FOUND = un singur rezultat, AMBIGUOUS = mai multe, NOT_FOUND = niciunul. */
  status: "FOUND" | "AMBIGUOUS" | "NOT_FOUND";
  query: string;
  matches: VoiceCatalogServiceView[];
}

export interface VoiceCatalogScheduleDayView {
  weekday: number;
  weekday_name: string;
  start_time: string;
  end_time: string;
  hours_label: string;
  appointment_duration_minutes: number;
  /** MED-SCHED-REC-001: „în fiecare săptămână”, „la 2 săptămâni (din 21.12.2026)”, „lunar: …”. */
  recurrence_label: string;
}

export interface VoiceCatalogScheduleView {
  doctor_id: number;
  location_id: number | null;
  days: VoiceCatalogScheduleDayView[];
}

const toPriceLabel = (value: string | null): string => {
  const parsed = value === null ? Number.NaN : Number(value);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return "preț la recepție";
  }

  return `${Number.isInteger(parsed) ? parsed : parsed.toFixed(2)} lei`;
};

/**
 * MED-VOICE-TTS-001: numarul spus cifra cu cifra, in cuvinte romanesti.
 * "0722145428" -> "zero sapte doi doi unu patru cinci patru doi opt".
 * Se foloseste pentru telefonul clinicii, ca agentul sa nu îl citească niciodata ca pe un numar.
 */
const SPOKEN_DIGITS = ["zero", "unu", "doi", "trei", "patru", "cinci", "șase", "șapte", "opt", "nouă"];

const buildSpokenDigits = (rawValue: string | null | undefined): string | null => {
  const raw = (rawValue ?? "").trim();

  if (raw === "") {
    return null;
  }

  // se normalizeaza la forma nationala: +40722145428 / 0040722145428 / "0722 145 428"
  // devin toate "0722145428"
  let digits = raw.replace(/[^\d+]/g, "");

  if (digits.startsWith("+")) {
    digits = digits.slice(1);
  } else if (digits.startsWith("00")) {
    digits = digits.slice(2);
  }

  if (digits.startsWith("40") && digits.length >= 11) {
    digits = "0" + digits.slice(2);
  }

  digits = digits.replace(/\D/g, "");

  if (digits === "") {
    return null;
  }

  return digits
    .split("")
    .map((digit) => SPOKEN_DIGITS[Number(digit)] ?? digit)
    .join(" ");
};

const buildLocationLabel = (row: {  name: string;
  city: string | null;
  address: string | null;
}): string => {
  const parts = [row.name];

  if (row.city !== null && row.city.trim() !== "" && row.city.trim() !== row.name.trim()) {
    parts.push(`din ${row.city.trim()}`);
  }

  const label = parts.join(" ");

  return row.address === null || row.address.trim() === "" ? label : `${label}, ${row.address.trim()}`;
};

export class VoiceCatalogService {
  constructor(private readonly repository: VoiceCatalogRepository) {}

  async getOverview(clinicId: number): Promise<VoiceCatalogOverviewView> {
    const [clinic, locations, doctors, doctorLocations, scheduleCount, locationDoctorCounts] =
      await Promise.all([
        this.repository.getClinic(clinicId),
        this.repository.listLocations(clinicId),
        this.repository.listDoctors(clinicId),
        this.repository.listDoctorLocations(clinicId),
        this.repository.countActiveSchedules(clinicId),
        this.repository.listLocationDoctorCounts(clinicId),
      ]);

    if (clinic === null) {
      throw new AppException(404, "CLINIC_NOT_FOUND", "Clinica nu exista.");
    }

    const locationsByDoctor = new Map<number, number[]>();

    for (const row of doctorLocations) {
      const doctorId = Number(row.doctor_id);
      const list = locationsByDoctor.get(doctorId) ?? [];
      list.push(Number(row.location_id));
      locationsByDoctor.set(doctorId, list);
    }

    const allSpecializations = [...new Set(doctors.map((doctor) => doctor.specialization_name))].sort();

    // MED-VOICE-FLOW-001: un flux incomplet nu se ofera. O specialitate intra in catalog doar
    // daca are si medic si cel putin un serviciu activ. Urologie, de exemplu, are servicii si
    // preturi, dar niciun medic, deci nu trebuie sa apara nici la preturi, nici la orase.
    const priceRows = await this.repository.listServices(clinicId, null, null, 40);
    const normalizat = (valoare: string): string =>
      valoare
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();
    const specializariCuServicii = new Set(priceRows.map((row) => normalizat(String(row.specialization_name ?? ""))));
    const offeredSpecializations = allSpecializations.filter((specializare) =>
      specializariCuServicii.has(normalizat(specializare)),
    );

    // Medicii din specialitati fara servicii nu se ofera nici ei (flux incomplet).
    const offeredDoctors = doctors.filter((doctor) => offeredSpecializations.includes(doctor.specialization_name));

    // Specializarile unei locatii se deduc din medicii care AU program acolo, nu din
    // location_specializations (care declara si specialitati fara niciun medic).
    const specializationsFor = (locationId: number): string[] => {
      const fromDoctors = offeredDoctors
        .filter((doctor) => (locationsByDoctor.get(Number(doctor.doctor_id)) ?? []).includes(locationId))
        .map((doctor) => doctor.specialization_name);

      return [...new Set(fromDoctors)].sort();
    };

    const doctorsPerLocation = new Map<number, number>();

    for (const row of locationDoctorCounts) {
      doctorsPerLocation.set(Number(row.location_id), Number(row.doctors));
    }

    // O locatie fara medic cu program nu se ofera: ar produce "nu am intervale" la finalul apelului.
    const bookableLocations: VoiceCatalogLocationView[] = locations
      .map((location) => {
        const doctorsAvailable = doctorsPerLocation.get(Number(location.location_id)) ?? 0;

        return {
          location_id: Number(location.location_id),
          name: location.name,
          city: location.city,
          address: location.address,
          phone: location.phone,
          specializations: specializationsFor(Number(location.location_id)),
          doctors_available: doctorsAvailable,
          can_book: doctorsAvailable > 0,
          spoken_label: buildLocationLabel(location),
          access_landmarks: location.access_landmarks,
          access_transport: location.access_transport,
          access_parking: location.access_parking,
          access_entrance: location.access_entrance,
          maps_url: parseMapsUrl(location.maps_url).url,
          spoken_access: buildSpokenAccess(location),
        };
      })
      .filter((location) => location.can_book);

    const clinicPhone =
      clinic.phone ?? locations.find((location) => (location.phone ?? "").trim() !== "")?.phone ?? null;

    const preturiPeSpecializare = new Map<string, { service: string; price: number | null; duration: number | null }>();

    for (const row of priceRows) {
      const numeServiciu = String(row.service_name ?? "").toLowerCase();
      const esteConsultatie = numeServiciu.includes("consult") || numeServiciu.includes("consulta");

      if (!esteConsultatie) {
        continue;
      }

      const specializare = String(row.specialization_name ?? "");

      // MED-VOICE-FLOW-001: preturi doar pentru specialitatile care au si medic.
      if (!offeredSpecializations.includes(specializare)) {
        continue;
      }
      const pret = row.price === null ? Number.NaN : Number(row.price);
      const existent = preturiPeSpecializare.get(specializare);

      // Pastram cea mai ieftina consultatie pe specializare: e cifra pe care o intreaba pacientul.
      if (existent === undefined || (Number.isFinite(pret) && pret < (existent.price ?? Number.POSITIVE_INFINITY))) {
        preturiPeSpecializare.set(specializare, {
          service: String(row.service_name ?? ""),
          price: Number.isFinite(pret) ? pret : null,
          duration: row.duration_minutes === null ? null : Number(row.duration_minutes),
        });
      }
    }

    const consultationPrices = [...preturiPeSpecializare.entries()]
      .slice(0, 10)
      .map(([specializare, date]) => ({
        specialization: specializare,
        service: date.service,
        price_label: toPriceLabel(date.price === null ? null : String(date.price)),
        duration_minutes: date.duration,
      }));

    // MED-VOICE-CITY-003: orasele reale pentru fiecare specialitate (medic cu program acolo).
    const cityById = new Map<number, string>();

    for (const location of bookableLocations) {
      const oras = (location.city ?? "").trim();

      if (oras !== "") {
        cityById.set(location.location_id, oras);
      }
    }

    const orasePeSpecializare = new Map<string, string[]>();

    for (const doctor of offeredDoctors) {
      const specializare = doctor.specialization_name;

      for (const locationId of locationsByDoctor.get(Number(doctor.doctor_id)) ?? []) {
        const oras = cityById.get(locationId);

        if (oras === undefined) {
          continue;
        }

        const lista = orasePeSpecializare.get(specializare) ?? [];

        if (!lista.includes(oras)) {
          lista.push(oras);
        }

        orasePeSpecializare.set(specializare, lista);
      }
    }

    const specializationCities = [...orasePeSpecializare.entries()]
      .map(([specializare, orase]) => {
        const sortate = orase.sort();
        // MED-VOICE-DOC-CITY-002: medicii pe oras, gata de rostit. Modelul nu mai compune
        // liste: le citeste. De aici veneau "avem Craiova si Targu Jiu la gastro".
        const byCity = sortate.map((oras) => {
          const nume = offeredDoctors
            .filter((doctor) => doctor.specialization_name === specializare)
            .filter((doctor) =>
              (locationsByDoctor.get(Number(doctor.doctor_id)) ?? []).some(
                (locationId) => (cityById.get(locationId) ?? "") === oras,
              ),
            )
            .map((doctor) => `doctor ${doctor.display_name}`)
            .sort();

          return {
            city: oras,
            doctors: nume,
            only_one: nume.length === 1,
            spoken: `${oras}: ${nume.join(", ")}`,
          };
        });

        return {
          specialization: specializare,
          cities: sortate,
          spoken: `${specializare}: ${
            sortate.length === 1
              ? `doar in ${sortate[0]}`
              : `in ${sortate.slice(0, -1).join(", ")} si ${sortate[sortate.length - 1]}`
          }.`,
          by_city: byCity,
        };
      })
      .sort((a, b) => a.specialization.localeCompare(b.specialization));

    return {
      // MED-VOICE-GREET-001: ora locala a clinicii + formulele potrivite momentului zilei.
      // Se calculeaza pe server, ca agentul sa spuna "bună seara" la 23:30 si "o seară bună"
      // la final, fara sa deduca el din ceas.
      ...(() => {
        const timezone = process.env.CLINIC_TIMEZONE || "Europe/Bucharest";
        let oraLocala = new Date().getHours();
        let minuteLocale = new Date().getMinutes();

        try {
          const bucati = new Intl.DateTimeFormat("ro-RO", {
            timeZone: timezone,
            hour: "2-digit",
            minute: "2-digit",
            hourCycle: "h23",
          }).formatToParts(new Date());
          oraLocala = Number(bucati.find((parte) => parte.type === "hour")?.value ?? oraLocala);
          minuteLocale = Number(bucati.find((parte) => parte.type === "minute")?.value ?? minuteLocale);
        } catch {
          // fus orar invalid in configurare: ramane ora serverului
        }

        const parteaZilei: "dimineata" | "ziua" | "seara" =
          oraLocala >= 18 || oraLocala < 5 ? "seara" : oraLocala < 11 ? "dimineata" : "ziua";
        const salut = parteaZilei === "dimineata" ? "bună dimineața" : parteaZilei === "seara" ? "bună seara" : "bună ziua";
        // MED-VOICE-CLOSE-002: formula intreaga, nu doar fragmentul "o zi buna".
        const numeClinica = String(clinic.display_name ?? "").trim();
        const urareInchidere = parteaZilei === "seara" ? "O seară bună" : "O zi bună";

        return {
          local_time: `${String(oraLocala).padStart(2, "0")}:${String(minuteLocale).padStart(2, "0")}`,
          part_of_day: parteaZilei,
          spoken_greeting: salut,
          spoken_farewell: parteaZilei === "seara" ? "o seară bună" : "o zi bună",
          spoken_goodbye:
            numeClinica === ""
              ? `${urareInchidere}!`
              : `Vă mulțumesc că ați sunat la ${numeClinica}! ${urareInchidere}!`,
        };
      })(),
      // MED-VOICE-SPOKEN-001: primele doua campuri sunt propozitii gata de rostit.
      // Modelul le citeste; nu are ce sa compuna (de aici veneau medicii inventati).
      spoken_cities_by_specialization: specializationCities.map((intrare) => intrare.spoken),
      spoken_doctors_by_city: specializationCities.flatMap((intrare) =>
        intrare.by_city.map((oras) => `${intrare.specialization}, ${oras.spoken}`),
      ),
      clinic_name: clinic.display_name,
      clinic_phone: clinicPhone,
      spoken_phone: buildSpokenDigits(clinicPhone),
      clinic_email: clinic.email,
      clinic_website: clinic.website,
      clinic_address: clinic.address,
      // MED-VOICE-CAS-001: confirmat de clinica (06.11.2026) - NU lucreaza cu Casa de Asigurari.
      // Contractul este PE MEDIC (`doctors.accepts_cas`), deci raspunsul se compune din lista reala.
      insurance: (() => {
        const cuCas = offeredDoctors.filter((doctor) => doctor.accepts_cas === true).map((doctor) => `doctor ${doctor.display_name}`);
        const faraCas = offeredDoctors
          .filter((doctor) => doctor.accepts_cas !== true)
          .map((doctor) => `doctor ${doctor.display_name}`);

        const general =
          cuCas.length === 0
            ? "Nu lucram cu Casa de Asigurari de Sanatate. Toate consultatiile si serviciile sunt contra cost."
            : cuCas.length === offeredDoctors.length
              ? "TotI medicii clinicii lucreaza cu Casa de Asigurari de Sanatate."
              : `Cu Casa de Asigurari lucreaza ${cuCas.join(", ")}. ${faraCas.join(", ")} nu lucreaza cu casa.`;

        return {
          spoken_default: general,
          doctors_with_cas: cuCas,
          doctors_without_cas: faraCas,
          note_ro:
            "Intrebarea despre Casa de Asigurari se raspunde pe MEDIC: fiecare medic are accepts_cas si "
            + "spoken_insurance. Daca pacientul nu a ales inca medicul, rosteste spoken_default; dupa ce l-a ales, "
            + "rosteste spoken_insurance al medicului. Nu promite decontare si nu inventa conditii.",
        };
      })(),
      can_accept_appointments: scheduleCount > 0 && offeredDoctors.length > 0,
      locations: bookableLocations,
      unavailable_locations: locations
        .filter((location) => (doctorsPerLocation.get(Number(location.location_id)) ?? 0) === 0)
        .map((location) => ({ name: location.name, city: location.city })),
      doctors: offeredDoctors.map((doctor) => {
        const doctorId = Number(doctor.doctor_id);
        // MED-VOICE-DOC-CITY-001: doar orasele in care medicul are program real.
        const orase = [
          ...new Set(
            (locationsByDoctor.get(doctorId) ?? [])
              .map((locationId) => cityById.get(locationId) ?? "")
              .filter((oras) => oras !== ""),
          ),
        ].sort();

        return {
          doctor_id: doctorId,
          name: doctor.display_name,
          spoken_name: `doctor ${doctor.display_name}`,
          specialization: doctor.specialization_name,
          accepts_cas: doctor.accepts_cas === true,
          spoken_insurance:
            doctor.accepts_cas === true
              ? `doctor ${doctor.display_name} lucreaza cu Casa de Asigurari de Sanatate.`
              : `doctor ${doctor.display_name} nu lucreaza cu Casa de Asigurari de Sanatate; consultatia este contra cost.`,
          location_ids: locationsByDoctor.get(doctorId) ?? [],
          cities: orase,
          spoken_cities:
            orase.length === 0
              ? "fara oras"
              : orase.length === 1
                ? `in ${orase[0]}`
                : `in ${orase.slice(0, -1).join(", ")} si ${orase[orase.length - 1]}`,
        };
      }),
      specializations: offeredSpecializations,
      specialization_cities: specializationCities,
      consultation_prices: consultationPrices,
      services: priceRows
        .filter((row) => offeredSpecializations.includes(String(row.specialization_name ?? "")))
        .slice(0, 40)
        .map((row) => ({
          specialization: String(row.specialization_name ?? ""),
          name: String(row.service_name ?? ""),
          price_label: toPriceLabel(row.price === null ? null : String(row.price)),
        })),
    };
  }

  async getServices(
    clinicId: number,
    locationId: number | null,
    specialization: string | null,
  ): Promise<VoiceCatalogServicesView> {
    const rows = await this.repository.listServices(
      clinicId,
      locationId,
      specialization,
      VOICE_CATALOG_MAX_SERVICES,
    );

    return {
      location_id: locationId,
      groups: this.groupServices(rows),
    };
  }

  /** Cautare punctuala dupa nume, cu statusuri clare: agentul stie exact ce sa spuna. */
  async searchServices(
    clinicId: number,
    locationId: number | null,
    term: string,
  ): Promise<VoiceCatalogServiceSearchView> {
    const cleanTerm = term.trim();

    if (cleanTerm.length < 3) {
      return { status: "NOT_FOUND", query: cleanTerm, matches: [] };
    }

    const rows = await this.repository.searchServices(
      clinicId,
      locationId,
      cleanTerm,
      VOICE_CATALOG_MAX_SEARCH_MATCHES,
    );

    return {
      status: rows.length === 0 ? "NOT_FOUND" : rows.length === 1 ? "FOUND" : "AMBIGUOUS",
      query: cleanTerm,
      matches: rows.map((row) => ({
        name: row.service_name,
        price: row.price === null ? null : Number(row.price),
        price_label: toPriceLabel(row.price),
        duration_minutes: row.duration_minutes === null ? null : Number(row.duration_minutes),
      })),
    };
  }

  async getSchedule(
    clinicId: number,
    doctorId: number,
    locationId: number | null,
  ): Promise<VoiceCatalogScheduleView> {
    const rows = await this.repository.listSchedule(clinicId, doctorId, locationId);

    return {
      doctor_id: doctorId,
      location_id: locationId,
      days: rows
        .slice()
        .sort((left, right) => Number(left.weekday) - Number(right.weekday) || Number(left.location_id) - Number(right.location_id))
        .map((row: CatalogScheduleRow) => ({
          weekday: Number(row.weekday),
          weekday_name: SPOKEN_WEEKDAYS[Number(row.weekday)] ?? String(row.weekday),
          start_time: row.start_time,
          end_time: row.end_time,
          recurrence_label: describeScheduleRecurrenceRo({
            weekday: Number(row.weekday),
            is_active: true,
            recurrence_weeks: row.recurrence_weeks === null ? 1 : Number(row.recurrence_weeks),
            recurrence_anchor_date: row.recurrence_anchor_date,
            recurrence_month_week:
              row.recurrence_month_week === null || row.recurrence_month_week === undefined
                ? null
                : Number(row.recurrence_month_week),
          }),
          hours_label: `între ${row.start_time} și ${row.end_time}`,
          appointment_duration_minutes: Number(row.appointment_duration_minutes),
        })),
    };
  }

  private groupServices(rows: CatalogServiceRow[]): VoiceCatalogServiceGroupView[] {
    const groups = new Map<string, VoiceCatalogServiceView[]>();

    for (const row of rows) {
      const list = groups.get(row.specialization_name) ?? [];
      list.push({
        name: row.service_name,
        price: row.price === null ? null : Number(row.price),
        price_label: toPriceLabel(row.price),
        duration_minutes: row.duration_minutes,
      });
      groups.set(row.specialization_name, list);
    }

    return [...groups.entries()].map(([specialization, services]) => ({ specialization, services }));
  }
}
