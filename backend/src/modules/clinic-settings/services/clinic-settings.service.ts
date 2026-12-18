import type { AuthContext } from "../../../shared/auth/auth.types";
import { AppException } from "../../../shared/exceptions/app.exception";
import type { ClinicSettingsGetResponseDto } from "../dto/clinic-settings-get.response.dto";
import type { ClinicSettingsUpdateRequestDto } from "../dto/clinic-settings-update.request.dto";
import type { ClinicSettingsUpdateResponseDto } from "../dto/clinic-settings-update.response.dto";
import { ClinicSettingsNotFoundException } from "../errors/clinic-settings-not-found.exception";
import { ClinicSettingsMapper } from "../mappers/clinic-settings.mapper";
import { ClinicSettingsRepository } from "../repositories/clinic-settings.repository";
import { SmsService } from "../../../shared/sms/sms.service";
import { SmsConfigService } from "../../../shared/sms/sms-config.service";
import { transliterateToGsm7 } from "../../../shared/sms/sms-text";
import { encrypt } from "../../../shared/crypto/encryption";

interface ClinicSmsConfigFields {
  sms_template_confirmation: string | null;
  sms_template_reminder: string | null;
  sms_template_reschedule: string | null;
  sms_template_cancel: string | null;
  sms_template_follow_up: string | null;
  sms_provider_name: string | null;
  sms_sender_name: string | null;
  sms_username: string | null;
  sms_password: string | null;
  sms_token: string | null;
  sms_is_primary_gateway: boolean;
  sms_patient_action_base_path: string | null;
  sms_test_number: string | null;
  sms_test_message: string | null;
}

export class ClinicSettingsService {
  constructor(
    private readonly clinicSettingsRepository: ClinicSettingsRepository,
    private readonly clinicSettingsMapper: ClinicSettingsMapper,
    private readonly smsConfigService: SmsConfigService,
  ) {}

  private smsService = new SmsService();

  /**
   * MED-SAAS-001 / MED-SEC-003: configurarea de SMS (provider, user, parola, token, teste)
   * este administrata exclusiv din platforma. Conturile de clinica (manager, receptie, medic)
   * primesc aceste campuri goale, chiar daca au token valid - altfel credidentialele
   * gateway-ului ajung in browserul oricarui utilizator.
   */
  private stripSmsConfigForClinic<TDto extends ClinicSmsConfigFields>(dto: TDto): TDto {
    return {
      ...dto,
      sms_template_confirmation: null,
      sms_template_reminder: null,
      sms_template_reschedule: null,
      sms_template_cancel: null,
      sms_template_follow_up: null,
      sms_provider_name: null,
      sms_sender_name: null,
      sms_username: null,
      sms_password: null,
      sms_token: null,
      sms_is_primary_gateway: false,
      sms_patient_action_base_path: null,
      sms_test_number: null,
      sms_test_message: null,
    };
  }

  private mapSmsHistoryItem(record: {
    id: string;
    patient_id: number | null;
    appointment_id: number | null;
    template_key: string | null;
    phone_number: string;
    message: string;
    created_at: string;
    status: string;
    provider_response: string | null;
    doctor_display_name?: string | null;
    specialization_display_name?: string | null;
  }): {
    id: string;
    patient_id: number | null;
    appointment_id: number | null;
    type: string;
    doctor_name: string | null;
    specialization_name: string | null;
    phone_number: string;
    message: string;
    sent_at: string;
    status: string;
    provider_response: string | null;
  } {
    return {
      id: record.id,
      patient_id: record.patient_id,
      appointment_id: record.appointment_id,
      type: record.template_key ?? "confirmation",
      doctor_name: record.doctor_display_name ?? null,
      specialization_name: record.specialization_display_name ?? null,
      phone_number: record.phone_number,
      message: record.message,
      sent_at: record.created_at,
      status: record.status,
      provider_response: record.provider_response,
    };
  }

