import type { AuthContext } from "../../../shared/auth/auth.types";
import { canHandleReceptionWork } from "../../../shared/auth/clinic-role";
import { ForbiddenException } from "../../../shared/exceptions/forbidden.exception";
import { FkNotFoundException } from "../../../shared/exceptions/fk-not-found.exception";
import type { DatabaseClient, TransactionalDatabaseClient } from "../../../shared/types/database.types";
import { DoctorsRepository } from "../../doctors/repositories/doctors.repository";
import { DoctorPractitionerLookupRepository } from "../../doctor-identity/repositories/doctor-practitioner-lookup.repository";
import { APPOINTMENT_HOLD_INITIAL_TTL_SECONDS, APPOINTMENT_HOLD_MAX_TOTAL_SECONDS } from "../constants/appointment-holds.constants";
import type { AppointmentHoldResponseDto } from "../dto/appointment-hold.response.dto";
import {
  AppointmentHoldConflictException,
  AppointmentHoldExpiredException,
  AppointmentHoldNotFoundException,
} from "../errors/appointment-hold.exceptions";
import { advisoryLockQuery, holdsPractitionerOverlapCountQuery } from "../repositories/appointment-holds.queries";
import { appointmentsPractitionerOverlapCountQuery } from "../../appointments/repositories/appointments.queries";
import {
  verifyVoiceAttestation,
  VOICE_ATTESTATION_CONTEXT_FIELD,
  type VoiceAttestationScope,
} from "../../voice-booking/security/voice-service-attestation";
import { AppointmentHoldsRepository } from "../repositories/appointment-holds.repository";
import type { AppointmentHoldRecord } from "../types/appointment-holds.types";

export interface ValidatedHoldCreatePayload {
  doctor_id: number;
  start_date_time: string;
  end_date_time: string;
}

export interface HoldCreateResult {
  hold: AppointmentHoldRecord;
  reused: boolean;
}

/**
 * Domeniu de conflict pentru un medic:
 * - practitioner_id != null => toate doctor_id-urile persoanei fizice (inclusiv
 *   cele din alte clinici si cele revocate, pentru protectia istorica);
 * - practitioner_id == null => comportamentul MED-007 (clinic_id + doctor_id).
 */
export interface DoctorLockScope {
  practitioner_id: number | null;
  doctor_ids: number[];
}

export class AppointmentHoldsService {
  constructor(
    private readonly appointmentHoldsRepository: AppointmentHoldsRepository,
    private readonly doctorsRepository: DoctorsRepository,
  ) {}

  async createHold(
    authContext: AuthContext,
    requestKey: string,
    payload: ValidatedHoldCreatePayload,
  ): Promise<HoldCreateResult> {
    await this.ensureUserCanHandleHolds(authContext, {
      kind: "create",
      request_key: requestKey,
      doctor_id: payload.doctor_id,
      start_date_time: payload.start_date_time,
      end_date_time: payload.end_date_time,
    });
    await this.ensureDoctorBelongsToClinic(payload.doctor_id, authContext.clinic_id);

    const existing = await this.appointmentHoldsRepository.getByKey(authContext.clinic_id, requestKey);

    if (existing !== null) {
      const samePayload =
        existing.doctor_id === payload.doctor_id &&
        existing.start_date_time === payload.start_date_time &&
        existing.end_date_time === payload.end_date_time;

      if (!samePayload) {
        throw new AppointmentHoldConflictException(
          "Cheia de cerere a fost deja folosita pentru alt interval sau medic.",
        );
      }

      const isStillActive = existing.status === "active" && new Date(existing.expires_at).getTime() > Date.now();

      if (!isStillActive) {
        throw new AppointmentHoldConflictException(
          "Aceasta cheie de cerere corespunde unei rezervari temporare expirate. Initiato o rezervare noua.",
          "x-request-key",
        );
      }

      return { hold: existing, reused: true };
    }

    const hold = await this.appointmentHoldsRepository.inTransaction(async (client) => {
      const scopes = await this.acquireDoctorLocks(client, authContext.clinic_id, [payload.doctor_id]);
      await this.appointmentHoldsRepository.expireElapsedHolds(client, authContext.clinic_id, payload.doctor_id);

      const appointmentConflicts = await this.countAppointmentConflicts(client, scopes, {
        clinic_id: authContext.clinic_id,
        start_date_time: payload.start_date_time,
        end_date_time: payload.end_date_time,
      });

      if (appointmentConflicts > 0) {
        throw new AppointmentHoldConflictException("Intervalul este ocupat de o programare existenta.");
      }

      const holdConflicts = await this.countHoldConflicts(client, scopes, {
        clinic_id: authContext.clinic_id,
        start_date_time: payload.start_date_time,
        end_date_time: payload.end_date_time,
      });

      if (holdConflicts > 0) {
        throw new AppointmentHoldConflictException("Intervalul este rezervat temporar de alt utilizator.");
      }

      return this.appointmentHoldsRepository.insertHold(client, {
        clinic_id: authContext.clinic_id,
        doctor_id: payload.doctor_id,
        start_date_time: payload.start_date_time,
        end_date_time: payload.end_date_time,
        hold_key: requestKey,
        created_by_user_id: authContext.user_id,
        ttl_seconds: APPOINTMENT_HOLD_INITIAL_TTL_SECONDS,
      });
    });

    return { hold, reused: false };
  }

