import { randomBytes } from "node:crypto";
import type { AppointmentStatus } from "../../../shared/enums/appointment-status.enum";
import type { ConfirmationStatus } from "../../../shared/enums/confirmation-status.enum";
import type { AuthContext } from "../../../shared/auth/auth.types";
import { AppException } from "../../../shared/exceptions/app.exception";
import { FkNotFoundException } from "../../../shared/exceptions/fk-not-found.exception";
import { resolvePagination } from "../../../shared/pagination/pagination.utils";
import { ValidationException } from "../../../shared/exceptions/validation.exception";
import { DoctorsRepository } from "../../doctors/repositories/doctors.repository";
import { MessagesRepository } from "../../messages/repositories/messages.repository";
import { MessageTemplatesRepository } from "../../message-templates/repositories/message-templates.repository";
import { PatientsRepository } from "../../patients/repositories/patients.repository";
import {
  APPOINTMENT_PATIENT_ACTION_TOKEN_BYTES,
  resolvePatientActionTokenExpiresAt,
} from "../constants/appointments.constants";
import type { AppointmentsConfirmRequestDto } from "../dto/appointments-confirm.request.dto";
import type { AppointmentsConfirmResponseDto } from "../dto/appointments-confirm.response.dto";
import type { AppointmentsCreateRequestDto } from "../dto/appointments-create.request.dto";
import type { AppointmentsCreateResponseDto } from "../dto/appointments-create.response.dto";
import type { AppointmentsGetByIdResponseDto } from "../dto/appointments-get-by-id.response.dto";
import type { AppointmentsListRequestDto } from "../dto/appointments-list.request.dto";
import type { AppointmentsListResponseDto } from "../dto/appointments-list.response.dto";
import type { AppointmentsUpdateRequestDto } from "../dto/appointments-update.request.dto";
import type { AppointmentsUpdateResponseDto } from "../dto/appointments-update.response.dto";
import { AppointmentsNotFoundException } from "../errors/appointments-not-found.exception";
import { AppointmentsMapper } from "../mappers/appointments.mapper";
import { AppointmentsRepository } from "../repositories/appointments.repository";
import type { AppointmentsSummaryRow } from "../repositories/appointments.repository";import { AppointmentBookingService } from "./appointment-booking.service";
import { AppointmentEmailDeliveryService } from "./appointment-email-delivery.service";
import { addSendSmsJob } from "../../../shared/queue/sms.queue";
import { GoogleCalendarEventService } from "../../google-calendar/services/google-calendar-event.service";
import {
  areRezultatEmis,
  deriveAppointmentStatus,
  esteInCabinet,
  esteIncasat,
  esteSosit,
} from "./appointments-flow";

/**
 * MED-FLOW-002: data programarii pentru SMS - "23.10.2026 ora 08:30", in fusul clinicii.
 * Textul ramane fara diacritice, ca SMS-ul sa incapa intr-un singur segment GSM.
 */
const formatAppointmentForSms = (value: string): string => {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return String(value);
  }

  const timeZone = (process.env.CLINIC_TIMEZONE ?? "Europe/Bucharest").trim() || "Europe/Bucharest";
  const day = new Intl.DateTimeFormat("ro-RO", {
    day: "2-digit",
    month: "2-digit",
    timeZone,
    year: "numeric",
  }).format(date);
  const time = new Intl.DateTimeFormat("ro-RO", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  }).format(date);

  return `${day} ora ${time}`;
};

export class AppointmentsService {
  constructor(
    private readonly appointmentsRepository: AppointmentsRepository,
    private readonly doctorsRepository: DoctorsRepository,
    private readonly patientsRepository: PatientsRepository,
    private readonly messagesRepository: MessagesRepository,
    private readonly messageTemplatesRepository: MessageTemplatesRepository,
    private readonly appointmentsMapper: AppointmentsMapper,
    private readonly appointmentBookingService: AppointmentBookingService,
    private readonly googleCalendarEventService: GoogleCalendarEventService,
  ) {}

