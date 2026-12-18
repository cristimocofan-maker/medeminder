import { apiClient } from "../../api/client";
import type { ApiSuccessResponse } from "../../shared/types/api";

/**
 * MED-GCAL-UI-001: legatura frontend <-> backend pentru Google Calendar.
 *
 * Backend-ul expune:
 *   GET  /google-calendar/status?doctor_id=<id>   (admin, read-only)
 *   POST /google-calendar/invitations             (admin, emite + trimite email)
 *
 * Niciun raspuns nu contine tokenuri sau coduri de invitatie.
 */

export interface GoogleCalendarConnectionStatus {
  status: string;
  google_account_email: string;
  google_calendar_id: string;
  connected_at: string;
  updated_at: string;
  last_sync_ok_at: string | null;
  has_refresh_token: boolean;
}

export interface GoogleCalendarInvitationStatus {
  status: string;
  invited_email: string;
  expires_at: string;
  created_at: string;
  is_expired: boolean;
}

export interface GoogleCalendarConfigStatus {
  email_configured: boolean;
  invite_url_configured: boolean;
}

export interface GoogleCalendarDoctorStatus {
  doctor_id: number;
  connection: GoogleCalendarConnectionStatus | null;
  invitation: GoogleCalendarInvitationStatus | null;
  config: GoogleCalendarConfigStatus;
}

export interface GoogleCalendarInvitationIssueResult {
  invitation_id: number;
  expires_at: string;
  email_sent: boolean;
  revoked_previous: number;
}

export const getGoogleCalendarStatus = async (doctorId: number): Promise<GoogleCalendarDoctorStatus> => {
  const response = await apiClient.get<ApiSuccessResponse<GoogleCalendarDoctorStatus>>("/google-calendar/status", {
    params: { doctor_id: doctorId },
  });

  return response.data.data;
};

export const sendGoogleCalendarInvitation = async (
  doctorId: number,
  invitedEmail: string,
): Promise<GoogleCalendarInvitationIssueResult> => {
  const response = await apiClient.post<ApiSuccessResponse<GoogleCalendarInvitationIssueResult>>(
    "/google-calendar/invitations",
    {
      doctor_id: doctorId,
      invited_email: invitedEmail,
    },
  );

  return response.data.data;
};

/**
 * MED-GCAL-BUSY-001: intervalele ocupate din calendarul medicului (evenimente adaugate
 * manual), ca sa blocam sloturile corespunzatoare si in grila de programari.
 * Raspunsul contine DOAR start/end, fara detalii de eveniment.
 */
export interface GoogleCalendarBusyInterval {
  start: string;
  end: string;
}

export interface GoogleCalendarBusyResult {
  doctor_id: number;
  connected: boolean;
  from: string;
  to: string;
  busy: GoogleCalendarBusyInterval[];
}

/**
 * MED-GCAL-BUSY-002: API-ul accepta o fereastra de maxim 62 de zile
 * (`GOOGLE_CALENDAR_BUSY_MAX_WINDOW_DAYS`) si raspunde 400 daca e depasita.
 * Toate apelurile folosesc aceasta valoare, ca sa nu apara erori de validare.
 */
export const GOOGLE_CALENDAR_BUSY_WINDOW_DAYS = 61;

export const getGoogleCalendarBusy = async (
  doctorId: number,
  fromIso: string,
  toIso: string,
): Promise<GoogleCalendarBusyResult> => {
  const response = await apiClient.get<ApiSuccessResponse<GoogleCalendarBusyResult>>("/google-calendar/busy", {
    params: { doctor_id: doctorId, from: fromIso, to: toIso },
  });

  return response.data.data;
};
