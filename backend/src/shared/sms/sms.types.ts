export interface SmsGatewayTestResult {
  phone_number: string;
  message: string;
  status: "sent" | "failed" | "pending";
  provider_response?: string | null;
}
