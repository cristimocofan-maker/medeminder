import type { DatabaseClient } from "../../../shared/types/database.types";
import type {
  VoiceBookingAppointmentRecord,
  VoiceBookingHoldRecord,
  VoiceBookingIntentRecord,
  VoiceBookingPatientRecord,
} from "../types/voice-booking.types";
import { voiceClosePendingSiblingsQuery } from "../../voice/repositories/voice.queries";
import {
  voiceAppointmentByIdQuery,
  voiceAppointmentByMarkerQuery,
  voiceClinicDisplayNameQuery,
  voiceClinicGuardQuery,
  voiceDoctorDisplayNameQuery,
  voiceHoldByIdQuery,
  voiceHoldByKeyQuery,
  voiceIntentByIdQuery,
  voiceIntentFamilyQuery,
  voiceIntentByKeyQuery,
  voiceIntentClaimQuery,
  voiceIntentLinkAppointmentQuery,
  voiceIntentReleaseClaimQuery,
  voiceIntentUpdateNameQuery,
  voiceIntentUpdatePhoneQuery,
  voiceClinicLocationsQuery,
  voiceClinicDoctorsQuery,
  voiceDoctorSchedulesQuery,
  voiceConfirmationSmsExistsQuery,
  voiceLocationLabelQuery,
  voiceLocationForSmsQuery,
  voiceLocationSmsExistsQuery,
  voicePatientByPhoneQuery,
  voicePatientUpdateNameQuery,
  voiceClinicPhonesQuery,
} from "./voice-booking.queries";

interface IntentRow {
  voice_request_id: number | string;
  clinic_id: number | string;
  request_key: string;
  payload_hash: string;
  caller_name: string;
  caller_phone: string;
  requested_doctor_id: number | string | null;
  location_id: number | string | null;
  preferred_from: string | null;
  preferred_to: string | null;
  status: string;
  appointment_id: number | string | null;
}

const mapIntent = (row: IntentRow): VoiceBookingIntentRecord => ({
  voice_request_id: Number(row.voice_request_id),
  clinic_id: Number(row.clinic_id),
  request_key: String(row.request_key),
  payload_hash: String(row.payload_hash),
  caller_name: String(row.caller_name),
  caller_phone: String(row.caller_phone),
  requested_doctor_id: row.requested_doctor_id === null ? null : Number(row.requested_doctor_id),
  location_id: row.location_id === null || row.location_id === undefined ? null : Number(row.location_id),
  preferred_from: row.preferred_from,
  preferred_to: row.preferred_to,
  status: String(row.status),
  appointment_id: row.appointment_id === null ? null : Number(row.appointment_id),
});

export class VoiceBookingRepository {
  constructor(private readonly databaseClient: DatabaseClient) {}

  async getIntentByKey(clinicId: number, requestKey: string): Promise<VoiceBookingIntentRecord | null> {
    const result = await this.databaseClient.query<IntentRow>(voiceIntentByKeyQuery, [clinicId, requestKey]);

    return result.rows.length === 0 ? null : mapIntent(result.rows[0]);
  }

  async getHoldByKey(clinicId: number, holdKey: string): Promise<VoiceBookingHoldRecord | null> {
    const result = await this.databaseClient.query<{
      hold_id: number | string;
      clinic_id: number | string;
      doctor_id: number | string;
      hold_key: string;
      start_date_time: string;
      end_date_time: string;
      status: string;
      expires_at: string;
    }>(voiceHoldByKeyQuery, [clinicId, holdKey]);

    if (result.rows.length === 0) {
      return null;
    }

    const row = result.rows[0];

    return {
      hold_id: Number(row.hold_id),
      clinic_id: Number(row.clinic_id),
      doctor_id: Number(row.doctor_id),
      hold_key: row.hold_key,
      start_date_time: row.start_date_time,
      end_date_time: row.end_date_time,
      status: row.status,
      expires_at: row.expires_at,
    };
  }

  async getIntentFamily(clinicId: number, requestKey: string): Promise<VoiceBookingIntentRecord[]> {    const result = await this.databaseClient.query<IntentRow>(voiceIntentFamilyQuery, [clinicId, requestKey]);

    return result.rows.map(mapIntent);
  }

