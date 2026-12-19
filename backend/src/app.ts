import express from "express";
import type { Request, Response } from "express";
import bcrypt from "bcrypt";
import multer from "multer";
import { envConfig } from "./shared/config/env.config";
import { createDatabaseClient } from "./shared/config/database.config";
import { requestContextMiddleware } from "./shared/middleware/request-context.middleware";
import { createAuthMiddleware } from "./shared/middleware/auth.middleware";
import { notFoundMiddleware } from "./shared/middleware/not-found.middleware";
import { errorHandlerMiddleware } from "./shared/middleware/error-handler.middleware";
import { AuthSessionService } from "./shared/auth/auth-session.service";
import { createAuthRouter } from "./modules/auth/auth.routes";
import { AuthController } from "./modules/auth/controllers/auth.controller";
import { AuthService } from "./modules/auth/services/auth.service";
import { AuthRepository } from "./modules/auth/repositories/auth.repository";
import { AuthValidator } from "./modules/auth/validators/auth.validator";
import { AuthMapper } from "./modules/auth/mappers/auth.mapper";
import { ClinicsRepository } from "./modules/clinics/repositories/clinics.repository";
import { createClinicsRouter } from "./modules/clinics/clinics.routes";
import { ClinicsController } from "./modules/clinics/controllers/clinics.controller";
import { ClinicsService } from "./modules/clinics/services/clinics.service";
import { ClinicsValidator } from "./modules/clinics/validators/clinics.validator";
import { ClinicsMapper } from "./modules/clinics/mappers/clinics.mapper";
import { BcryptPasswordHasher } from "./shared/auth/password-hasher";
import { createUsersRouter } from "./modules/users/users.routes";
import { UsersController } from "./modules/users/controllers/users.controller";
import { UsersService } from "./modules/users/services/users.service";
import { UsersRepository } from "./modules/users/repositories/users.repository";
import { UsersValidator } from "./modules/users/validators/users.validator";
import { UsersMapper } from "./modules/users/mappers/users.mapper";
import { createSpecializationsRouter } from "./modules/specializations/specializations.routes";
import { SpecializationsController } from "./modules/specializations/controllers/specializations.controller";
import { SpecializationsService } from "./modules/specializations/services/specializations.service";
import { SpecializationsRepository } from "./modules/specializations/repositories/specializations.repository";
import { SpecializationsValidator } from "./modules/specializations/validators/specializations.validator";
import { SpecializationsMapper } from "./modules/specializations/mappers/specializations.mapper";
import { createDoctorsRouter } from "./modules/doctors/doctors.routes";
import { createDoctorServicesRouter } from "./modules/doctor-services/doctor-services.routes";
import { DoctorServicesController } from "./modules/doctor-services/controllers/doctor-services.controller";
import { DoctorServicesService } from "./modules/doctor-services/services/doctor-services.service";
import { DoctorServicesRepository } from "./modules/doctor-services/repositories/doctor-services.repository";
import { DoctorsController } from "./modules/doctors/controllers/doctors.controller";
import { DoctorsService } from "./modules/doctors/services/doctors.service";
import { DoctorsRepository } from "./modules/doctors/repositories/doctors.repository";
import { DoctorsValidator } from "./modules/doctors/validators/doctors.validator";
import { DoctorsMapper } from "./modules/doctors/mappers/doctors.mapper";
import { createPatientsRouter } from "./modules/patients/patients.routes";
import { PatientsController } from "./modules/patients/controllers/patients.controller";
import { PatientsService } from "./modules/patients/services/patients.service";
import { PatientsRepository } from "./modules/patients/repositories/patients.repository";
import { PatientsValidator } from "./modules/patients/validators/patients.validator";
import { PatientsMapper } from "./modules/patients/mappers/patients.mapper";
import { createAppointmentsRouter } from "./modules/appointments/appointments.routes";
import { AppointmentsController } from "./modules/appointments/controllers/appointments.controller";
import { AppointmentsService } from "./modules/appointments/services/appointments.service";
import { AppointmentsRepository } from "./modules/appointments/repositories/appointments.repository";
import { AppointmentsValidator } from "./modules/appointments/validators/appointments.validator";
import { AppointmentsMapper } from "./modules/appointments/mappers/appointments.mapper";
import { AppointmentPublicActionsService } from "./modules/appointments/services/appointment-public-actions.service";
import { createMessagesRouter } from "./modules/messages/messages.routes";
import { MessagesController } from "./modules/messages/controllers/messages.controller";
import { MessagesService } from "./modules/messages/services/messages.service";
import { MessagesRepository } from "./modules/messages/repositories/messages.repository";
import { MessagesValidator } from "./modules/messages/validators/messages.validator";
import { MessagesMapper } from "./modules/messages/mappers/messages.mapper";
import { createFollowUpsRouter } from "./modules/follow-ups/follow-ups.routes";
import { FollowUpsController } from "./modules/follow-ups/controllers/follow-ups.controller";
import { FollowUpsService } from "./modules/follow-ups/services/follow-ups.service";
import { FollowUpsRepository } from "./modules/follow-ups/repositories/follow-ups.repository";
import { FollowUpsValidator } from "./modules/follow-ups/validators/follow-ups.validator";
import { FollowUpsMapper } from "./modules/follow-ups/mappers/follow-ups.mapper";
import { createImportsRouter } from "./modules/imports/imports.routes";
import { ImportsController } from "./modules/imports/controllers/imports.controller";
import { ImportsService } from "./modules/imports/services/imports.service";
import { ImportsRepository } from "./modules/imports/repositories/imports.repository";
import { ImportsValidator } from "./modules/imports/validators/imports.validator";
import { ImportsMapper } from "./modules/imports/mappers/imports.mapper";
import { createMessageTemplatesRouter } from "./modules/message-templates/message-templates.routes";
import { MessageTemplatesController } from "./modules/message-templates/controllers/message-templates.controller";
import { MessageTemplatesService } from "./modules/message-templates/services/message-templates.service";
import { MessageTemplatesRepository } from "./modules/message-templates/repositories/message-templates.repository";
import { MessageTemplatesValidator } from "./modules/message-templates/validators/message-templates.validator";
import { MessageTemplatesMapper } from "./modules/message-templates/mappers/message-templates.mapper";
import { createClinicSettingsRouter } from "./modules/clinic-settings/clinic-settings.routes";
import { ClinicSettingsController } from "./modules/clinic-settings/controllers/clinic-settings.controller";
import { ClinicSettingsService } from "./modules/clinic-settings/services/clinic-settings.service";
import { ClinicSettingsRepository } from "./modules/clinic-settings/repositories/clinic-settings.repository";
import { ClinicSettingsValidator } from "./modules/clinic-settings/validators/clinic-settings.validator";
import { ClinicSettingsMapper } from "./modules/clinic-settings/mappers/clinic-settings.mapper";
import { SmsConfigService } from "./shared/sms/sms-config.service";
import { OutboundGateService } from "./shared/outbound/outbound-gate.service";
import { SmsService } from "./shared/sms/sms.service";
import { createResponsesRouter } from "./modules/responses/responses.routes";
import { ResponsesController } from "./modules/responses/controllers/responses.controller";
import { ResponsesService } from "./modules/responses/services/responses.service";
import { ResponsesRepository } from "./modules/responses/repositories/responses.repository";
import { ResponsesValidator } from "./modules/responses/validators/responses.validator";
import { ResponsesMapper } from "./modules/responses/mappers/responses.mapper";
import { createDoctorSchedulesRouter } from "./modules/doctor-schedules/doctor-schedules.routes";
import { DoctorSchedulesController } from "./modules/doctor-schedules/doctor-schedules.controller";
import { DoctorSchedulesService } from "./modules/doctor-schedules/doctor-schedules.service";
import { DoctorSchedulesRepository } from "./modules/doctor-schedules/doctor-schedules.repository";
// MED-SCHED-NWD-001: zilele nelucratoare ale clinicii (sarbatori legale + inchideri).
import { createNonWorkingDaysRouter } from "./modules/non-working-days/non-working-days.routes";
import { NonWorkingDaysController } from "./modules/non-working-days/non-working-days.controller";
import { NonWorkingDaysService } from "./modules/non-working-days/non-working-days.service";
import { NonWorkingDaysRepository } from "./modules/non-working-days/non-working-days.repository";
// MED-SCHED-OFF-001: zilele libere / de concediu alese de medic.
import { createDoctorDaysOffRouter } from "./modules/doctor-days-off/doctor-days-off.routes";
import { DoctorDaysOffController } from "./modules/doctor-days-off/doctor-days-off.controller";
import { DoctorDaysOffService } from "./modules/doctor-days-off/doctor-days-off.service";
import { DoctorDaysOffRepository } from "./modules/doctor-days-off/doctor-days-off.repository";
import { createClinicLocationsRouter } from "./modules/clinic-locations/clinic-locations.routes";
import { ClinicLocationsController } from "./modules/clinic-locations/controllers/clinic-locations.controller";
import { ClinicLocationsService } from "./modules/clinic-locations/services/clinic-locations.service";
import { ClinicLocationsRepository } from "./modules/clinic-locations/repositories/clinic-locations.repository";
import { createAdminRouter } from "./modules/admin/admin.routes";
import { AdminController } from "./modules/admin/controllers/admin.controller";
import { AdminSyncService } from "./modules/admin/services/admin-sync.service";
import { createServiceAuthMiddleware } from "./shared/middleware/service-auth.middleware";
import { createVoiceRouter } from "./modules/voice/voice.routes";
import { VoiceController } from "./modules/voice/controllers/voice.controller";
import { VoiceService } from "./modules/voice/services/voice.service";
import { VoiceRepository } from "./modules/voice/repositories/voice.repository";
import { VoiceMapper } from "./modules/voice/mappers/voice.mapper";
import { VoiceValidator } from "./modules/voice/validators/voice.validator";
import { createVoiceRequestsRouter } from "./modules/voice-requests/voice-requests.routes";
import { VoiceRequestsController } from "./modules/voice-requests/controllers/voice-requests.controller";
import { VoiceRequestsService } from "./modules/voice-requests/services/voice-requests.service";
import { VoiceRequestsRepository } from "./modules/voice-requests/repositories/voice-requests.repository";
import { VoiceRequestsMapper } from "./modules/voice-requests/mappers/voice-requests.mapper";
import { VoiceRequestsValidator } from "./modules/voice-requests/validators/voice-requests.validator";
import { createAppointmentHoldsRouter } from "./modules/appointment-holds/appointment-holds.routes";
import { AppointmentPaymentsController } from "./modules/appointment-payments/appointment-payments.controller";import { AppointmentPaymentsRepository } from "./modules/appointment-payments/appointment-payments.repository";
import { createAppointmentPaymentsRouter } from "./modules/appointment-payments/appointment-payments.routes";
import { AppointmentPaymentsService } from "./modules/appointment-payments/appointment-payments.service";
import { AppointmentResultsController } from "./modules/appointment-results/appointment-results.controller";
import { AppointmentResultsRepository } from "./modules/appointment-results/appointment-results.repository";
import { createAppointmentResultsRouter } from "./modules/appointment-results/appointment-results.routes";
import { PatientConsentsController } from "./modules/consents/patient-consents.controller";
import { PatientConsentsRepository } from "./modules/consents/patient-consents.repository";
import { createPatientConsentsRouter } from "./modules/consents/patient-consents.routes";
import { ReportsController } from "./modules/reports/reports.controller";import { ReportsRepository } from "./modules/reports/reports.repository";
import { createReportsRouter } from "./modules/reports/reports.routes";
import { EmailController } from "./modules/email/email.controller";
import { createEmailRouter } from "./modules/email/email.routes";
import { DentalChartController } from "./modules/dental-chart/dental-chart.controller";
import { DentalChartRepository } from "./modules/dental-chart/dental-chart.repository";
import { createDentalChartRouter } from "./modules/dental-chart/dental-chart.routes";
import { WhatsAppController } from "./modules/whatsapp/whatsapp.controller";
import { createWhatsAppRouter } from "./modules/whatsapp/whatsapp.routes";
import { AppointmentServicesController } from "./modules/appointment-services/appointment-services.controller";
import { AppointmentServicesRepository } from "./modules/appointment-services/appointment-services.repository";
import { createAppointmentServicesRouter } from "./modules/appointment-services/appointment-services.routes";
import { AppointmentServicesService } from "./modules/appointment-services/appointment-services.service";
import { AppointmentHoldsController } from "./modules/appointment-holds/controllers/appointment-holds.controller";
import { AppointmentHoldsService } from "./modules/appointment-holds/services/appointment-holds.service";
import { AppointmentHoldsRepository } from "./modules/appointment-holds/repositories/appointment-holds.repository";
import { AppointmentHoldsValidator } from "./modules/appointment-holds/validators/appointment-holds.validator";
import { AppointmentAvailabilityRepository } from "./modules/appointment-availability/repositories/appointment-availability.repository";
import { AppointmentAvailabilityService } from "./modules/appointment-availability/services/appointment-availability.service";
import { VoiceBookingRepository } from "./modules/voice-booking/repositories/voice-booking.repository";
import { VoiceBookingService } from "./modules/voice-booking/services/voice-booking.service";
import { VoiceBookingValidator } from "./modules/voice-booking/validators/voice-booking.validator";
import { VoiceBookingController } from "./modules/voice-booking/controllers/voice-booking.controller";
import { createVoiceBookingRouter } from "./modules/voice-booking/voice-booking.routes";
import { AppointmentBookingService } from "./modules/appointments/services/appointment-booking.service";
import { createDoctorIdentityRouter } from "./modules/doctor-identity/doctor-identity.routes";import { DoctorIdentityController } from "./modules/doctor-identity/controllers/doctor-identity.controller";
import { DoctorIdentityService } from "./modules/doctor-identity/services/doctor-identity.service";
import { DoctorIdentityRepository } from "./modules/doctor-identity/repositories/doctor-identity.repository";
import { DoctorIdentityValidator } from "./modules/doctor-identity/validators/doctor-identity.validator";
import { createGoogleCalendarInvitationRouter } from "./modules/google-calendar/google-calendar-invitation.routes";
import { GoogleCalendarInvitationController } from "./modules/google-calendar/controllers/google-calendar-invitation.controller";
import { GoogleCalendarConnectionService } from "./modules/google-calendar/services/google-calendar-connection.service";
import { GoogleCalendarInvitationEmailService } from "./modules/google-calendar/services/google-calendar-invitation-email.service";
import { GoogleCalendarInvitationValidator } from "./modules/google-calendar/validators/google-calendar-invitation.validator";
import { createGoogleCalendarStatusRouter } from "./modules/google-calendar/google-calendar-status.routes";
import { GoogleCalendarStatusController } from "./modules/google-calendar/controllers/google-calendar-status.controller";
import { GoogleCalendarStatusService } from "./modules/google-calendar/services/google-calendar-status.service";
import { createGoogleCalendarOAuthRouter } from "./modules/google-calendar/google-calendar-oauth.routes";
import { GoogleCalendarOAuthController } from "./modules/google-calendar/controllers/google-calendar-oauth.controller";
import { GoogleCalendarOAuthService } from "./modules/google-calendar/services/google-calendar-oauth.service";
import { GoogleCalendarEventService } from "./modules/google-calendar/services/google-calendar-event.service";
import { DoctorGoogleCalendarConnectionRepository } from "./modules/google-calendar/repositories/doctor-google-calendar-connection.repository";
import { AppointmentGoogleSyncRepository } from "./modules/google-calendar/repositories/appointment-google-sync.repository";
import { createGoogleCalendarBusyRouter } from "./modules/google-calendar/google-calendar-busy.routes";
import { GoogleCalendarBusyController } from "./modules/google-calendar/controllers/google-calendar-busy.controller";
import { GoogleCalendarBusyService } from "./modules/google-calendar/services/google-calendar-busy.service";
import { createVoiceCallsRouter } from "./modules/voice-calls/voice-calls.routes";
import { VoiceCallsController } from "./modules/voice-calls/controllers/voice-calls.controller";
import { TelnyxCallService } from "./modules/voice-calls/services/telnyx-call.service";
import { ElevenLabsCallService } from "./modules/voice-calls/services/elevenlabs-call.service";
import { createAgentAppointmentRouter } from "./modules/voice-calls/agent-appointment.routes";
import { AgentAppointmentController } from "./modules/voice-calls/controllers/agent-appointment.controller";
import { VoiceCatalogController } from "./modules/voice-catalog/controllers/voice-catalog.controller";
import { VoiceCatalogRepository } from "./modules/voice-catalog/repositories/voice-catalog.repository";
import { VoiceCatalogService } from "./modules/voice-catalog/services/voice-catalog.service";
import { createVoiceCatalogRouter } from "./modules/voice-catalog/voice-catalog.routes";
import { VoicePatientController } from "./modules/voice-patient/controllers/voice-patient.controller";
import { VoicePatientRepository } from "./modules/voice-patient/repositories/voice-patient.repository";
import { VoicePatientNameRepository } from "./modules/voice-patient/repositories/voice-patient-name.repository";
import { VoicePatientNameService } from "./modules/voice-patient/services/voice-patient-name.service";
import { VoicePatientService } from "./modules/voice-patient/services/voice-patient.service";
import { createVoicePatientRouter } from "./modules/voice-patient/voice-patient.routes";

