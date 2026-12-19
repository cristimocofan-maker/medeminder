import type { TransactionalDatabaseClient } from "../../../shared/types/database.types";
import { AppException } from "../../../shared/exceptions/app.exception";
import { FkNotFoundException } from "../../../shared/exceptions/fk-not-found.exception";
import { ValidationException } from "../../../shared/exceptions/validation.exception";
import { advisoryLockQuery } from "../../appointment-holds/repositories/appointment-holds.queries";
import { AppointmentHoldsRepository } from "../../appointment-holds/repositories/appointment-holds.repository";
import { AppointmentHoldConflictException, AppointmentHoldExpiredException } from "../../appointment-holds/errors/appointment-hold.exceptions";
import { AppointmentHoldsService } from "../../appointment-holds/services/appointment-holds.service";
import type { DoctorLockScope } from "../../appointment-holds/services/appointment-holds.service";
import { AppointmentsRepository } from "../repositories/appointments.repository";
import { DoctorsRepository } from "../../doctors/repositories/doctors.repository";
import { PatientsRepository } from "../../patients/repositories/patients.repository";
import { derivePatientDemographicsFromCnp } from "../../patients/patient-demographics";
import type { PatientRepositoryRecord } from "../../patients/types/patients.types";

export interface BookingNewPatientPayload {
  patient_display_name: string;
  cnp: string;
  city: string;
  phone_number: string;
}

/** Pacient creat din fluxul vocal: numele vine din intake, telefonul este confirmat. */
export interface BookingNewVoicePatientPayload {
  patient_display_name: string;
  phone_number: string;
}

export interface BookingCreateInput {
  clinic_id: number;
  user_id: number;
  doctor_id: number;
  patient_id: number | null;
  new_patient: BookingNewPatientPayload | null;
  /** MED-VOICE-E2E-004E - pacient nou din fluxul vocal (fara CNP), in aceeasi tranzactie. */
  new_patient_voice?: BookingNewVoicePatientPayload | null;
  start_date_time: string;
  end_date_time: string;
  appointment_notes: string | null;
  hold_id: number | null;
  /** MED-LOC-003: locatia in care se face programarea (null = clinica fara locatii). */
  location_id?: number | null;
  /** MED-VOICE-REQ-005: cererea vocală pe care o inchide programarea (status 'confirmat' + appointment_id). */
  voice_request_id?: number | null;
  patient_action_token: string;
  patient_action_token_expires_at: string;
}

export interface BookingUpdateInput {
  clinic_id: number;
  user_id: number;
  appointment_id: number;
  doctor_id: number;
  patient_id: number;
  start_date_time: string;
  end_date_time: string;
  appointment_notes: string | null;
}

export interface BookingCreateResult {
  appointment_id: number;
  patient_id: number;
  patient_created: boolean;
}

/**
 * MED-VOICE-IDENTITY-005C - potrivire determinista pacient <-> programare.
 *
 * Telefonul este CONTACT, nu identitate: candidatii vin exclusiv din telefon (ultimele 9
 * cifre, aceeasi clinica, activi), iar decizia se ia doar prin egalitate EXACTA a numelui
 * normalizat. Fara potrivire aproximativa, fara Levenshtein, fara "cel mai apropiat".
 * Numele existent nu este modificat niciodata.
 */
export interface VoicePatientCandidate {
  patient_id: number;
  patient_display_name: string;
}

export type VoicePatientDecision =
  | { action: "reuse"; patient_id: number }
  | { action: "create" }
  | { action: "ambiguous" }
  | { action: "overflow" };

/** Numarul maxim de candidati evaluabili; peste el nu se poate garanta potrivirea. */
export const VOICE_PATIENT_CANDIDATE_LIMIT = 50;

/**
 * Normalizare determinista: lowercase, fara diacritice, separatori unificati, spatii
 * colapsate, token-uri sortate. Nu apropie nume diferite (nu este fuzzy matching).
 */
/** Compara intervale ca instante (nu ca text), ca sa nu depinda de formatul primit. */
const toInstant = (value: string): number => {
  const parsed = new Date(value).getTime();

  return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
};

