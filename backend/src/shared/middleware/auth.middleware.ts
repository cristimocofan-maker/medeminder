import type { NextFunction, Request, Response } from "express";
import { UnauthorizedException } from "../exceptions/unauthorized.exception";
import { AuthSessionService } from "../auth/auth-session.service";
import type { AuthTokenPayload } from "../auth/auth.types";

export const createAuthMiddleware = (authSessionService: AuthSessionService) => {
  return (request: Request, _response: Response, next: NextFunction): void => {
    try {
      const authorizationHeader = request.header("authorization");

      if (authorizationHeader === undefined || !authorizationHeader.startsWith("Bearer ")) {
        throw new UnauthorizedException();
      }

      const token = authorizationHeader.replace("Bearer ", "").trim();

      if (token === "") {
        throw new UnauthorizedException();
      }

      // Token expirat / modificat = 401 (sesiune invalida), nu 500: frontend-ul cere reautentificare.
      let payload: AuthTokenPayload;

      try {
        payload = authSessionService.verify(token);
      } catch {
        throw new UnauthorizedException("Sesiunea a expirat. Autentifica-te din nou.");
      }

      request.authContext = {
        user_id: payload.user_id,
        clinic_id: payload.clinic_id,
        email: payload.email,
        user_role_label: payload.user_role_label,
        is_active: payload.is_active,
        is_super_admin: payload.is_super_admin === true,
        impersonated_by: payload.impersonated_by ?? null,
        // MED-RBAC-004: medicul din spatele contului (folosit la programul propriu).
        doctor_id: payload.doctor_id ?? null,
      };

      next();
    } catch (error) {
      next(error);
    }
  };
};