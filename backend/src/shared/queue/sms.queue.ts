import { Queue } from "bullmq";

const connection = {
  connection: {
    host: process.env.REDIS_HOST ?? "127.0.0.1",
    port: Number(process.env.REDIS_PORT ?? 6379),
    password: process.env.REDIS_PASSWORD ?? undefined,
  },
};

const smsQueue = new Queue("smsQueue", connection);

export const addSendSmsJob = async (
  payload: { clinic_id: number; appointment_id?: number | null; patient_id?: number | null; phone_number: string; message: string; template_key?: string | null },
  options?: { delay_ms?: number },
) => {
  await smsQueue.add("send-sms", payload, {
    attempts: 3,
    backoff: { type: "exponential", delay: 1000 },
    // MED-VOICE-SMS-AFTER-001: un mesaj poate fi programat sa plece mai tarziu (dupa apel).
    ...(options?.delay_ms !== undefined && options.delay_ms > 0 ? { delay: options.delay_ms } : {}),
  });
};

export default smsQueue;
