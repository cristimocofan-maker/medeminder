import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Receipt } from "lucide-react";
import { useState } from "react";
import { GradientHeader, SectionTitle } from "../../shared/ui/mobile-kit";
import { getClinicInvoices } from "./invoices.api";

const dataRo = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", day: "2-digit", month: "2-digit", year: "numeric" });
const numar = new Intl.NumberFormat("ro-RO", { maximumFractionDigits: 2 });

const etichetaMoneda = (currency: string): string => (currency === "RON" ? "lei" : currency);

/** Unitatea se afișează doar dacă nu se repetă deja în eticheta consumului („Minute primite” / „minute”). */
const etichetaUnitate = (eticheta: string, unit: string): string =>
  eticheta.toLocaleLowerCase("ro-RO").includes(unit.toLocaleLowerCase("ro-RO")) ? "" : unit;

const etichetaStatus = (status: string): { text: string; clasa: string } => {
  if (status === "paid") {
    return { text: "achitată", clasa: "bg-[#E9F7F1] text-[#0E8F6C]" };
  }

  if (status === "cancelled") {
    return { text: "anulată", clasa: "bg-[#F6E9E9] text-[#A03A3A]" };
  }

  return { text: "emisă", clasa: "bg-[#EDF1FB] text-[#3A4B8F]" };
};

/**
 * MED-BILL-030: facturile primite de la AgentOK pe perioade.
 * Fiecare factura apare colapsata cu seria, data si valoarea; detaliile se deschid la cerere.
 */
export const FacturiPage = (): JSX.Element => {
  const query = useQuery({ queryKey: ["clinic-invoices"], queryFn: getClinicInvoices, staleTime: 5 * 60_000 });
  const facturi = query.data?.invoices ?? [];
  const consum = query.data?.consumption ?? [];
  /** Seria facturii deschise; toate cardurile pornesc colapsate (serie, dată, valoare). */
  const [facturaDeschisa, setFacturaDeschisa] = useState<string | null>(null);

  return (
    <section className="space-y-2">
      <GradientHeader
        eyebrow="Abonament AgentOK"
        subtitle="Cantitățile facturate: voce, SMS, reconfirmări, email. Fără tarife."
        title="Facturi"
      />

      {consum.length === 0 ? null : (
        <>
          <div className="px-4 pt-3 lg:px-6">
            <SectionTitle title="Consum luna aceasta" />
          </div>
          <div className="px-4 pb-1 lg:px-6">
            {/* MED-BILL-032: consumul stă cîte 3 pe rînd, ca să încapă fără derulare orizontală. */}
            <div className="grid grid-cols-3 gap-1.5">
              {consum.map((rand) => {
                const unitate = etichetaUnitate(rand.channel, rand.unit);

                return (
                  <div
                    className="min-w-0 rounded-[14px] border border-cloud/70 bg-white px-2.5 py-2"
                    key={`${rand.channel}-${rand.unit}`}
                  >
                    <p className="line-clamp-2 text-[14px] font-normal uppercase leading-[1.2] tracking-[0.04em] text-gunmetal/55">
                      {rand.channel}
                    </p>
                    <p className="mt-1 flex items-baseline gap-1 whitespace-nowrap text-[18px] font-medium leading-none text-vteal-900">
                      {numar.format(rand.quantity)}
                      {unitate === "" ? null : <span className="text-[14px] font-normal text-subdued">{unitate}</span>}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      <div className="px-4 pt-3 lg:px-6">
        <SectionTitle title="Facturi primite" />
      </div>

      <div className="mt-1 px-4 pb-6 lg:px-6">
        {query.isPending ? (
          <div className="space-y-2">
            {[0, 1].map((cheie) => (
              <div className="h-[120px] animate-pulse rounded-[18px] bg-white/70" key={cheie} />
            ))}
          </div>
        ) : facturi.length === 0 ? (
          <div className="rounded-[18px] border border-cloud/70 bg-white px-4 py-8 text-center">
            <Receipt className="mx-auto h-6 w-6 text-gunmetal/30" />
            <p className="mt-2 text-[14px] font-normal text-gunmetal/70">Nicio factură emisă încă.</p>
            <p className="mt-1 text-[14px] text-subdued">Facturile lunare apar aici imediat după emitere.</p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {facturi.map((factura) => {
              const status = etichetaStatus(factura.status);
              const deschisa = facturaDeschisa === factura.invoice_number;
              const panouId = `factura-panou-${factura.invoice_number}`;

              return (
                <div
                  className="overflow-hidden rounded-[18px] border border-cloud/70 bg-white"
                  key={factura.invoice_number}
                >
                  {/* MED-BILL-031: cardul pornește colapsat — seria, data și valoarea facturii. */}
                  <button
                    aria-controls={panouId}
                    aria-expanded={deschisa}
                    className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition active:bg-[#F7F8F4]"
                    onClick={() =>
                      setFacturaDeschisa((curenta) =>
                        curenta === factura.invoice_number ? null : factura.invoice_number,
                      )
                    }
                    type="button"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-medium tracking-[0.01em] text-ink">
                        {factura.invoice_number}
                      </p>
                      <p className="mt-0.5 truncate text-[14px] text-subdued">
                        emisă la {dataRo.format(new Date(factura.issue_date))}
                      </p>
                    </div>

                    <div className="shrink-0 text-right">
                      <p className="whitespace-nowrap text-[14px] font-medium tabular-nums text-ink">
                        {numar.format(factura.gross_total)} {etichetaMoneda(factura.currency)}
                      </p>
                      <span
                        className={`mt-0.5 inline-block rounded-full px-2 py-[2px] text-[14px] font-normal uppercase tracking-[0.06em] ${status.clasa}`}
                      >
                        {status.text}
                      </span>
                    </div>

                    <ChevronDown
                      aria-hidden="true"
                      className={`h-4 w-4 shrink-0 text-gunmetal/40 transition-transform ${deschisa ? "rotate-180" : ""}`}
                    />
                  </button>

                  {deschisa ? (
                    <div className="border-t border-cloud/60" id={panouId}>
                      <p className="px-3 py-2 text-[14px] font-normal text-subdued">
                        Perioada facturată: {dataRo.format(new Date(factura.period_from))} –{" "}
                        {dataRo.format(new Date(factura.period_to))}
                      </p>

                      <table className="w-full border-collapse">
                        <thead>
                          <tr className="bg-[#F7F8F4]">
                            <th className="px-3 py-1.5 text-left text-[14px] font-normal uppercase tracking-[0.06em] text-gunmetal/55">
                              Serviciu
                            </th>
                            <th className="w-[64px] px-2 py-1.5 text-center text-[14px] font-normal uppercase tracking-[0.06em] text-gunmetal/55">
                              Unitate
                            </th>
                            <th className="w-[62px] px-3 py-1.5 text-right text-[14px] font-normal uppercase tracking-[0.06em] text-gunmetal/55">
                              Cant.
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {factura.lines.map((linie) => (
                            <tr
                              className="border-t border-cloud/40"
                              key={`${factura.invoice_number}-${linie.description}-${linie.unit}`}
                            >
                              <td className="px-3 py-1.5 text-[14px] leading-snug text-[#33454C]">
                                {linie.description}
                              </td>
                              <td className="px-2 py-1.5 text-center text-[14px] text-subdued">{linie.unit}</td>
                              <td className="px-3 py-1.5 text-right text-[14px] font-normal tabular-nums text-ink">
                                {numar.format(linie.quantity)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
