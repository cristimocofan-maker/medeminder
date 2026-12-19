import type { NextFunction, Request, Response } from "express";
import { extractAuthContext } from "../../../shared/auth/auth.context";
import { registerFailedLogin, resetLoginAttempts } from "../../../shared/middleware/login-rate-limit.middleware";
import { buildSuccessResponse } from "../../../shared/types/api-response.types";
import type { AuthLoginRequestDto } from "../dto/auth-login.request.dto";
import type { AuthLoginResponseDto } from "../dto/auth-login.response.dto";
import type { AuthLogoutResponseDto } from "../dto/auth-logout.response.dto";
import type { AuthMeDoctorRequestDto } from "../dto/auth-me-doctor.request.dto";
import { AuthService } from "../services/auth.service";
import { AuthValidator } from "../validators/auth.validator";

export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly authValidator: AuthValidator,
  ) {}

  async authLogin(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const requestDto: AuthLoginRequestDto = request.body;

      this.authValidator.validateAuthLoginRequest(requestDto);

      const result: AuthLoginResponseDto = await this.authService.authLogin(requestDto);

      // MED-SEC-001: un login reusit goleste contorul de incercari pentru IP + email
      resetLoginAttempts(request);

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      // MED-SEC-001: credentiale gresite => se numara si, dupa 5, IP-ul este blocat 15 minute
      registerFailedLogin(request);
      next(error);
    }
  }

  async authMe(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const result = await this.authService.authMe(authContext);

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  /** MED-RBAC-005: „sunt și medic” — doar managerul clinicii, pentru contul propriu. */
  async authMeDoctor(request: Request, response: Response, next: NextFunction): Promise<void> {
    try {
      const authContext = extractAuthContext(request);
      const requestDto = request.body as AuthMeDoctorRequestDto;

      this.authValidator.validateAuthMeDoctorRequest(requestDto);

      const result = await this.authService.authMeDoctor(authContext, requestDto);

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }

  async authLogout(request: Request, response: Response, next: NextFunction): Promise<void> {    try {
      const authContext = extractAuthContext(request);
      const result: AuthLogoutResponseDto = await this.authService.authLogout(authContext);

      response.status(200).json(buildSuccessResponse(result, response.locals.requestId as string));
    } catch (error) {
      next(error);
    }
  }
}