  async appointmentsList(authContext: AuthContext, requestDto: AppointmentsListRequestDto): Promise<AppointmentsListResponseDto> {
    const pagination = resolvePagination(requestDto);
    const normalizedRequestDto: AppointmentsListRequestDto = {
      ...requestDto,
      page: pagination.page,
      page_size: pagination.page_size,
      sort_by: requestDto.sort_by ?? "appointment_id",
      sort_direction: requestDto.sort_direction ?? "asc",
    };

    const [rows, totalCount] = await Promise.all([
      this.appointmentsRepository.listByFilters(authContext.clinic_id, normalizedRequestDto),
      this.appointmentsRepository.countByFilters(authContext.clinic_id, normalizedRequestDto),
    ]);

    return this.appointmentsMapper.toAppointmentsListResponseDto(rows, totalCount, normalizedRequestDto);
  }

  /**
   * MED-SCALE-001: cifrele pentru dashboardul de retea, fara sa descarcam toate programarile.
   * group_by = "location" sau "doctor".
   */
  /**
   * MED-SMS-LINK-006/007: contextul SMS pentru o programare: linkurile in cea mai scurta forma
   * (<domeniu>/s/<6 caractere>) si datele reale de adresa - clinica + LOCATIA programarii, nu adresa firmei.
   */
  async appointmentsSmsContext(
    authContext: AuthContext,
    appointmentId: number,
  ): Promise<{
    confirmation_link: string;
    reschedule_link: string;
    cancel_link: string;
    clinic_name: string | null;
    location_name: string | null;
    location_address: string | null;
    location_city: string | null;
  }> {
    const appointment = await this.appointmentsRepository.getByAppointmentIdAndClinicId(appointmentId, authContext.clinic_id);

    if (appointment === null) {
      throw new AppointmentsNotFoundException();
    }

    const [confirmLink, rescheduleLink, cancelLink, smsContextRow] = await Promise.all([
      this.appointmentsRepository.buildPatientShortLink(authContext.clinic_id, appointmentId, "confirm"),
      this.appointmentsRepository.buildPatientShortLink(authContext.clinic_id, appointmentId, "reschedule"),
      this.appointmentsRepository.buildPatientShortLink(authContext.clinic_id, appointmentId, "cancel"),
      this.appointmentsRepository.getSmsContext(appointmentId, authContext.clinic_id),
    ]);

    return {
      confirmation_link: confirmLink,
      reschedule_link: rescheduleLink,
      cancel_link: cancelLink,
      clinic_name: smsContextRow === null ? null : smsContextRow.clinic_name,
      location_name: smsContextRow === null ? null : smsContextRow.location_name,
      location_address: smsContextRow === null ? null : smsContextRow.location_address,
      location_city: smsContextRow === null ? null : smsContextRow.location_city,
    };
  }

  async appointmentsSummary(
    authContext: AuthContext,
    from: string,
    to: string,
    groupBy: "location" | "doctor",
    doctorId: number | null = null,
  ): Promise<{ from: string; to: string; group_by: "location" | "doctor"; rows: AppointmentsSummaryRow[] }> {
    const rows =
      groupBy === "doctor"
        ? await this.appointmentsRepository.summarizeByDoctor(authContext.clinic_id, from, to, doctorId)
        : await this.appointmentsRepository.summarizeByLocation(authContext.clinic_id, from, to, doctorId);

    return { from, to, group_by: groupBy, rows };
  }

  async appointmentsGetById(authContext: AuthContext, appointmentId: number): Promise<AppointmentsGetByIdResponseDto> {
    const appointment = await this.appointmentsRepository.getByAppointmentIdAndClinicId(appointmentId, authContext.clinic_id);

    if (appointment === null) {
      throw new AppointmentsNotFoundException();
    }

    return this.appointmentsMapper.toAppointmentsGetByIdResponseDto(appointment);
  }