import { AgentAppointmentService } from "./modules/voice-calls/services/agent-appointment-v2.service";
import { AgentCallbackController } from "./modules/voice-calls/controllers/agent-callback.controller";
import { PatientShortLinkService } from "./modules/appointments/services/patient-short-link.service";
import { ShortLinkController } from "./modules/appointments/controllers/short-link.controller";
import { LocationNavigationService } from "./modules/clinic-locations/services/location-navigation.service";
import { createPatientLinkRouter } from "./modules/patient-link/patient-link.routes";
import { PatientLinkController } from "./modules/patient-link/controllers/patient-link.controller";
import { PatientLinkService } from "./modules/patient-link/services/patient-link.service";
import { initClinicUsageService } from "./shared/billing/clinic-usage.service";
import { clinicManagerMiddleware } from "./shared/middleware/clinic-manager.middleware";
import { superAdminMiddleware } from "./shared/middleware/superadmin.middleware";
import { createSuperadminRouter } from "./modules/superadmin/superadmin.routes";
import { SuperadminController } from "./modules/superadmin/controllers/superadmin.controller";
import { SuperadminService } from "./modules/superadmin/services/superadmin.service";
import { SuperadminRepository } from "./modules/superadmin/repositories/superadmin.repository";
// MED-BRAND-001: identitatea vizuala a clinicii (logo in aplicatie, login si factura).
import { ClinicBrandingController } from "./modules/clinic-branding/controllers/clinic-branding.controller";
import { ClinicBrandingRepository } from "./modules/clinic-branding/repositories/clinic-branding.repository";
import { ClinicBrandingService } from "./modules/clinic-branding/services/clinic-branding.service";
import { createClinicBrandingRouter } from "./modules/clinic-branding/clinic-branding.routes";
// MED-INTEG-001: conexiunile API per clinica (MedSoft - programari online).
import { ClinicIntegrationsController } from "./modules/superadmin/controllers/clinic-integrations.controller";
import { ClinicIntegrationsService } from "./modules/superadmin/services/clinic-integrations.service";
import { ClinicIntegrationsRepository } from "./modules/superadmin/repositories/clinic-integrations.repository";
// MED-CALLS-LOG-001: jurnalul apelurilor (ora, telefon, programare/SMS/callback).
import { CallLogController, createCallLogRouter } from "./modules/call-log/call-log.controller";
import { CallLogService } from "./modules/call-log/call-log.service";
// MED-BILL-030: facturile clinicii (doar cantitati, fara tarife).
import { ClinicInvoicesController, createClinicInvoicesRouter } from "./modules/clinic-invoices/clinic-invoices.controller";
import { ClinicInvoicesService } from "./modules/clinic-invoices/clinic-invoices.service";
// MED-SLOT-006: blocurile ocupate din MedSoft, afisate in agenda.
import { MedsoftBusyController } from "./modules/medsoft-busy/medsoft-busy.controller";
import { MedsoftBusyQueryService } from "./modules/medsoft-busy/medsoft-busy.service";
import { createMedsoftBusyRouter } from "./modules/medsoft-busy/medsoft-busy.routes";
// MED-SLOT-004: intervalele ocupate din MedSoft, folosite de motorul de disponibilitate.
import { MedsoftBusyService } from "./modules/superadmin/services/medsoft-busy.service";
import { VoiceUsageService } from "./modules/superadmin/services/voice-usage.service";
import { PricingRefreshService } from "./shared/pricing/pricing-refresh.service";

