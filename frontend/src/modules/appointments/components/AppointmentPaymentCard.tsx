import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Banknote, CheckCircle2, CreditCard, LoaderCircle, Printer, Trash2, Wallet } from "lucide-react";
import { useState } from "react";
import { useToast } from "../../../shared/ui/toast-provider";
import { openDocumentWindow } from "../../../shared/documents/document-template";
import { buildFiscalReceiptHtml } from "../../../shared/documents/fiscal-receipt";
import { getCurrentClinicProfile } from "../../clinics/clinics.api";
import { finalizeAppointment } from "../appointments.api";
import {
  createAppointmentPayment,
  deleteAppointmentPayment,
  listAppointmentPayments,
  type AppointmentPayment,
  type AppointmentPaymentMethod,
} from "../appointment-payments.api";

export interface PaymentCardServiceLine {
  durationMinutes: number | null;
  name: string;
  price: number;
}

interface AppointmentPaymentCardProps {
  appointmentId: number | null;
  doctorName: string;
  patientName: string;
  services: PaymentCardServiceLine[];
  specializationName?: string | null;
  totalDue: number;
  visitLabel?: string | null;
  /** MED-FLOW-004: incasarea e posibila abia dupa emiterea rezultatului. */
  resultsFinalizedAt?: string | null;
}

const METHOD_OPTIONS: Array<{ label: string; value: AppointmentPaymentMethod; icon: typeof Banknote }> = [
  { label: "Numerar", value: "numerar", icon: Banknote },
  { label: "Card", value: "card", icon: CreditCard },
  { label: "Transfer", value: "transfer", icon: Wallet },
];

const formatMoney = (value: number): string =>
  `${new Intl.NumberFormat("ro-RO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)} lei`;

const formatDateTime = (value: string): string =>
  new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", dateStyle: "short", timeStyle: "short" }).format(new Date(value));