  // MED-CHECKIN-001: marcheaza sosirea pacientului (status "Sosit" in agenda).
  async appointmentsCheckIn(authContext: AuthContext, appointmentId: number): Promise<AppointmentsGetByIdResponseDto> {
    const curent = await this.appointmentsRepository.getByAppointmentIdAndClinicId(appointmentId, authContext.clinic_id);

    if (curent === null) {
      throw new AppointmentsNotFoundException();
    }

    if (esteIncasat(curent)) {
      throw new AppException(
        409,
        "APPOINTMENT_ALREADY_PAID",
        "Vizita este deja încasată, deci nu mai poate fi marcată ca sosire.",
      );
    }

    const appointment = await this.appointmentsRepository.checkIn(appointmentId, authContext.clinic_id);

    if (appointment === null) {
      throw new AppointmentsNotFoundException();
    }

    return this.appointmentsMapper.toAppointmentsGetByIdResponseDto(appointment);
  }

  async appointmentsUndoCheckIn(authContext: AuthContext, appointmentId: number): Promise<AppointmentsGetByIdResponseDto> {
    const appointment = await this.appointmentsRepository.undoCheckIn(appointmentId, authContext.clinic_id);

    if (appointment === null) {
      throw new AppointmentsNotFoundException();
    }

    return this.appointmentsMapper.toAppointmentsGetByIdResponseDto(appointment);
  }

  // MED-OPERATIONAL-001: fisa de intrare listata pentru medic.
  async appointmentsMarkDoctorSheetPrinted(authContext: AuthContext, appointmentId: number): Promise<AppointmentsGetByIdResponseDto> {
    const appointment = await this.appointmentsRepository.markDoctorSheetPrinted(appointmentId, authContext.clinic_id);

    if (appointment === null) {
      throw new AppointmentsNotFoundException();
    }

    return this.appointmentsMapper.toAppointmentsGetByIdResponseDto(appointment);
  }

  // MED-FLOW-001: medicul a preluat pacientul in cabinet. Ordinea se respecta:
  // daca receptia nu a apasat "Sosit", sosirea se noteaza automat (nu blocam munca).
  async appointmentsStartConsult(authContext: AuthContext, appointmentId: number): Promise<AppointmentsGetByIdResponseDto> {
    const curent = await this.appointmentsRepository.getByAppointmentIdAndClinicId(appointmentId, authContext.clinic_id);

    if (curent === null) {
      throw new AppointmentsNotFoundException();
    }

    if (esteIncasat(curent)) {
      throw new AppException(409, "APPOINTMENT_ALREADY_PAID", "Vizita este deja incasata si inchisa.");
    }

    if (!esteSosit(curent)) {
      await this.appointmentsRepository.checkIn(appointmentId, authContext.clinic_id);
    }

    const appointment = await this.appointmentsRepository.startConsult(appointmentId, authContext.clinic_id);

    if (appointment === null) {
      throw new AppointmentsNotFoundException();
    }

    return this.appointmentsMapper.toAppointmentsGetByIdResponseDto(appointment);
  }

  async appointmentsUndoStartConsult(authContext: AuthContext, appointmentId: number): Promise<AppointmentsGetByIdResponseDto> {
    const appointment = await this.appointmentsRepository.undoStartConsult(appointmentId, authContext.clinic_id);

    if (appointment === null) {
      throw new AppointmentsNotFoundException();
    }

    return this.appointmentsMapper.toAppointmentsGetByIdResponseDto(appointment);
  }

