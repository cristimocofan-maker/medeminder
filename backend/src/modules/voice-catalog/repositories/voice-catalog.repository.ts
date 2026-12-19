import type { DatabaseClient } from "../../../shared/types/database.types";

/** MED-VOICE-CATALOG-001: citirea catalogului clinicii (locatii, medici, servicii, program). */

export interface CatalogClinicRow {
  display_name: string;
  phone: string | null;
  email: string | null;
  website: string | null;
  address: string | null;
}

export interface CatalogLocationRow {
  location_id: number;
  name: string;
  city: string | null;
  address: string | null;
  phone: string | null;
  sort_order: number;
  /** MED-LOC-003: informatiile de orientare scrise de clinica. */
  access_landmarks: string | null;
  access_transport: string | null;
  access_parking: string | null;
  access_entrance: string | null;
  maps_url: string | null;
}

export interface CatalogLocationSpecializationRow {
  location_id: number;
  specialization_name: string;
}

export interface CatalogDoctorRow {
  doctor_id: number;
  display_name: string;
  specialization_name: string;
  /** MED-VOICE-CAS-001: medicul lucreaza sau nu cu Casa de Asigurari. */
  accepts_cas: boolean;
}

export interface CatalogDoctorLocationRow {
  doctor_id: number;
  location_id: number;
}

export interface CatalogServiceRow {
  specialization_name: string;
  service_name: string;
  price: string | null;
  duration_minutes: number | null;
}

export interface CatalogScheduleRow {
  location_id: number;
  weekday: number;
  start_time: string;
  end_time: string;
  appointment_duration_minutes: number;
  /** MED-SCHED-REC-001: recurenta programului. */
  recurrence_weeks: number;
  recurrence_anchor_date: string | null;
  recurrence_month_week: number | null;
}

const clinicQuery = `
  SELECT display_name, phone, email, website, address
    FROM clinics
   WHERE clinic_id = $1
   LIMIT 1;
`;

const locationsQuery = `
  SELECT location_id, name, city, address, phone, sort_order,
         access_landmarks, access_transport, access_parking, access_entrance, maps_url
    FROM clinic_locations
   WHERE clinic_id = $1 AND is_active
   ORDER BY sort_order ASC, location_id ASC;
`;

const locationSpecializationsQuery = `
  SELECT lst.location_id, sp.display_name AS specialization_name
    FROM location_specializations lst
    JOIN specializations sp ON sp.specialization_id = lst.specialization_id
   WHERE lst.clinic_id = $1 AND lst.is_active
   ORDER BY lst.location_id ASC, sp.display_name ASC;
`;

const doctorsQuery = `
  SELECT d.doctor_id, d.display_name, sp.display_name AS specialization_name, d.accepts_cas
    FROM doctors d
    JOIN specializations sp ON sp.specialization_id = d.specialization_id
   WHERE d.clinic_id = $1 AND d.is_active
   ORDER BY sp.display_name ASC, d.display_name ASC;
`;

const doctorLocationsQuery = `
  SELECT DISTINCT doctor_id, location_id
    FROM doctor_schedules
   WHERE clinic_id = $1 AND is_active
   ORDER BY doctor_id ASC, location_id ASC;
`;

/** Cati medici au program la fiecare locatie (o locatie fara medici nu poate primi programari). */
const locationDoctorCountQuery = `
  SELECT location_id, COUNT(DISTINCT doctor_id)::int AS doctors
    FROM doctor_schedules
   WHERE clinic_id = $1 AND is_active
   GROUP BY location_id;
`;

/**
 * Serviciile clinicii, cu pretul din catalog.
 * Un serviciu se ofera la locatie doar daca specializarea si serviciul sunt bifate acolo
 * (acelasi principiu ca in pagina de locatii).
 */
const servicesQuery = `
  SELECT sp.display_name AS specialization_name,
         s.service_name,
         s.price::text AS price,
         s.duration_minutes
    FROM specialization_services s
    JOIN specializations sp ON sp.specialization_id = s.specialization_id
    LEFT JOIN location_services ls
           ON ls.service_id = s.service_id AND ls.location_id = $2::bigint
    LEFT JOIN location_specializations lsp
           ON lsp.specialization_id = s.specialization_id AND lsp.location_id = $2::bigint
   WHERE s.clinic_id = $1
     AND s.is_active
     AND ($2::bigint IS NULL OR (COALESCE(lsp.is_active, TRUE) AND COALESCE(ls.is_active, TRUE)))
     AND ($3::text IS NULL OR lower(sp.display_name) = lower($3::text))
   ORDER BY sp.display_name ASC, s.service_name ASC
   LIMIT $4;
`;