/** MED-PAY-001: incasare pe programare (numerar / card / transfer) + chitanta. */
export const AppointmentPaymentCard = ({
  appointmentId,
  doctorName,
  patientName,
  services,
  specializationName = null,
  totalDue,
  visitLabel = null,
  resultsFinalizedAt = null,
}: AppointmentPaymentCardProps): JSX.Element => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [method, setMethod] = useState<AppointmentPaymentMethod>("numerar");
  const [amountValue, setAmountValue] = useState("");
  /* Ordinea in flux: mai intai rezultatul, apoi banii. */
  const rezultatEmis = resultsFinalizedAt !== null && String(resultsFinalizedAt).trim() !== "";

  const paymentsQuery = useQuery({
    queryKey: ["appointment-payments", appointmentId],
    queryFn: async () => listAppointmentPayments(appointmentId as number),
    enabled: appointmentId !== null,
  });
  const clinicProfileQuery = useQuery({ queryKey: ["clinic-profile"], queryFn: getCurrentClinicProfile });

  const payments = paymentsQuery.data ?? [];
  const paidTotal = payments.reduce((total, payment) => total + payment.amount, 0);
  const remaining = Math.max(0, Math.round((totalDue - paidTotal) * 100) / 100);

  const mutation = useMutation({
    mutationFn: async (payload: { amount: number; method: AppointmentPaymentMethod }) => {
      if (appointmentId === null) {
        throw new Error("missing appointment");
      }

      return createAppointmentPayment(appointmentId, payload);
    },
    onSuccess: (payment) => {
      void queryClient.invalidateQueries({ queryKey: ["appointment-payments", appointmentId] });
      setAmountValue("");
      showToast({
        variant: "success",
        title: "Încasare înregistrată",
        description: `${formatMoney(payment.amount)} · ${payment.method}`,
      });
    },
    onError: () => {
      showToast({
        variant: "error",
        title: "Nu am putut înregistra încasarea",
        description: "Verifică suma și încearcă din nou.",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteAppointmentPayment,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["appointment-payments", appointmentId] });
      showToast({ variant: "success", title: "Încasare ștearsă" });
    },
    onError: () => {
      showToast({ variant: "error", title: "Nu am putut șterge încasarea" });
    },
  });

  // MED-FLOW-001: finalizarea programarii la incasare (permisa si cu plata partiala).
  const finalizeMutation = useMutation({
    mutationFn: async () => finalizeAppointment(appointmentId as number),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["appointment", appointmentId] });
      void queryClient.invalidateQueries({ queryKey: ["appointment-payments", appointmentId] });
      void queryClient.invalidateQueries({ queryKey: ["reception-appointments"] });
      void queryClient.invalidateQueries({ queryKey: ["reception-flow"] });
      void queryClient.invalidateQueries({ queryKey: ["doctor-workspace-appointments"] });
      showToast({
        variant: "success",
        title: "Programarea a fost finalizată",
        description: "Pacientul iese din sala de așteptare și intră în rapoarte.",
      });
    },
    onError: () => {
      showToast({ variant: "error", title: "Programarea nu a putut fi finalizată" });
    },
  });

  const printReceipt = (payment: AppointmentPayment): void => {
    const clinic = clinicProfileQuery.data ?? null;
    const methodLabel = METHOD_OPTIONS.find((option) => option.value === payment.method)?.label ?? payment.method;
    const remainingAfter = Math.max(0, Math.round((totalDue - paidTotal) * 100) / 100);
    const receiptNumber = (payment.receipt_number ?? String(payment.appointment_payment_id)).replace(/^#/, "");
    // Bonul fiscal acopera valoarea serviciilor consultatiei; plata primita si restul apar separat.
    const lines =
      services.length > 0
        ? services.map((service) => ({ name: service.name, quantity: 1, unitPrice: service.price }))
        : [{ name: "Contravaloare servicii medicale", quantity: 1, unitPrice: totalDue }];

    openDocumentWindow(
      buildFiscalReceiptHtml({
        cashier: doctorName,
        clinic: {
          address: clinic?.address ?? null,
          displayName: clinic?.display_name ?? "Clinica",
          email: clinic?.email ?? null,
          legalName: clinic?.legal_name ?? null,
          phone: clinic?.phone ?? null,
          registrationNumber: clinic?.registration_number ?? null,
          website: clinic?.website ?? null,
        },
        issuedAt: payment.paid_at,
        isVatPayer: clinic?.is_vat_payer ?? false,
        lines,
        method: methodLabel,
        paidAmount: payment.amount,
        patientName,
        receiptNumber,
        remainingAfter,
        serial: "MR",
        totalDue,
        totalPaid: paidTotal,
        vatRate: clinic?.vat_rate ?? 21,
      }),
    );
  };

  if (appointmentId === null) {
    return (
      <section className="rounded-3xl border border-[#E3E5DE] bg-white p-3 md:p-4">
        <p className="text-[14px] text-[#5C6A6E]">Încasarea devine disponibilă după salvarea programării.</p>
      </section>
    );
  }

  return (
    <section className="rounded-3xl border border-[#E3E5DE] bg-white p-3 md:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <span className="rounded-full bg-[#EAF4F3] px-2.5 py-0.5 text-[14px] font-normal uppercase tracking-[0.16em] text-[#0F4C5C]">
            Încasare
          </span>
          <h3 className="mt-2 text-lg font-medium leading-tight text-ink">Plata consultației</h3>
        </div>

        <div className="grid grid-cols-3 gap-2 text-right">
          <div className="rounded-xl border border-[#E3E5DE] bg-[#F7F8F4] px-2.5 py-1.5">
            <p className="text-[14px] font-normal uppercase tracking-[0.12em] text-[#6E8189]">Total</p>
            <p className="text-[14px] font-medium text-ink">{formatMoney(totalDue)}</p>
          </div>
          <div className="rounded-xl border border-[#E3E5DE] bg-[#F7F8F4] px-2.5 py-1.5">
            <p className="text-[14px] font-normal uppercase tracking-[0.12em] text-[#6E8189]">Încasat</p>
            <p className="text-[14px] font-medium text-ink">{formatMoney(paidTotal)}</p>
          </div>
          <div
            className={`rounded-xl border px-2.5 py-1.5 ${remaining === 0 ? "border-emerald-200 bg-emerald-50" : "border-[#E9ECE5] bg-[#F4F6F0]"}`}
          >
            <p className="text-[14px] font-normal uppercase tracking-[0.12em] text-[#6E8189]">Rest</p>
            <p className={`text-[14px] font-medium ${remaining === 0 ? "text-emerald-700" : "text-[#0F4C5C]"}`}>
              {formatMoney(remaining)}
            </p>
          </div>
        </div>
      </div>

      {remaining > 0 ? (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <div className="inline-flex rounded-xl border border-[#E9ECE5] bg-[#F7F8F4] p-1">
            {METHOD_OPTIONS.map((option) => {
              const Icon = option.icon;
              const isActive = method === option.value;

              return (
                <button
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[14px] font-normal transition ${isActive ? "bg-primary text-white" : "text-[#5C6A6E] hover:bg-white"}`}
                  key={option.value}
                  onClick={() => setMethod(option.value)}
                  type="button"
                >
                  <Icon className="h-3.5 w-3.5" />
                  {option.label}
                </button>
              );
            })}
          </div>

          <label
            className="block text-[14px] font-normal uppercase tracking-[0.12em] text-[#6E8189]"
            htmlFor="payment-amount"
          >
            Sumă
            <input
              className="mt-1 block w-[130px] rounded-xl border border-[#E3E5DE] bg-white px-2.5 py-1.5 text-[14px] font-normal text-ink focus:border-primary"
              id="payment-amount"
              inputMode="decimal"
              onChange={(event) => setAmountValue(event.target.value)}
              placeholder={String(remaining)}
              value={amountValue}
            />
          </label>

          <button
            className="button-primary min-h-0 gap-2 px-4 py-2 text-[14px]"
            disabled={mutation.isPending || !rezultatEmis}
            title={rezultatEmis ? undefined : "Emite rezultatul consultatiei inainte de incasare"}
            onClick={() => {
              const parsed = Number(amountValue.replace(",", "."));
              const amount = Number.isFinite(parsed) && parsed > 0 ? parsed : remaining;

              if (amount <= 0) {
                return;
              }

              mutation.mutate({
                amount: Math.min(amount, remaining),
                method,
              });
            }}
            type="button"
          >
            {mutation.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Banknote className="h-4 w-4" />}
            Încasează{" "}
            {formatMoney(
              amountValue.trim() === ""
                ? remaining
                : Math.min(Number(amountValue.replace(",", ".")) || remaining, remaining),
            )}
          </button>
        </div>
      ) : (
        <p className="mt-2 rounded-xl bg-emerald-50 px-3 py-2 text-[14px] font-normal text-emerald-700">
          Consultația este achitată integral.
        </p>
      )}

      {payments.length > 0 ? (
        <div className="mt-3 space-y-1.5">
          {payments.map((payment) => (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E9ECE5] bg-[#FFFFFF] px-3 py-1.5"
              key={payment.appointment_payment_id}
            >
              <span className="text-[14px] text-[#2B3438]">
                <span className="font-medium text-ink">{formatMoney(payment.amount)}</span>
                {" · "}
                {payment.method}
                {" · "}
                {formatDateTime(payment.paid_at)}
              </span>
              <span className="flex items-center gap-1.5">
                <button
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E9ECE5] bg-white px-2 py-1 text-[14px] font-normal text-[#5C6A6E] transition hover:bg-[#F7F8F4]"
                  onClick={() => printReceipt(payment)}
                  type="button"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Chitanță
                </button>
                <button
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E9ECE5] bg-white px-2 py-1 text-[14px] font-normal text-[#0F4C5C] transition hover:bg-[#EAF4F3]"
                  disabled={deleteMutation.isPending}
                  onClick={() => deleteMutation.mutate(payment.appointment_payment_id)}
                  type="button"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Șterge
                </button>
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {appointmentId !== null ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E3E5DE] bg-[#FFFFFF] px-3 py-2">
          <p className="min-w-0 text-[14px] font-normal text-[#5C6A6E]">
            {remaining === 0
              ? "Plata este completă. Poți închide programarea."
              : `Atenție: rămâne un rest de ${formatMoney(remaining)}. Poți finaliza și cu plată parțială, restul rămâne în rapoarte.`}
          </p>
          <button
            className="button-primary min-h-0 gap-2 px-4 py-2 text-[14px]"
            disabled={finalizeMutation.isPending || !rezultatEmis}
            title={rezultatEmis ? undefined : "Emite rezultatul consultatiei inainte de finalizare"}
            onClick={() => finalizeMutation.mutate()}
            type="button"
          >
            {finalizeMutation.isPending ? (
              <LoaderCircle className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
            Finalizează programarea
          </button>
        </div>
      ) : null}
    </section>
  );
};
