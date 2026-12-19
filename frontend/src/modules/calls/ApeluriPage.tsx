import { useQuery } from "@tanstack/react-query";
import {
  BellRing,
  CalendarCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Headset,
  MessageSquareText,
  Phone,
  PhoneIncoming,
  PhoneOutgoing,
  XCircle,
} from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { CardList, GradientHeader, SectionTitle } from "../../shared/ui/mobile-kit";
import { listClinicCalls, type ClinicCallItem } from "./calls.api";

const ora = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", hour: "2-digit", minute: "2-digit" });
const ziua = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", day: "2-digit", month: "2-digit" });

const formatDurata = (secunde: number): string => {
  const total = Math.max(0, Math.round(secunde));

  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

/**
 * MED-CALLS-LOG-005: numărul apelantului devine link `tel:`, ca pe mobil să fie apelat
 * dintr-o atingere. Se păstrează doar cifrele (+ dacă numărul începe cu +); un număr prea
 * scurt (ex. „—”) nu devine link.
 */
const telHref = (numar: string | null): string | null => {
  const brut = (numar ?? "").trim();
  const cifre = brut.replace(/\D/g, "");

  if (cifre.length < 7) {
    return null;
  }

  return `tel:${brut.startsWith("+") ? "+" : ""}${cifre}`;
};

type StareIconita = "ok" | "asteptare" | "eroare" | "inexistent";

const STARE_CSS: Record<StareIconita, string> = {
  ok: "border-[#B9E7DA] bg-[#E4F6EE] text-[#12654C]",
  asteptare: "border-[#F3DEBB] bg-[#FDF1DE] text-[#8A5A12]",
  eroare: "border-[#F1CBD1] bg-[#FBE9EC] text-[#9B3B48]",
  inexistent: "border-cloud bg-[#F6F7F9] text-gunmetal/35",
};

const stareDinApi = (stare: "sent" | "failed" | "pending" | null): StareIconita => {
  if (stare === "sent") {
    return "ok";
  }

  if (stare === "pending") {
    return "asteptare";
  }

  return stare === "failed" ? "eroare" : "inexistent";
};

/**
 * MED-CALLS-LOG-003: o iconiță de acțiune, în stilul de pe /platforma/apeluri (verde/roșu/galben/gri).
 * MED-CALLS-LOG-007: este buton — la atingere/click arată dedesubt ce reprezintă (pe mobil `title`
 * nu se vede, deci explicația trebuie să fie text vizibil).
 */
const Iconita = ({
  icon: Icon,
  label,
  stare,
  activ = false,
  onClick,
}: {
  icon: typeof CheckCircle2;
  label: string;
  stare: StareIconita;
  activ?: boolean;
  onClick?: () => void;
}): JSX.Element => (
  <button
    aria-expanded={activ}
    aria-label={label}
    className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border ${STARE_CSS[stare]} ${
      activ ? "ring-2 ring-vteal-500/50" : ""
    }`}
    onClick={onClick}
    title={label}
    type="button"
  >
    <Icon className="h-4 w-4" />
  </button>
);

/**
 * MED-CALLS-LOG-006: în listă interesează telefonul PACIENTULUI (cel lăsat la programare sau la
 * cerere), nu numărul apelantului. Dacă nu îl avem (ex. apel abandonat), rămâne numărul apelantului.
 */
const TelefonApel = ({ apel, compact = false }: { apel: ClinicCallItem; compact?: boolean }): JSX.Element => {
  const pacient = (apel.patient_phone ?? "").trim();
  const apelant = (apel.caller_number ?? "").trim();
  const telPacient = telHref(pacient);
  const telApelant = telHref(apelant);
  const clasaLink = compact
    ? "inline-flex items-center gap-1 text-[14px] tabular-nums text-vteal-700 underline decoration-vteal-300 decoration-dotted underline-offset-4 hover:text-vteal-900"
    : "inline-flex min-h-10 items-center gap-1.5 py-1 text-[14px] font-medium tabular-nums text-vteal-700 underline decoration-vteal-300 decoration-dotted underline-offset-4 active:bg-vteal-100/60";
  const marimeIcon = compact ? "h-3 w-3" : "h-3.5 w-3.5";

  if (telPacient !== null) {
    return (
      <>
        <a aria-label={`Sună la pacientul ${pacient}`} className={clasaLink} href={telPacient}>
          <Phone className={marimeIcon} strokeWidth={2.2} />
          {pacient}
        </a>
        {apelant !== "" && apelant !== pacient ? (
          <span className="block text-[14px] font-normal tabular-nums text-gunmetal/55">
            apelant:{" "}
            {telApelant === null ? (
              apelant
            ) : (
              <a className="underline decoration-dotted underline-offset-2" href={telApelant}>
                {apelant}
              </a>
            )}
          </span>
        ) : null}
      </>
    );
  }

  if (telApelant !== null) {
    return (
      <span className="text-[14px] font-normal tabular-nums text-gunmetal/60">
        apelant:{" "}
        <a aria-label={`Sună la apelant ${apelant}`} className={clasaLink} href={telApelant}>
          {apelant}
        </a>
      </span>
    );
  }

  return (
    <span className="text-[14px] font-normal tabular-nums text-gunmetal/55">
      {pacient !== "" ? pacient : apelant !== "" ? apelant : compact ? "—" : "Număr necunoscut"}
    </span>
  );
};

/**
 * MED-CALLS-LOG-003: ce a rămas după apel (cererea utilizatorului, 19.12.2026:
 * „Programare ✓ / Cerință / Abandon ✗”, cu „Abandon = apel fără programare: nici programare,
 * nici cerință către recepție — X roșu”).
 *
 * MED-CALLS-LOG-004: pe mobil eticheta spune explicit acțiunea agentului
 * („Programare reușită” / „Cerere reușită” / „Abandon”); pe desktop rămâne forma scurtă.
 */
const rezultatOf = (
  apel: ClinicCallItem,
): { icon: typeof CheckCircle2; label: string; labelMobil: string; css: string; title: string } => {
  if (apel.outcome === "programat") {
    return {
      css: "border-[#B9E7DA] bg-[#E4F6EE] text-[#12654C]",
      icon: CheckCircle2,
      label: "Programare",
      labelMobil: "Programare reușită",
      title: apel.outcome_label,
    };
  }

  if (apel.tracking.callback) {
    return {
      css: "border-[#F3DEBB] bg-[#FDF1DE] text-[#8A5A12]",
      icon: Headset,
      label: "Cerință",
      labelMobil: "Cerere reușită",
      title: `${apel.outcome_label} · solicitare înregistrată pentru recepție`,
    };
  }

  return {
    css: "border-[#F1CBD1] bg-[#FBE9EC] text-[#9B3B48]",
    icon: XCircle,
    label: "Abandon",
    labelMobil: "Abandon",
    title: apel.outcome_label,
  };
};

/** Iconițele de acțiune: programare (calendar), cerință (cască), SMS (mesaj), reminder (clopoțel). */
const iconiteOf = (apel: ClinicCallItem): Array<{ icon: typeof CheckCircle2; label: string; stare: StareIconita }> => [
  {
    icon: CalendarCheck,
    label: apel.tracking.appointment
      ? `Programare în agendă${apel.appointment_id === null ? "" : ` (ID ${apel.appointment_id})`}`
      : "Apelul nu s-a finalizat cu o programare în agendă",
    stare: apel.tracking.appointment ? "ok" : "inexistent",
  },
  {
    icon: Headset,
    label: apel.tracking.callback
      ? "Cerință înregistrată pentru recepție"
      : apel.tracking.callback_promised_only
        ? "Agentul a promis că sună recepția, dar nu a înregistrat cerința"
        : "Fără cerință pentru recepție",
    stare: apel.tracking.callback ? "ok" : apel.tracking.callback_promised_only ? "eroare" : "inexistent",
  },
  {
    icon: MessageSquareText,
    label:
      apel.tracking.sms === "sent"
        ? "SMS de confirmare trimis"
        : apel.tracking.sms === "pending"
          ? "SMS de confirmare în coadă"
          : apel.tracking.sms === "failed"
            ? "SMS-ul de confirmare NU a plecat"
            : "Nu s-a trimis SMS",
    stare: stareDinApi(apel.tracking.sms),
  },
  {
    icon: BellRing,
    label:
      apel.tracking.reminder === "sent"
        ? "Reminder trimis"
        : apel.tracking.reminder === "pending"
          ? "Reminder programat (se trimite înainte de programare)"
          : apel.tracking.reminder === "failed"
            ? "Reminder eșuat"
            : "Fără reminder",
    stare: stareDinApi(apel.tracking.reminder),
  },
];

const ziIso = (data: Date): string =>
  `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}-${String(data.getDate()).padStart(2, "0")}`;

const APELURI_PE_PAGINA = 25;

/**
 * MED-CALLS-LOG-003: pagina „Apeluri” a clinicii, cu aceleași informații ca pe
 * `/platforma/apeluri`: data + ora, numărul apelantului, durata, rezultatul (Programare ✓ /
 * Cerință / Abandon ✗) și iconițele de acțiune (programare, cerință, SMS, reminder).
 * Sursa: conversațiile ElevenLabs ale agenților clinicii + urmărirea din baza clinicii.
 */
export const ApeluriPage = (): JSX.Element => {
  const [pagina, setPagina] = useState(1);
  // MED-CALLS-LOG-007: explicația iconiței atinse (id = `conversație:iconiță` sau
  // `conversație:rezultat`); se închide la o a doua atingere sau la altă iconiță.
  const [explicatie, setExplicatie] = useState<{ id: string; text: string } | null>(null);
  const comutaExplicatia = (id: string, text: string): void =>
    setExplicatie((curent) => (curent !== null && curent.id === id ? null : { id, text }));
  const explicatiaApelului = (conversationId: string): string | null =>
    explicatie !== null && explicatie.id.startsWith(`${conversationId}:`) ? explicatie.text : null;
  // MED-CALLS-LOG-003: aceeași fereastră ca la platformă — ultimele 30 de zile.
  const perioada = useMemo(() => {
    const azi = new Date();
    const deLa = new Date(azi.getFullYear(), azi.getMonth(), azi.getDate() - 29);

    return { from: ziIso(deLa), to: ziIso(azi) };
  }, []);
  const query = useQuery({
    queryKey: ["call-log-calls", perioada.from, perioada.to, pagina],
    queryFn: () =>
      listClinicCalls({ from: perioada.from, to: perioada.to, page: pagina, page_size: APELURI_PE_PAGINA }),
    refetchInterval: 60_000,
  });
  const date = query.data;
  const apeluri = date?.items ?? [];
  const totalPagini = date === undefined ? 1 : Math.max(1, Math.ceil(date.total / date.page_size));
  const numara = (valoare: number | undefined, singular: string, plural: string): string =>
    `${valoare ?? 0} ${(valoare ?? 0) === 1 ? singular : plural}`;
  const subtitlu = `${numara(date?.summary.total, "apel", "apeluri")} · ${numara(date?.summary.converted, "programare", "programări")} · ${numara(date?.summary.requests, "cerință", "cerințe")} · ${numara(date?.summary.abandoned, "abandon", "abandon")}`;

  const headClass = "px-2 py-2 text-[14px] font-normal uppercase tracking-[0.06em] text-gunmetal/55";
  const iconHead = `${headClass} text-center`;

  return (
    <section className="space-y-2">
      <GradientHeader eyebrow="Comunicare" subtitle={subtitlu} title="Apeluri" />

      <div className="px-4 pt-3 lg:px-6">
        <SectionTitle actionLabel="Reîmprospătează" onAction={() => void query.refetch()} title="Ultimele apeluri" />
      </div>

      {date?.message === null || date?.message === undefined ? null : (
        <div className="mx-4 rounded-[14px] border border-[#B9E7DA] bg-[#F2FBF7] px-3 py-2 text-[14px] font-normal text-[#12654C] lg:mx-6">
          {date.message}
        </div>
      )}

      <div className="mt-2 px-4 pb-6 lg:px-6">
        {query.isPending ? (
          <div className="space-y-2">
            {[0, 1, 2, 3].map((cheie) => (
              <div className="h-[44px] animate-pulse rounded-[14px] bg-white/70" key={cheie} />
            ))}
          </div>
        ) : apeluri.length === 0 ? (
          <div className="rounded-[18px] border border-cloud/70 bg-white px-4 py-8 text-center">
            <p className="text-[14px] font-normal text-gunmetal/70">Niciun apel în ultimele 30 de zile.</p>
            <p className="mt-1 text-[14px] text-subdued">
              Apelurile primite de agentul vocal apar aici imediat după convorbire.
            </p>
          </div>
        ) : (
          <>
            {/*
              MED-CALLS-LOG-004: pe mobil fiecare apel este un card, ca acțiunea agentului
              (Programare reușită / Cerere reușită / Abandon) să fie vizibilă fără derulare
              orizontală; tabelul rămâne pentru desktop.
            */}
            <div className="lg:hidden">
              <CardList>
                {apeluri.map((apel) => {
                  const start = new Date(apel.started_at);
                  const rezultat = rezultatOf(apel);
                  const IconRezultat = rezultat.icon;
                  const explicatieApel = explicatiaApelului(apel.conversation_id);

                  return (
                    <div className="border-b border-cloud/60 px-3 py-2.5 last:border-b-0" key={apel.conversation_id}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[14px] font-normal tabular-nums text-ink">
                          {apel.direction === "outbound" ? (
                            <PhoneOutgoing className="h-3.5 w-3.5 text-[#8A5A12]" strokeWidth={2.2} />
                          ) : (
                            <PhoneIncoming className="h-3.5 w-3.5 text-vteal-600" strokeWidth={2.2} />
                          )}
                          {ora.format(start)}
                          <span className="text-gunmetal/55">
                            {ziua.format(start)}
                            {start.getFullYear() === new Date().getFullYear()
                              ? ""
                              : `.${String(start.getFullYear()).slice(2)}`}
                          </span>
                        </span>
                        <span className="text-[14px] font-normal tabular-nums text-[#33454C]">
                          {formatDurata(apel.duration_secs)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[14px] font-medium tabular-nums text-[#33454C]">
                        <TelefonApel apel={apel} />
                      </p>
                      <div className="mt-1.5 flex items-center justify-between gap-2">
                        <button
                          aria-expanded={explicatie?.id === `${apel.conversation_id}:rezultat`}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-[3px] text-[14px] font-normal ${rezultat.css}`}
                          onClick={() => comutaExplicatia(`${apel.conversation_id}:rezultat`, rezultat.title)}
                          title={rezultat.title}
                          type="button"
                        >
                          <IconRezultat className="h-4 w-4" />
                          {rezultat.labelMobil}
                        </button>
                        <span className="flex items-center gap-1">
                          {iconiteOf(apel).map((pas, index) => (
                            <Iconita
                              activ={explicatie?.id === `${apel.conversation_id}:${index}`}
                              icon={pas.icon}
                              key={pas.label}
                              label={pas.label}
                              onClick={() => comutaExplicatia(`${apel.conversation_id}:${index}`, pas.label)}
                              stare={pas.stare}
                            />
                          ))}
                        </span>
                      </div>
                      {explicatieApel === null ? null : (
                        <p className="mt-1.5 rounded-lg bg-[#F2F7F7] px-2 py-1.5 text-[14px] font-normal leading-snug text-[#33454C]">
                          {explicatieApel}
                        </p>
                      )}
                    </div>
                  );
                })}
              </CardList>
            </div>

            <div className="hidden overflow-x-auto rounded-[18px] border border-cloud/70 bg-white [scrollbar-width:thin] lg:block">
              <table className="w-full min-w-[560px] border-collapse">
              <thead>
                <tr className="border-b border-cloud/70 bg-[#F7F8F4]">
                  <th className={`${headClass} text-left`}>Data</th>
                  <th className={`${headClass} text-left`}>Pacient</th>
                  <th className={`${headClass} text-right`}>Durata</th>
                  <th className={`${headClass} text-left`}>Rezultat</th>
                  <th className={`${iconHead} w-[132px]`}>Acțiuni</th>
                </tr>
              </thead>
              <tbody>
                {apeluri.map((apel) => {
                  const start = new Date(apel.started_at);
                  const rezultat = rezultatOf(apel);
                  const IconRezultat = rezultat.icon;
                  const explicatieApel = explicatiaApelului(apel.conversation_id);

                  return (
                    <Fragment key={apel.conversation_id}>
                      <tr className="border-b border-cloud/50 last:border-b-0">
                        <td className="whitespace-nowrap px-2 py-1.5 text-[14px] font-normal tabular-nums text-ink">
                          <span className="inline-flex items-center gap-1">
                            {apel.direction === "outbound" ? (
                              <PhoneOutgoing className="h-3 w-3 text-[#8A5A12]" strokeWidth={2.2} />
                            ) : (
                              <PhoneIncoming className="h-3 w-3 text-vteal-600" strokeWidth={2.2} />
                            )}
                            {ora.format(start)}
                          </span>
                          <span className="block pl-[16px] text-[14px] font-normal tabular-nums text-gunmetal/50">
                            {ziua.format(start)}
                            {start.getFullYear() === new Date().getFullYear() ? "" : `.${String(start.getFullYear()).slice(2)}`}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5 text-[14px] tabular-nums text-[#33454C]">
                          <TelefonApel apel={apel} compact />
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5 text-right text-[14px] tabular-nums text-[#33454C]">
                          {formatDurata(apel.duration_secs)}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5">
                          <button
                            aria-expanded={explicatie?.id === `${apel.conversation_id}:rezultat`}
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-[2px] text-[14px] font-normal ${rezultat.css}`}
                            onClick={() => comutaExplicatia(`${apel.conversation_id}:rezultat`, rezultat.title)}
                            title={rezultat.title}
                            type="button"
                          >
                            <IconRezultat className="h-3.5 w-3.5" />
                            {rezultat.label}
                          </button>
                        </td>
                        <td className="px-2 py-1.5">
                          <span className="flex items-center justify-center gap-1">
                            {iconiteOf(apel).map((pas, index) => (
                              <Iconita
                                activ={explicatie?.id === `${apel.conversation_id}:${index}`}
                                icon={pas.icon}
                                key={pas.label}
                                label={pas.label}
                                onClick={() => comutaExplicatia(`${apel.conversation_id}:${index}`, pas.label)}
                                stare={pas.stare}
                              />
                            ))}
                          </span>
                        </td>
                      </tr>
                      {explicatieApel === null ? null : (
                        <tr className="border-b border-cloud/50 last:border-b-0">
                          <td className="px-2 pb-2 text-[14px] font-normal text-[#33454C]" colSpan={5}>
                            {explicatieApel}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {totalPagini > 1 ? (
          <div className="mt-3 flex items-center justify-between gap-2">
            <button
              className="inline-flex min-h-10 items-center gap-1 rounded-full border border-cloud bg-white px-3 py-1.5 text-[14px] font-normal text-ink disabled:opacity-40"
              disabled={pagina <= 1}
              onClick={() => setPagina((curent) => Math.max(1, curent - 1))}
              type="button"
            >
              <ChevronLeft className="h-4 w-4" />
              Anterioare
            </button>
            <span className="text-[14px] font-normal text-subdued">
              pagina {date?.page ?? pagina} din {totalPagini}
            </span>
            <button
              className="inline-flex min-h-10 items-center gap-1 rounded-full border border-cloud bg-white px-3 py-1.5 text-[14px] font-normal text-ink disabled:opacity-40"
              disabled={pagina >= totalPagini}
              onClick={() => setPagina((curent) => Math.min(totalPagini, curent + 1))}
              type="button"
            >
              Următoarele
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
};