  async extendHold(authContext: AuthContext, holdId: number): Promise<AppointmentHoldRecord> {
    await this.ensureUserCanHandleHolds(authContext, { kind: "manage", hold_id: holdId });

    const existing = await this.appointmentHoldsRepository.getById(authContext.clinic_id, holdId);

    if (existing === null) {
      throw new AppointmentHoldNotFoundException();
    }

    this.ensureHoldOwnership(existing, authContext.user_id);

    if (existing.status !== "active") {
      throw new AppointmentHoldExpiredException("Rezervarea temporara nu mai este activa.");
    }

    const now = Date.now();

    if (new Date(existing.expires_at).getTime() <= now) {
      throw new AppointmentHoldExpiredException();
    }

    const totalLimitMs = new Date(existing.created_at).getTime() + APPOINTMENT_HOLD_MAX_TOTAL_SECONDS * 1000;

    if (totalLimitMs <= now) {
      throw new AppointmentHoldExpiredException(
        `Durata maxima de ${APPOINTMENT_HOLD_MAX_TOTAL_SECONDS / 60} minute a fost atinsa. Alegeti din nou intervalul.`,
      );
    }

    const extended = await this.appointmentHoldsRepository.extendHold(
      authContext.clinic_id,
      holdId,
      APPOINTMENT_HOLD_INITIAL_TTL_SECONDS,
      APPOINTMENT_HOLD_MAX_TOTAL_SECONDS,
    );

    if (extended === null) {
      throw new AppointmentHoldExpiredException();
    }

    return extended;
  }

  async releaseHold(authContext: AuthContext, holdId: number): Promise<AppointmentHoldRecord> {
    await this.ensureUserCanHandleHolds(authContext, { kind: "manage", hold_id: holdId });

    const existing = await this.appointmentHoldsRepository.getById(authContext.clinic_id, holdId);

    if (existing === null) {
      throw new AppointmentHoldNotFoundException();
    }

    this.ensureHoldOwnership(existing, authContext.user_id);

    const abandoned = await this.appointmentHoldsRepository.abandonHold(authContext.clinic_id, holdId);

    return abandoned ?? existing;
  }

  async listActiveHolds(
    authContext: AuthContext,
    doctorId: number,
    dateFrom: string,
    dateTo: string,
  ): Promise<AppointmentHoldRecord[]> {
    await this.ensureUserCanHandleHolds(authContext, {
      kind: "read",
      doctor_id: doctorId,
      date_from: dateFrom,
      date_to: dateTo,
    });

    return this.appointmentHoldsRepository.listActiveHolds(authContext.clinic_id, doctorId, dateFrom, dateTo);
  }