  // MED-FLOW-001: "Emite rezultatul" - consultatie inchisa, cu autorul inregistrat.
  // MED-FLOW-003: daca rezultatul exista deja, se cere motivul (re-emitere = corectie
  // pe date medicale) si se pastreaza in jurnalul de flux.
  async appointmentsFinalizeConsult(
    authContext: AuthContext,
    appointmentId: number,
    motiv?: string,
  ): Promise<AppointmentsGetByIdResponseDto> {
    const curent = await this.appointmentsRepository.getByAppointmentIdAndClinicId(appointmentId, authContext.clinic_id);

    if (curent === null) {
      throw new AppointmentsNotFoundException();
    }

    if (esteIncasat(curent)) {
      throw new AppException(
        409,
        "APPOINTMENT_ALREADY_PAID",
        "Vizita este incasata. Pentru modificarea rezultatului redeschideti consultatia, cu motiv.",
      );
    }

    const motivCurat = (motiv ?? "").trim();

    if (areRezultatEmis(curent) && motivCurat.length < 5) {
      throw new ValidationException(
        "Rezultatul a fost deja emis. Scrieti motivul corectiei (minim 5 caractere).",
        "motiv",
      );
    }

    if (!esteInCabinet(curent)) {
      await this.appointmentsRepository.startConsult(appointmentId, authContext.clinic_id);
    }

    const appointment = await this.appointmentsRepository.finalizeConsult(
      appointmentId,
      authContext.clinic_id,
      authContext.user_id,
    );

    if (appointment === null) {
      throw new AppointmentsNotFoundException();
    }

    if (motivCurat.length > 0) {
      await this.appointmentsRepository.logFlow(
        authContext.clinic_id,
        appointmentId,
        "re-emitere-rezultat",
        motivCurat,
        authContext.user_id,
      );
    }

    return this.appointmentsMapper.toAppointmentsGetByIdResponseDto(appointment);
  }

  // MED-FLOW-003: redeschiderea consultatiei cere motiv si se noteaza in jurnal.
  async appointmentsReopenConsult(
    authContext: AuthContext,
    appointmentId: number,
    motiv?: string,
  ): Promise<AppointmentsGetByIdResponseDto> {
    const curent = await this.appointmentsRepository.getByAppointmentIdAndClinicId(appointmentId, authContext.clinic_id);

    if (curent === null) {
      throw new AppointmentsNotFoundException();
    }

    if (esteIncasat(curent)) {
      throw new AppException(
        409,
        "APPOINTMENT_ALREADY_PAID",
        "Vizita este incasata. Nu se mai poate redeschide consultatia.",
      );
    }

    const motivCurat = (motiv ?? "").trim();

    if (areRezultatEmis(curent) && motivCurat.length < 5) {
      throw new ValidationException("Motivul redeschiderii este obligatoriu (minim 5 caractere).", "motiv");
    }

    const appointment = await this.appointmentsRepository.reopenConsult(appointmentId, authContext.clinic_id);

    if (appointment === null) {
      throw new AppointmentsNotFoundException();
    }

    if (motivCurat.length > 0) {
      await this.appointmentsRepository.logFlow(
        authContext.clinic_id,
        appointmentId,
        "redeschidere-consult",
        motivCurat,
        authContext.user_id,
      );
    }

    return this.appointmentsMapper.toAppointmentsGetByIdResponseDto(appointment);
  }

  // MED-FLOW-001: finalizarea programarii la incasare (permisa si cu plata partiala).
  // MED-FLOW-004: nu se poate incasa inainte de emiterea rezultatului.
  async appointmentsFinalize(authContext: AuthContext, appointmentId: number): Promise<AppointmentsGetByIdResponseDto> {
    const curent = await this.appointmentsRepository.getByAppointmentIdAndClinicId(appointmentId, authContext.clinic_id);

    if (curent === null) {
      throw new AppointmentsNotFoundException();
    }

    if (curent.appointment_status === "Anulată") {
      throw new AppException(409, "APPOINTMENT_CANCELLED", "Programarea este anulata.");
    }

    if (!areRezultatEmis(curent)) {
      throw new AppException(
        409,
        "APPOINTMENT_RESULTS_REQUIRED",
        "Emiteti rezultatul consultatiei inainte de incasare.",
      );
    }

    const appointment = await this.appointmentsRepository.finalizeAppointment(appointmentId, authContext.clinic_id);

    if (appointment === null) {
      throw new AppointmentsNotFoundException();
    }

    return this.appointmentsMapper.toAppointmentsGetByIdResponseDto(appointment);
  }