  async getIntentById(clinicId: number, voiceRequestId: number): Promise<VoiceBookingIntentRecord | null> {
    const result = await this.databaseClient.query<IntentRow>(voiceIntentByIdQuery, [clinicId, voiceRequestId]);

    return result.rows.length === 0 ? null : mapIntent(result.rows[0]);
  }

  async claimIntent(clinicId: number, voiceRequestId: number): Promise<boolean> {
    const result = await this.databaseClient.query<{ voice_request_id: number | string }>(
      voiceIntentClaimQuery,
      [clinicId, voiceRequestId],
    );

    return result.rowCount > 0;
  }

  async linkAppointment(clinicId: number, voiceRequestId: number, appointmentId: number): Promise<boolean> {
    const result = await this.databaseClient.query<{ voice_request_id: number | string }>(
      voiceIntentLinkAppointmentQuery,
      [clinicId, voiceRequestId, appointmentId],
    );

    return result.rowCount > 0;
  }

  async releaseClaim(clinicId: number, voiceRequestId: number): Promise<void> {
    await this.databaseClient.query(voiceIntentReleaseClaimQuery, [clinicId, voiceRequestId]);
  }

  /** MED-VOICE-BOOKING-002: corecteaza telefonul cererii vocale la confirmare. */
  /** MED-VOICE-NAME-003: corectarea numelui declarat (doar cat timp nu exista programare). */
  async updateCallerName(clinicId: number, voiceRequestId: number, callerName: string): Promise<boolean> {
    const result = await this.databaseClient.query<{ voice_request_id: number | string }>(
      voiceIntentUpdateNameQuery,
      [clinicId, voiceRequestId, callerName],
    );

    return result.rowCount > 0;
  }

  async updateCallerPhone(clinicId: number, voiceRequestId: number, callerPhone: string): Promise<boolean> {    const result = await this.databaseClient.query<{ voice_request_id: number | string }>(
      voiceIntentUpdatePhoneQuery,
      [clinicId, voiceRequestId, callerPhone],
    );

    return result.rowCount > 0;
  }

  /** MED-VOICE-PHONE-001: numerele clinicii, ca sa nu fie confundate cu numarul pacientului. */
  async listClinicPhones(clinicId: number): Promise<string[]> {
    const result = await this.databaseClient.query<{ phone: string | null }>(voiceClinicPhonesQuery, [clinicId]);

    return result.rows.map((row) => String(row.phone ?? "")).filter((phone) => phone.trim() !== "");
  }

  /** MED-VOICE-NAME-004: corecteaza numele din fisa pacientului dupa ce programarea exista. */
  async updatePatientName(clinicId: number, patientId: number, patientName: string): Promise<boolean> {
    const result = await this.databaseClient.query<{ patient_id: number | string }>(
      voicePatientUpdateNameQuery,
      [clinicId, patientId, patientName],
    );

    return result.rowCount > 0;
  }

  async findPatientByPhone(clinicId: number, phone: string): Promise<VoiceBookingPatientRecord[]> {
    const result = await this.databaseClient.query<{
      patient_id: number | string;
      display_name: string;
      phone_number: string | null;
    }>(voicePatientByPhoneQuery, [clinicId, phone]);

    return result.rows.map((row) => ({
      patient_id: Number(row.patient_id),
      patient_display_name: String(row.display_name),
      phone_number: row.phone_number,
    }));
  }

  async findAppointmentByMarker(clinicId: number, marker: string): Promise<VoiceBookingAppointmentRecord | null> {
    const result = await this.databaseClient.query<VoiceBookingAppointmentRecord>(
      voiceAppointmentByMarkerQuery,
      [clinicId, marker],
    );

    return result.rows.length === 0 ? null : this.mapAppointment(result.rows[0]);
  }

  async getAppointmentById(clinicId: number, appointmentId: number): Promise<VoiceBookingAppointmentRecord | null> {
    const result = await this.databaseClient.query<VoiceBookingAppointmentRecord>(
      voiceAppointmentByIdQuery,
      [clinicId, appointmentId],
    );

    return result.rows.length === 0 ? null : this.mapAppointment(result.rows[0]);
  }

  async getDoctorDisplayName(clinicId: number, doctorId: number): Promise<string | null> {
    const result = await this.databaseClient.query<{ display_name: string }>(
      voiceDoctorDisplayNameQuery,
      [clinicId, doctorId],
    );

    return result.rows.length === 0 ? null : String(result.rows[0].display_name);
  }

