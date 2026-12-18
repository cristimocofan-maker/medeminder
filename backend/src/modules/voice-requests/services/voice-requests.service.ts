import type { AuthContext } from "../../../shared/auth/auth.types";
import { canHandleReceptionWork } from "../../../shared/auth/clinic-role";
import { AppException } from "../../../shared/exceptions/app.exception";
import { ForbiddenException } from "../../../shared/exceptions/forbidden.exception";
import { resolvePagination } from "../../../shared/pagination/pagination.utils";
import { VoiceRequestNotFoundException } from "../../voice/errors/voice-request-not-found.exception";
import { VOICE_REQUESTS_STATUS_TRANSITIONS } from "../constants/voice-requests.constants";
import type { VoiceRequestsGetByIdResponseDto } from "../dto/voice-requests-get-by-id.response.dto";
import type { VoiceRequestsListResponseDto } from "../dto/voice-requests-list.response.dto";
import { VoiceRequestStatusConflictException } from "../errors/voice-request-status-conflict.exception";
import { VoiceRequestsMapper } from "../mappers/voice-requests.mapper";
import { VoiceRequestsRepository } from "../repositories/voice-requests.repository";
import type {
  VoiceRequestStatus,
  VoiceRequestsListRequestDto,
  VoiceRequestsStatusUpdateRequestDto,
} from "../types/voice-requests.types";

type VoiceRequestsTargetStatus = keyof typeof VOICE_REQUESTS_STATUS_TRANSITIONS;

export class VoiceRequestsService {
  constructor(
    private readonly voiceRequestsRepository: VoiceRequestsRepository,
    private readonly voiceRequestsMapper: VoiceRequestsMapper,
  ) {}

  async voiceRequestsList(
    authContext: AuthContext,
    requestDto: VoiceRequestsListRequestDto,
  ): Promise<VoiceRequestsListResponseDto> {
    await this.ensureClinicIsActive(authContext.clinic_id);

    const pagination = resolvePagination(requestDto);
    const repositoryParams = {
      clinic_id: authContext.clinic_id,
      status: requestDto.status,
      created_from: requestDto.created_from,
      created_to: requestDto.created_to,
      // MED-CALLS-005: "oldest" = coada in ordinea sosirii.
      sort: requestDto.sort,
      limit: pagination.limit,
      offset: pagination.offset,
    };

    const [rows, totalCount, newCount] = await this.withVoiceSchemaGuard(async () =>
      Promise.all([
        this.voiceRequestsRepository.listByFilters(repositoryParams),
        this.voiceRequestsRepository.countByFilters(repositoryParams),
        this.voiceRequestsRepository.countNewRequests(authContext.clinic_id),
      ]),
    );

    return this.voiceRequestsMapper.toListResponse(
      rows,
      totalCount,
      pagination.page,
      pagination.page_size,
      newCount,
    );
  }

  async voiceRequestsGetById(
    authContext: AuthContext,
    voiceRequestId: number,
  ): Promise<VoiceRequestsGetByIdResponseDto> {
    await this.ensureClinicIsActive(authContext.clinic_id);

    const record = await this.withVoiceSchemaGuard(async () =>
      this.voiceRequestsRepository.getByVoiceRequestIdAndClinicId(voiceRequestId, authContext.clinic_id),
    );

    if (record === null) {
      throw new VoiceRequestNotFoundException();
    }

    return this.voiceRequestsMapper.toGetByIdResponse(record);
  }

  private async ensureClinicIsActive(clinicId: number): Promise<void> {
    const isActive = await this.voiceRequestsRepository.clinicIsActive(clinicId);

    if (isActive === null || isActive === false) {
      throw new ForbiddenException("Clinica nu are acces la cererile din apeluri.");
    }
  }

