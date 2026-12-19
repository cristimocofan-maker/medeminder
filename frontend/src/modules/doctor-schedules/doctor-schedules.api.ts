import { apiClient } from "../../api/client";
import type { ApiSuccessResponse } from "../../shared/types/api";
import type { DoctorScheduleDay, DoctorSchedulesResponse, UpsertDoctorSchedulePayload } from "./doctor-schedules.types";

export const getDoctorSchedules = async (doctorId: number, locationId?: number): Promise<DoctorSchedulesResponse> => {
  const response = await apiClient.get<ApiSuccessResponse<DoctorSchedulesResponse>>(`/doctor-schedules/${doctorId}`, {
    params: locationId === undefined ? undefined : { location_id: locationId },
  });

  return response.data.data;
};

export const upsertDoctorSchedule = async (
  doctorId: number,
  weekday: number,
  payload: UpsertDoctorSchedulePayload,
): Promise<DoctorScheduleDay> => {
  const response = await apiClient.put<ApiSuccessResponse<DoctorScheduleDay>>(
    `/doctor-schedules/${doctorId}/${weekday}`,
    payload,
  );

  return response.data.data;
};

/** Sterge programul unui medic pentru o zi si o locatie. */
export const deleteDoctorSchedule = async (
  doctorId: number,
  weekday: number,
  locationId: number,
): Promise<{ removed: boolean }> => {
  const response = await apiClient.delete<ApiSuccessResponse<{ removed: boolean }>>(
    `/doctor-schedules/${doctorId}/${weekday}/${locationId}`,
  );

  return response.data.data;
};