export const normalizePatientName = (value: string): string =>
  (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((token) => token.length > 0)
    .sort()
    .join(" ");

export const decideVoicePatientMatch = (
  candidates: VoicePatientCandidate[],
  declaredName: string,
): VoicePatientDecision => {
  if (candidates.length > VOICE_PATIENT_CANDIDATE_LIMIT) {
    return { action: "overflow" };
  }

  const declaredKey = normalizePatientName(declaredName);
  const hits = candidates.filter(
    (candidate) => normalizePatientName(candidate.patient_display_name ?? "") === declaredKey,
  );

  if (hits.length === 1) {
    return { action: "reuse", patient_id: hits[0].patient_id };
  }

  if (hits.length > 1) {
    return { action: "ambiguous" };
  }

  return { action: "create" };
};

/** MED-VOICE-REQ-005: cererea vocală din spatele programării (pentru legare si închidere). */
const voiceRequestForLinkQuery = `
  SELECT voice_request_id, appointment_id
  FROM voice_requests
  WHERE clinic_id = $1
    AND voice_request_id = $2
  LIMIT 1;
`;

/** MED-VOICE-REQ-005: legarea atomică a cererii de programarea creată (status 'confirmat'). */
const voiceRequestLinkAppointmentQuery = `
  UPDATE voice_requests
  SET appointment_id = $3,
      status = 'confirmat',
      handled_by_user_id = COALESCE($4, handled_by_user_id),
      handled_at = COALESCE(handled_at, CURRENT_TIMESTAMP),
      updated_at = CURRENT_TIMESTAMP
  WHERE clinic_id = $1
    AND voice_request_id = $2
    AND appointment_id IS NULL
  RETURNING voice_request_id;
`;

/**
 * Creare si editare de programari cu protectie reala la concurenta:
 * aceeasi tranzactie + advisory transaction lock pe medic(i) + verificarea
 * programarilor active si a HOLD-urilor active. Toate operatiile de scriere trec
 * pe aici, ca sa nu existe o cale care ocoleste regulile.
 */
export class AppointmentBookingService {
  constructor(
    private readonly appointmentHoldsRepository: AppointmentHoldsRepository,
    private readonly appointmentsRepository: AppointmentsRepository,
    private readonly doctorsRepository: DoctorsRepository,
    private readonly patientsRepository: PatientsRepository,
    private readonly appointmentHoldsService: AppointmentHoldsService,
  ) {}

  async createBooking(input: BookingCreateInput): Promise<BookingCreateResult> {
    return this.appointmentHoldsRepository.inTransaction(async (client) => {
      const transactionalDoctors = new DoctorsRepository(client);
      const transactionalPatients = new PatientsRepository(client);
      const transactionalAppointments = new AppointmentsRepository(client);

      const doctor = await transactionalDoctors.getByDoctorIdAndClinicId(input.doctor_id, input.clinic_id);

      if (doctor === null) {
        throw new FkNotFoundException(undefined, "doctor_id");
      }

      const scopes = await this.appointmentHoldsService.acquireDoctorLocks(client, input.clinic_id, [input.doctor_id]);
      await this.appointmentHoldsRepository.expireElapsedHolds(client, input.clinic_id, input.doctor_id);

      const patient = await this.resolvePatient(client, transactionalPatients, input);

      if (input.hold_id !== null) {
        await this.assertHoldUsable(client, input);
      }

      await this.assertNoConflicts(client, scopes, {
        clinic_id: input.clinic_id,
        start_date_time: input.start_date_time,
        end_date_time: input.end_date_time,
        exclude_hold_id: input.hold_id ?? undefined,
      });

      const appointment = await transactionalAppointments.createAppointment(
        input.clinic_id,
        {
          doctor_id: input.doctor_id,
          patient_id: patient.patient_id,
          start_date_time: input.start_date_time,
          end_date_time: input.end_date_time,
          appointment_notes: input.appointment_notes,
        },
        input.patient_action_token,
        input.patient_action_token_expires_at,
        input.location_id ?? null,
      );

      if (input.hold_id !== null) {
        const committed = await this.appointmentHoldsRepository.commitHold(client, input.clinic_id, input.hold_id);

        if (!committed) {
          throw new AppointmentHoldExpiredException();
        }
      }

      // MED-VOICE-REQ-005: o cerere vocală preluată de operator si transformată în programare
      // se închide în aceeași tranzacție (status 'confirmat' + appointment_id).
      if (input.voice_request_id !== undefined && input.voice_request_id !== null) {
        const cerere = await client.query<{ voice_request_id: number; appointment_id: number | null }>(
          voiceRequestForLinkQuery,
          [input.clinic_id, input.voice_request_id],
        );

        if (cerere.rowCount === 0 || cerere.rows[0].appointment_id !== null) {
          throw new ValidationException(
            "Cererea vocală nu mai este disponibilă (nu există sau are deja o programare).",
            "voice_request_id",
          );
        }

        const linked = await client.query<{ voice_request_id: number }>(voiceRequestLinkAppointmentQuery, [
          input.clinic_id,
          input.voice_request_id,
          appointment.appointment_id,
          input.user_id,
        ]);

        if (linked.rowCount === 0) {
          throw new ValidationException(
            "Cererea vocală nu a putut fi legată de programarea creată.",
            "voice_request_id",
          );
        }
      }

      return {
        appointment_id: appointment.appointment_id,
        patient_id: patient.patient_id,
        patient_created: input.new_patient !== null,
      };
    });
  }

  async updateBooking(input: BookingUpdateInput): Promise<number> {
    return this.appointmentHoldsRepository.inTransaction(async (client) => {
      const transactionalDoctors = new DoctorsRepository(client);
      const transactionalAppointments = new AppointmentsRepository(client);

      const existing = await transactionalAppointments.getByAppointmentIdAndClinicId(
        input.appointment_id,
        input.clinic_id,
      );

      if (existing === null) {
        throw new ValidationException("Programarea nu a fost gasita.", "appointment_id");
      }

      const doctor = await transactionalDoctors.getByDoctorIdAndClinicId(input.doctor_id, input.clinic_id);

      if (doctor === null) {
        throw new FkNotFoundException(undefined, "doctor_id");
      }

      // ordine deterministica a lock-urilor cand programarea se muta intre medici
      const scopes = await this.appointmentHoldsService.acquireDoctorLocks(client, input.clinic_id, [
        input.doctor_id,
        existing.doctor_id,
      ]);
      await this.appointmentHoldsRepository.expireElapsedHolds(client, input.clinic_id, input.doctor_id);

      await this.assertNoConflicts(client, scopes, {
        clinic_id: input.clinic_id,
        start_date_time: input.start_date_time,
        end_date_time: input.end_date_time,
        exclude_appointment_id: input.appointment_id,
      });

      const updated = await transactionalAppointments.updateAppointment(input.appointment_id, input.clinic_id, {
        doctor_id: input.doctor_id,
        patient_id: input.patient_id,
        start_date_time: input.start_date_time,
        end_date_time: input.end_date_time,
        appointment_notes: input.appointment_notes,
      });

      return updated.appointment_id;
    });
  }

  private async resolvePatient(
    client: TransactionalDatabaseClient,
    transactionalPatients: PatientsRepository,
    input: BookingCreateInput,
  ): Promise<{ patient_id: number }> {
    if (input.patient_id !== null) {
      const existingPatient = await transactionalPatients.getByPatientIdAndClinicId(
        input.patient_id,
        input.clinic_id,
      );

      if (existingPatient === null) {
        throw new FkNotFoundException(undefined, "patient_id");
      }

      return { patient_id: input.patient_id };
    }

    if (input.new_patient === null) {
      if (input.new_patient_voice) {
        return this.resolveVoicePatient(client, transactionalPatients, input);
      }

      throw new ValidationException("Este necesar patient_id sau new_patient.", "patient_id");
    }

    // MED-UX-WIZ-018: CNP-ul este opțional la programare; dacă e completat, trebuie sa fie valid.
    const cnpTrim = input.new_patient.cnp.trim();
    const demographics = cnpTrim === "" ? null : derivePatientDemographicsFromCnp(cnpTrim);

    if (cnpTrim !== "" && demographics === null) {
      throw new ValidationException("CNP-ul pacientului nou nu este valid.", "new_patient.cnp");
    }

    const created = (await transactionalPatients.createPatient(
      input.clinic_id,
      {
        patient_display_name: input.new_patient.patient_display_name,
        cnp: cnpTrim === "" ? null : cnpTrim,
        city: input.new_patient.city,
        phone_number: input.new_patient.phone_number,
        is_active: true,
      },
      {
        birth_date: demographics?.birth_date ?? null,
        cnp: demographics?.cnp ?? null,
        city: input.new_patient.city.trim(),
        sex: demographics?.sex ?? null,
      },
    )) as PatientRepositoryRecord;

    return { patient_id: created.patient_id };
  }

  /**
   * MED-VOICE-IDENTITY-005C - rezolva pacientul pentru o programare vocala.
   *
   * Reguli (contract sigur):
   *  - telefonul este CONTACT: candidatii vin exclusiv din telefon (ultimele 9 cifre);
   *  - refolosire NUMAI cand exista exact o potrivire de nume normalizat printre candidati;
   *  - 2+ potriviri de nume => 409 IDENTITY_AMBIGUOUS (nu se alege arbitrar, nu se creeaza);
   *  - 0 potriviri => pacient nou cu numele declarat si telefonul de contact;
   *  - peste limita de candidati => 409 IDENTITY_OVERFLOW (set trunchiat = fara decizie);
   *  - niciodata UPDATE pe numele pacientului existent; fara potrivire aproximativa.
   * Ruleaza in aceeasi tranzactie cu programarea si serializeaza cererile pe acelasi telefon
   * prin advisory lock (ordinea lock-urilor: medic -> telefon, neschimbata).
   */
  private async resolveVoicePatient(
    client: TransactionalDatabaseClient,
    transactionalPatients: PatientsRepository,
    input: BookingCreateInput,
  ): Promise<{ patient_id: number }> {
    const voicePatient = input.new_patient_voice as BookingNewVoicePatientPayload;
    const phoneNumber = voicePatient.phone_number;
    const phoneDigits = phoneNumber.replace(/\D/g, "").slice(-9);
    const declaredName = (voicePatient.patient_display_name ?? "").trim();

    if (normalizePatientName(declaredName) === "") {
      throw new ValidationException(
        "Numele pacientului este obligatoriu pentru identificare.",
        "patient_display_name",
      );
    }

    await client.query(advisoryLockQuery, [`voice-patient-phone:${input.clinic_id}:${phoneDigits}`]);

    const candidates = await transactionalPatients.getByClinicIdAndPhoneNumber(input.clinic_id, phoneNumber);
    const decision = decideVoicePatientMatch(
      candidates.map((candidate) => ({
        patient_id: candidate.patient_id,
        patient_display_name: candidate.patient_display_name,
      })),
      declaredName,
    );

    if (decision.action === "overflow") {
      throw new AppException(
        409,
        "IDENTITY_OVERFLOW",
        `Prea multi pacienti (${candidates.length}) corespund numarului pentru o potrivire sigura. Solicitarea ramane pentru receptie.`,
        [],
      );
    }

    if (decision.action === "ambiguous") {
      throw new AppException(
        409,
        "IDENTITY_AMBIGUOUS",
        "Mai multi pacienti cu acelasi nume corespund numarului. Solicitarea ramane pentru receptie.",
        [],
      );
    }

    if (decision.action === "reuse") {
      // Numele pacientului existent NU se modifica (niciodata UPDATE aici).
      return { patient_id: decision.patient_id };
    }

    const created = await transactionalPatients.createPatient(
      input.clinic_id,
      {
        patient_display_name: voicePatient.patient_display_name,
        phone_number: phoneNumber,
        is_active: true,
      },
      null,
    );

    return { patient_id: created.patient_id };
  }

  private async assertHoldUsable(client: TransactionalDatabaseClient, input: BookingCreateInput): Promise<void> {    const hold = await this.appointmentHoldsRepository.getByIdForUpdate(client, input.clinic_id, input.hold_id as number);

    if (hold === null) {
      throw new AppointmentHoldConflictException(
        "Rezervarea temporara nu exista sau apartine altei clinici.",
        "hold_id",
      );
    }

    if (hold.created_by_user_id !== input.user_id) {
      throw new AppointmentHoldConflictException(
        "Rezervarea temporara apartine altui utilizator. Alegeti din nou intervalul.",
        "hold_id",
      );
    }

    if (hold.status !== "active") {
      throw new AppointmentHoldExpiredException("Rezervarea temporara nu mai este activa.");
    }

    if (new Date(hold.expires_at).getTime() <= Date.now()) {
      throw new AppointmentHoldExpiredException();
    }

    if (hold.doctor_id !== input.doctor_id) {
      throw new AppointmentHoldConflictException(
        "Rezervarea temporara este pentru alt medic. Alegeti din nou intervalul.",
        "hold_id",
      );
    }

    if (
      toInstant(hold.start_date_time) !== toInstant(input.start_date_time)
      || toInstant(hold.end_date_time) !== toInstant(input.end_date_time)
    ) {
      throw new AppointmentHoldConflictException(
        "Intervalul trimis nu corespunde rezervarii temporare. Alegeti din nou intervalul.",
        "hold_id",
      );
    }
  }

  /**
   * MED-GCAL-005: verificarile se fac pe domeniile primite din lock (per medic
   * neasociat: clinic_id + doctor_id, ca in MED-007; per persoana fizica: toate
   * doctor_id-urile asociate, indiferent de clinica). Rezultatul este doar un
   * numar, deci nu se scurg date despre pacienti sau despre alta clinica.
   */
  private async assertNoConflicts(
    client: TransactionalDatabaseClient,
    scopes: DoctorLockScope[],
    params: {
      clinic_id: number;
      start_date_time: string;
      end_date_time: string;
      exclude_appointment_id?: number;
      exclude_hold_id?: number;
    },
  ): Promise<void> {
    const appointmentConflicts = await this.appointmentHoldsService.countAppointmentConflicts(client, scopes, params);

    if (appointmentConflicts > 0) {
      throw new AppointmentHoldConflictException(
        "Exista deja o programare pentru acest medic in intervalul selectat.",
      );
    }

    const holdConflicts = await this.appointmentHoldsService.countHoldConflicts(client, scopes, params);

    if (holdConflicts > 0) {
      throw new AppointmentHoldConflictException(
        "Intervalul este rezervat temporar de alt utilizator. Alegeti alt interval.",
      );
    }
  }
}
