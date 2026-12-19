import { useQuery } from "@tanstack/react-query";
import { useMobileMenu } from "../../layouts/mobile-menu.context";
import { ArrowUpRight, ChevronDown, Download, MapPin, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import { useAuth } from "../../auth/auth-context";
import { listAppointments } from "../appointments/appointments.api";
import type { AppointmentListItem } from "../appointments/appointments.types";
import { listDoctors } from "../doctors/doctors.api";
import { listClinicLocations } from "../clinic-locations/clinic-locations.api";
import {
  Avatar,
  CardList,
  FitText,
  GradientHeader,
  HeaderSelect,
  ListRow,
  MeterBar,
  OverlapCard,
} from "../../shared/ui/mobile-kit";
import { FinanceTabBar } from "./finance-tab-bar";
import { SelectPopup, useSelectPopup } from "../../shared/ui/select";
import type { SelectOption } from "../../shared/ui/select";
import { PeriodNav, addDays, periodWindow, shiftAncora, startOfDay } from "../../shared/ui/period-nav";
import type { PeriodMode } from "../../shared/ui/period-nav";
// MED-TZ-003: ora României peste tot.
import { roDateKey } from "../../shared/time/ro-time";
/** * MED-UI-010, ecranul 6 din mockup: Finanțe — încasări totale cu variație, * grafic pe zile (linie + arie), donut pe categorii, tablouri de analiză * (medic / specialitate / locație / metodă de plată) și export CSV. */ const formatMoney =
  (value: number): string => new Intl.NumberFormat("ro-RO", { maximumFractionDigits: 0 }).format(value);
const compactMoney = (value: number): string =>
  value >= 1000 ? `${Math.round(value / 100) / 10}k` : String(Math.round(value));
/** Tab-urile de analiza de sub grafic. */ type Tab = "medic" | "specialitate" | "locatie" | "metoda";
const TABS: ReadonlyArray<{ value: Tab; label: string }> = [
  { value: "medic", label: "Pe medic" },
  { value: "specialitate", label: "Pe specialitate" },
  { value: "locatie", label: "Pe locație" },
  { value: "metoda", label: "Metodă plată" },
];
interface GroupRow {
  key: string;
  name: string;
  subtitle: string;
  total: number;
  previous: number;
  count: number;
}
const CATEGORY_COLORS: readonly string[] = ["#0B3B3B", "#1D8C86", "#7FD3C8", "#B9C6C4", "#E39B2E"];
const METHOD_SEGMENTS: ReadonlyArray<{ key: "cash" | "card" | "transfer"; label: string; color: string }> = [
  { key: "cash", label: "Numerar", color: "#0B3B3B" },
  { key: "card", label: "Card", color: "#1D8C86" },
  { key: "transfer", label: "Transfer", color: "#7FD3C8" },
];
/** MED-UX-087: chip-ul de grupare deschide lista valorilor lui (medic / specialitate / locatie / metoda). */
const ChipSelect = ({
  active,
  label,
  onOpen,
  onSelect,
  options,
  value,
}: {
  active: boolean;
  label: string;
  onOpen: () => void;
  onSelect: (next: string) => void;
  options: ReadonlyArray<SelectOption>;
  value: string;
}): JSX.Element => {
  const { close, listRef, open, position, toggle, triggerRef } = useSelectPopup();
  const ales = options.find((option) => option.value === value && option.value !== "");
  const text = ales?.label ?? label;

  return (
    <>
      <button
        aria-expanded={open}
        aria-haspopup="listbox"
        className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3 py-1.5 text-[14px] font-normal transition ${
          active ? "bg-vteal-800 text-white" : "border border-cloud bg-white text-gunmetal/70"
        }`}
        onClick={() => {
          onOpen();
          toggle();
        }}
        ref={triggerRef}
        type="button"
      >
        <span className="max-w-[170px] truncate">{text}</span>
        <ChevronDown className="h-3 w-3 shrink-0 opacity-70" strokeWidth={2.2} />
      </button>
      <SelectPopup
        listRef={listRef}
        onSelect={(next) => {
          onSelect(next);
          close();
        }}
        options={options}
        position={open ? position : null}
        value={value}
      />
    </>
  );
};

export const FinantePage = (): JSX.Element => {
  const { openMobileMenu } = useMobileMenu();
  const { session } = useAuth();
  const [tab, setTab] = useState<Tab>("medic");
  const [filtre, setFiltre] = useState<Record<Tab, string | null>>({
    medic: null,
    specialitate: null,
    locatie: null,
    metoda: null,
  });
  const [periodMode, setPeriodMode] = useState<PeriodMode>("luna");
  const [ancora, setAncora] = useState<Date>(() => startOfDay(new Date()));
  const [locationId, setLocationId] = useState<number | "all">("all");
  const window = useMemo(() => periodWindow(periodMode, ancora), [periodMode, ancora]);
  const clinicName = session?.clinic.display_name ?? "Clinica";
  const previousWindow = useMemo(() => {
    const span = window.to.getTime() - window.from.getTime();
    return { from: new Date(window.from.getTime() - span), to: window.from };
  }, [window]);
  const load = async (from: Date, to: Date): Promise<AppointmentListItem[]> => {
    const response = await listAppointments({
      page: 1,
      page_size: 300,
      start_date_time_from: from.toISOString(),
      start_date_time_to: to.toISOString(),
      ...(locationId === "all" ? {} : { location_id: locationId }),
      sort_by: "start_date_time",
      sort_direction: "asc",
    });
    return response.items;
  };
  const currentQuery = useQuery({
    queryKey: ["finante-curent", periodMode, locationId, window.from.toISOString()],
    queryFn: () => load(window.from, window.to),
    staleTime: 2 * 60_000,
  });
  const previousQuery = useQuery({
    queryKey: ["finante-anterior", periodMode, locationId, previousWindow.from.toISOString()],
    queryFn: () => load(previousWindow.from, previousWindow.to),
    staleTime: 10 * 60_000,
  });
  const doctorsQuery = useQuery({
    queryKey: ["finante-doctori"],
    queryFn: () => listDoctors({ page: 1, page_size: 300, sort_by: "doctor_display_name", sort_direction: "asc" }),
    staleTime: 10 * 60_000,
  });
  const locationsQuery = useQuery({
    queryKey: ["finante-locatii"],
    queryFn: listClinicLocations,
    staleTime: 10 * 60_000,
  });
  const current = useMemo(
    () => (currentQuery.data ?? []).filter((item) => item.appointment_status !== "Anulată"),
    [currentQuery.data],
  );
  const previous = useMemo(
    () => (previousQuery.data ?? []).filter((item) => item.appointment_status !== "Anulată"),
    [previousQuery.data],
  );
  const locations = locationsQuery.data ?? [];
  const specialtyOf = useMemo(() => {
    const map = new Map<number, string>();
    for (const doctor of doctorsQuery.data?.items ?? []) {
      map.set(doctor.doctor_id, doctor.specialization_display_name ?? "Fără specialitate");
    }
    return map;
  }, [doctorsQuery.data]);
  const paidOf = (item: AppointmentListItem): number => Number(item.paid_total ?? 0);
  const totals = useMemo(() => {
    const sum = (items: AppointmentListItem[]) => ({
      cash: items.reduce((acc, item) => acc + Number(item.paid_cash ?? 0), 0),
      card: items.reduce((acc, item) => acc + Number(item.paid_card ?? 0), 0),
      transfer: items.reduce((acc, item) => acc + Number(item.paid_transfer ?? 0), 0),
      total: items.reduce((acc, item) => acc + paidOf(item), 0),
    });
    return { current: sum(current), previous: sum(previous) };
  }, [current, previous]);
  const delta =
    totals.previous.total > 0
      ? Math.round(((totals.current.total - totals.previous.total) / totals.previous.total) * 100)
      : null;
  /** Seria zilnica din intervalul selectat (pentru graficul linie + arie). */ const series = useMemo(() => {
    const days: { date: Date; value: number }[] = [];
    const cursor = new Date(window.from);
    while (cursor < window.to && days.length < 62) {
      days.push({ date: new Date(cursor), value: 0 });
      cursor.setDate(cursor.getDate() + 1);
    }
    for (const item of current) {
      const stamp = startOfDay(new Date(item.paid_at ?? item.start_date_time));
      const bucket = days.find((day) => day.date.getTime() === stamp.getTime());
      if (bucket !== undefined) {
        bucket.value += paidOf(item);
      }
    }
    return days;
  }, [current, window]);
  const maxSeries = Math.max(...series.map((day) => day.value), 1);
  const hasValues = series.some((day) => day.value > 0);
  /** Axa verticala se rotunjeste la o valoare"rotunda"ca etichetele sa fie lizibile. */ const axisMax = useMemo(() => {
    if (!hasValues) {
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
  }, [maxSeries, hasValues]);
  const axisTicks = useMemo(() => {
    if (series.length === 0) {
      return [];
    }
    if (series.length <= 4) {
      return series;
    }
    const indexes = [
      0,
      Math.round((series.length - 1) / 3),
      Math.round(((series.length - 1) * 2) / 3),
      series.length - 1,
    ];
    return [...new Set(indexes)].map((index) => series[index]);
  }, [series]);
  /** Donut pe categorii: specialitatea medicului, singura dimensiune reală din date. */ const categories =
    useMemo(() => {
      const map = new Map<string, number>();
      for (const item of current) {
        const specialty = specialtyOf.get(item.doctor_id) ?? "Fără specialitate";
        map.set(specialty, (map.get(specialty) ?? 0) + paidOf(item));
      }
      const rows = [...map.entries()]
        .map(([name, value]) => ({ name, value }))
        .filter((row) => row.value > 0)
        .sort((left, right) => right.value - left.value);
      const top = rows.slice(0, 4);
      const rest = rows.slice(4).reduce((sum, row) => sum + row.value, 0);
      if (rest > 0) {
        top.push({ name: "Alte specialități", value: rest });
      }
      return top.map((row, index) => ({
        ...row,
        color: CATEGORY_COLORS[index % CATEGORY_COLORS.length],
        percent: totals.current.total > 0 ? Math.round((row.value / totals.current.total) * 100) : 0,
      }));
    }, [current, specialtyOf, totals]);
  const methods = METHOD_SEGMENTS.map((segment) => ({
    ...segment,
    value: totals.current[segment.key],
    percent: totals.current.total > 0 ? Math.round((totals.current[segment.key] / totals.current.total) * 100) : 0,
  }));
  const groupBy = (
    keyOf: (item: AppointmentListItem) => { key: string; name: string; subtitle: string },
  ): GroupRow[] => {
    const map = new Map<string, GroupRow>();
    for (const item of current) {
      const key = keyOf(item);
      const existing = map.get(key.key) ?? { ...key, total: 0, previous: 0, count: 0 };
      existing.total += paidOf(item);
      existing.count += 1;
      map.set(key.key, existing);
    }
    for (const item of previous) {
      const key = keyOf(item);
      const existing = map.get(key.key);
      if (existing !== undefined) {
        existing.previous += paidOf(item);
      }
    }
    return [...map.values()].sort((left, right) => right.total - left.total);
  };
  const rows = useMemo(() => {
    if (tab === "specialitate") {
      return groupBy((item) => {
        const specialty = specialtyOf.get(item.doctor_id) ?? "Fără specialitate";
        return { key: specialty, name: specialty, subtitle: "Specialitate" };
      }).filter((row) => row.total > 0);
    }
    if (tab === "locatie") {
      return groupBy((item) => ({
        key: String(item.location_id ?? "none"),
        name: item.location_name ?? "Fără locație",
        subtitle: item.location_city ?? "Locație",
      })).filter((row) => row.total > 0);
    }
    if (tab === "metoda") {
      return METHOD_SEGMENTS.filter((segment) => totals.current[segment.key] > 0).map((segment) => ({
        key: segment.key,
        name: segment.label,
        subtitle: "Metodă de plată",
        total: totals.current[segment.key],
        previous: totals.previous[segment.key],
        count: current.filter((item) => Number(item[`paid_${segment.key}` as const] ?? 0) > 0).length,
      }));
    }
    return groupBy((item) => ({
      key: String(item.doctor_id),
      name: `Dr. ${item.doctor_display_name}`,
      subtitle: specialtyOf.get(item.doctor_id) ?? "—",
    })).filter((row) => row.total > 0);
  }, [tab, current, previous, specialtyOf, totals, filtre]);

  const filtru = filtre[tab];
  const rowsFiltrate = filtru === null ? rows : rows.filter((row) => row.key === filtru);
  /** Valorile pe care se poate filtra in fiecare grupare ("" = fara filtrare). */
  const optiuniFiltru = useMemo<Record<Tab, SelectOption[]>>(() => {
    const medici = new Map<string, string>();
    const specialitati = new Set<string>();
    const locatii = new Map<string, string>();

    for (const item of current) {
      medici.set(String(item.doctor_id), `Dr. ${item.doctor_display_name}`);
      specialitati.add(specialtyOf.get(item.doctor_id) ?? "Fără specialitate");
      locatii.set(String(item.location_id ?? "none"), item.location_name ?? "Fără locație");
    }

    return {
      medic: [
        { value: "", label: "Toți medicii" },
        ...[...medici]
          .sort((left, right) => left[1].localeCompare(right[1], "ro"))
          .map(([value, label]) => ({ value, label })),
      ],
      specialitate: [
        { value: "", label: "Toate specialitățile" },
        ...[...specialitati]
          .sort((left, right) => left.localeCompare(right, "ro"))
          .map((value) => ({ value, label: value })),
      ],
      locatie: [
        { value: "", label: "Toate locațiile" },
        ...[...locatii]
          .sort((left, right) => left[1].localeCompare(right[1], "ro"))
          .map(([value, label]) => ({ value, label })),
      ],
      metoda: [
        { value: "", label: "Toate metodele" },
        ...METHOD_SEGMENTS.map((segment) => ({ value: segment.key, label: segment.label })),
      ],
    };
  }, [current, specialtyOf]);

  const exportCsv = (): void => {
    const header = "Nume,Detaliu,Incasat (lei),Programari,Perioada anterioara (lei)";
    const lines = rowsFiltrate.map((row) =>
      [row.name, row.subtitle, String(Math.round(row.total)), String(row.count), String(Math.round(row.previous))].join(
        ",",
      ),
    );
    const blob = new Blob([[header, ...lines].join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `finante-${roDateKey(window.from)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };
  const maxRowTotal = Math.max(...rowsFiltrate.map((row) => row.total), 1);
  const toCollect = current.reduce(
    (sum, item) => sum + Math.max(0, Number(item.services_total ?? 0) - Number(item.paid_total ?? 0)),
    0,
  );
  const paidConsultations = current.filter((item) => paidOf(item) > 0).length;
  const circumference = 2 * Math.PI * 42;
  const dotStep = series.length > 1 ? 300 / (series.length - 1) : 0;
  const selectedLocationName =
    locationId === "all"
      ? "Toate locațiile"
      : (locations.find((l) => l.location_id === locationId)?.name ?? "Toate locațiile");
  let donutOffset = 0;
  return (
    <div className="mx-auto min-h-screen w-full max-w-[720px] bg-app pb-28 lg:max-w-none lg:pb-8">
      {" "}
      <GradientHeader
        onMenu={openMobileMenu}
        eyebrow={clinicName}
        title="Finanțe"
        subtitle="Bani: încasări, restanțe și metoda de plată"
        action={
          <button
            aria-label="Export raport"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/25 bg-white/15 transition active:bg-white/25"
            onClick={exportCsv}
            title="Export CSV"
            type="button"
          >
            {" "}
            <Download className="h-4 w-4" strokeWidth={1.9} />{" "}
          </button>
        }
      >
        {" "}
        <div className="mt-3">
          {" "}
          <HeaderSelect
            ariaLabel="Locație"
            icon={<MapPin className="h-3 w-3 shrink-0" strokeWidth={2} />}
            onChange={(next) => {
              setLocationId(next === "all" ? "all" : Number(next));
            }}
            options={[
              { value: "all", label: "Toate locațiile" },
              ...locations.map((location) => ({ value: String(location.location_id), label: location.name })),
            ]}
            value={locationId === "all" ? "all" : String(locationId)}
          />{" "}
        </div>{" "}
        <PeriodNav
          ancora={ancora}
          label={window.label}
          mode={periodMode}
          onAncoraChange={setAncora}
          onModeChange={setPeriodMode}
          trailing={`${current.length} ${current.length === 1 ? "programare" : "programări"}`}
        />{" "}
      </GradientHeader>{" "}
      <FinanceTabBar />{" "}
      <div className="relative z-10 mt-3 px-4 lg:px-6">
        {" "}
        <OverlapCard>
          {" "}
          <div className="flex items-start justify-between">
            {" "}
            <div className="min-w-0 flex-1">
              {" "}
              <p className="text-[14px] font-normal uppercase tracking-[0.14em] text-subdued">Încasări totale</p>{" "}
              <p className="mt-1 whitespace-nowrap text-[30px] font-medium leading-none tracking-[-0.04em] text-vteal-900">
                {" "}
                {formatMoney(totals.current.total)}{" "}
                <span className="ml-1 text-[14px] font-normal text-subdued">lei</span>{" "}
              </p>{" "}
              {delta === null ? (
                <p className="mt-1.5 text-[14px] font-normal text-subdued">Fără încasări în perioada anterioară</p>
              ) : (
                <p
                  className={`mt-1.5 flex items-center gap-1 whitespace-nowrap text-[14px] font-normal ${delta >= 0 ? "text-[#0E8F6C]" : "text-bad"}`}
                >
                  {" "}
                  <ArrowUpRight className={`h-3.5 w-3.5 ${delta >= 0 ? "" : "rotate-90"}`} strokeWidth={2.2} />{" "}
                  {delta > 0 ? "+" : ""} {delta}% față de perioada anterioară{" "}
                </p>
              )}{" "}
            </div>{" "}
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-vteal-100 text-vteal-700">
              {" "}
              <Wallet className="h-5 w-5" strokeWidth={1.8} />{" "}
            </span>{" "}
          </div>{" "}
          {/* grafic linie + arie, cu valori pe axa verticala si zile pe axa orizontala */}{" "}
          <div className="mt-3 flex gap-1.5">
            {" "}
            <div className="flex w-[26px] shrink-0 flex-col justify-between py-[2px] text-right">
              {" "}
              {[1, 0.66, 0.33, 0].map((ratio) => (
                <span className="text-[14px] font-normal leading-none text-subdued" key={ratio}>
                  {" "}
                  {hasValues ? compactMoney(axisMax * ratio) : ratio === 0 ? "0" : ""}{" "}
                </span>
              ))}{" "}
            </div>{" "}
            <div className="min-w-0 flex-1">
              {" "}
              <svg className="w-full" height={74} preserveAspectRatio="none" viewBox="0 0 300 74">
                {" "}
                <defs>
                  {" "}
                  <linearGradient id="finante-area" x1="0" x2="0" y1="0" y2="1">
                    {" "}
                    <stop offset="0%" stopColor="#19D6A1" stopOpacity="0.42" />{" "}
                    <stop offset="100%" stopColor="#19D6A1" stopOpacity="0.02" />{" "}
                  </linearGradient>{" "}
                </defs>{" "}
                {[0.02, 0.33, 0.66, 0.98].map((ratio) => (
                  <line key={ratio} stroke="#EAF2F1" strokeWidth="1" x1="0" x2="300" y1={74 * ratio} y2={74 * ratio} />
                ))}{" "}
                {series.length > 0 && hasValues ? (
                  <>
                    {" "}
                    <path
                      d={`M${series
                        .map((day, index) => {
                          const y = 68 - (day.value / axisMax) * 60;
                          return `${(index * dotStep).toFixed(1)},${y.toFixed(1)}`;
                        })
                        .join("L")} L300,74 L0,74 Z`}
                      fill="url(#finante-area)"
                    />{" "}
                    <path
                      d={`M${series
                        .map((day, index) => {
                          const y = 68 - (day.value / axisMax) * 60;
                          return `${(index * dotStep).toFixed(1)},${y.toFixed(1)}`;
                        })
                        .join("L")}`}
                      fill="none"
                      stroke="#0E8F6C"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2.2"
                    />{" "}
                    {series.map((day, index) =>
                      day.value > 0 ? (
                        <circle
                          cx={(index * dotStep).toFixed(1)}
                          cy={(68 - (day.value / axisMax) * 60).toFixed(1)}
                          fill="#0E8F6C"
                          key={day.date.toISOString()}
                          r="2"
                        />
                      ) : null,
                    )}{" "}
                  </>
                ) : null}{" "}
              </svg>{" "}
              <div className="mt-0.5 flex justify-between">
                {" "}
                {axisTicks
                  .filter((day) => day !== undefined)
                  .map((day, index) => (
                    <span
                      className="whitespace-nowrap text-[14px] font-normal text-subdued"
                      key={`${day.date.toISOString()}-${index}`}
                    >
                      {" "}
                      {day.date.getDate()} {""}{" "}
                      {new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", month: "2-digit" }).format(day.date)}{" "}
                    </span>
                  ))}{" "}
              </div>{" "}
            </div>{" "}
          </div>{" "}
          <div className="mt-2.5 grid grid-cols-2 gap-2">
            {" "}
            <div className="rounded-[14px] bg-cloud/50 px-2.5 py-2">
              {" "}
              <p className="whitespace-nowrap text-[14px] font-normal leading-none text-vteal-900">
                {" "}
                {paidConsultations}{" "}
              </p>{" "}
              <span className="mt-1 block">
                {" "}
                <FitText
                  className="font-normal uppercase tracking-[0.05em] text-subdued"
                  maxSize={14}
                  minSize={9}
                  text="Consultații încasate"
                />{" "}
              </span>{" "}
            </div>{" "}
            <div className="rounded-[14px] bg-cloud/50 px-2.5 py-2">
              {" "}
              <p className="whitespace-nowrap text-[14px] font-normal leading-none text-vteal-900">
                {" "}
                {formatMoney(toCollect)} lei{" "}
              </p>{" "}
              <span className="mt-1 block">
                {" "}
                <FitText
                  className="font-normal uppercase tracking-[0.05em] text-subdued"
                  maxSize={14}
                  minSize={9}
                  text="De încasat"
                />{" "}
              </span>{" "}
            </div>{" "}
          </div>{" "}
        </OverlapCard>{" "}
      </div>{" "}
      <div className="mt-3 px-4 lg:px-6">
        {" "}
        <OverlapCard className="p-3.5">
          {" "}
          <div className="flex items-baseline justify-between">
            {" "}
            <p className="text-[14px] font-normal text-vteal-900">Încasări pe categorii</p>{" "}
            <span className="whitespace-nowrap text-[14px] font-normal text-vteal-700">
              {" "}
              {formatMoney(totals.current.total)} lei{" "}
            </span>{" "}
          </div>{" "}
          <div className="mt-2.5 flex items-center gap-3">
            {" "}
            <div className="relative h-[104px] w-[104px] shrink-0">
              {" "}
              <svg className="h-full w-full -rotate-90" viewBox="0 0 100 100">
                {" "}
                <circle cx="50" cy="50" fill="none" r="42" stroke="#EAF2F1" strokeWidth="12" />{" "}
                {categories.map((category) => {
                  const length = (category.percent / 100) * circumference;
                  const node = (
                    <circle
                      cx="50"
                      cy="50"
                      fill="none"
                      key={category.name}
                      r="42"
                      stroke={category.color}
                      strokeDasharray={`${length} ${circumference - length}`}
                      strokeDashoffset={-donutOffset}
                      strokeWidth="12"
                    />
                  );
                  donutOffset += length;
                  return node;
                })}{" "}
              </svg>{" "}
              <span className="absolute inset-0 grid place-items-center">
                {" "}
                <span className="block text-center">
                  {" "}
                  <span className="block text-[14px] font-normal leading-none text-vteal-900">
                    {" "}
                    {compactMoney(totals.current.total)}{" "}
                  </span>{" "}
                  <span className="mt-0.5 block text-[14px] font-normal uppercase tracking-[0.08em] text-subdued">
                    {" "}
                    lei{" "}
                  </span>{" "}
                </span>{" "}
              </span>{" "}
            </div>{" "}
            <div className="min-w-0 flex-1 space-y-1.5">
              {" "}
              {categories.length === 0 ? (
                <span className="text-[14px] font-normal text-subdued">Nicio încasare în perioada selectată.</span>
              ) : (
                categories.map((category) => (
                  <div className="flex items-center gap-1.5" key={category.name}>
                    {" "}
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: category.color }} />{" "}
                    <span className="min-w-0 flex-1">
                      {" "}
                      <FitText
                        className="font-normal leading-snug text-vteal-900"
                        maxSize={14}
                        minSize={9}
                        text={category.name}
                      />{" "}
                    </span>{" "}
                    <span className="shrink-0 whitespace-nowrap text-[14px] font-normal text-subdued">
                      {" "}
                      {formatMoney(category.value)}{" "}
                    </span>{" "}
                    <span className="hidden w-7 shrink-0 text-right text-[14px] font-normal text-vteal-500 min-[360px]:block">
                      {" "}
                      {category.percent}%{" "}
                    </span>{" "}
                  </div>
                ))
              )}{" "}
            </div>{" "}
          </div>{" "}
          <p className="mt-2 text-[14px] leading-snug text-subdued">
            {" "}
            Categoriile sunt specialitățile medicilor; aplicația nu are încă o clasificare pe tip de serviciu.{" "}
          </p>{" "}
        </OverlapCard>{" "}
      </div>{" "}
      <div className="mt-3 px-4 lg:px-6">
        {" "}
        <div className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {" "}
          {TABS.map((option) => (
            <ChipSelect
              active={tab === option.value}
              key={option.value}
              label={option.label}
              onOpen={() => setTab(option.value)}
              onSelect={(next) => {
                setTab(option.value);
                setFiltre((curent) => ({ ...curent, [option.value]: next === "" ? null : next }));
              }}
              options={optiuniFiltru[option.value]}
              value={filtre[option.value] ?? ""}
            />
          ))}{" "}
        </div>{" "}
        <div className="mt-2">
          {" "}
          {currentQuery.isPending ? (
            <CardList>
              {" "}
              <ListRow subtitle="Se calculează…" title="Încărcare" />{" "}
            </CardList>
          ) : rowsFiltrate.length === 0 ? (
            <CardList>
              {" "}
              <ListRow
                subtitle={filtru === null ? `Nicio încasare · ${window.label}` : "Alege altă valoare din listă."}
                title={filtru === null ? "Nimic de raportat" : "Nimic pentru filtrarea aleasă"}
              />{" "}
            </CardList>
          ) : (
            <CardList>
              {" "}
              {rowsFiltrate.map((row, index) => {
                const rowDelta =
                  row.previous > 0 ? Math.round(((row.total - row.previous) / row.previous) * 100) : null;
                return (
                  <div className={index === 0 ? "" : "border-t border-vteal-100"} key={row.key}>
                    {" "}
                    <ListRow
                      leading={<Avatar name={row.name.replace(/^Dr\.\s*/, "")} size="sm" />}
                      subtitle={row.subtitle}
                      title={row.name}
                      trailing={
                        <span className="flex shrink-0 flex-col items-end gap-0.5">
                          {" "}
                          <span className="whitespace-nowrap text-[14px] font-normal tabular-nums text-vteal-900">
                            {" "}
                            {formatMoney(row.total)}{" "}
                          </span>{" "}
                          {rowDelta === null ? (
                            <span className="whitespace-nowrap text-[14px] font-normal text-subdued">nou</span>
                          ) : (
                            <span
                              className={`whitespace-nowrap text-[14px] font-normal ${rowDelta >= 0 ? "text-[#0E8F6C]" : "text-bad"}`}
                            >
                              {" "}
                              {rowDelta > 0 ? "+" : ""} {rowDelta}%{" "}
                            </span>
                          )}{" "}
                        </span>
                      }
                    />{" "}
                    <div className="px-4 pb-2">
                      {" "}
                      <MeterBar percent={Math.round((row.total / maxRowTotal) * 100)} tone="#19D6A1" />{" "}
                    </div>{" "}
                  </div>
                );
              })}{" "}
            </CardList>
          )}{" "}
        </div>{" "}
        {(currentQuery.data ?? []).length >= 300 ? (
          <p className="mt-2 px-1 text-[14px] leading-snug text-subdued">
            {" "}
            Sumele se calculează pe primele 300 de programări din intervalul selectat.{" "}
          </p>
        ) : null}{" "}
        <div className="mt-2 grid grid-cols-3 gap-1.5">
          {" "}
          {methods.map((method) => (
            <div className="rounded-[14px] border border-cloud/60 bg-white px-2 py-1.5" key={method.key}>
              {" "}
              <span className="flex items-center gap-1">
                {" "}
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: method.color }} />{" "}
                <span className="min-w-0">
                  {" "}
                  <FitText
                    className="font-normal uppercase tracking-[0.05em] text-subdued"
                    maxSize={14}
                    minSize={9}
                    text={method.label}
                  />{" "}
                </span>{" "}
              </span>{" "}
              <p className="mt-1 whitespace-nowrap text-[14px] font-normal leading-none text-vteal-900">
                {" "}
                {formatMoney(method.value)}{" "}
              </p>{" "}
            </div>
          ))}{" "}
        </div>{" "}
      </div>{" "}
    </div>
  );
};
