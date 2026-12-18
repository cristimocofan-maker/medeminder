import { apiClient } from "../../api/client";
import type { ApiSuccessResponse } from "../../shared/types/api";
import type {
  VoiceRequestDetails,
  VoiceRequestsListParams,
  VoiceRequestsListResponse,
  VoiceRequestStatusUpdatePayload,
} from "./voice-requests.types";

export const listVoiceRequests = async (params: VoiceRequestsListParams): Promise<VoiceRequestsListResponse> => {
  const response = await apiClient.get<ApiSuccessResponse<VoiceRequestsListResponse>>("/voice-requests", {
    params,
  });

  return response.data.data;
};

export const getVoiceRequestById = async (voiceRequestId: number): Promise<VoiceRequestDetails> => {
  const response = await apiClient.get<ApiSuccessResponse<VoiceRequestDetails>>(`/voice-requests/${voiceRequestId}`);

  return response.data.data;
};

export const updateVoiceRequestStatus = async (
  voiceRequestId: number,
  payload: VoiceRequestStatusUpdatePayload,
): Promise<VoiceRequestDetails> => {
  const response = await apiClient.patch<ApiSuccessResponse<VoiceRequestDetails>>(
    `/voice-requests/${voiceRequestId}/status`,
    payload,
  );

  return response.data.data;
};