const databaseClient = createDatabaseClient();
const authSessionService = new AuthSessionService(envConfig.sessionSecret, envConfig.authSessionExpiresInSeconds);
const authMiddleware = createAuthMiddleware(authSessionService);
const passwordHasher = new BcryptPasswordHasher();
const upload = multer({ storage: multer.memoryStorage() });

const clinicsRepository = new ClinicsRepository(databaseClient);
const authRepository = new AuthRepository(databaseClient);
const usersRepository = new UsersRepository(databaseClient);
const usersService = new UsersService(usersRepository, new UsersMapper(), passwordHasher);
// MED-SAAS-001: instanta globala care inregistreaza consumul (SMS, email, voce) pe clinică.
const clinicUsageService = initClinicUsageService(databaseClient);
const specializationsRepository = new SpecializationsRepository(databaseClient);
const doctorsRepository = new DoctorsRepository(databaseClient);
const patientsRepository = new PatientsRepository(databaseClient);
const appointmentsRepository = new AppointmentsRepository(databaseClient);
const messagesRepository = new MessagesRepository(databaseClient);
const followUpsRepository = new FollowUpsRepository(databaseClient);
const importsRepository = new ImportsRepository(databaseClient);
const messageTemplatesRepository = new MessageTemplatesRepository(databaseClient);
const clinicSettingsRepository = new ClinicSettingsRepository(databaseClient);
const responsesRepository = new ResponsesRepository(databaseClient);
const doctorSchedulesRepository = new DoctorSchedulesRepository(databaseClient);
// MED-SCHED-NWD-001: zilele nelucratoare ale clinicii (sarbatori legale + inchideri).
const nonWorkingDaysService = new NonWorkingDaysService(new NonWorkingDaysRepository(databaseClient));
const nonWorkingDaysController = new NonWorkingDaysController(nonWorkingDaysService);
// MED-SCHED-OFF-001: zilele libere / de concediu alese de medic.
const doctorDaysOffService = new DoctorDaysOffService(new DoctorDaysOffRepository(databaseClient), doctorsRepository);
const doctorDaysOffController = new DoctorDaysOffController(doctorDaysOffService);
const voiceRepository = new VoiceRepository(databaseClient);
const voiceRequestsRepository = new VoiceRequestsRepository(databaseClient);
const appointmentHoldsRepository = new AppointmentHoldsRepository(databaseClient);
const appointmentServicesController = new AppointmentServicesController(
  new AppointmentServicesService(new AppointmentServicesRepository(databaseClient), appointmentsRepository),
);
const appointmentPaymentsController = new AppointmentPaymentsController(
  new AppointmentPaymentsService(new AppointmentPaymentsRepository(databaseClient), appointmentsRepository),
);
const appointmentResultsController = new AppointmentResultsController(
  new AppointmentResultsRepository(databaseClient),
  appointmentsRepository,
  patientsRepository,
  clinicsRepository,
);
const reportsController = new ReportsController(new ReportsRepository(databaseClient));
const patientConsentsController = new PatientConsentsController(
  new PatientConsentsRepository(databaseClient),
  appointmentsRepository,
);
const emailController = new EmailController();
const whatsAppController = new WhatsAppController();
const appointmentHoldsService = new AppointmentHoldsService(appointmentHoldsRepository, doctorsRepository);
const appointmentBookingService = new AppointmentBookingService(
  appointmentHoldsRepository,
  appointmentsRepository,
  doctorsRepository,
  patientsRepository,
  appointmentHoldsService,
);

