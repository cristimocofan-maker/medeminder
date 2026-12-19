import { AuthService } from "../../src/modules/auth/services/auth.service";
import type { AuthUserRecord } from "../../src/modules/auth/types/auth.types";
import type { AuthContext } from "../../src/shared/auth/auth.types";
import { ForbiddenException } from "../../src/shared/exceptions/forbidden.exception";
import { ValidationException } from "../../src/shared/exceptions/validation.exception";

/**
 * MED-RBAC-005: „Sunt și medic în clinică” — doar managerul clinicii își poate lega contul de un
 * medic (`users.doctor_id`), opțional. Sursa (utilizator, 19.12.2026): „ca manager de clinica as sa
 * pot selecta si functia medic … Doar managerul poate alege daca este si medic, nu este obligatoriu”.
 */
const cont = (peste: Partial<AuthUserRecord> = {}): AuthUserRecord => ({
  user_id: 2,
  clinic_id: 2,
  email: "admin@proctohelp.ro",
  password_hash: "hash",
  user_role_label: "administrator",
  is_active: true,
  is_super_admin: false,
  doctor_id: null,
  ...peste,
});

const contextDe = (user: AuthUserRecord): AuthContext => ({
  user_id: user.user_id,
  clinic_id: user.clinic_id,
  email: user.email,
  user_role_label: user.user_role_label,
  is_active: true,
  is_super_admin: user.is_super_admin,
  impersonated_by: null,
  doctor_id: user.doctor_id,
});

const serviciuCu = (user: AuthUserRecord, doctorInClinic: { doctor_id: number; is_active: boolean } | null) => {
  const authRepository = {
    getByEmail: jest.fn().mockResolvedValue(user),
    getDoctorInClinic: jest.fn().mockResolvedValue(doctorInClinic),
    setUserDoctor: jest.fn().mockResolvedValue(true),
  };

  const service = new AuthService(
    authRepository as never,
    {} as never,
    {} as never,
    {} as never,
    3600,
    { compare: jest.fn() } as never,
  );

  return { authRepository, service };
};

describe("AuthService.authMeDoctor (MED-RBAC-005)", () => {
  it("leagă contul de manager de un medic activ din aceeași clinică", async () => {
    const user = cont();
    const { authRepository, service } = serviciuCu(user, { doctor_id: 5, is_active: true });

    await expect(service.authMeDoctor(contextDe(user), { doctor_id: 5 })).resolves.toEqual({ doctor_id: 5 });

    expect(authRepository.getDoctorInClinic).toHaveBeenCalledWith(2, 5);
    expect(authRepository.setUserDoctor).toHaveBeenCalledWith(2, 2, 5);
  });

  it("acceptă doctor_id: null — managerul NU este obligat să fie medic", async () => {
    const user = cont({ doctor_id: 5 });
    const { authRepository, service } = serviciuCu(user, null);

    await expect(service.authMeDoctor(contextDe(user), { doctor_id: null })).resolves.toEqual({ doctor_id: null });

    expect(authRepository.getDoctorInClinic).not.toHaveBeenCalled();
    expect(authRepository.setUserDoctor).toHaveBeenCalledWith(2, 2, null);
  });

  it("refuză contul de medic, recepția și platforma (doar managerul alege)", async () => {
    for (const label of ["Medic", "Recepție", "operator"]) {
      const user = cont({ user_role_label: label });
      const { authRepository, service } = serviciuCu(user, { doctor_id: 5, is_active: true });

      await expect(service.authMeDoctor(contextDe(user), { doctor_id: 5 })).rejects.toBeInstanceOf(ForbiddenException);
      expect(authRepository.setUserDoctor).not.toHaveBeenCalled();
    }

    const platforma = cont({ is_super_admin: true });
    const { service } = serviciuCu(platforma, { doctor_id: 5, is_active: true });

    await expect(service.authMeDoctor(contextDe(platforma), { doctor_id: 5 })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it("refuză un medic care nu există în clinica contului sau este inactiv", async () => {
    const user = cont();

    const altClinic = serviciuCu(user, null);
    await expect(altClinic.service.authMeDoctor(contextDe(user), { doctor_id: 999 })).rejects.toBeInstanceOf(
      ValidationException,
    );
    expect(altClinic.authRepository.getDoctorInClinic).toHaveBeenCalledWith(2, 999);

    const inactiv = serviciuCu(user, { doctor_id: 7, is_active: false });
    await expect(inactiv.service.authMeDoctor(contextDe(user), { doctor_id: 7 })).rejects.toBeInstanceOf(
      ValidationException,
    );
    expect(inactiv.authRepository.setUserDoctor).not.toHaveBeenCalled();
  });
});