  async appointmentsCreate(
    authContext: AuthContext,
    requestDto: AppointmentsCreateRequestDto,
  ): Promise<AppointmentsCreateResponseDto> {
    await this.ensureDoctorExists(requestDto.doctor_id, authContext.clinic_id);

    const patientActionToken = randomBytes(APPOINTMENT_PATIENT_ACTION_TOKEN_BYTES).toString("hex");
    // MED-SMS-LINK-005: linkul (si in SMS-ul de reconfirmare de la -24h) expira cu o ora inainte de programare.
    const patientActionTokenExpiresAt = resolvePatientActionTokenExpiresAt(requestDto.start_date_time);

    // Tranzactie unica: lock pe medic, verificare suprapuneri (programari active +
    // HOLD-uri active), creare pacient nou (daca e cazul), creare programare si
    // marcarea HOLD-ului ca "committed". Orice eroare => ROLLBACK complet.
    const booking = await this.appointmentBookingService.createBooking({
      clinic_id: authContext.clinic_id,
      user_id: authContext.user_id,
      doctor_id: requestDto.doctor_id,
      patient_id: requestDto.patient_id ?? null,
      new_patient:
        requestDto.new_patient === undefined || requestDto.new_patient === null
          ? null
          : {
              cnp: requestDto.new_patient.cnp ?? "",
              city: requestDto.new_patient.city,
              patient_display_name: requestDto.new_patient.patient_display_name,
              phone_number: requestDto.new_patient.phone_number,
            },
      start_date_time: requestDto.start_date_time,
      end_date_time: requestDto.end_date_time,
      appointment_notes: requestDto.appointment_notes ?? null,
      hold_id: requestDto.hold_id ?? null,
      // MED-UX-WIZ-001: locatia aleasa in wizard se pastreaza pe programare (inainte se pierdea).
      location_id: requestDto.location_id ?? null,
      // MED-VOICE-REQ-005: cererea vocală se inchide in aceeasi tranzactie cu programarea.
      voice_request_id: requestDto.voice_request_id ?? null,
      patient_action_token: patientActionToken,
      patient_action_token_expires_at: patientActionTokenExpiresAt,
    });

    const appointment = await this.appointmentsRepository.getByAppointmentIdAndClinicId(
      booking.appointment_id,
      authContext.clinic_id,
    );

    if (appointment === null) {
      throw new AppointmentsNotFoundException();
    }

    // Notificarile pleaca DUPA commit.
    const patient = await this.patientsRepository.getByPatientIdAndClinicId(booking.patient_id, authContext.clinic_id);

    if (patient !== null) {
      const appointmentEmailDeliveryService = new AppointmentEmailDeliveryService(
        this.messagesRepository,
        this.messageTemplatesRepository,
      );

      await appointmentEmailDeliveryService.sendAppointmentCreatedEmail(appointment, {
        patient_email: patient.email,
      });

      // enqueue SMS confirmation (best-effort, NU bloca raspunsul: fara Redis, BullMQ poate astepta)
      void addSendSmsJob({
        clinic_id: authContext.clinic_id,
        appointment_id: appointment.appointment_id,
        patient_id: patient.patient_id,
        phone_number: patient.phone_number ?? "",
        // MED-FLOW-002: text fara diacritice (SMS ieftin, un singur segment) si data lizibila.
        message: `Aveti programare la ${appointment.doctor_display_name} in ${formatAppointmentForSms(appointment.start_date_time)}.`,
        template_key: "confirmation",
      }).catch((err) => {
        console.error("Failed to enqueue SMS job", err);
      });
    }

    // GCAL-WIRE-1: evenimentul din calendarul medicului (best-effort, fara date de pacient)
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
      // sincronizarea nu blocheaza salvarea programarii
    }