const authController = new AuthController(
  new AuthService(
    authRepository,
    clinicsRepository,
    new AuthMapper(),
    authSessionService,
    envConfig.authSessionExpiresInSeconds,
    bcrypt,
  ),
  new AuthValidator(),
);

const clinicsController = new ClinicsController(
  new ClinicsService(clinicsRepository, new ClinicsMapper()),
  new ClinicsValidator(),
);

const usersController = new UsersController(
  usersService,
  new UsersValidator(),
);

const specializationsController = new SpecializationsController(
  new SpecializationsService(specializationsRepository, new SpecializationsMapper()),
  new SpecializationsValidator(),
);

const doctorServicesController = new DoctorServicesController(
  new DoctorServicesService(new DoctorServicesRepository(databaseClient), doctorsRepository),
);

const doctorsController = new DoctorsController(
  new DoctorsService(doctorsRepository, specializationsRepository, new DoctorsMapper()),
  new DoctorsValidator(),
);

const patientsController = new PatientsController(
  new PatientsService(patientsRepository, new PatientsMapper()),
  new PatientsValidator(),
);

// GCAL-WIRE-1: scrierea programarilor in calendarul medicului (best-effort, fara date de pacient).
const googleCalendarEventService = new GoogleCalendarEventService(
  databaseClient,
  new DoctorGoogleCalendarConnectionRepository(databaseClient),
  new AppointmentGoogleSyncRepository(databaseClient),
);

