import { Router } from "express";
import type { RequestHandler } from "express";
import { AUTH_ROUTE_PATHS } from "./constants/auth.constants";
import { AuthController } from "./controllers/auth.controller";
import { loginRateLimitGuard } from "../../shared/middleware/login-rate-limit.middleware";

export const createAuthRouter = (authController: AuthController, authMiddleware: RequestHandler): Router => {
  const router = Router();

  // MED-SEC-001: login-ul are protectie anti-brute-force (5 esecuri / 15 minute / IP + email)
  router.post(AUTH_ROUTE_PATHS.login, loginRateLimitGuard, authController.authLogin.bind(authController));
  router.post(AUTH_ROUTE_PATHS.logout, authMiddleware, authController.authLogout.bind(authController));
  // MED-SAAS-005: reimprospatare sesiune din baza de date (drepturi actuale, nu din token).
  router.get(AUTH_ROUTE_PATHS.me, authMiddleware, authController.authMe.bind(authController));
  // MED-RBAC-005: managerul clinicii alege dacă este și medic (contul propriu).
  router.patch(AUTH_ROUTE_PATHS.meDoctor, authMiddleware, authController.authMeDoctor.bind(authController));

  return router;
};