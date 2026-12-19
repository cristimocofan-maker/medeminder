import { canEditDoctorSchedule } from "../../src/shared/auth/clinic-role";

/**
 * MED-RBAC-004: un cont cu rol „Medic” are voie să modifice doar propriul program
 * (`users.doctor_id`); managerul, recepția și platforma nu sunt restrânse.
 * Sursa (utilizator, 19.12.2026): „ca un medic vede butoanele sa isi poate modifica programul de pe mobil”.
 */
describe("canEditDoctorSchedule (MED-RBAC-004)", () => {
  it("permite medicului să-și modifice propriul program", () => {
    expect(canEditDoctorSchedule({ user_role_label: "Medic", doctor_id: 5 }, 5)).toBe(true);
    expect(canEditDoctorSchedule({ user_role_label: "doctor", doctor_id: 5 }, 5)).toBe(true);
  });

  it("refuză medicului programul altui medic", () => {
    expect(canEditDoctorSchedule({ user_role_label: "Medic", doctor_id: 5 }, 7)).toBe(false);
  });

  it("refuză medicului fără doctor_id legat de cont", () => {
    expect(canEditDoctorSchedule({ user_role_label: "Medic", doctor_id: null }, 5)).toBe(false);
    expect(canEditDoctorSchedule({ user_role_label: "Medic" }, 5)).toBe(false);
  });

  it("permite managerului și recepției pe orice medic (comportamentul de dinainte)", () => {
    expect(canEditDoctorSchedule({ user_role_label: "Administrator", doctor_id: 5 }, 7)).toBe(true);
    expect(canEditDoctorSchedule({ user_role_label: "Recepție", doctor_id: null }, 7)).toBe(true);
    expect(canEditDoctorSchedule({ user_role_label: "platforma", is_super_admin: true }, 7)).toBe(true);
  });
});