const appointmentsController = new AppointmentsController(
  new AppointmentsService(
    appointmentsRepository,
    doctorsRepository,
    patientsRepository,
    messagesRepository,
    messageTemplatesRepository,
    new AppointmentsMapper(),
    appointmentBookingService,
    googleCalendarEventService,
  ),
  new AppointmentsValidator(),
  new AppointmentPublicActionsService(
    appointmentsRepository,
    messagesRepository,
    responsesRepository,
    followUpsRepository,
  ),
);

const messagesController = new MessagesController(
  new MessagesService(messagesRepository, appointmentsRepository, new MessagesMapper()),
  new MessagesValidator(),
);

const followUpsController = new FollowUpsController(
  new FollowUpsService(followUpsRepository, appointmentsRepository, new FollowUpsMapper()),
  new FollowUpsValidator(),
);

const importsController = new ImportsController(
  new ImportsService(importsRepository, usersRepository, new ImportsMapper()),
  new ImportsValidator(),
);

const messageTemplatesController = new MessageTemplatesController(
  new MessageTemplatesService(messageTemplatesRepository, new MessageTemplatesMapper()),
  new MessageTemplatesValidator(),
);

const clinicSettingsController = new ClinicSettingsController(
  new ClinicSettingsService(clinicSettingsRepository, new ClinicSettingsMapper(), new SmsConfigService(databaseClient)),
  new ClinicSettingsValidator(),
);

