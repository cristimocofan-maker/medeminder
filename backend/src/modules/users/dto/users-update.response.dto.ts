export interface UsersUpdateResponseDto {
  user_id: number;
  email: string;
  user_role_label: string;
  is_active: boolean;
  doctor_id: number | null;
  created_at: string;
  updated_at: string;
}