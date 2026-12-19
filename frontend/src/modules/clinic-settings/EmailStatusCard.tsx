import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2, LoaderCircle, Mail, Send } from "lucide-react";
import { useEffect, useState } from "react";
import { useToast } from "../../shared/ui/toast-provider";
import { FloatInput } from "../../shared/ui/float-field";
import { getEmailStatus, sendTestEmail } from "./email.api";

/** MED-EMAIL-001: stare transport email + trimitere de test (Brevo / Resend / Mailjet / Gmail / Telnyx). */
export const EmailStatusCard = (): JSX.Element => {
  const { showToast } = useToast();
  const [testEmail, setTestEmail] = useState("");
  const statusQuery = useQuery({ queryKey: ["email-status"], queryFn: getEmailStatus });

  const status = statusQuery.data;

  useEffect(() => {
    if (status !== undefined && testEmail === "") {
      const fromMatch = status.from.match(/<([^>]+)>/);
      setTestEmail(fromMatch === null ? status.from : fromMatch[1]);
    }
  }, [status, testEmail]);

  const testMutation = useMutation({
    mutationFn: async (to: string) => sendTestEmail(to),
    onSuccess: (result) => {
      if (result.sent) {
        showToast({
          variant: "success",
          title: "Email de test trimis",
          description: `Verifică inboxul pentru ${result.to} (${result.provider}).`,
        });
        return;
      }

      showToast({
        variant: "error",
        title: "Trimiterea a eșuat",
        description: result.error ?? "Verifică setările SMTP.",
      });
    },
    onError: () => {
      showToast({
        variant: "error",
        title: "Trimiterea a eșuat",
        description: "Verifică setările SMTP și încearcă din nou.",
      });
    },
  });

  return (
    <section className="panel p-3 md:p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="rounded-2xl bg-primarySoft p-2.5 text-primary">
            <Mail className="h-5 w-5" />
          </div>
          <div>
            <span className="badge-soft">Email tranzacțional</span>
            <h2 className="mt-2 text-[17px] leading-tight">Trimiterea de emailuri către pacienți</h2>
            <p className="mt-1 text-[14px] text-[#46585F]">
              Confirmări de programare, fișe și notificări. Se folosește transportul configurat în server (SMTP sau
              Telnyx).
            </p>
          </div>
        </div>

        {statusQuery.isPending ? (
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#F7F8F4] px-2.5 py-1 text-[14px] font-normal text-[#5C6A6E]">
            <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
            Se verifică...
          </span>
        ) : status?.configured === true ? (
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-100 px-2.5 py-1 text-[14px] font-normal text-emerald-800">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Configurat
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-100 px-2.5 py-1 text-[14px] font-normal text-amber-800">
            <AlertCircle className="h-3.5 w-3.5" />
            Neconfigurat
          </span>
        )}
      </div>

      {status !== undefined ? (
        <div className="mt-3 grid grid-cols-1 gap-2 rounded-xl border border-[#E9ECE5] bg-[#F7F8F4] px-3 py-2 text-[14px] text-[#2B3438] sm:grid-cols-3">
          <p>
            <span className="block text-[14px] font-normal uppercase tracking-[0.1em] text-[#6E8189]">Furnizor</span>
            {status.provider === "telnyx"
              ? "Telnyx Email API"
              : status.provider === "smtp"
                ? `SMTP (${status.host}:${status.port})`
                : "—"}
          </p>
          <p className="truncate">
            <span className="block text-[14px] font-normal uppercase tracking-[0.1em] text-[#6E8189]">Expeditor</span>
            {status.from === "" ? "—" : status.from}
          </p>
          <p className="truncate">
            <span className="block text-[14px] font-normal uppercase tracking-[0.1em] text-[#6E8189]">Utilizator</span>
            {status.user === "" ? "—" : status.user}
          </p>
          {!status.configured ? (
            <p className="sm:col-span-3 text-[14px] font-normal text-amber-800">{status.reason}</p>
          ) : null}
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-end gap-2">
        <FloatInput
          hint="adresa@exemplu.ro"
          id="email-test-to"
          label="Trimite un email de test"
          onChange={(event) => setTestEmail(event.target.value)}
          type="email"
          value={testEmail}
          wrapperClassName="w-[280px] max-w-full"
        />
        <button
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-[14px] font-normal text-white transition hover:bg-primary/90 disabled:opacity-60"
          disabled={testMutation.isPending || testEmail.trim() === ""}
          onClick={() => testMutation.mutate(testEmail.trim())}
          type="button"
        >
          {testMutation.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          Trimite test
        </button>
      </div>
    </section>
  );
};