const responsesController = new ResponsesController(
  new ResponsesService(responsesRepository, messagesRepository, new ResponsesMapper()),
  new ResponsesValidator(),
);

const doctorSchedulesController = new DoctorSchedulesController(
  new DoctorSchedulesService(doctorSchedulesRepository, doctorsRepository),
);

const clinicLocationsController = new ClinicLocationsController(
  new ClinicLocationsService(new ClinicLocationsRepository(databaseClient)),
);

const adminController = new AdminController(new AdminSyncService());

const voiceService = new VoiceService(voiceRepository, new VoiceMapper());
const voiceController = new VoiceController(voiceService, new VoiceValidator());
const serviceAuthMiddleware = createServiceAuthMiddleware(databaseClient);

const appointmentHoldsController = new AppointmentHoldsController(
  appointmentHoldsService,
  new AppointmentHoldsValidator(),
);

// MED-VOICE-BOOKING-001B: adaptor subtire Voice -> disponibilitate + HOLD + booking canonic.
const appointmentAvailabilityService = new AppointmentAvailabilityService(
  new AppointmentAvailabilityRepository(databaseClient),
  doctorSchedulesRepository,
  doctorsRepository,
  googleCalendarEventService,
  // MED-SLOT-004: intervalele ocupate din MedSoft (citite din conexiunea clinicii).
  new MedsoftBusyService(new ClinicIntegrationsRepository(databaseClient)),
  // MED-SCHED-NWD-001 / MED-SCHED-OFF-001: zile nelucratoare + zilele libere ale medicului.
  nonWorkingDaysService,
  doctorDaysOffService,
);

// MED-SLOT-006: aceeasi sursa MedSoft, expusa si pentru agenda (blocuri „Ocupat”).
const medsoftBusyService = new MedsoftBusyService(new ClinicIntegrationsRepository(databaseClient));
const medsoftBusyController = new MedsoftBusyController(
  new MedsoftBusyQueryService(databaseClient, medsoftBusyService, nonWorkingDaysService),
);

// MED-CALLS-LOG-001: jurnalul apelurilor clinicii.
const callLogController = new CallLogController(new CallLogService(databaseClient));

// MED-BILL-030: facturile clinicii (manager, doar cantitati).
const clinicInvoicesController = new ClinicInvoicesController(new ClinicInvoicesService(databaseClient));
const voiceBookingController = new VoiceBookingController(
  new VoiceBookingService(
    new VoiceBookingRepository(databaseClient),
    appointmentAvailabilityService,
    appointmentHoldsService,
    appointmentBookingService,
    clinicSettingsRepository,
    new SmsService(),
    voiceService,
    new PatientShortLinkService(databaseClient),
    googleCalendarEventService,
    new SmsConfigService(databaseClient),
  ),
  new VoiceBookingValidator(),
);

const voiceRequestsController = new VoiceRequestsController(
  new VoiceRequestsService(voiceRequestsRepository, new VoiceRequestsMapper()),
  new VoiceRequestsValidator(),
);

const doctorIdentityController = new DoctorIdentityController(
  new DoctorIdentityService(new DoctorIdentityRepository(databaseClient), databaseClient),
  new DoctorIdentityValidator(),
);

// MED-GCAL-OAUTH-002D-EMAIL-A: emitere invitatie Google Calendar (admin, SMTP existent).
const googleCalendarInvitationController = new GoogleCalendarInvitationController(
  new GoogleCalendarConnectionService(databaseClient),
  new GoogleCalendarInvitationEmailService(),
  new GoogleCalendarInvitationValidator(),
);

// MED-GCAL-UI-001: starea calendarului per medic (read-only, fara secrete).
const googleCalendarStatusController = new GoogleCalendarStatusController(
  new GoogleCalendarStatusService(databaseClient),
);

// MED-GCAL-OAUTH-002E-IMPL: flux OAuth public (medicul invitat nu are cont in aplicatie).
const googleCalendarOAuthController = new GoogleCalendarOAuthController(
  new GoogleCalendarOAuthService(databaseClient, new GoogleCalendarConnectionService(databaseClient)),
);

// MED-GCAL-BUSY-001: intervalele ocupate din calendarul medicului (read-only, fara detalii).
const googleCalendarBusyController = new GoogleCalendarBusyController(
  new GoogleCalendarBusyService(databaseClient, googleCalendarEventService),
);

// MED-CALL-002: apel automat de confirmare prin agentul ElevenLabs (aceeasi voce ca inbound).
const voiceCallsController = new VoiceCallsController(
  new ElevenLabsCallService(databaseClient, new OutboundGateService(databaseClient)),
  new TelnyxCallService(databaseClient, new OutboundGateService(databaseClient)),
);