    return this.appointmentsMapper.toAppointmentsCreateResponseDto(appointment);
  }

  async appointmentsUpdate(
    authContext: AuthContext,
    appointmentId: number,
    requestDto: AppointmentsUpdateRequestDto,
  ): Promise<AppointmentsUpdateResponseDto> {
    const existingAppointment = await this.appointmentsRepository.getByAppointmentIdAndClinicId(
      appointmentId,
      authContext.clinic_id,
    );

    if (existingAppointment === null) {
      throw new AppointmentsNotFoundException();
    }

    // Aceeasi protectie ca la creare: tranzactie + lock pe medic(i) + verificare
    // suprapuneri; mutarea intre doi medici blocheaza ambele identitati in ordine
    // deterministica (id crescator) ca sa nu apara deadlock-uri.
    await this.appointmentBookingService.updateBooking({
      clinic_id: authContext.clinic_id,
      user_id: authContext.user_id,
      appointment_id: appointmentId,
      doctor_id: requestDto.doctor_id,
      patient_id: requestDto.patient_id as number,
      start_date_time: requestDto.start_date_time,
      end_date_time: requestDto.end_date_time,
      appointment_notes: requestDto.appointment_notes ?? null,
    });

    const appointment = await this.appointmentsRepository.getByAppointmentIdAndClinicId(
      appointmentId,
      authContext.clinic_id,
    );

    if (appointment === null) {
      throw new AppointmentsNotFoundException();
    }
    // MED-SMS-FLOW-003: daca programarea a fost MUTATA (alta ora sau alt medic), pacientul este anuntat
    // automat prin SMS, cu sablonul de reprogramare al clinicii. Best-effort: nu blocam raspunsul.
    const startChanged =
      new Date(String(existingAppointment.start_date_time)).getTime() !==
      new Date(String(appointment.start_date_time)).getTime();
    const doctorChanged = existingAppointment.doctor_id !== appointment.doctor_id;
    // MED-FLOW-003: comparatie fara diacritice, ca sa prinda orice forma a statusului de anulare.
    const isCancelled = this.esteAnulata(appointment.appointment_status);

    // MED-SMS-FLOW-003: urmarim de ce se (sau nu se) trimite anuntul de mutare.
    console.log(JSON.stringify({
      tag: "sms-flow-003",
      appointment_id: appointmentId,
      start_inainte: String(existingAppointment.start_date_time),
      start_dupa: String(appointment.start_date_time),
      start_changed: startChanged,
      doctor_changed: doctorChanged,
      is_cancelled: isCancelled,
    }));

    if ((startChanged || doctorChanged) && !isCancelled) {
      // MED-SMS-LINK-005: linkul din SMS se leaga de noua ora (expira cu o ora inainte de vizita).
      await this.appointmentsRepository
        .updatePatientActionTokenExpiry(
          appointmentId,
          authContext.clinic_id,
          resolvePatientActionTokenExpiresAt(appointment.start_date_time),
        )
        .catch(() => undefined);

      const patient = await this.patientsRepository.getByPatientIdAndClinicId(appointment.patient_id, authContext.clinic_id);

      if (patient !== null) {
        void addSendSmsJob({
          clinic_id: authContext.clinic_id,
          appointment_id: appointment.appointment_id,
          patient_id: patient.patient_id,
          phone_number: patient.phone_number ?? "",
          // Text de rezerva, folosit daca clinica nu are sablon propriu: tokenii sunt inlocuiti de
          // worker cu datele reale + linkul scurt de reprogramare, deci pacientul poate alege o noua ora.
          message:
            "Programarea a fost mutata: {appointment_date_time}, la {location_name}, dr. {doctor_name}. Detalii: {reschedule_link}",
          template_key: "reschedule",
        }).catch((err) => {
          console.error("Failed to enqueue reschedule SMS job", err);
        });
      }
    }

    // GCAL-WIRE-1: la mutare se actualizeaza evenimentul; la anulare se sterge
    try {
      await this.googleCalendarEventService.syncAppointment({
        appointment_id: appointment.appointment_id,
        clinic_id: appointment.clinic_id,
        doctor_id: appointment.doctor_id,
        start_date_time: String(appointment.start_date_time),
        end_date_time: String(appointment.end_date_time),
        cancelled: appointment.appointment_status === "Anulată",
      });
    } catch {
      // sincronizarea nu blocheaza actualizarea programarii
    }
    return this.appointmentsMapper.toAppointmentsUpdateResponseDto(appointment);
  }

  async appointmentsConfirm(
    authContext: AuthContext,
    appointmentId: number,
    requestDto: AppointmentsConfirmRequestDto,
  ): Promise<AppointmentsConfirmResponseDto> {
    const existingAppointment = await this.appointmentsRepository.getByAppointmentIdAndClinicId(
      appointmentId,
      authContext.clinic_id,
    );

    if (existingAppointment === null) {
      throw new AppointmentsNotFoundException();
    }

    const mappedAppointmentStatus = this.mapConfirmationStatusToAppointmentStatus(requestDto.confirmation_status);
    const appointment = await this.appointmentsRepository.confirmAppointment(
      appointmentId,
      authContext.clinic_id,
      requestDto.confirmation_status,
      mappedAppointmentStatus,
    );

    if (appointment === null) {
      // UPDATE-ul atomic a refuzat tranzitia. Recitim randul DOAR pentru a distinge
      // cauza; decizia de refuz a fost deja luata atomic de catre SQL.
      const currentAppointment = await this.appointmentsRepository.getByAppointmentIdAndClinicId(
        appointmentId,
        authContext.clinic_id,
      );

      if (currentAppointment === null) {
        throw new AppointmentsNotFoundException();
      }

      if (currentAppointment.appointment_status === "Anulată") {
        throw new AppException(
          409,
          "APPOINTMENT_CANCELLED",
          "Programarea este anulata. Pentru o noua programare folositi o rezervare noua.",
        );
      }

      throw new AppException(
        409,
        "APPOINTMENT_STATE_CONFLICT",
        "Programarea a fost modificata intre timp. Reincarcati datele si incercati din nou.",
      );
    }

    return this.appointmentsMapper.toAppointmentsConfirmResponseDto(appointment);
  }

  /**
   * MED-FLOW-004: anularea unei programari din clinica (receptie/manager).
   *
   * Rezultatul e acelasi ca la anularea din linkul pacientului: programarea iese din agenda
   * activa (statusul afisat devine "Anulată"), evenimentul se sterge din calendarul medicului,
   * iar pacientul primeste un SMS (sablonul 'cancel' al clinicii sau textul de rezerva).
   * Repetarea anularii nu trimite al doilea SMS.
   */
  async appointmentsCancel(authContext: AuthContext, appointmentId: number): Promise<AppointmentsUpdateResponseDto> {
    const existingAppointment = await this.appointmentsRepository.getByAppointmentIdAndClinicId(
      appointmentId,
      authContext.clinic_id,
    );

    if (existingAppointment === null) {
      throw new AppointmentsNotFoundException();
    }

    // Deja anulata: raspundem cu starea curenta, fara al doilea SMS si fara alt jurnal.
    if (this.esteAnulata(existingAppointment.appointment_status)) {
      return this.appointmentsMapper.toAppointmentsUpdateResponseDto(existingAppointment);
    }

    // O vizita finalizata sau incasata nu se anula (ar strica raportarile si incasarile).
    if (existingAppointment.paid_at !== null || existingAppointment.results_finalized_at !== null) {
      throw new AppException(
        409,
        "APPOINTMENT_ALREADY_FINALIZED",
        "Vizita este deja finalizata (sau incasata) si nu mai poate fi anulata. Redeschide consultatia daca e o greseala.",
      );
    }

    const appointment = await this.appointmentsRepository.cancelAppointment(appointmentId, authContext.clinic_id);

    if (appointment === null) {
      throw new AppointmentsNotFoundException();
    }

    // Jurnalul programarii: cine a anulat si cand (se vede in istoricul din fisa programarii).
    await this.appointmentsRepository
      .logFlow(authContext.clinic_id, appointmentId, "anulare-programare", "Anulata din clinica", authContext.user_id)
      .catch(() => undefined);

    // SMS best-effort: mesajul clinicii (sablon 'cancel') sau textul de rezerva cu tokeni, pe care
    // workerul il completeaza cu data, locatia si medicul reali.
    const patient = await this.patientsRepository.getByPatientIdAndClinicId(appointment.patient_id, authContext.clinic_id);

    if (patient !== null) {
      void addSendSmsJob({
        clinic_id: authContext.clinic_id,
        appointment_id: appointment.appointment_id,
        patient_id: patient.patient_id,
        phone_number: patient.phone_number ?? "",
        message:
          "Programarea din {appointment_date_time} la {location_name}, dr. {doctor_name} a fost anulata. Pentru o noua programare sunati la clinica.",
        template_key: "cancel",
      }).catch((err) => {
        console.error("Failed to enqueue cancel SMS job", err);
      });
    }

    // GCAL-WIRE-1: evenimentul se sterge din calendarul medicului (best-effort).
    try {
      await this.googleCalendarEventService.syncAppointment({
        appointment_id: appointment.appointment_id,
        clinic_id: appointment.clinic_id,
        doctor_id: appointment.doctor_id,
        start_date_time: String(appointment.start_date_time),
        end_date_time: String(appointment.end_date_time),
        cancelled: true,
      });
    } catch {
      // sincronizarea nu blocheaza anularea
    }

    return this.appointmentsMapper.toAppointmentsUpdateResponseDto(appointment);
  }

  /** MED-FLOW-004: comparatie fara diacritice - prinde "Anulată" si formele vechi/corupte. */
  private esteAnulata(status: string): boolean {
    return status.toLowerCase().startsWith("anul");
  }

  private async ensureDoctorExists(doctorId: number, clinicId: number): Promise<void> {
    const doctor = await this.doctorsRepository.getByDoctorIdAndClinicId(doctorId, clinicId);

    if (doctor === null) {
      throw new FkNotFoundException(undefined, "doctor_id");
    }
  }

  private async ensurePatientExists(patientId: number, clinicId: number): Promise<void> {
    const patient = await this.patientsRepository.getByPatientIdAndClinicId(patientId, clinicId);

    if (patient === null) {
      throw new FkNotFoundException(undefined, "patient_id");
    }
  }

  private async ensureDoctorHasNoOverlap(
    clinicId: number,
    doctorId: number,
    startDateTime: string,
    endDateTime: string,
    excludeAppointmentId?: number,
  ): Promise<void> {
    const hasOverlap = await this.appointmentsRepository.hasOverlappingAppointment({
      clinic_id: clinicId,
      doctor_id: doctorId,
      start_date_time: startDateTime,
      end_date_time: endDateTime,
      exclude_appointment_id: excludeAppointmentId,
    });

    if (hasOverlap) {
      throw new ValidationException("Există deja o programare pentru acest medic în intervalul selectat.", "start_date_time");
    }
  }

  private mapConfirmationStatusToAppointmentStatus(confirmationStatus: ConfirmationStatus): AppointmentStatus {
    if (confirmationStatus === "Răspuns DA") {
      return "Confirmată";
    }

    if (confirmationStatus === "Răspuns NU") {
      return "Anulată";
    }

    return "Cerere de reprogramare";
  }
}