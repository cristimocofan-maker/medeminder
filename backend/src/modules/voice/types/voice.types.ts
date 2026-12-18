export interface VoiceRequestRepositoryRecord {
  voice_request_id: number;
  clinic_id: number;
  request_key: string;
  payload_hash: string;
  source: string;
  agent_id: string | null;
  call_reference: string | null;
  caller_name: string;
  caller_phone: string;
  requested_service_id: number | null;
  requested_doctor_id: number | null;
  location_id: number | null;
  preferred_from: string | null;
  preferred_to: string | null;
  notes: string | null;
  status: string;
  appointment_id: number | null;
  created_at: string;
  updated_at: string;
}

export interface VoiceIntakeInsertParams {
  clinicId: number;
  requestKey: string;
  payloadHash: string;
  source: string;
  agentId: string | null;
  callReference: string | null;
  callerName: string;
  callerPhone: string;
  requestedServiceId: number | null;
  requestedDoctorId: number | null;
  locationId: number | null;
  preferredFrom: string | null;
  preferredTo: string | null;
  notes: string | null;
  status: string;
}