// MED-CALL-003: actiuni ale agentului vocal pe o programare existenta (confirmare/reprogramare).
const agentAppointmentService = new AgentAppointmentService(
  databaseClient,
  appointmentAvailabilityService,
  appointmentBookingService,
  googleCalendarEventService,
);
const agentAppointmentController = new AgentAppointmentController(agentAppointmentService);
const agentCallbackController = new AgentCallbackController(agentAppointmentService);

// MED-VOICE-CATALOG-001: agentul vocal citeste locatiile, medicii, serviciile si programul din aplicatie.
const voiceCatalogController = new VoiceCatalogController(
  new VoiceCatalogService(new VoiceCatalogRepository(databaseClient)),
);

// MED-VOICE-PATIENT-001: pacientul isi confirma / muta / anuleaza programarea de pe propriul numar.
// MED-MED-MASTER-004: autorizarea se face doar pe numarul apelului; fara SMS, fara cod, fara link.
// MED-VOICE-NAME-001: acelasi modul intoarce si scrierea corecta a numelui rostit (fara date personale).
const voicePatientController = new VoicePatientController(
  new VoicePatientService(new VoicePatientRepository(databaseClient), agentAppointmentService),
  new VoicePatientNameService(new VoicePatientNameRepository(databaseClient)),
);


// MED-SMS-LINK-001: linkuri scurte pentru SMS (fara depasirea limitei de 160 de caractere).
const patientShortLinkService = new PatientShortLinkService(databaseClient);
const shortLinkController = new ShortLinkController(patientShortLinkService);
const locationNavigationService = new LocationNavigationService(databaseClient);

// MED-SMS-LINK-002: pagina publica a pacientului (confirmare / anulare / reprogramare).
const patientLinkController = new PatientLinkController(
  new PatientLinkService(databaseClient, agentAppointmentService, appointmentAvailabilityService),
);

// MED-SAAS-001: zona de platforma - administrare multiclinici, tarife si rapoarte financiare.
const pricingRefreshService = new PricingRefreshService(databaseClient);

const voiceUsageService = new VoiceUsageService(databaseClient, clinicUsageService);

const superadminService = new SuperadminService(
  new SuperadminRepository(databaseClient),
  usersService,
  clinicUsageService,
  voiceUsageService,
  authSessionService,
  envConfig.authSessionExpiresInSeconds,
  pricingRefreshService,
  new SmsConfigService(databaseClient),
);

const superadminController = new SuperadminController(superadminService);

// MED-INTEG-001: conexiunile API per clinica (MedSoft), administrate din platforma.
const clinicIntegrationsService = new ClinicIntegrationsService(new ClinicIntegrationsRepository(databaseClient));
const clinicIntegrationsController = new ClinicIntegrationsController(clinicIntegrationsService);

// MED-BRAND-001: logo-ul clinicii (aplicatie, login, factura).
const clinicBrandingController = new ClinicBrandingController(
  new ClinicBrandingService(new ClinicBrandingRepository(databaseClient)),
);

export { pricingRefreshService, voiceUsageService, superadminService };

export const closeAppResources = async (): Promise<void> => {
  await databaseClient.close?.();
};

export const app = express();

// MED-SEC-003: nu expunem tehnologia serverului (Express) in antetul X-Powered-By.
app.disable("x-powered-by");

app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(requestContextMiddleware);

// Public health endpoint
app.get("/", (_req, res) => {
  res.json({ success: true, status: "ok" });
});

// Debug DB endpoint (development only)
if (envConfig.nodeEnv !== "production") {
  app.get("/debug/db", async (_req, res) => {
    try {
      const result = await databaseClient.query<{ version?: string }>("SELECT version() as version, CURRENT_TIMESTAMP as now");

      res.json({ success: true, rows: result.rows, rowCount: result.rowCount });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("DB debug endpoint error:", err instanceof Error ? err.stack ?? err.message : err);
      res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
    }
  });
}

