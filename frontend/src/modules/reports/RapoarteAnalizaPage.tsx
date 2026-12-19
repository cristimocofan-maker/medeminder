import { useQuery } from "@tanstack/react-query";
import { useMobileMenu } from "../../layouts/mobile-menu.context";
import {
  ArrowUpRight,
  CalendarRange,
  ChevronRight,
  Download,
  MapPin,
  RefreshCw,
  Stethoscope,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { listClinicLocations } from "../clinic-locations/clinic-locations.api";
import { getOverviewReport } from "./reports.api";
import {
  Avatar,
  CardList,
  FitText,
  GradientHeader,
  HeaderSelect,
  ListRow,
  MeterBar,
  SurfaceCard,
} from "../../shared/ui/mobile-kit";
import { FinanceTabBar } from "./finance-tab-bar";
// MED-TZ-003: ora României peste tot.
import { roAddDays, roDateKey, roStartOfDay } from "../../shared/time/ro-time";

/**
 * MED-UI-010 / ECRAN 7 — Rapoarte & Analiză.
 * Filtre (perioadă + locație), taburi General / Medici / Specialități / Locații,
 * KPI cu variație vs. perioada precedentă, grad de ocupare (donut), evoluția
 * încasărilor pe 4 intervale, topuri cu bare de progres și cardul de insight.
 * Toate cifrele vin din programări reale (listAllAppointments citește toate paginile).
 */

type Period = "today" | "7d" | "month" | "lastMonth" | "30d";
type Tab = "general" | "medici" | "specialitati" | "locatii";

const PERIODS: ReadonlyArray<{ value: Period; label: string }> = [
  { value: "today", label: "Azi" },
  { value: "7d", label: "Ultimele 7 zile" },
  { value: "month", label: "Luna aceasta" },
  { value: "lastMonth", label: "Luna trecută" },
  { value: "30d", label: "Ultimele 30 zile" },
];

const TABS: ReadonlyArray<{ value: Tab; label: string }> = [
  { value: "general", label: "General" },
  { value: "medici", label: "Medici" },
  { value: "specialitati", label: "Specialități" },
  { value: "locatii", label: "Locații" },
];

const OCCUPANCY_COLORS = ["#0B3B3B", "#19D6A1", "#B9C6C4"] as const;

const formatMoney = (value: number): string =>
  new Intl.NumberFormat("ro-RO", { maximumFractionDigits: 0 }).format(value);

const formatNumber = (value: number): string =>
  new Intl.NumberFormat("ro-RO", { maximumFractionDigits: 0 }).format(value);

const compactMoney = (value: number): string =>
  value >= 1000 ? `${Math.round(value / 100) / 10}k` : String(Math.round(value));

// MED-TZ-003: zilele se calculează în ora României, nu în fusul telefonului.
const startOfDay = (value: Date): Date => roStartOfDay(value);
const addDays = (value: Date, days: number): Date => roAddDays(value, days);

/** Prima zi a lunii (cu `lunaOffset` luni față de luna zilei date), la miezul nopții în România. */
const monthStart = (value: Date, lunaOffset: number): Date => {
  const [an, luna] = roDateKey(value).split("-").map(Number);
  const total = an * 12 + (luna - 1) + lunaOffset;
  const anNou = Math.floor(total / 12);
  const lunaNoua = (total % 12) + 1;

  return roStartOfDay(`${anNou}-${String(lunaNoua).padStart(2, "0")}-01`);
};

const monthLabel = (value: Date): string =>
  new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", month: "2-digit", year: "numeric" }).format(value);

const periodWindow = (period: Period): { from: Date; to: Date; label: string; previousLabel: string } => {
  const today = startOfDay(new Date());
  const tomorrow = addDays(today, 1);

  if (period === "today") {
    return { from: today, to: tomorrow, label: "Azi", previousLabel: "ieri" };
  }

  if (period === "7d") {
    return {
      from: addDays(today, -6),
      to: tomorrow,
      label: "Ultimele 7 zile",
      previousLabel: "cele 7 zile anterioare",
    };
  }

  if (period === "lastMonth") {
    const from = monthStart(today, -1);

    return {
      from,
      to: monthStart(today, 0),
      label: monthLabel(from),
      previousLabel: monthLabel(monthStart(today, -2)),
    };
  }

  if (period === "30d") {
    return {
      from: addDays(today, -29),
      to: tomorrow,
      label: "Ultimele 30 zile",
      previousLabel: "cele 30 zile anterioare",
    };
  }

  // MED-UX-072: „Luna aceasta” pornește de AZI — fără zile deja trecute în selecția implicită.
  return {
    from: today,
    to: monthStart(today, 1),
    label: monthLabel(today),
    previousLabel: monthLabel(monthStart(today, -1)),
  };
};

const percentDelta = (current: number, previous: number): number | null =>
  previous > 0 ? Math.round(((current - previous) / previous) * 100) : null;

const isoDay = (value: Date): string => roDateKey(value);

interface GroupRow {
  key: string;
  name: string;
  subtitle: string;
  total: number;
  previous: number;
  count: number;
}

/** Card KPI lat: iconita, eticheta, valoarea mare si variația fata de perioada precedenta. */
const KpiCard = ({
  icon,
  label,
  value,
  unit,
  delta,
  previousLabel,
}: {
  icon: JSX.Element;
  label: string;
  value: string;
  unit?: string;
  delta: number | null;
  previousLabel: string;
}): JSX.Element => (
  <div className="flex flex-col items-start gap-1.5 rounded-[20px] border border-cloud/70 bg-white p-2.5 lg:flex-row lg:items-center lg:gap-3 lg:p-3">
    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[11px] bg-vteal-100 text-vteal-800 lg:h-9 lg:w-9 lg:rounded-[14px]">
      {icon}
    </span>
    <span className="min-w-0 w-full flex-1">
      <FitText className="font-normal uppercase tracking-[0.1em] text-subdued" maxSize={14} minSize={9} text={label} />
      <span className="mt-0.5 flex items-baseline gap-1">
        <span className="whitespace-nowrap text-[20px] font-medium leading-none tracking-[-0.04em] text-vteal-900 lg:text-[26px]">
          {value}
        </span>
        {unit === undefined ? null : <span className="text-[14px] font-normal text-subdued">{unit}</span>}
      </span>
      <span className="mt-1 flex items-center gap-1">
        {delta === null ? (
          <>
            <span className="text-[14px] font-normal text-subdued lg:hidden">—</span>
            <span className="hidden lg:block">
              <FitText
                className="font-normal text-subdued"
                maxSize={14}
                minSize={9}
                text={`Fără date în ${previousLabel}`}
              />
            </span>
          </>
        ) : (
          <>
            <TrendingUp
              className={`h-3 w-3 shrink-0 ${delta >= 0 ? "text-[#0E8F6C]" : "text-bad"}`}
              strokeWidth={2.2}
            />
            <span className={`text-[14px] font-normal lg:hidden ${delta >= 0 ? "text-[#0E8F6C]" : "text-bad"}`}>
              {delta > 0 ? "+" : ""}
              {delta}%
            </span>
            <span className="hidden lg:block">
              <FitText
                className={`font-medium ${delta >= 0 ? "text-[#0E8F6C]" : "text-bad"}`}
                maxSize={14}
                minSize={14}
                text={`${delta > 0 ? "+" : ""}${delta}% față de ${previousLabel}`}
              />
            </span>
          </>
        )}
      </span>
    </span>
  </div>
);

/** Agrega pe dimensiune (medic / specialitate / locație) cu comparație la perioada precedentă. */

export const RapoarteAnalizaPage = (): JSX.Element => {
  const { openMobileMenu } = useMobileMenu();
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>("general");
  const [period, setPeriod] = useState<Period>("month");
  const [locationId, setLocationId] = useState<number | "all">("all");

  const window = useMemo(() => periodWindow(period), [period]);

  /**
   * MED-REPORTS-003: un singur apel catre server, care agrega in SQL.
   * Inainte se aduceau toate programarile din doua perioade si se insumau in browser.
   */
  const overviewQuery = useQuery({
    queryKey: ["rapoarte-overview", period, locationId, isoDay(window.from), isoDay(window.to)],
    queryFn: () =>
      getOverviewReport({
        from: isoDay(window.from),
        to: isoDay(new Date(window.to.getTime() - 1)),
        locationId,
      }),
    staleTime: 2 * 60_000,
  });

  const locationsQuery = useQuery({
    queryKey: ["rapoarte-locatii"],
    queryFn: listClinicLocations,
    staleTime: 10 * 60_000,
  });

  const locations = locationsQuery.data ?? [];
  /** MED-REPORTS-003: cifrele vin gata agregate de la server. */
  const overview = overviewQuery.data;

  const kpis = useMemo(() => {
    const totals = overview?.totals;

    return {
      programari: {
        value: totals?.programari ?? 0,
        delta: percentDelta(totals?.programari ?? 0, totals?.programari_anterior ?? 0),
      },
      pacienti: {
        value: totals?.pacienti ?? 0,
        delta: percentDelta(totals?.pacienti ?? 0, totals?.pacienti_anterior ?? 0),
      },
      incasari: {
        value: totals?.incasari ?? 0,
        delta: percentDelta(totals?.incasari ?? 0, totals?.incasari_anterior ?? 0),
      },
    };
  }, [overview]);

  /** Donut real: onorate / confirmate / anulate si neconfirmate, pe toate programările. */
  const occupancy = useMemo(() => {
    const total = overview?.occupancy.total ?? 0;
    const onorate = overview?.occupancy.onorate ?? 0;
    const confirmate = overview?.occupancy.confirmate ?? 0;
    const rest = Math.max(0, total - onorate - confirmate);
    const slices = [
      { name: "Onorate", value: onorate },
      { name: "Confirmate", value: confirmate },
      { name: "Anulate", value: rest },
    ].map((slice, index) => ({
      ...slice,
      color: OCCUPANCY_COLORS[index % OCCUPANCY_COLORS.length],
      percent: total > 0 ? Math.round((slice.value / total) * 100) : 0,
    }));

    return { total, rate: total > 0 ? Math.round((onorate / total) * 100) : 0, slices };
  }, [overview]);

  /** Evoluția încasărilor pe 4 intervale egale (S1-S4), calculata de server. */
  const series = useMemo(() => {
    const peInterval = new Map<number, number>();

    for (const row of overview?.series ?? []) {
      peInterval.set(Number(row.bucket), Number(row.total_amount));
    }

    return [0, 1, 2, 3].map((index) => ({
      label: `S${index + 1}`,
      value: peInterval.get(index + 1) ?? 0,
    }));
  }, [overview]);

  const maxSeries = Math.max(...series.map((bucket) => bucket.value), 1);
  const hasSeries = series.some((bucket) => bucket.value > 0);
  const axisMax = useMemo(() => {
    if (!hasSeries) {
      return 1;
    }

    const magnitude = Math.pow(10, Math.floor(Math.log10(maxSeries)));
    const steps = [1, 1.5, 2, 2.5, 5, 10];

    for (const step of steps) {
      const candidate = step * magnitude;

      if (candidate >= maxSeries) {
        return candidate;
      }
    }

    return magnitude * 10;
  }, [maxSeries, hasSeries]);
  const axisTicks = hasSeries ? [1, 0.75, 0.5, 0.25, 0].map((ratio) => Math.round(axisMax * ratio)) : [];

  const specialtyRows = useMemo<GroupRow[]>(
    () =>
      (overview?.by_specialty ?? []).map((row) => ({
        key: row.key,
        name: row.name,
        subtitle: "Total încasat",
        total: row.total,
        previous: row.previous,
        count: row.count,
      })),
    [overview],
  );

  const doctorRows = useMemo<GroupRow[]>(
    () =>
      (overview?.by_doctor ?? []).map((row) => ({
        key: row.key,
        name: `Dr. ${row.name}`,
        subtitle: row.subtitle === "" ? "—" : row.subtitle,
        total: row.total,
        previous: row.previous,
        count: row.count,
      })),
    [overview],
  );

  const locationRows = useMemo<GroupRow[]>(
    () =>
      (overview?.by_location ?? []).map((row) => ({
        key: row.key,
        name: row.name,
        subtitle: row.subtitle === "" ? "Punct de lucru" : row.subtitle,
        total: row.total,
        previous: row.previous,
        count: row.count,
      })),
    [overview],
  );

  const insightText = useMemo(() => {
    const top = specialtyRows[0];

    if (kpis.incasari.value <= 0) {
      return `Nu există încă încasări înregistrate pentru ${window.label.toLowerCase()}.`;
    }

    if (kpis.incasari.delta === null) {
      return `Încasări de ${formatMoney(kpis.incasari.value)} lei în ${window.label.toLowerCase()}${
        top === undefined ? "." : `, cel mai bun rezultat la ${top.name}.`
      }`;
    }

    const trend = kpis.incasari.delta >= 0 ? "au crescut" : "au scăzut";

    return `Încasările ${trend} cu ${Math.abs(kpis.incasari.delta)}% față de ${window.previousLabel}, cu cel mai bun rezultat la ${
      top?.name ?? "un singur medic"
    }.`;
  }, [kpis, specialtyRows, window]);

  const maxSpecialtyTotal = Math.max(...specialtyRows.map((row) => row.total), 1);
  const maxDoctorTotal = Math.max(...doctorRows.map((row) => row.total), 1);
  const maxLocationTotal = Math.max(...locationRows.map((row) => row.total), 1);

  const selectedLocationName =
    locationId === "all"
      ? "Toate locațiile"
      : (locations.find((location) => location.location_id === locationId)?.name ?? "Toate locațiile");
  const periodLabel = PERIODS.find((option) => option.value === period)?.label ?? "Luna aceasta";
  const circumference = 2 * Math.PI * 46;

  const exportCsv = (): void => {
    const lines: string[] = [
      `Rapoarte & Analiza;${window.label}`,
      selectedLocationName,
      "",
      "Indicator;Valoare;Variatie (%)",
      `Programari;${kpis.programari.value};${kpis.programari.delta ?? ""}`,
      `Pacienti unici;${kpis.pacienti.value};${kpis.pacienti.delta ?? ""}`,
      `Incasari (lei);${Math.round(kpis.incasari.value)};${kpis.incasari.delta ?? ""}`,
      "",
      "Grad de ocupare;Cantitate;Procent",
      ...occupancy.slices.map((slice) => `${slice.name};${slice.value};${slice.percent}`),
      "",
      "Interval;Incasari (lei)",
      ...series.map((bucket) => `${bucket.label};${Math.round(bucket.value)}`),
      "",
      "Top specialitati;Incasat (lei);Programari",
      ...specialtyRows.map((row) => `${row.name};${Math.round(row.total)};${row.count}`),
      "",
      "Top medici;Specialitate;Incasat (lei);Programari",
      ...doctorRows.map((row) => `${row.name};${row.subtitle};${Math.round(row.total)};${row.count}`),
      "",
      "Locatii;Incasat (lei);Programari",
      ...locationRows.map((row) => `${row.name};${Math.round(row.total)};${row.count}`),
    ];
    const blob = new Blob([`\uFEFF${lines.join("\n")}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `rapoarte-${roDateKey(window.from)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const isLoading = overviewQuery.isPending;
  const isError = overviewQuery.isError;

  const listRows = tab === "medici" ? doctorRows : tab === "specialitati" ? specialtyRows : locationRows;
  const maxRowTotal = tab === "medici" ? maxDoctorTotal : tab === "specialitati" ? maxSpecialtyTotal : maxLocationTotal;
  const listTitle =
    tab === "medici"
      ? "Încasări pe medic"
      : tab === "specialitati"
        ? "Încasări pe specialitate"
        : "Încasări pe locație";

  let donutOffset = 0;

  return (
    <div className="mx-auto min-h-screen w-full max-w-[720px] bg-app pb-28 lg:max-w-none lg:pb-10">
      <GradientHeader
        onMenu={openMobileMenu}
        action={
          <button
            aria-label="Export raport"
            className="mt-1 grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/25 bg-white/15 transition active:bg-white/25"
            onClick={exportCsv}
            title="Export CSV"
            type="button"
          >
            <Download className="h-[18px] w-[18px]" strokeWidth={1.9} />
          </button>
        }
        eyebrow="Activitate clinică"
        subtitle="Programări, pacienți și ocupare — pe medici, specialități și locații"
        title="Rapoarte & Analiză"
      >
        <div className="mt-3 flex items-center gap-1.5">
          <div className="min-w-0 flex-1">
            <HeaderSelect
              ariaLabel="Perioadă"
              height={34}
              icon={<CalendarRange className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />}
              onChange={(next) => setPeriod(next as Period)}
              options={PERIODS.map((option) => ({ value: option.value, label: option.label }))}
              value={period}
            />
          </div>

          <div className="min-w-0 flex-1">
            <HeaderSelect
              ariaLabel="Locație"
              height={34}
              icon={<MapPin className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />}
              onChange={(next) => setLocationId(next === "all" ? "all" : Number(next))}
              options={[
                { value: "all", label: "Toate locațiile" },
                ...locations.map((location) => ({ value: String(location.location_id), label: location.name })),
              ]}
              value={locationId === "all" ? "all" : String(locationId)}
            />
          </div>
        </div>
      </GradientHeader>

      <FinanceTabBar />

      {/* Taburi: General / Medici / Specialități / Locații */}
      <div className="mt-3 px-4 lg:px-6">
        <div className="grid grid-cols-4 gap-1 rounded-full border border-cloud/70 bg-white p-[3px] ">
          {TABS.map((option) => {
            const active = option.value === tab;

            return (
              <button
                className={`min-h-[32px] whitespace-nowrap rounded-full px-1 text-[14px] transition ${
                  active ? "bg-vteal-100 font-medium text-vteal-900" : "font-medium text-gunmetal/70"
                }`}
                key={option.value}
                onClick={() => setTab(option.value)}
                type="button"
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      {isError ? (
        <div className="mt-3 px-4 lg:px-6">
          <div className="rounded-[20px] border border-cloud/70 bg-white px-4 py-6 text-center">
            <p className="text-[14px] font-medium text-ink">Nu am putut încărca raportul</p>
            <p className="mt-1 text-[14px] text-subdued">Verifică conexiunea cu serverul și încearcă din nou.</p>
            <button
              className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-cloud bg-white px-3 py-1.5 text-[14px] font-normal text-vteal-800"
              onClick={() => {
                void overviewQuery.refetch();
              }}
              type="button"
            >
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={2} />
              Reîncearcă
            </button>
          </div>
        </div>
      ) : isLoading ? (
        <div className="mt-3 grid grid-cols-3 gap-2 px-4 lg:gap-3 lg:px-6">
          {[0, 1, 2].map((key) => (
            <div className="h-[86px] animate-pulse rounded-[20px] bg-white/70" key={key} />
          ))}
        </div>
      ) : tab === "general" ? (
        <>
          <div className="mt-3 grid grid-cols-3 gap-2 px-4 lg:gap-3 lg:px-6">
            <KpiCard
              delta={kpis.programari.delta}
              icon={<CalendarRange className="h-4 w-4" strokeWidth={1.9} />}
              label="Programări"
              previousLabel={window.previousLabel}
              value={formatNumber(kpis.programari.value)}
            />
            <KpiCard
              delta={kpis.pacienti.delta}
              icon={<Users className="h-4 w-4" strokeWidth={1.9} />}
              label="Pacienți unici"
              previousLabel={window.previousLabel}
              value={formatNumber(kpis.pacienti.value)}
            />
            <KpiCard
              delta={kpis.incasari.delta}
              icon={<Wallet className="h-4 w-4" strokeWidth={1.9} />}
              label="Încasări"
              previousLabel={window.previousLabel}
              unit="lei"
              value={formatMoney(kpis.incasari.value)}
            />
          </div>

          {/* Grad de ocupare (donut) */}
          <div className="mt-2.5 grid grid-cols-2 gap-2 px-4 lg:px-6 2xl:grid-cols-4">
            <SurfaceCard className="!p-2.5">
              <p className="text-[14px] font-normal text-vteal-900">Grad de ocupare</p>
              <div className="mt-2 flex justify-center">
                <div className="relative h-[84px] w-[84px]">
                  <svg className="h-full w-full -rotate-90" viewBox="0 0 100 100">
                    <circle cx="50" cy="50" fill="none" r="46" stroke="#EAF2F1" strokeWidth="11" />
                    {occupancy.slices.map((slice) => {
                      const length = (slice.percent / 100) * circumference;
                      const node = (
                        <circle
                          cx="50"
                          cy="50"
                          fill="none"
                          key={slice.name}
                          r="46"
                          stroke={slice.color}
                          strokeDasharray={`${length} ${circumference - length}`}
                          strokeDashoffset={-donutOffset}
                          strokeWidth="11"
                        />
                      );
                      donutOffset += length;

                      return node;
                    })}
                  </svg>
                  <span className="absolute inset-0 grid place-items-center">
                    <span className="block text-center">
                      <span className="block text-[18px] font-medium leading-none tracking-[-0.03em] text-vteal-900">
                        {occupancy.rate}%
                      </span>
                      <span className="mt-0.5 block text-[14px] font-normal uppercase tracking-[0.08em] text-subdued">
                        Ocupare
                      </span>
                    </span>
                  </span>
                </div>
              </div>

              <div className="mt-2 space-y-1">
                {occupancy.total === 0 ? (
                  <span className="text-[14px] font-normal text-subdued">Fără programări.</span>
                ) : (
                  occupancy.slices.map((slice) => (
                    <div className="flex items-center gap-1.5" key={slice.name}>
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: slice.color }} />
                      <span className="min-w-0 flex-1">
                        <FitText
                          className="font-normal leading-snug text-gunmetal/75"
                          maxSize={14}
                          minSize={9}
                          text={slice.name}
                        />
                      </span>
                      <span className="shrink-0 text-[14px] font-normal tabular-nums text-vteal-900">
                        {slice.percent}%
                      </span>
                    </div>
                  ))
                )}
              </div>
            </SurfaceCard>

            <SurfaceCard className="flex !p-2.5 flex-col">
              <div className="flex items-start justify-between gap-1">
                <p className="text-[14px] font-normal text-vteal-900">Evoluție încasări</p>
                {kpis.incasari.delta === null ? null : (
                  <span
                    className={`shrink-0 rounded-full px-1.5 py-[1px] text-[14px] font-normal ${
                      kpis.incasari.delta >= 0 ? "bg-[#E4F6EE] text-[#12654C]" : "bg-[#FBE9EC] text-[#9B3B48]"
                    }`}
                  >
                    {kpis.incasari.delta > 0 ? "+" : ""}
                    {kpis.incasari.delta}%
                  </span>
                )}
              </div>

              <div className="mt-2 flex flex-1 gap-1">
                <div className="flex w-[22px] shrink-0 flex-col justify-between pb-4">
                  {axisTicks.map((tick, index) => (
                    <span
                      className="whitespace-nowrap text-[14px] font-normal leading-none text-subdued"
                      key={`${tick}-${index}`}
                    >
                      {compactMoney(tick)}
                    </span>
                  ))}
                </div>
                <div className="flex min-w-0 flex-1 flex-col">
                  <svg className="min-h-[64px] w-full flex-1" preserveAspectRatio="none" viewBox="0 0 300 72">
                    <defs>
                      <linearGradient id="rapoarte-area" x1="0" x2="0" y1="0" y2="1">
                        <stop offset="0%" stopColor="#19D6A1" stopOpacity="0.45" />
                        <stop offset="100%" stopColor="#19D6A1" stopOpacity="0.03" />
                      </linearGradient>
                    </defs>
                    {series.length > 1 && hasSeries ? (
                      <>
                        <path
                          d={`M${series
                            .map((bucket, index) => {
                              const y = 66 - (bucket.value / axisMax) * 58;

                              return `${((index * 300) / (series.length - 1)).toFixed(1)},${y.toFixed(1)}`;
                            })
                            .join("L")} L300,72 L0,72 Z`}
                          fill="url(#rapoarte-area)"
                        />
                        <path
                          d={`M${series
                            .map((bucket, index) => {
                              const y = 66 - (bucket.value / axisMax) * 58;

                              return `${((index * 300) / (series.length - 1)).toFixed(1)},${y.toFixed(1)}`;
                            })
                            .join("L")}`}
                          fill="none"
                          stroke="#0E8F6C"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="4"
                          vectorEffect="non-scaling-stroke"
                        />
                      </>
                    ) : (
                      <line
                        stroke="#DCE6E6"
                        strokeWidth="3"
                        vectorEffect="non-scaling-stroke"
                        x1="0"
                        x2="300"
                        y1="66"
                        y2="66"
                      />
                    )}
                  </svg>
                  <div className="mt-1 flex justify-between">
                    {series.map((bucket) => (
                      <span className="text-[14px] font-normal text-subdued" key={bucket.label}>
                        {bucket.label}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </SurfaceCard>
          </div>

          {/* Top specialități + Top medici */}
          <div className="mt-2.5 grid grid-cols-2 gap-2 px-4 lg:px-6 2xl:grid-cols-4">
            <SurfaceCard className="!p-2.5">
              <div className="flex items-center justify-between gap-1">
                <p className="text-[14px] font-normal text-vteal-900">Top specialități</p>
                <button
                  className="inline-flex shrink-0 items-center gap-0.5 text-[14px] font-normal text-vteal-600"
                  onClick={() => setTab("specialitati")}
                  type="button"
                >
                  Vezi toate
                  <ChevronRight className="h-3 w-3" strokeWidth={2.2} />
                </button>
              </div>

              <div className="mt-2 space-y-2">
                {specialtyRows.length === 0 ? (
                  <span className="text-[14px] font-normal text-subdued">Fără încasări în perioadă.</span>
                ) : (
                  specialtyRows.slice(0, 4).map((row) => (
                    <div key={row.key}>
                      <div className="flex items-center gap-1.5">
                        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-vteal-100 text-vteal-800">
                          <Stethoscope className="h-3 w-3" strokeWidth={1.9} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <FitText
                            className="font-normal leading-snug text-vteal-900"
                            maxSize={14}
                            minSize={9}
                            text={row.name}
                          />
                        </span>
                        <span className="shrink-0 whitespace-nowrap text-[14px] font-normal tabular-nums text-vteal-900">
                          {formatMoney(row.total)} lei
                        </span>
                      </div>
                      <div className="mt-1">
                        <MeterBar percent={Math.round((row.total / maxSpecialtyTotal) * 100)} tone="#19D6A1" />
                      </div>
                    </div>
                  ))
                )}
              </div>
            </SurfaceCard>

            <SurfaceCard className="!p-2.5">
              <div className="flex items-center justify-between gap-1">
                <p className="text-[14px] font-normal text-vteal-900">Top medici</p>
                <button
                  className="inline-flex shrink-0 items-center gap-0.5 text-[14px] font-normal text-vteal-600"
                  onClick={() => setTab("medici")}
                  type="button"
                >
                  Vezi toate
                  <ChevronRight className="h-3 w-3" strokeWidth={2.2} />
                </button>
              </div>

              <div className="mt-2 space-y-2">
                {doctorRows.length === 0 ? (
                  <span className="text-[14px] font-normal text-subdued">Fără încasări în perioadă.</span>
                ) : (
                  doctorRows.slice(0, 4).map((row) => (
                    <div key={row.key}>
                      <div className="flex items-center gap-1.5">
                        <Avatar name={row.name.replace(/^Dr\.\s*/, "")} size="sm" />
                        <span className="min-w-0 flex-1">
                          <FitText
                            className="font-normal leading-snug text-vteal-900"
                            maxSize={14}
                            minSize={9}
                            text={row.name}
                          />
                        </span>
                        <span className="shrink-0 whitespace-nowrap text-[14px] font-normal tabular-nums text-vteal-900">
                          {formatMoney(row.total)} lei
                        </span>
                      </div>
                      <div className="mt-1">
                        <MeterBar percent={Math.round((row.total / maxDoctorTotal) * 100)} tone="#0F8F86" />
                      </div>
                    </div>
                  ))
                )}
              </div>
            </SurfaceCard>
          </div>

          {/* Insight */}
          <div className="mt-2.5 px-4 lg:px-6">
            <button
              className="w-full rounded-[20px] border border-vteal-200 bg-vteal-100/70 px-3 py-3 text-left transition active:scale-[0.995]"
              onClick={() => navigate("/finante")}
              type="button"
            >
              <span className="flex items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[14px] bg-white text-vteal-700">
                  <TrendingUp className="h-4 w-4" strokeWidth={2} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-normal text-vteal-900">Insight</span>
                  <span className="mt-0.5 block text-[14px] leading-snug text-gunmetal/70">{insightText}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-vteal-500" strokeWidth={2.2} />
              </span>
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="mt-3 flex items-center justify-between gap-2 px-4 lg:px-6">
            <h2 className="whitespace-nowrap text-[16px] font-medium tracking-[-0.015em] text-ink">{listTitle}</h2>
            <span className="whitespace-nowrap text-[14px] font-normal text-vteal-700">
              {formatMoney(kpis.incasari.value)} lei
            </span>
          </div>

          <div className="mt-2.5 px-4 lg:px-6">
            {listRows.length === 0 ? (
              <div className="rounded-[20px] border border-cloud/70 bg-white px-4 py-6 text-center">
                <p className="text-[14px] font-medium text-ink">Nimic de raportat</p>
                <p className="mt-1 text-[14px] text-subdued">
                  Nu există încasări înregistrate pentru {window.label.toLowerCase()}.
                </p>
              </div>
            ) : (
              <CardList>
                {listRows.map((row, index) => {
                  const rowDelta = percentDelta(row.total, row.previous);

                  return (
                    <div className={index === 0 ? "" : "border-t border-vteal-100"} key={row.key}>
                      <ListRow
                        leading={
                          tab === "medici" ? (
                            <Avatar name={row.name.replace(/^Dr\.\s*/, "")} />
                          ) : (
                            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-vteal-100 text-vteal-800">
                              {tab === "specialitati" ? (
                                <Stethoscope className="h-4 w-4" strokeWidth={1.9} />
                              ) : (
                                <MapPin className="h-4 w-4" strokeWidth={1.9} />
                              )}
                            </span>
                          )
                        }
                        subtitle={row.subtitle}
                        title={row.name}
                        trailing={
                          <span className="flex shrink-0 flex-col items-end gap-0.5">
                            <span className="whitespace-nowrap text-[14px] font-normal tabular-nums text-vteal-900">
                              {formatMoney(row.total)}
                            </span>
                            <span className="whitespace-nowrap text-[14px] font-normal text-subdued">
                              {row.count} programări
                            </span>
                            {rowDelta === null ? null : (
                              <span
                                className={`inline-flex items-center gap-0.5 whitespace-nowrap text-[14px] font-normal ${
                                  rowDelta >= 0 ? "text-[#0E8F6C]" : "text-bad"
                                }`}
                              >
                                <ArrowUpRight
                                  className={`h-3 w-3 ${rowDelta >= 0 ? "" : "rotate-90"}`}
                                  strokeWidth={2.2}
                                />
                                {rowDelta > 0 ? "+" : ""}
                                {rowDelta}%
                              </span>
                            )}
                          </span>
                        }
                      />
                      <div className="px-4 pb-2.5">
                        <MeterBar percent={Math.round((row.total / maxRowTotal) * 100)} tone="#19D6A1" />
                      </div>
                    </div>
                  );
                })}
              </CardList>
            )}
          </div>

          <p className="mt-2 px-5 text-[14px] leading-snug text-subdued">
            Încasări reale din programări · {window.label} · {selectedLocationName}. Variația este calculată față de{""}
            {window.previousLabel}.
          </p>
        </>
      )}
    </div>
  );
};
