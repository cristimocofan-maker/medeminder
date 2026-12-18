export interface PatientsUpdateRequestDto {
  patient_display_name: string;
  cnp: string;
  city: string;
  phone_number: string;
  email?: string | null;
  blood_type?: string | null;
  allergies?: string | null;
  chronic_conditions?: string | null;
  current_medication?: string | null;
  notes?: string | null;
  is_active: boolean;
}