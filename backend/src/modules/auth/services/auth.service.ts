import type bcrypt from "bcrypt";
import type { AuthContext } from "../../../shared/auth/auth.types";
import { AuthSessionService } from "../../../shared/auth/auth-session.service";
import { resolveClinicRole } from "../../../shared/auth/clinic-role";
import { ForbiddenException } from "../../../shared/exceptions/forbidden.exception";
import type { AuthMeDoctorRequestDto } from "../dto/auth-me-doctor.request.dto";
import type { AuthLoginRequestDto } from "../dto/auth-login.request.dto";
import type { AuthLoginResponseDto } from "../dto/auth-login.response.dto";
import type { AuthLogoutResponseDto } from "../dto/auth-logout.response.dto";
import { InvalidCredentialsException } from "../errors/invalid-credentials.exception";
import { UnauthorizedException } from "../../../shared/exceptions/unauthorized.exception";
import { ValidationException } from "../../../shared/exceptions/validation.exception";
import { AuthMapper } from "../mappers/auth.mapper";
import { AuthRepository } from "../repositories/auth.repository";
import { ClinicsRepository } from "../../clinics/repositories/clinics.repository";

export class AuthService {
  /** MED-SAAS-011/012: platforma rămane conectată pîna la deconectare (365 de zile). */
  private static readonly SUPERADMIN_SESSION_EXPIRES_IN_SECONDS = 60 * 60 * 24 * 365;
  constructor(
    private readonly authRepository: AuthRepository,
    private readonly clinicsRepository: ClinicsRepository,
    private readonly authMapper: AuthMapper,
    private readonly authSessionService: AuthSessionService,
    private readonly authSessionExpiresInSeconds: number,
    private readonly passwordComparator: Pick<typeof bcrypt, "compare">,
  ) {}

  async authLogin(requestDto: AuthLoginRequestDto): Promise<AuthLoginResponseDto> {
    const user = await this.authRepository.getByEmail(requestDto.email);

    if (user === null) {
      throw new InvalidCredentialsException();
    }

    if (!user.is_active) {
      throw new InvalidCredentialsException();
    }

    const passwordMatches = await this.passwordComparator.compare(requestDto.password, user.password_hash);

    if (!passwordMatches) {
      throw new InvalidCredentialsException();
    }

    const authContext: AuthContext = {
      user_id: user.user_id,
      clinic_id: user.clinic_id,
      email: user.email,
      user_role_label: user.user_role_label,
      is_active: user.is_active,
      is_super_admin: user.is_super_admin === true,
      impersonated_by: null,
      // MED-RBAC-002: medicul din spatele contului (pentru comutatorul „Mod manager / Mod medic”).
      doctor_id: user.doctor_id ?? null,
    };

    // MED-SAAS-011: o data autentificat in platforma, superadminul ramane conectat pina la
    // deconectare — tokenul lui nu expira in obisnuitul 1h al conturilor de clinica.
    const expiresInSeconds =
      user.is_super_admin === true
        ? AuthService.SUPERADMIN_SESSION_EXPIRES_IN_SECONDS
        : this.authSessionExpiresInSeconds;
    const accessToken = this.authSessionService.sign(authContext, expiresInSeconds);

    const clinic = await this.clinicsRepository.getByClinicId(user.clinic_id);

    if (clinic === null) {
      throw new InvalidCredentialsException();
    }

    return this.authMapper.toAuthLoginResponseDto(accessToken, expiresInSeconds, user, clinic);
  }

  async authLogout(_authContext: AuthContext): Promise<AuthLogoutResponseDto> {
    return this.authMapper.toAuthLogoutResponseDto();
  }

  /**
   * MED-SAAS-005: datele sesiunii citite din baza de date.
   * Astfel drepturile (inclusiv superadmin) sunt mereu cele reale, nu cele din token.
   */
  async authMe(authContext: AuthContext): Promise<{
    user: {
      user_id: number;
      clinic_id: number;
      email: string;
      user_role_label: string;
      is_active: boolean;
      is_super_admin: boolean;
      doctor_id: number | null;
    };
    clinic: { clinic_id: number; display_name: string };
  }> {
    const user = await this.authRepository.getByEmail(authContext.email);

    if (user === null || !user.is_active) {
      throw new UnauthorizedException();
    }

    // MED-SAAS-006: cand superadminul intra in spatiul unei clinici, sesiunea trebuie sa
    // raporteze clinica impersonata (din token), nu clinica proprie a contului de platforma.
    const effectiveClinicId = authContext.impersonated_by === null ? user.clinic_id : authContext.clinic_id;
    const clinic = await this.clinicsRepository.getByClinicId(effectiveClinicId);

    if (clinic === null) {
      throw new UnauthorizedException();
    }

    return this.authMapper.toAuthMeResponseDto(
      effectiveClinicId === user.clinic_id ? user : { ...user, clinic_id: effectiveClinicId },
      clinic,
    );
  }

  /**
   * MED-RBAC-005: managerul clinicii își alege singur dacă este și medic (`users.doctor_id`).
   *
   * Reguli (cererea utilizatorului, 19.12.2026: „Doar managerul poate alege daca este si medic,
   * nu este obligatoriu"):
   *  - doar contul cu rol manager (eticheta de administrator) își poate schimba legătura;
   *    contul de medic / recepție / platformă primește 403;
   *  - `doctor_id: null` = nu este medic (opțional, se poate renunța oricând);
   *  - medicul ales trebuie să existe și să fie activ în clinica contului;
   *  - se modifică doar rândul contului propriu (`user_id` + `clinic_id` din sesiune).
   */
  async authMeDoctor(
    authContext: AuthContext,
    requestDto: AuthMeDoctorRequestDto,
  ): Promise<{ doctor_id: number | null }> {
    const user = await this.authRepository.getByEmail(authContext.email);

    if (user === null || !user.is_active) {
      throw new UnauthorizedException();
    }

    if (user.is_super_admin === true || resolveClinicRole(user.user_role_label) !== "administrator") {
      throw new ForbiddenException("Doar managerul clinicii poate alege dacă este și medic.");
    }

    if (requestDto.doctor_id !== null) {
      const doctor = await this.authRepository.getDoctorInClinic(user.clinic_id, requestDto.doctor_id);

      if (doctor === null) {
        throw new ValidationException("Medicul ales nu există în clinica ta.", "doctor_id");
      }

      if (!doctor.is_active) {
        throw new ValidationException("Medicul ales este inactiv.", "doctor_id");
      }
    }

    const updated = await this.authRepository.setUserDoctor(user.user_id, user.clinic_id, requestDto.doctor_id);

    if (!updated) {
      throw new UnauthorizedException();
    }

    return { doctor_id: requestDto.doctor_id };
  }
}