const scheduleQuery = `
  SELECT location_id,
         weekday,
         TO_CHAR(start_time, 'HH24:MI') AS start_time,
         TO_CHAR(end_time, 'HH24:MI') AS end_time,
         appointment_duration_minutes,
         recurrence_weeks,
         TO_CHAR(recurrence_anchor_date, 'YYYY-MM-DD') AS recurrence_anchor_date,
         recurrence_month_week
    FROM doctor_schedules
   WHERE clinic_id = $1
     AND doctor_id = $2
     AND is_active
     AND ($3::bigint IS NULL OR location_id = $3::bigint)
   ORDER BY location_id ASC, weekday ASC;
`;

/** Cate programe active are clinica - daca nu are niciunul, agentul nu promite programari. */
const scheduleCountQuery = `
  SELECT COUNT(*)::int AS total
    FROM doctor_schedules
   WHERE clinic_id = $1 AND is_active;
`;

/**
 * Cautarea unui serviciu dupa nume (sau dupa specializare), pentru intrebari punctuale.
 * Cautarea este insensibila la diacritice si accepta mai multe cuvinte: fiecare cuvant
 * trebuie sa apara in numele serviciului sau al specializarii ("consultatie proctologie").
 */
const searchServicesQuery = `
  SELECT sp.display_name AS specialization_name,
         s.service_name,
         s.price::text AS price,
         s.duration_minutes
    FROM specialization_services s
    JOIN specializations sp ON sp.specialization_id = s.specialization_id
    LEFT JOIN location_services ls
           ON ls.service_id = s.service_id AND ls.location_id = $2::bigint
    LEFT JOIN location_specializations lsp
           ON lsp.specialization_id = s.specialization_id AND lsp.location_id = $2::bigint
   WHERE s.clinic_id = $1
     AND s.is_active
     AND ($2::bigint IS NULL OR (COALESCE(lsp.is_active, TRUE) AND COALESCE(ls.is_active, TRUE)))
     AND (
       SELECT COALESCE(bool_and(
         translate(lower(COALESCE(s.service_name, '') || ' ' || sp.display_name), 'ăâîșțşţ', 'aaistst')
           LIKE '%' || translate(lower(btrim(word)), 'ăâîșțşţ', 'aaistst') || '%'
       ), TRUE)
         FROM unnest(string_to_array($3::text, ' ')) AS word
        WHERE btrim(word) <> ''
     )
   ORDER BY lower(s.service_name) ASC
   LIMIT $4;
`;

export class VoiceCatalogRepository {
  constructor(private readonly databaseClient: DatabaseClient) {}

  async getClinic(clinicId: number): Promise<CatalogClinicRow | null> {
    const result = await this.databaseClient.query<CatalogClinicRow>(clinicQuery, [clinicId]);

    return result.rows[0] ?? null;
  }

  async listLocations(clinicId: number): Promise<CatalogLocationRow[]> {
    const result = await this.databaseClient.query<CatalogLocationRow>(locationsQuery, [clinicId]);

    return result.rows;
  }

  async listLocationSpecializations(clinicId: number): Promise<CatalogLocationSpecializationRow[]> {
    const result = await this.databaseClient.query<CatalogLocationSpecializationRow>(
      locationSpecializationsQuery,
      [clinicId],
    );

    return result.rows;
  }

  async listDoctors(clinicId: number): Promise<CatalogDoctorRow[]> {
    const result = await this.databaseClient.query<CatalogDoctorRow>(doctorsQuery, [clinicId]);

    return result.rows;
  }

  async listDoctorLocations(clinicId: number): Promise<CatalogDoctorLocationRow[]> {
    const result = await this.databaseClient.query<CatalogDoctorLocationRow>(doctorLocationsQuery, [clinicId]);

    return result.rows;
  }

  async listLocationDoctorCounts(clinicId: number): Promise<Array<{ location_id: number; doctors: number }>> {
    const result = await this.databaseClient.query<{ location_id: number; doctors: number }>(
      locationDoctorCountQuery,
      [clinicId],
    );

    return result.rows;
  }

  async listServices(
    clinicId: number,
    locationId: number | null,
    specialization: string | null,
    limit: number,
  ): Promise<CatalogServiceRow[]> {
    const result = await this.databaseClient.query<CatalogServiceRow>(servicesQuery, [
      clinicId,
      locationId,
      specialization,
      limit,
    ]);

    return result.rows;
  }

  async listSchedule(
    clinicId: number,
    doctorId: number,
    locationId: number | null,
  ): Promise<CatalogScheduleRow[]> {
    const result = await this.databaseClient.query<CatalogScheduleRow>(scheduleQuery, [
      clinicId,
      doctorId,
      locationId,
    ]);

    return result.rows;
  }

  async countActiveSchedules(clinicId: number): Promise<number> {
    const result = await this.databaseClient.query<{ total: number }>(scheduleCountQuery, [clinicId]);

    return result.rows[0]?.total ?? 0;
  }

  async searchServices(
    clinicId: number,
    locationId: number | null,
    term: string,
    limit: number,
  ): Promise<CatalogServiceRow[]> {
    const result = await this.databaseClient.query<CatalogServiceRow>(searchServicesQuery, [
      clinicId,
      locationId,
      term,
      limit,
    ]);

    return result.rows;
  }
}
