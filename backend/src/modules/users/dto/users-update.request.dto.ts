export interface UsersUpdateRequestDto {
  email: string;
  password?: string;
  user_role_label: string;
  is_active: boolean;
  /** MED-SAAS-010: contul de medic alocat contului (null = fără medic; lipsă = neschimbat). */
  doctor_id?: number | null;
}