  async getLocationLabel(
    clinicId: number,
    locationId: number | null,
  ): Promise<{ name: string; city: string | null } | null> {
    if (locationId === null) {
      return null;
    }

    const result = await this.databaseClient.query<{ name: string; city: string | null }>(
      voiceLocationLabelQuery,
      [clinicId, locationId],
    );

    if (result.rows.length === 0) {
      return null;
    }

    return { name: String(result.rows[0].name), city: result.rows[0].city };
  }

  /** Toate locatiile clinicii, ca agentul sa poata spune orasul fiecarui interval liber. */
  async listLocations(clinicId: number): Promise<Array<{ location_id: number; name: string; city: string | null }>> {
    const result = await this.databaseClient.query<{
      location_id: number | string;
      name: string;
      city: string | null;
    }>(voiceClinicLocationsQuery, [clinicId]);

    return result.rows.map((row) => ({
      location_id: Number(row.location_id),
      name: String(row.name),
      city: row.city,
    }));
  }

  /**
   * MED-VOICE-LOC-001: locatia pentru SMS-ul cu harta. Intoarce null daca nu exista nicio
   * locatie care sa corespunda criteriilor primite.
   */
  /**
   * MED-VOICE-REQ-001: la confirmare se inchid toate cererile "nou" ale aceluiasi numar, ca receptia
   * sa nu rămînă cu cereri fantoma din acelasi apel (nume corectat de mai multe ori).
   */
  async closePendingSiblings(clinicId: number, callerPhone: string, appointmentId: number): Promise<void> {
    await this.databaseClient.query(voiceClosePendingSiblingsQuery, [clinicId, callerPhone, appointmentId]);
  }

  async getLocationForSms(
    clinicId: number,
    locationId: number | null,
    city: string | null,
  ): Promise<{ location_id: number; name: string; city: string | null; address: string | null; maps_url: string | null } | null> {
    if (locationId === null && (city === null || city.trim() === "")) {
      return null;
    }

    const result = await this.databaseClient.query<{
      location_id: number | string;
      name: string;
      city: string | null;
      address: string | null;
      maps_url: string | null;
    }>(voiceLocationForSmsQuery, [clinicId, locationId, city === null || city.trim() === "" ? null : city.trim()]);

    const row = result.rows[0];

    if (row === undefined) {
      return null;
    }

    return {
      location_id: Number(row.location_id),
      name: String(row.name),
      city: row.city,
      address: row.address,
      maps_url: row.maps_url,
    };
  }

  /** MED-VOICE-LOC-001: linkul a plecat deja catre acest numar in ultimele 10 minute? */
  async locationSmsRecentlySent(clinicId: number, phone: string): Promise<boolean> {
    const result = await this.databaseClient.query(voiceLocationSmsExistsQuery, [clinicId, phone]);

    return result.rowCount !== null && result.rowCount > 0;
  }

  /**
   * MED-VOICE-DOC-001: medicii activi ai clinicii.
   * "Vreau la proctologie" nu numeste un medic, deci disponibilitatea se verifica
   * la toti medicii specialitatii, nu doar la unul ales la intamplare.
   */
  async listDoctors(
    clinicId: number,
  ): Promise<Array<{ doctor_id: number; display_name: string; specialization_name: string }>> {
    const result = await this.databaseClient.query<{
      doctor_id: number | string;
      display_name: string;
      specialization_name: string;
    }>(voiceClinicDoctorsQuery, [clinicId]);

    return result.rows.map((row) => ({
      doctor_id: Number(row.doctor_id),
      display_name: String(row.display_name),
      specialization_name: String(row.specialization_name),
    }));
  }