  async clinicSettingsGetCurrent(authContext: AuthContext): Promise<ClinicSettingsGetResponseDto> {
    try {
      const clinicSettings = await this.clinicSettingsRepository.getByClinicId(authContext.clinic_id);

      if (clinicSettings === null) {
        throw new ClinicSettingsNotFoundException();
      }

      const clinicSettingsDto = this.clinicSettingsMapper.toClinicSettingsGetResponseDto(clinicSettings);

      return authContext.is_super_admin ? clinicSettingsDto : this.stripSmsConfigForClinic(clinicSettingsDto);
    } catch (err) {
      // temporary debug logging — remove or reduce verbosity after diagnosing
      // eslint-disable-next-line no-console
      console.error("Error in clinicSettingsGetCurrent:", err instanceof Error ? err.stack ?? err.message : err);
      throw err;
    }
  }

  async clinicSettingsUpdateCurrent(
    authContext: AuthContext,
    requestDto: ClinicSettingsUpdateRequestDto,
  ): Promise<ClinicSettingsUpdateResponseDto> {
    const existingClinicSettings = await this.clinicSettingsRepository.getByClinicId(authContext.clinic_id);

    if (existingClinicSettings === null) {
      throw new ClinicSettingsNotFoundException();
    }

    /**
     * MED-SAAS-001: clinicile nu administreaza configurarea de SMS/voce si nici textele
     * mesajelor. Orice astfel de camp trimis de un cont de clinica este ignorat, iar
     * valorile existente ramân neschimbate.
     */
    const smsFieldsSource: ClinicSettingsUpdateRequestDto = authContext.is_super_admin
      ? requestDto
      : {
          ...requestDto,
          sms_template_confirmation: existingClinicSettings.sms_template_confirmation,
          sms_template_reminder: existingClinicSettings.sms_template_reminder,
          sms_template_reschedule: existingClinicSettings.sms_template_reschedule,
          sms_template_cancel: existingClinicSettings.sms_template_cancel,
          sms_template_follow_up: existingClinicSettings.sms_template_follow_up,
          sms_provider_name: existingClinicSettings.sms_provider_name,
          sms_sender_name: existingClinicSettings.sms_sender_name,
          sms_username: existingClinicSettings.sms_username,
          sms_password: existingClinicSettings.sms_password,
          sms_token: existingClinicSettings.sms_token,
          sms_is_primary_gateway: existingClinicSettings.sms_is_primary_gateway,
          sms_patient_action_base_path: existingClinicSettings.sms_patient_action_base_path,
          sms_test_number: existingClinicSettings.sms_test_number,
          sms_test_message: existingClinicSettings.sms_test_message,
        };

    // Criptam doar valorile noi trimise de platforma; pentru clinica pastram valorile deja stocate.
    const nextDto: ClinicSettingsUpdateRequestDto = authContext.is_super_admin
      ? {
          ...smsFieldsSource,
          sms_password: smsFieldsSource.sms_password ? encrypt(smsFieldsSource.sms_password) : smsFieldsSource.sms_password ?? null,
          sms_token: smsFieldsSource.sms_token ? encrypt(smsFieldsSource.sms_token) : smsFieldsSource.sms_token ?? null,
        }
      : {
          ...smsFieldsSource,
          sms_password: existingClinicSettings.sms_password,
          sms_token: existingClinicSettings.sms_token,
          // MED-TPL-001: sabloanele SMS sunt administrate din platforma (Platforma > Setari platforma).
          // Un manager care isi salveaza profilul clinicii nu are voie sa le stearga - sursa unica.
          sms_template_confirmation: existingClinicSettings.sms_template_confirmation,
          sms_template_reminder: existingClinicSettings.sms_template_reminder,
          sms_template_reschedule: existingClinicSettings.sms_template_reschedule,
          sms_template_cancel: existingClinicSettings.sms_template_cancel,
          sms_template_follow_up: existingClinicSettings.sms_template_follow_up,
        };

    const updatedClinicSettings = await this.clinicSettingsRepository.updateByClinicId(authContext.clinic_id, nextDto);
    const updatedDto = this.clinicSettingsMapper.toClinicSettingsUpdateResponseDto(updatedClinicSettings);

    return authContext.is_super_admin ? updatedDto : this.stripSmsConfigForClinic(updatedDto);
  }