  toResponseDto(hold: AppointmentHoldRecord): AppointmentHoldResponseDto {
    const remainingSeconds = Math.max(0, Math.round((new Date(hold.expires_at).getTime() - Date.now()) / 1000));

    return {
      hold_id: hold.hold_id,
      doctor_id: hold.doctor_id,
      start_date_time: hold.start_date_time,
      end_date_time: hold.end_date_time,
      status: hold.status,
      expires_at: hold.expires_at,
      created_at: hold.created_at,
      remaining_seconds: remainingSeconds,
    };
  }

  private async ensureUserCanHandleHolds(
    authContext: AuthContext,
    serviceScope?: VoiceAttestationScope,
  ): Promise<void> {
    if (authContext.user_id <= 0) {
      // MED-VOICE-BOOKING-001B: identitatea de serviciu este acceptata EXCLUSIV cu
      // dovada criptografica emisa de modulul voice-booking dupa validarea cheii de
      // serviciu de catre serviceAuthMiddleware (clinica + operatie + expirare).
      const attestation = (authContext as AuthContext & Record<string, unknown>)[VOICE_ATTESTATION_CONTEXT_FIELD];

      if (serviceScope !== undefined && verifyVoiceAttestation(attestation, authContext.clinic_id, serviceScope)) {
        return;
      }

      throw new ForbiddenException("Identitatea de serviciu nu poate administra rezervari temporare.");
    }

    // MED-SAAS-001: contul de platforma care impersona o clinica primeste in token rolul
    // "administrator", dar nu are rand in `users` pentru clinica respectiva, deci verificarea
    // din baza l-ar bloca (raspuns 403). Restul rutelor de scriere il trateaza ca manager
    // (vezi clinic-manager.middleware), deci rezervarea temporara face la fel.
    if (authContext.is_super_admin === true) {
      return;
    }

    const role = await this.appointmentHoldsRepository.getUserRoleLabel(authContext.user_id, authContext.clinic_id);

    if (role === null || role.is_active !== true) {
      throw new ForbiddenException("Utilizatorul nu are drept de rezervare temporara.");
    }

    // MED-RBAC-001: acelasi tratament tolerant al etichetei de rol ca la cererile din apeluri
    // ("Recepție" cu diacritice, "Operator", "recepționer" sunt tot receptie).
    if (!canHandleReceptionWork(role.user_role_label)) {
      throw new ForbiddenException("Rolul utilizatorului nu permite rezervari temporare.");
    }
  }

  private ensureHoldOwnership(hold: AppointmentHoldRecord, userId: number): void {
    if (hold.created_by_user_id !== userId) {
      throw new ForbiddenException("Rezervarea temporara apartine altui utilizator.");
    }
  }

  private async ensureDoctorBelongsToClinic(doctorId: number, clinicId: number): Promise<void> {
    const doctor = await this.doctorsRepository.getByDoctorIdAndClinicId(doctorId, clinicId);

    if (doctor === null) {
      throw new FkNotFoundException(undefined, "doctor_id");
    }
  }

