import { apiClient } from "../../api/client";
import type { ApiSuccessResponse } from "../../shared/types/api";

export type AppointmentPaymentMethod = "numerar" | "card" | "transfer";

export interface AppointmentPayment {
  appointment_payment_id: number;
  appointment_id: number;
  amount: number;
  method: AppointmentPaymentMethod;
  receipt_number: string | null;
  notes: string | null;
  paid_at: string;
}

export interface AppointmentPaymentSummary {
  from: string;
  to: string;
  total: number;
  by_method: Array<{ method: string; payments_count: number; total_amount: number }>;
}

export const listAppointmentPayments = async (appointmentId: number): Promise<AppointmentPayment[]> => {
  const response = await apiClient.get<ApiSuccessResponse<{ appointment_id: number; items: AppointmentPayment[] }>>(
    `/appointment-payments/${appointmentId}`,
  );

  return response.data.data.items;
};

export const createAppointmentPayment = async (
  appointmentId: number,
  payload: { amount: number; method: AppointmentPaymentMethod; notes?: string | null; receipt_number?: string | null },
): Promise<AppointmentPayment> => {
  const response = await apiClient.post<ApiSuccessResponse<AppointmentPayment>>(
    `/appointment-payments/${appointmentId}`,
    payload,
  );

  return response.data.data;
};

export const deleteAppointmentPayment = async (paymentId: number): Promise<void> => {
  await apiClient.delete(`/appointment-payments/${paymentId}`);
};

export const getAppointmentPaymentsSummary = async (from: string, to: string): Promise<AppointmentPaymentSummary> => {
  const response = await apiClient.get<ApiSuccessResponse<AppointmentPaymentSummary>>("/appointment-payments/summary", {
    params: { from, to },
  });

  return response.data.data;
};