  async sendTestSms(
    authContext: AuthContext,
    input: { phone: string; message: string; patient_id?: number | null; appointment_id?: number | null; template_key?: string | null },
  ): Promise<{
    history_id: string;
    patient_id: number | null;
    appointment_id: number | null;
    template_key: string;
    doctor_name: string | null;
    specialization_name: string | null;
    phone_number: string;
    message: string;
    sent_at: string;
    status: string;
    provider_response?: string | null;
  }> {
    // MED-SAAS-001: setarile SMS (gateway, credentiale) sunt administrate din platforma.
    // MED-SMS-FLOW-002: un SMS catre UN PACIET (din fisa pacientului sau din programare) apartine
    // insa de clinica - altfel receptia si medicul nu pot anunta pacientul. Fara patient_id/appointment_id
    // (test de gateway din setari) ramane doar pentru platforma.
    if (!authContext.is_super_admin && input.patient_id == null && input.appointment_id == null) {
      throw new AppException(403, "FORBIDDEN_SUPERADMIN", "Setarile SMS sunt administrate din contul de platforma.");
    }

    const settings = await this.clinicSettingsRepository.getByClinicId(authContext.clinic_id);

    if (settings === null) {
      throw new Error("Clinic settings not found");
    }

    // MED-SAAS-004: gateway-ul efectiv = override clinica -> setarea platformei -> mediu.
    const smsConfig = await this.smsConfigService.resolveForClinic(authContext.clinic_id);

    if (!smsConfig.is_configured) {
      throw new AppException(
        400,
        "SMS_GATEWAY_NOT_CONFIGURED",
        "Gateway-ul SMS nu este configurat (nici pentru clinica, nici la nivel de platforma).",
      );
    }

    // MED-SMS-008: SMS-ul catre pacient pleaca transliterat (GSM-7), ca si cel trimis prin worker:
    // fara diacritice un mesaj de ~150 de caractere incape intr-un singur SMS (UCS-2 ar cere 3).
    const gsmMessage = transliterateToGsm7(input.message);
    const sendResult = await this.smsService.sendSmsViaProvider(input.phone, gsmMessage, {
      token: smsConfig.token === "" ? undefined : smsConfig.token,
      username: smsConfig.username === "" ? undefined : smsConfig.username,
      password: smsConfig.password === "" ? undefined : smsConfig.password,
      providerName: smsConfig.provider_name,
      senderName: smsConfig.sender_name === "" ? undefined : smsConfig.sender_name,
    });

    const historyRecord = await this.clinicSettingsRepository.insertSmsHistory({
      clinic_id: authContext.clinic_id,
      patient_id: input.patient_id ?? null,
      appointment_id: input.appointment_id ?? null,
      phone_number: input.phone,
      message: gsmMessage,
      template_key: input.template_key ?? "confirmation",
      status: sendResult.status,
      provider_response: sendResult.providerResponse ?? null,
    });

    return {
      history_id: historyRecord.id,
      patient_id: historyRecord.patient_id,
      appointment_id: historyRecord.appointment_id,
      template_key: historyRecord.template_key ?? "confirmation",
      doctor_name: historyRecord.doctor_display_name ?? null,
      specialization_name: historyRecord.specialization_display_name ?? null,
      phone_number: historyRecord.phone_number,
      message: historyRecord.message,
      sent_at: historyRecord.created_at,
      status: sendResult.status,
      provider_response: sendResult.providerResponse ?? null,
    };
  }

  async listSmsHistory(authContext: AuthContext, patientId: number): Promise<Array<{
    id: string;
    patient_id: number | null;
    appointment_id: number | null;
    type: string;
    doctor_name: string | null;
    specialization_name: string | null;
    phone_number: string;
    message: string;
    sent_at: string;
    status: string;
    provider_response: string | null;
  }>> {
    const items = await this.clinicSettingsRepository.listSmsHistoryByPatientId(authContext.clinic_id, patientId);

    return items.map((item) => this.mapSmsHistoryItem(item));
  }
}