  /**
   * MED-GCAL-005: ordine totala si deterministica a lock-urilor:
   *   1. gate stabil pe doctor_id ("appointment-doctor-link:<doctor_id>") - serializeaza
   *      rezervarile cu operatiile de asociere/revocare;
   *   2. lock pe persoana fizica ("appointment-practitioner:<practitioner_id>") - cheia
   *      comuna intre clinici, rezolvata DUPA gate;
   *   3. cheia MED-007 ("appointment-doctor:<clinic>:<doctor>") - pastrata pentru
   *      compatibilitate si pentru medicii neasociati.
   * Toate sunt pg_advisory_xact_lock in aceeasi tranzactie: un singur mecanism.
   */
  async acquireDoctorLocks(
    client: TransactionalDatabaseClient,
    clinicId: number,
    doctorIds: number[],
  ): Promise<DoctorLockScope[]> {
    const uniqueSorted = [...new Set(doctorIds)].sort((left, right) => left - right);

    for (const doctorId of uniqueSorted) {
      await client.query(advisoryLockQuery, [`appointment-doctor-link:${doctorId}`]);
    }

    const lookup = new DoctorPractitionerLookupRepository(client as unknown as DatabaseClient);
    const doctorIdsByPractitioner = new Map<number, number[]>();
    const unlinkedDoctorIds: number[] = [];

    for (const doctorId of uniqueSorted) {
      const practitionerId = await lookup.resolvePractitionerForDoctor(doctorId);

      if (practitionerId === null) {
        unlinkedDoctorIds.push(doctorId);
        continue;
      }

      const current = doctorIdsByPractitioner.get(practitionerId) ?? [];
      current.push(doctorId);
      doctorIdsByPractitioner.set(practitionerId, current);
    }

    const practitionerIds = [...doctorIdsByPractitioner.keys()].sort((left, right) => left - right);

    for (const practitionerId of practitionerIds) {
      await client.query(advisoryLockQuery, [`appointment-practitioner:${practitionerId}`]);
    }

    for (const doctorId of uniqueSorted) {
      await this.appointmentHoldsRepository.acquireDoctorLock(client, clinicId, doctorId);
    }

    const scopes: DoctorLockScope[] = [];

    for (const practitionerId of practitionerIds) {
      const fullDoctorSet = await lookup.listDoctorIdsForPractitioner(practitionerId);
      const involved = doctorIdsByPractitioner.get(practitionerId) ?? [];
      const doctorIdsForScope = [...new Set([...involved, ...fullDoctorSet])].sort((left, right) => left - right);

      scopes.push({ practitioner_id: practitionerId, doctor_ids: doctorIdsForScope });
    }

    for (const doctorId of unlinkedDoctorIds) {
      scopes.push({ practitioner_id: null, doctor_ids: [doctorId] });
    }

    return scopes;
  }

  /** Numar de programari suprapuse pe fiecare domeniu (clinic sau cross-clinic). */
  async countAppointmentConflicts(
    client: TransactionalDatabaseClient,
    scopes: DoctorLockScope[],
    params: { clinic_id: number; start_date_time: string; end_date_time: string; exclude_appointment_id?: number },
  ): Promise<number> {
    let total = 0;

    for (const scope of scopes) {
      if (scope.practitioner_id === null) {
        total += await this.appointmentHoldsRepository.countConflictingAppointments(client, {
          clinic_id: params.clinic_id,
          doctor_id: scope.doctor_ids[0],
          start_date_time: params.start_date_time,
          end_date_time: params.end_date_time,
          exclude_appointment_id: params.exclude_appointment_id,
        });
        continue;
      }

      const result = await client.query<{ total_count: number }>(appointmentsPractitionerOverlapCountQuery, [
        scope.doctor_ids,
        params.exclude_appointment_id ?? null,
        params.start_date_time,
        params.end_date_time,
      ]);

      total += Number(result.rows[0]?.total_count ?? 0);
    }

    return total;
  }

  /** Numar de HOLD-uri active suprapuse pe fiecare domeniu. */
  async countHoldConflicts(
    client: TransactionalDatabaseClient,
    scopes: DoctorLockScope[],
    params: { clinic_id: number; start_date_time: string; end_date_time: string; exclude_hold_id?: number },
  ): Promise<number> {
    let total = 0;

    for (const scope of scopes) {
      if (scope.practitioner_id === null) {
        total += await this.appointmentHoldsRepository.countConflictingHolds(client, {
          clinic_id: params.clinic_id,
          doctor_id: scope.doctor_ids[0],
          start_date_time: params.start_date_time,
          end_date_time: params.end_date_time,
          exclude_hold_id: params.exclude_hold_id,
        });
        continue;
      }

      const result = await client.query<{ total_count: number }>(holdsPractitionerOverlapCountQuery, [
        scope.doctor_ids,
        params.exclude_hold_id ?? null,
        params.start_date_time,
        params.end_date_time,
      ]);

      total += Number(result.rows[0]?.total_count ?? 0);
    }

    return total;
  }
}
