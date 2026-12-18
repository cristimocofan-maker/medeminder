import axios from "axios";
import { decrypt } from "../crypto/encryption";
import { transliterateToGsm7 } from "./sms-text";

export interface SmsSendResult {
  status: "sent" | "failed" | "pending";
  providerResponse?: string | null;
}

type SmsProviderOptions = { token?: string; username?: string; password?: string; providerName?: string; senderName?: string };

export class SmsService {
  private providerBaseUrl: string;

  constructor() {
    this.providerBaseUrl = process.env.SMS_API_BASE_URL ?? "";
  }

  private isSmsense(providerName: string): boolean {
    if (!providerName) return false;
    const lower = providerName.trim().toLowerCase();
    return lower.includes("smsense") || lower.includes("sms-sense") || lower === "smsense";
  }

  private resolveProviderUrl(providerName?: string): string {
    const candidate = providerName?.trim() ?? "";

    if (this.hasValidAbsoluteUrl(candidate)) {
      return candidate;
    }

    return (this.providerBaseUrl || process.env.SMS_API_BASE_URL || "").trim();
  }

  private hasValidAbsoluteUrl(value: string): boolean {
    if (value === "") {
      return false;
    }

    try {
      const url = new URL(value);
      return url.protocol === "http:" || url.protocol === "https:";
    } catch {
      return false;
    }
  }

  private resolveSmsenseUrl(providerName?: string): string {
    const base = this.resolveProviderUrl(providerName);

    // Prefer the official REST endpoint from Smsense docs.
    if (!this.hasValidAbsoluteUrl(base)) {
      return "https://rest.smsense.com/rest/send_sms";
    }

    if (base.includes("rest.smsense.com")) {
      return base;
    }

    const url = new URL(base);

    if (url.pathname === "/" || url.pathname === "") {
      return "https://rest.smsense.com/rest/send_sms";
    }

    return url.toString();
  }

  private buildSmsenseParams(
    phoneNumber: string,
    message: string,
    opts?: { token?: string; username?: string; password?: string; providerName?: string; senderName?: string },
  ): URLSearchParams {
    const params = new URLSearchParams();
    const username = opts?.username ?? process.env.SMS_USERNAME ?? "";
    const password = opts?.password ?? process.env.SMS_PASSWORD ?? "";
    const from = opts?.senderName ?? process.env.SMS_SENDER ?? "";

    params.append("to", this.normalizePhoneNumber(phoneNumber));
    params.append("message", message);

    if (username) params.append("username", username);
    if (password) params.append("password", password);
    if (from) params.append("from", from);

    return params;
  }

  private normalizePhoneNumber(phoneNumber: string): string {
    const trimmed = phoneNumber.trim();

    if (trimmed === "") {
      return trimmed;
    }

    if (trimmed.startsWith("+")) {
      return `+${trimmed.slice(1).replace(/\D/g, "")}`;
    }

    const digits = trimmed.replace(/\D/g, "");

    if (digits.startsWith("00") && digits.length > 2) {
      return `+${digits.slice(2)}`;
    }

    // Default Romanian local mobile normalization: 07xxxxxxxx -> +407xxxxxxxx
    if (digits.length === 10 && digits.startsWith("0")) {
      return `+40${digits.slice(1)}`;
    }

    if (digits.startsWith("40")) {
      return `+${digits}`;
    }

    return digits;
  }

  /**
   * MED-GCAL-OAUTH-002B-SEC-02: normalizeaza o acreditare primita din stocare.
   * - valoare absenta sau goala => ramâne neschimbata;
   * - valoare in clar => decrypt() returneaza acelasi sir (identitate);
   * - valoare criptata cu biblioteca AES existenta => textul clar.
   * Nu arunca niciodata: un esec de decriptare este tratat de biblioteca drept
   * "returneaza intrarea", exact ca inainte de aceasta modificare.
   */
  private resolveCredentialValue(value?: string): string | undefined {
    if (typeof value !== "string" || value === "") {
      return value;
    }

    return decrypt(value);
  }

  private resolveCredentialOptions(opts?: SmsProviderOptions): SmsProviderOptions | undefined {
    if (opts === undefined) {
      return undefined;
    }

    return {
      ...opts,
      token: this.resolveCredentialValue(opts.token),
      password: this.resolveCredentialValue(opts.password),
    };
  }

