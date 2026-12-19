/**
 * MED-AGENDA-001: fereastra de lucru pentru grila agendei (din programul recurent).
 * Fara doctor_id => toata clinica.
 */
import { apiClient } from "../../api/client";
import type { ApiSuccessResponse } from "../../shared/types/api";

export interface WorkingWindowDay {
  weekday: number;
  start_minutes: number;
  end_minutes: number;
}

export interface WorkingWindowResponse {
  days: WorkingWindowDay[];
  start_minutes: number;
  end_minutes: number;
}

export const getWorkingWindow = async (doctorId?: number | null): Promise<WorkingWindowResponse> => {
  const response = await apiClient.get<ApiSuccessResponse<WorkingWindowResponse>>("/doctor-schedules/working-window", {
    params: doctorId === undefined || doctorId === null ? {} : { doctor_id: doctorId },
  });

  return response.data.data;
};
