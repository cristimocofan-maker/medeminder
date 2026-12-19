import { apiClient } from "../../api/client";
import type { ApiSuccessResponse } from "../../shared/types/api";

/** MED-SCHED-OFF-001: zilele libere / de concediu alese de medic (nu se fac programari). */

export interface DoctorDayOff {
  doctor_day_off_id: number;
  doctor_id: number;
  day_date: string;
  name: string;
}

export interface DoctorDaysOffResponse {
  doctor_id: number;
  from: string;
  to: string;
  days: DoctorDayOff[];
}

export const getDoctorDaysOff = async (
  doctorId: number,
  from: string,
  to: string,
): Promise<DoctorDaysOffResponse> => {
  const response = await apiClient.get<ApiSuccessResponse<DoctorDaysOffResponse>>(`/doctor-days-off/${doctorId}`, {
    params: { from, to },
  });

  return response.data.data;
};

export const addDoctorDayOff = async (payload: {
  doctor_id: number;
  day_date: string;
  name?: string;
}): Promise<DoctorDayOff> => {
  const response = await apiClient.post<ApiSuccessResponse<DoctorDayOff>>("/doctor-days-off", payload);

  return response.data.data;
};

export const deleteDoctorDayOff = async (doctorId: number, dayDate: string): Promise<{ removed: boolean }> => {
  const response = await apiClient.delete<ApiSuccessResponse<{ removed: boolean }>>(
    `/doctor-days-off/${doctorId}/${dayDate}`,
  );

  return response.data.data;
};