  /**
   * Trecere de status: PREIA / REFUZA / ANULEAZA.
   * Atomicitatea este asigurata de UPDATE-ul conditional din repository
   * (o singura instructiune = o singura tranzactie PostgreSQL).
   */
  async voiceRequestsUpdateStatus(
    authContext: AuthContext,
    voiceRequestId: number,
    requestDto: VoiceRequestsStatusUpdateRequestDto,
  ): Promise<VoiceRequestsGetByIdResponseDto> {
    await this.ensureUserCanHandleStatus(authContext);
    await this.ensureClinicIsActive(authContext.clinic_id);

    const allowedFromStatuses = VOICE_REQUESTS_STATUS_TRANSITIONS[requestDto.status as VoiceRequestsTargetStatus];
    const rejectionReason = requestDto.status === "refuzat" ? (requestDto.rejection_reason ?? null) : null;

    const transitioned = await this.withVoiceSchemaGuard(async () =>
      this.voiceRequestsRepository.transitionStatus({
        voice_request_id: voiceRequestId,
        clinic_id: authContext.clinic_id,
        allowed_from_statuses: allowedFromStatuses,
        next_status: requestDto.status,
        handled_by_user_id: authContext.user_id,
        rejection_reason: rejectionReason,
      }),
    );

    if (!transitioned) {
      const existing = await this.voiceRequestsRepository.getByVoiceRequestIdAndClinicId(
        voiceRequestId,
        authContext.clinic_id,
      );

      if (existing === null) {
        throw new VoiceRequestNotFoundException();
      }

      throw new VoiceRequestStatusConflictException(existing.status, existing.handled_by_user_email);
    }

    const updatedRecord = await this.voiceRequestsRepository.getByVoiceRequestIdAndClinicId(
      voiceRequestId,
      authContext.clinic_id,
    );

    if (updatedRecord === null) {
      throw new VoiceRequestNotFoundException();
    }

    return this.voiceRequestsMapper.toGetByIdResponse(updatedRecord);
  }

  /**
   * Regula de autorizare: doar rolurile demonstrate in date (administrator,
   * receptie) pot modifica statusul. Rolul este citit din baza, nu doar din JWT,
   * ca o schimbare de rol sa se aplice imediat. Identitatile de serviciu
   * (user_id = 0, cheia AgentOK) sunt refuzate explicit.
   */
  private async ensureUserCanHandleStatus(authContext: AuthContext): Promise<void> {
    if (authContext.user_id <= 0) {
      throw new ForbiddenException("Identitatea de serviciu nu poate modifica statusul cererilor.");
    }

    // MED-SAAS-001: acelasi tratament ca la rezervarile temporare — contul de platforma care
    // impersona o clinica actioneaza ca administrator, desi nu are rand in `users` pentru ea.
    if (authContext.is_super_admin === true) {
      return;
    }

    const userRole = await this.voiceRequestsRepository.getUserRoleLabel(authContext.user_id, authContext.clinic_id);

    if (userRole === null || userRole.is_active !== true) {
      throw new ForbiddenException("Utilizatorul nu are drept de modificare a cererilor.");
    }

    // MED-RBAC-001: eticheta de rol este text liber ("Recepție", "Operator", "recepționer"...),
    // deci se rezolva tolerant, cu aceeasi regula ca in frontend (`resolveClinicRole`).
    if (!canHandleReceptionWork(userRole.user_role_label)) {
      throw new ForbiddenException("Rolul utilizatorului nu permite modificarea statusului cererilor.");
    }
  }

  /**
   * Modulul vocal poate lipsi din schema (migrarea nu a fost aplicata inca).
   * Erorile de schema devin 503 cu mesaj neutru, fara detaliu tehnic.
   */
  private async withVoiceSchemaGuard<TResult>(operation: () => Promise<TResult>): Promise<TResult> {
    try {
      return await operation();
    } catch (error) {
      const code = (error as { code?: string }).code;

      if (code === "42P01" || code === "42703") {
        throw new AppException(
          503,
          "VOICE_INTAKE_UNAVAILABLE",
          "Modulul vocal nu este încă activat pentru această clinică.",
          [],
        );
      }

      throw error;
    }
  }
}