  /**
   * MED-PROCTOHELP-009: programul recurent al medicilor ceruti, ca raspunsul de
   * disponibilitate sa poata separa "nu are program" de "nu are loc liber".
   */
  async listDoctorSchedules(
    clinicId: number,
    doctorIds: number[],
  ): Promise<
    Array<{
      doctor_id: number;
      location_id: number | null;
      location_name: string | null;
      city: string | null;
      weekday: number;
      start_time: string;
      end_time: string;
      duration_minutes: number;
      /** MED-SCHED-REC-001: recurenta programului (1 = saptamanal, 2..12 = din N in N saptamani). */
      recurrence_weeks: number;
      recurrence_anchor_date: string | null;
      recurrence_month_week: number | null;
    }>
  > {
    if (doctorIds.length === 0) {
      return [];
    }

    const result = await this.databaseClient.query<{
      doctor_id: number | string;
      location_id: number | string | null;
      location_name: string | null;
      city: string | null;
      weekday: number | string;
      start_time: string;
      end_time: string;
      appointment_duration_minutes: number | string;
      recurrence_weeks: number | string | null;
      recurrence_anchor_date: string | null;
      recurrence_month_week: number | string | null;
    }>(voiceDoctorSchedulesQuery, [clinicId, doctorIds]);

    return result.rows.map((row) => ({
      doctor_id: Number(row.doctor_id),
      location_id: row.location_id === null ? null : Number(row.location_id),
      location_name: row.location_name,
      city: row.city,
      weekday: Number(row.weekday),
      start_time: String(row.start_time).slice(0, 5),
      end_time: String(row.end_time).slice(0, 5),
      duration_minutes: Number(row.appointment_duration_minutes),
      recurrence_weeks: row.recurrence_weeks === null ? 1 : Number(row.recurrence_weeks),
      recurrence_anchor_date: row.recurrence_anchor_date,
      recurrence_month_week:
        row.recurrence_month_week === null || row.recurrence_month_week === undefined
          ? null
          : Number(row.recurrence_month_week),
    }));
  }

  /**
   * MED-VOICE-SMS-END-001: verificare de idempotenta pentru SMS-ul de confirmare.
   */
  async confirmationSmsExists(clinicId: number, appointmentId: number): Promise<boolean> {
    const result = await this.databaseClient.query<{ ok: number }>(voiceConfirmationSmsExistsQuery, [
      clinicId,
      appointmentId,
    ]);

    return result.rows.length > 0;
  }

  async getHoldById(clinicId: number, holdId: number): Promise<VoiceBookingHoldRecord | null> {
    const result = await this.databaseClient.query<{      hold_id: number | string;
      clinic_id: number | string;
      doctor_id: number | string;
      hold_key: string;
      start_date_time: string;
      end_date_time: string;
      status: string;
      expires_at: string;
    }>(voiceHoldByIdQuery, [clinicId, holdId]);

    if (result.rows.length === 0) {
      return null;
    }

    const row = result.rows[0];

    return {
      hold_id: Number(row.hold_id),
      clinic_id: Number(row.clinic_id),
      doctor_id: Number(row.doctor_id),
      hold_key: String(row.hold_key),
      start_date_time: new Date(row.start_date_time).toISOString(),
      end_date_time: new Date(row.end_date_time).toISOString(),
      status: String(row.status),
      expires_at: new Date(row.expires_at).toISOString(),
    };
  }

  async getClinicDisplayName(clinicId: number): Promise<string | null> {
    const result = await this.databaseClient.query<{ display_name: string }>(
      voiceClinicDisplayNameQuery,
      [clinicId],
    );

    return result.rows.length === 0 ? null : String(result.rows[0].display_name);
  }

  async getClinicGuard(clinicId: number): Promise<{ clinic_is_active: boolean; voice_enabled: boolean } | null> {
    const result = await this.databaseClient.query<{ clinic_is_active: boolean; voice_enabled: boolean }>(
      voiceClinicGuardQuery,
      [clinicId],
    );

    return result.rows.length === 0 ? null : result.rows[0];
  }

  private mapAppointment(row: VoiceBookingAppointmentRecord): VoiceBookingAppointmentRecord {
    return {
      appointment_id: Number(row.appointment_id),
      clinic_id: Number(row.clinic_id),
      doctor_id: Number(row.doctor_id),
      doctor_display_name: String(row.doctor_display_name),
      specialization_name: row.specialization_name ?? null,
      patient_id: Number(row.patient_id),
      patient_display_name: String(row.patient_display_name),
      start_date_time: new Date(row.start_date_time).toISOString(),
      end_date_time: new Date(row.end_date_time).toISOString(),
      appointment_status: String(row.appointment_status),
      appointment_notes: row.appointment_notes,
      location_id: row.location_id === null || row.location_id === undefined ? null : Number(row.location_id),
      location_name: row.location_name ?? null,
      location_address: row.location_address ?? null,
      location_city: row.location_city ?? null,
    };
  }
}