  async sendSmsViaProvider(
    phoneNumber: string,
    message: string,
    opts?: SmsProviderOptions,
  ): Promise<SmsSendResult> {
    // MED-SMS-002: orice SMS iese in alfabetul GSM-7 (fara diacritice), ca sa incapa
    // intr-un singur mesaj (160 caractere), indiferent de fluxul care l-a generat.
    const gsmMessage = transliterateToGsm7(message);
    // MED-GCAL-OAUTH-002B-SEC-02: acreditările primite pot fi in clar (legacy) sau
    // criptate cu biblioteca AES existenta. decrypt() este identitate pentru valori
    // in clar si pentru procesele fara ENCRYPTION_KEY, deci comportamentul nu se schimba.
    const credentials = this.resolveCredentialOptions(opts);
    const providerName = credentials?.providerName ?? process.env.SMS_PROVIDER ?? "";

    // Basic local simulation when no provider configured
    if (providerName === "" && this.providerBaseUrl === "") {
      if (phoneNumber.replace(/\D/g, "").length < 10 || gsmMessage.trim() === "") {
        return { status: "failed", providerResponse: "Invalid phone or empty message (simulated)" };
      }

      return { status: "sent", providerResponse: "Simulated send - accepted" };
    }

    // Smsense-specific adapter
    if (this.isSmsense(providerName) || (this.providerBaseUrl && this.providerBaseUrl.includes("smsense"))) {
      const base = this.resolveSmsenseUrl(providerName);

      if (!this.hasValidAbsoluteUrl(base)) {
        return {
          status: "failed",
          providerResponse: "SMS_API_BASE_URL lipsește sau nu este un URL absolut valid pentru Smsense.",
        };
      }

      // Smsense swagger shows send_sms accepting query parameters on both POST and GET.
      const params = this.buildSmsenseParams(phoneNumber, gsmMessage, credentials);
      const headers: Record<string, string> = {};

      const hasUsernamePassword =
        ((credentials?.username ?? process.env.SMS_USERNAME ?? "").trim() !== "") &&
        ((credentials?.password ?? process.env.SMS_PASSWORD ?? "").trim() !== "");

      if (!hasUsernamePassword && credentials?.token) {
        headers.Authorization = `Bearer ${credentials.token}`;
      }

      const describeProviderError = (error: unknown): string => {
        if (axios.isAxiosError(error)) {
          const data = error.response?.data as
            | { error_message?: string; error?: string; message?: string }
            | undefined;
          const detail = data?.error_message ?? data?.error ?? data?.message ?? error.message;

          return `${error.response?.status ?? "?"} ${String(detail)}`.trim();
        }

        return error instanceof Error ? error.message : String(error);
      };

      const isAuthError = (error: unknown): boolean =>
        axios.isAxiosError(error) && [401, 403].includes(error.response?.status ?? 0);

      try {
        const res = await axios.post(base, undefined, {
          params,
          headers,
          timeout: 15000,
        });

        return { status: "sent", providerResponse: JSON.stringify(res.data) };
      } catch (postError: unknown) {
        // Fallback: daca autentificarea user/parola este refuzata si exista un token,
        // se incearca o singura data autentificarea prin Bearer token.
        if (isAuthError(postError) && hasUsernamePassword && credentials?.token) {
          try {
            const res = await axios.post(base, undefined, {
              params,
              headers: { Authorization: `Bearer ${credentials.token}` },
              timeout: 15000,
            });

            return { status: "sent", providerResponse: JSON.stringify(res.data) };
          } catch (tokenError: unknown) {
            return {
              status: "failed",
              providerResponse: `Smsense: autentificare refuzata (user/parola si token). ${describeProviderError(tokenError)}`.slice(0, 500),
            };
          }
        }

        // Erorile de autentificare sunt raportate direct (mesajul furnizorului este util).
        if (isAuthError(postError)) {
          return {
            status: "failed",
            providerResponse: `Smsense: ${describeProviderError(postError)}`.slice(0, 500),
          };
        }

        try {
          const res = await axios.get(base, {
            params,
            headers,
            timeout: 15000,
          });

          return { status: "sent", providerResponse: JSON.stringify(res.data) };
        } catch (getError: unknown) {
          return {
            status: "failed",
            providerResponse: `Smsense request failed. URL: ${base}. POST: ${describeProviderError(postError)}. GET: ${describeProviderError(getError)}`.slice(0, 500),
          };
        }
      }
    }

    // Generic provider: try POST JSON with possible bearer token or basic auth
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };

      if (credentials?.token) {
        headers.Authorization = `Bearer ${credentials.token}`;
      }

      const base = this.resolveProviderUrl(providerName);

      if (!this.hasValidAbsoluteUrl(base)) {
        return {
          status: "failed",
          providerResponse: "SMS_API_BASE_URL lipsește sau nu este un URL absolut valid.",
        };
      }

      const res = await axios.post(
        base,
        { to: phoneNumber, message: gsmMessage },
        {
          headers,
          auth:
            credentials?.username && credentials?.password
              ? { username: credentials.username, password: credentials.password }
              : undefined,
          timeout: 15000,
        },
      );

      return { status: "sent", providerResponse: JSON.stringify(res.data) };
    } catch (err: unknown) {
      return { status: "failed", providerResponse: err instanceof Error ? err.message : String(err) };
    }
  }
}
