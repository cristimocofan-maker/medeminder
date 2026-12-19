/**
 * MED-RBAC-005: alegerea medicului din spatele contului de manager.
 * `doctor_id: null` = managerul NU este medic (nu este obligatoriu).
 */
export interface AuthMeDoctorRequestDto {
  doctor_id: number | null;
}