app.use("/auth", createAuthRouter(authController, authMiddleware));
app.use("/clinics", createClinicsRouter(clinicsController, authMiddleware));
app.use("/users", createUsersRouter(usersController, authMiddleware));
app.use("/specializations", createSpecializationsRouter(specializationsController, authMiddleware));
app.use("/doctors", createDoctorServicesRouter(doctorServicesController, authMiddleware));
app.use("/doctors", createDoctorsRouter(doctorsController, authMiddleware));
app.use("/patients", createPatientsRouter(patientsController, authMiddleware));
app.use("/appointments", createAppointmentsRouter(appointmentsController, authMiddleware));
app.use("/messages", createMessagesRouter(messagesController, authMiddleware));
app.use("/follow-ups", createFollowUpsRouter(followUpsController, authMiddleware));
app.use("/imports", createImportsRouter(importsController, authMiddleware, upload));
app.use("/message-templates", createMessageTemplatesRouter(messageTemplatesController, authMiddleware, superAdminMiddleware));
app.use("/clinic-settings", createClinicSettingsRouter(clinicSettingsController, authMiddleware, superAdminMiddleware, clinicManagerMiddleware));
app.use("/responses", createResponsesRouter(responsesController, authMiddleware));
app.use("/doctor-schedules", createDoctorSchedulesRouter(doctorSchedulesController, authMiddleware));
// MED-SCHED-NWD-001: zilele nelucratoare ale clinicii (sarbatori legale + inchideri).
app.use("/non-working-days", createNonWorkingDaysRouter(nonWorkingDaysController, authMiddleware));
// MED-SCHED-OFF-001: zilele libere / de concediu alese de medic.
app.use("/doctor-days-off", createDoctorDaysOffRouter(doctorDaysOffController, authMiddleware));
app.use("/clinic-locations", createClinicLocationsRouter(clinicLocationsController, authMiddleware, superAdminMiddleware));
app.use("/admin", createAdminRouter(adminController, authMiddleware));
app.use("/voice", createVoiceRouter(voiceController, serviceAuthMiddleware));
app.use("/voice-requests", createVoiceRequestsRouter(voiceRequestsController, authMiddleware));
app.use("/voice-calls", createVoiceCallsRouter(voiceCallsController, authMiddleware));
// MED-CALL-001: webhook public Telnyx (fara sesiune; Telnyx nu are credentiale de utilizator).
app.post("/voice/telnyx/webhook", voiceCallsController.webhook.bind(voiceCallsController));
app.use("/appointment-holds", createAppointmentHoldsRouter(appointmentHoldsController, authMiddleware));
app.use("/appointment-services", createAppointmentServicesRouter(appointmentServicesController, authMiddleware));
app.use("/appointment-payments", createAppointmentPaymentsRouter(appointmentPaymentsController, authMiddleware));
app.use("/appointment-results", createAppointmentResultsRouter(appointmentResultsController, authMiddleware));
app.use("/consents", createPatientConsentsRouter(patientConsentsController, authMiddleware));

// MED-DENTAL-CHART-001: harta dentara 3D (constatari pe fiecare dinte)
const dentalChartController = new DentalChartController(new DentalChartRepository(databaseClient));
app.use("/dental-chart", createDentalChartRouter(dentalChartController, authMiddleware));
app.use("/reports", createReportsRouter(reportsController, authMiddleware, clinicManagerMiddleware));
app.use("/email", createEmailRouter(emailController, authMiddleware, superAdminMiddleware));
// MED-WA-001: canal WhatsApp prin Telnyx (status, trimitere, test).
app.use("/whatsapp", createWhatsAppRouter(whatsAppController, authMiddleware, superAdminMiddleware));
app.use("/voice/booking", createVoiceBookingRouter(voiceBookingController, serviceAuthMiddleware));
app.use("/voice/booking", createAgentAppointmentRouter(agentAppointmentController, serviceAuthMiddleware));
app.use("/voice/catalog", createVoiceCatalogRouter(voiceCatalogController, serviceAuthMiddleware));
app.use("/voice/patient", createVoicePatientRouter(voicePatientController, serviceAuthMiddleware));
// MED-CALL-003B: callback-ul agentului vocal (token dedicat, fara sesiune).
app.post("/voice/agent/appointment-action", agentCallbackController.applyAction.bind(agentCallbackController));
// MED-SMS-LINK-001: link scurt public din SMS -> pagina pacientului.
app.get("/s/:code", shortLinkController.redirect.bind(shortLinkController));
// MED-VOICE-NAV-001: pagina publica de navigatie (Waze -> Google Maps) pentru linkul din SMS.
app.get("/nav/:locationId", async (request: Request, response: Response) => {
    const locationId = Number.parseInt(String(request.params.locationId ?? ""), 10);
    const pagina = await locationNavigationService.render(locationId);

    response.status(pagina.found ? 200 : 404);
    response.setHeader("Cache-Control", pagina.found ? "public, max-age=300" : "no-store");
    response.type("html").send(pagina.html);
});
app.use("/public/link", createPatientLinkRouter(patientLinkController));
// MED-SLOT-006: intervalele ocupate din MedSoft (agenda receptionerului/medicului/managerului).
app.use("/medsoft-busy", createMedsoftBusyRouter(medsoftBusyController, authMiddleware));
// MED-CALLS-LOG-001: jurnalul apelurilor (ora, telefon, programare/SMS/callback).
app.use("/call-log", createCallLogRouter(callLogController, authMiddleware, clinicManagerMiddleware));
// MED-BILL-030: facturile primite de la AgentOK (cantitati, fara tarife).
app.use("/clinic-invoices", createClinicInvoicesRouter(clinicInvoicesController, authMiddleware, clinicManagerMiddleware));
// MED-BRAND-001: logo-ul clinicii (public pentru login/factura, scriere doar manager).
app.use(createClinicBrandingRouter(clinicBrandingController, authMiddleware, clinicManagerMiddleware));
app.use("/superadmin", createSuperadminRouter(superadminController, clinicIntegrationsController, authMiddleware, superAdminMiddleware));
app.use("/doctor-identity", createDoctorIdentityRouter(doctorIdentityController, authMiddleware));
  app.use(
    "/google-calendar",
    createGoogleCalendarInvitationRouter(googleCalendarInvitationController, authMiddleware),
  );
  app.use(
    "/google-calendar",
    createGoogleCalendarStatusRouter(googleCalendarStatusController, authMiddleware),
  );
  app.use(
    "/google-calendar",
    createGoogleCalendarBusyRouter(googleCalendarBusyController, authMiddleware),
  );
  app.use(
    "/google-calendar",
    createGoogleCalendarOAuthRouter(googleCalendarOAuthController),
  );
app.use(notFoundMiddleware);
app.use(errorHandlerMiddleware);