import { useQuery } from "@tanstack/react-query";
import { useMobileMenu } from "../../layouts/mobile-menu.context";
import { Select } from "../../shared/ui/select";
import {
  CalendarCheck,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Info,
  Percent,
  Phone,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { listAppointments } from "../appointments/appointments.api";
import type { AppointmentListItem } from "../appointments/appointments.types";
import {
  Avatar,
  FilterChip,
  FitText,
  GRADIENT_ACCENT,
  GradientHeader,
  OverlapCard,
  Pill,
} from "../../shared/ui/mobile-kit";
import { listPatients } from "./patients.api";
import type { PatientListItem, PatientsListParams } from "./patients.types";
// MED-TZ-003: ora României peste tot.
import { roAddDays, roStartOfDay } from "../../shared/time/ro-time";

/**
 * MED-UI-010 / ECRAN 8 — Pacienți (mobil).
 * Antet Deep Teal, cautare server-side, taburi cu numaratori reali, 4 KPI
 * translucide, lista cu ultima vizita / urmatoarea programare si paginare.
 * Toate valorile vin din API-ul real: pacienții din /patients, activitatea
 * din /appointments (fereastra de 90 de zile in urma si 90 de zile inainte).
 */

type Tab = "all" | "new" | "active" | "inactive";
type SortKey = "visit" | "name" | "recent";

const PAGE_SIZE = 12;
/** Pacienții cu created_at in ultimele 30 de zile sunt"noi". */
const NEW_PATIENTS_DAYS = 30;
/** Retenția se calculeaza pe vizitele din ultimele 90 de zile. */
const ACTIVITY_WINDOW_DAYS = 90;
/** Serverul limiteaza page_size la 100; citim cel mult 4 pagini per fereastra. */
const MAX_ACTIVITY_PAGES = 4;

// MED-TZ-003: zilele se calculează în ora României, nu în fusul telefonului.
const startOfDay = (value: Date): Date => roStartOfDay(value);
const addDays = (value: Date, days: number): Date => roAddDays(value, days);

const numberFormat = new Intl.NumberFormat("ro-RO", { maximumFractionDigits: 0 });
const dayMonth = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", day: "2-digit", month: "2-digit" });
const dayMonthTime = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

const formatNumber = (value: number): string => numberFormat.format(value);

/** „azi” / „ieri” / „19.11” — fără an, ca în mockup. */
const relativeDayLabel = (isoDate: string, today: Date): string => {
  const date = startOfDay(new Date(isoDate));
  const days = Math.round((today.getTime() - date.getTime()) / 86_400_000);

  if (days === 0) {
    return "azi";
  }

  if (days === 1) {
    return "ieri";
  }

  // MED-DATE-001: `dayMonth` are acum luni numerice („19.11”), deci punctul nu se mai elimină.
  return dayMonth.format(date);
};

const percentTrend = (current: number, previous: number): { text: string; positive: boolean } | null => {
  if (previous <= 0) {
    return current > 0 ? { text: "nou", positive: true } : null;
  }

  const delta = Math.round(((current - previous) / previous) * 100);

  if (delta === 0) {
    return { text: "0%", positive: true };
  }

  return { text: `${delta > 0 ? "+" : ""}${delta}%`, positive: delta > 0 };
};

/** KPI compact din mockup: iconita, valoare, trend si eticheta pe doua randuri.
 * MED-UX-001: pe desktop valoarea si eticheta stau pe acelasi rand (tile pe o linie, inaltime
 * mica) - inainte tile-ul se intindea pe latime si rămânea mult spatiu gol. */
const PatientKpi = ({
  icon,
  label,
  value,
  trend,
  hint,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  trend?: { text: string; positive: boolean } | null;
  hint?: string;
}): JSX.Element => (
  <div
    className="rounded-[16px] border border-cloud/70 bg-white p-2 lg:flex lg:items-center lg:gap-3 lg:px-3 lg:py-2"
    title={hint}
  >
    <span className="flex items-center justify-between gap-1 text-subdued lg:order-2 lg:shrink-0">
      {icon}
      {hint === undefined ? null : <Info className="h-2.5 w-2.5 shrink-0 opacity-55" strokeWidth={2} />}
    </span>
    <p className="mt-1 whitespace-nowrap text-[18px] font-medium leading-none tracking-[-0.03em] text-vteal-900 lg:order-1 lg:mt-0 lg:text-[20px]">
      {value}
    </p>
    {trend === undefined || trend === null ? null : (
      <p
        className={`mt-0.5 text-[14px] font-normal lg:order-3 lg:mt-0 lg:ml-auto ${
          trend.positive ? "text-[#0E8F6C]" : "text-bad"
        }`}
      >
        {trend.text}
      </p>
    )}
    <p className="mt-0.5 text-[14px] font-normal uppercase leading-[1.15] tracking-[0.04em] text-gunmetal/55 lg:order-2 lg:mt-0 lg:text-[14px]">
      {label}
    </p>
  </div>
);

export const PatientsMobilePage = (): JSX.Element => {
  const { openMobileMenu } = useMobileMenu();
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>("all");
  const [sortKey, setSortKey] = useState<SortKey>("visit");
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedTerm, setDebouncedTerm] = useState("");
  const [page, setPage] = useState(1);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [onlyUpcoming, setOnlyUpcoming] = useState(false);
  const [onlyWithoutVisit, setOnlyWithoutVisit] = useState(false);

  const today = useMemo(() => startOfDay(new Date()), []);
  const historyStart = useMemo(() => addDays(today, -ACTIVITY_WINDOW_DAYS), [today]);
  const futureEnd = useMemo(() => addDays(today, ACTIVITY_WINDOW_DAYS), [today]);

  /** MED-SCALE-001: serverul caută deja după nume, telefon sau CNP. */
  useEffect(() => {
    const timeout = window.setTimeout(() => setDebouncedTerm(searchTerm.trim()), 320);

    return () => window.clearTimeout(timeout);
  }, [searchTerm]);

  useEffect(() => {
    setPage(1);
  }, [tab, debouncedTerm, sortKey]);

  const serverSortBy: NonNullable<PatientsListParams["sort_by"]> =
    sortKey === "name" ? "patient_display_name" : sortKey === "recent" || tab === "new" ? "created_at" : "patient_id";
  const serverSortDirection: "asc" | "desc" = serverSortBy === "created_at" ? "desc" : "asc";

  const listParams: PatientsListParams = {
    page,
    page_size: PAGE_SIZE,
    search: debouncedTerm === "" ? undefined : debouncedTerm,
    is_active: tab === "active" ? true : tab === "inactive" ? false : undefined,
    sort_by: serverSortBy,
    sort_direction: serverSortDirection,
  };

  const patientsQuery = useQuery({
    queryKey: ["pacienti-mobile", listParams],
    queryFn: () => listPatients(listParams),
    staleTime: 30_000,
  });

  /** Numaratorii din taburi si KPI: totaluri reale de clinica, independente de filtrele locale. */
  const countsQuery = useQuery({
    queryKey: ["pacienti-mobile-counts"],
    queryFn: async () => {
      const [allPatients, activePatients, inactivePatients, recentPatients] = await Promise.all([
        listPatients({ page: 1, page_size: 1 }),
        listPatients({ page: 1, page_size: 1, is_active: true }),
        listPatients({ page: 1, page_size: 1, is_active: false }),
        listPatients({ page: 1, page_size: 100, sort_by: "created_at", sort_direction: "desc" }),
      ]);

      return {
        all: allPatients.total_count,
        active: activePatients.total_count,
        inactive: inactivePatients.total_count,
        recent: recentPatients.items,
      };
    },
    staleTime: 5 * 60_000,
  });

  /** Fereastra de activitate: page_size este plafonat la 100 de server, deci paginam controlat. */
  const loadActivityWindow = async (from: Date, to: Date): Promise<AppointmentListItem[]> => {
    const collected: AppointmentListItem[] = [];

    for (let nextPage = 1; nextPage <= MAX_ACTIVITY_PAGES; nextPage += 1) {
      const response = await listAppointments({
        page: nextPage,
        page_size: 100,
        start_date_time_from: from.toISOString(),
        start_date_time_to: to.toISOString(),
        sort_by: "start_date_time",
        sort_direction: "desc",
      });

      collected.push(...response.items);

      if (response.items.length === 0 || collected.length >= response.total_count) {
        break;
      }
    }

    return collected;
  };

  const historyQuery = useQuery({
    queryKey: ["pacienti-mobile-istoric", historyStart.toISOString(), today.toISOString()],
    queryFn: () => loadActivityWindow(historyStart, today),
    staleTime: 5 * 60_000,
  });

  const upcomingQuery = useQuery({
    queryKey: ["pacienti-mobile-viitor", today.toISOString(), futureEnd.toISOString()],
    queryFn: () => loadActivityWindow(today, futureEnd),
    staleTime: 5 * 60_000,
  });

  const lastVisitByPatient = useMemo(() => {
    const map = new Map<number, string>();

    for (const appointment of historyQuery.data ?? []) {
      if (appointment.appointment_status === "Anulată") {
        continue;
      }

      const current = map.get(appointment.patient_id);

      if (current === undefined || new Date(appointment.start_date_time).getTime() > new Date(current).getTime()) {
        map.set(appointment.patient_id, appointment.start_date_time);
      }
    }

    return map;
  }, [historyQuery.data]);

  const nextVisitByPatient = useMemo(() => {
    const map = new Map<number, string>();

    for (const appointment of upcomingQuery.data ?? []) {
      if (appointment.appointment_status === "Anulată") {
        continue;
      }

      const current = map.get(appointment.patient_id);

      if (current === undefined || new Date(appointment.start_date_time).getTime() < new Date(current).getTime()) {
        map.set(appointment.patient_id, appointment.start_date_time);
      }
    }

    return map;
  }, [upcomingQuery.data]);

  const totalPatients = countsQuery.data?.all ?? 0;
  const newPatients = useMemo(() => {
    const items = countsQuery.data?.recent ?? [];
    const cutoff = addDays(today, -NEW_PATIENTS_DAYS).getTime();
    const previousCutoff = addDays(today, -NEW_PATIENTS_DAYS * 2).getTime();
    let current = 0;
    let previous = 0;

    for (const item of items) {
      const createdAt = new Date(item.created_at).getTime();

      if (createdAt >= cutoff) {
        current += 1;
      } else if (createdAt >= previousCutoff) {
        previous += 1;
      }
    }

    return { current, previous };
  }, [countsQuery.data, today]);

  const retentionRate =
    totalPatients === 0 ? 0 : Math.min(100, Math.round((lastVisitByPatient.size / totalPatients) * 100));

  const hasQuickFilter = onlyUpcoming || onlyWithoutVisit;
  const isSearching = debouncedTerm !== "" || tab !== "all" || hasQuickFilter;

  const visibleItems = useMemo(() => {
    const items = patientsQuery.data?.items ?? [];
    const filtered = items.filter((patient) => {
      if (onlyUpcoming && !nextVisitByPatient.has(patient.patient_id)) {
        return false;
      }

      if (onlyWithoutVisit && lastVisitByPatient.has(patient.patient_id)) {
        return false;
      }

      return true;
    });

    if (sortKey !== "visit") {
      return filtered;
    }

    /* Serverul nu expune inca ultima vizita, deci sortam pagina curenta dupa activitate. */
    return [...filtered].sort((left, right) => {
      const leftVisit = lastVisitByPatient.get(left.patient_id);
      const rightVisit = lastVisitByPatient.get(right.patient_id);

      if (leftVisit === undefined && rightVisit === undefined) {
        return left.patient_display_name.localeCompare(right.patient_display_name, "ro");
      }

      if (leftVisit === undefined) {
        return 1;
      }

      if (rightVisit === undefined) {
        return -1;
      }

      return new Date(rightVisit).getTime() - new Date(leftVisit).getTime();
    });
  }, [patientsQuery.data, sortKey, onlyUpcoming, onlyWithoutVisit, lastVisitByPatient, nextVisitByPatient]);

  const totalCount = patientsQuery.data?.total_count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  /** Dupa o filtrare server-side pagina poate ramane in afara intervalului. */
  useEffect(() => {
    if (patientsQuery.data !== undefined && page > totalPages) {
      setPage(totalPages);
    }
  }, [page, patientsQuery.data, totalPages]);

  const rangeFrom = totalCount === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const rangeTo = Math.min(page * PAGE_SIZE, totalCount);

  const resetFilters = (): void => {
    setSearchTerm("");
    setDebouncedTerm("");
    setTab("all");
    setOnlyUpcoming(false);
    setOnlyWithoutVisit(false);
    setPage(1);
  };

  const renderPatientRow = (patient: PatientListItem): JSX.Element => {
    const lastVisit = lastVisitByPatient.get(patient.patient_id);
    const nextVisit = nextVisitByPatient.get(patient.patient_id);

    return (
      <button
        className="flex w-full items-center gap-2.5 rounded-[20px] border border-cloud/70 bg-white px-3 py-2.5 text-left transition active:scale-[0.995]"
        key={patient.patient_id}
        onClick={() => navigate(`/pacienti/${patient.patient_id}`)}
        type="button"
      >
        <Avatar name={patient.patient_display_name} />

        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-medium leading-snug text-ink">
            {patient.patient_display_name}
          </span>
          <span className="mt-0.5 flex items-center gap-1 text-subdued">
            <Phone className="h-3 w-3 shrink-0" strokeWidth={1.9} />
            <span className="truncate text-[14px] font-normal tabular-nums text-gunmetal/70">
              {patient.phone_number}
            </span>
          </span>
        </span>

        <span className="w-[104px] shrink-0 text-right">
          <span className="flex items-center justify-end gap-1 text-[14px] font-normal uppercase tracking-[0.05em] text-subdued">
            <CalendarDays className="h-2.5 w-2.5" strokeWidth={2} />
            Ultima vizită
          </span>
          <span className="mt-0.5 block text-[14px] font-normal leading-tight text-gunmetal">
            {lastVisit === undefined ? "—" : relativeDayLabel(lastVisit, today)}
          </span>

          {nextVisit === undefined ? (
            patient.is_active ? null : (
              <span className="mt-1 inline-flex">
                <Pill label="Inactiv" />
              </span>
            )
          ) : (
            <span className="mt-1 inline-flex max-w-full rounded-full bg-vteal-100 px-1.5 py-[2px] text-[14px] font-normal text-vteal-800">
              <FitText maxSize={14} minSize={9} text={`Următoarea: ${dayMonthTime.format(new Date(nextVisit))}`} />
            </span>
          )}
        </span>

        <ChevronRight className="h-4 w-4 shrink-0 text-cloud" strokeWidth={2} />
      </button>
    );
  };

  /**
   * MED-UX-001: pe desktop lista devine tabel (o linie = un pacient, coloane aliniate).
   * Inainte erau carduri de mobil asezate pe 2 coloane: se vedeau ~6 pacienti, cu mult spatiu gol.
   */
  const renderPatientTableRow = (patient: PatientListItem): JSX.Element => {
    const lastVisit = lastVisitByPatient.get(patient.patient_id);
    const nextVisit = nextVisitByPatient.get(patient.patient_id);

    return (
      <tr
        className="cursor-pointer border-t border-cloud/60 transition hover:bg-[#F4F8F7]"
        key={patient.patient_id}
        onClick={() => navigate(`/pacienti/${patient.patient_id}`)}
      >
        <td className="py-1.5 pl-4 pr-2">
          <span className="flex min-w-0 items-center gap-2.5">
            <Avatar name={patient.patient_display_name} size="sm" />
            <span className="min-w-0">
              <span className="block truncate text-[14px] font-medium text-ink">{patient.patient_display_name}</span>
              {patient.is_active ? null : <Pill label="Inactiv" />}
            </span>
          </span>
        </td>
        <td className="px-2 text-[14px] font-normal tabular-nums text-gunmetal/75">{patient.phone_number}</td>
        <td className="px-2 text-[14px] font-normal text-gunmetal">
          {lastVisit === undefined ? "—" : relativeDayLabel(lastVisit, today)}
        </td>
        <td className="px-2 text-[14px]">
          {nextVisit === undefined ? (
            <span className="text-subdued">—</span>
          ) : (
            <span className="inline-flex rounded-full bg-vteal-100 px-2 py-[3px] text-[14px] font-normal text-vteal-800">
              {dayMonthTime.format(new Date(nextVisit))}
            </span>
          )}
        </td>
        <td className="py-1.5 pl-2 pr-4 text-right">
          <ChevronRight className="ml-auto h-4 w-4 text-cloud" strokeWidth={2} />
        </td>
      </tr>
    );
  };

  return (
    <div className="mx-auto min-h-screen w-full max-w-[720px] bg-app pb-32 lg:max-w-none lg:pb-10">
      <GradientHeader
        onMenu={openMobileMenu}
        action={
          <button
            aria-label="Adaugă pacient"
            className="mt-1 grid h-10 w-10 place-items-center rounded-full border border-white/25 bg-white/15 transition active:bg-white/25"
            onClick={() => navigate("/pacienti/nou")}
            type="button"
          >
            <Plus className="h-[18px] w-[18px]" strokeWidth={2.1} />
          </button>
        }
        eyebrow="Baza de pacienți"
        subtitle={`${formatNumber(totalPatients)} pacienți · ${formatNumber(countsQuery.data?.active ?? 0)} activi`}
        title="Pacienți"
      />

      {/* Cautare server-side + filtre rapide */}
      <div className="relative z-10 -mt-10 px-4 lg:px-6">
        <OverlapCard className="!p-2.5">
          <div className="flex items-center gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl bg-app px-3 py-2.5">
              <Search className="h-4 w-4 shrink-0 text-subdued" strokeWidth={1.9} />
              <input
                aria-label="Caută pacient"
                className="w-full min-w-0 bg-transparent text-[14px] font-normal text-vteal-900 outline-none placeholder:text-subdued"
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder="Caută pacient (nume, CNP, telefon)"
                type="search"
                value={searchTerm}
              />
              {searchTerm === "" ? null : (
                <button
                  aria-label="Șterge căutarea"
                  className="shrink-0 text-subdued transition active:text-gunmetal"
                  onClick={() => setSearchTerm("")}
                  type="button"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={2.2} />
                </button>
              )}
            </div>

            <button
              aria-expanded={isFilterOpen}
              aria-label="Filtre rapide"
              className={`grid h-[42px] w-[42px] shrink-0 place-items-center rounded-2xl transition ${
                hasQuickFilter || isFilterOpen ? "text-white" : "border border-cloud bg-white text-gunmetal/70"
              }`}
              onClick={() => setIsFilterOpen(!isFilterOpen)}
              style={hasQuickFilter || isFilterOpen ? { backgroundImage: GRADIENT_ACCENT } : undefined}
              type="button"
            >
              <SlidersHorizontal className="h-4 w-4" strokeWidth={1.9} />
            </button>
          </div>

          {isFilterOpen ? (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 px-1 pb-1">
              <FilterChip active={onlyUpcoming} label="Cu programare" onClick={() => setOnlyUpcoming(!onlyUpcoming)} />
              <FilterChip
                active={onlyWithoutVisit}
                label="Fără vizită 90 zile"
                onClick={() => setOnlyWithoutVisit(!onlyWithoutVisit)}
              />
              {hasQuickFilter ? (
                <button
                  className="text-[14px] font-normal text-vteal-700 underline decoration-vteal-300"
                  onClick={() => {
                    setOnlyUpcoming(false);
                    setOnlyWithoutVisit(false);
                  }}
                  type="button"
                >
                  Resetează
                </button>
              ) : null}
            </div>
          ) : null}
        </OverlapCard>
      </div>

      {/* Taburi cu numaratori reali */}
      <div className="mt-3 flex gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:px-6">
        <FilterChip active={tab === "all"} count={countsQuery.data?.all} label="Toți" onClick={() => setTab("all")} />
        <FilterChip active={tab === "new"} count={newPatients.current} label="Noi" onClick={() => setTab("new")} />
        <FilterChip
          active={tab === "active"}
          count={countsQuery.data?.active}
          label="Activi"
          onClick={() => setTab("active")}
        />
        <FilterChip
          active={tab === "inactive"}
          count={countsQuery.data?.inactive}
          label="Inactivi"
          onClick={() => setTab("inactive")}
        />
      </div>

      {/* KPI: 3 carduri - „rata de retentie” a fost scoasa, nu ducea la nicio actiune. */}
      <div className="mt-3 grid grid-cols-3 gap-1.5 px-4 lg:gap-2.5 lg:px-6">
        <PatientKpi
          hint={`${formatNumber(countsQuery.data?.active ?? 0)} activi · ${formatNumber(
            countsQuery.data?.inactive ?? 0,
          )} inactivi`}
          icon={<Users className="h-3.5 w-3.5" strokeWidth={1.8} />}
          label="Total pacienți"
          value={countsQuery.data === undefined ? "—" : formatNumber(countsQuery.data.all)}
        />
        <PatientKpi
          icon={<UserPlus className="h-3.5 w-3.5" strokeWidth={1.8} />}
          label={`Noi ${NEW_PATIENTS_DAYS}z`}
          trend={percentTrend(newPatients.current, newPatients.previous)}
          value={countsQuery.data === undefined ? "—" : formatNumber(newPatients.current)}
        />
        <PatientKpi
          hint={`Pacienți cu programare în următoarele ${ACTIVITY_WINDOW_DAYS} de zile`}
          icon={<CalendarCheck className="h-3.5 w-3.5" strokeWidth={1.8} />}
          label="Cu programare"
          value={upcomingQuery.data === undefined ? "—" : formatNumber(nextVisitByPatient.size)}
        />
      </div>

      {/* Lista + sortare */}
      <div className="mt-4 flex items-center justify-between gap-2 px-4 lg:px-6">
        <h2 className="whitespace-nowrap text-[16px] font-medium tracking-[-0.015em] text-ink">Lista pacienților</h2>

        <div className="flex items-center gap-1 whitespace-nowrap rounded-full border border-cloud bg-white px-2.5 py-1 text-[14px] font-normal text-gunmetal/75">
          <span className="text-subdued">Sortează:</span>
          <Select
            ariaLabel="Sortare pacienți"
            className="max-w-[104px] bg-transparent pr-0 text-[14px] font-normal text-gunmetal/75 outline-none"
            onChange={(next) => setSortKey(next as SortKey)}
            options={[
              { value: "visit", label: "Ultima vizită" },
              { value: "name", label: "Nume (A–Z)" },
              { value: "recent", label: "Adăugați recent" },
            ]}
            value={sortKey}
          />
        </div>
      </div>

      <div className="mt-2.5 space-y-2 px-4 lg:hidden">
        {patientsQuery.isPending ? (
          [0, 1, 2, 3].map((key) => <div className="h-[76px] animate-pulse rounded-[20px] bg-white/70" key={key} />)
        ) : patientsQuery.isError ? (
          <div className="rounded-[20px] border border-cloud/70 bg-white px-4 py-6 text-center">
            <p className="text-[14px] font-medium text-ink">Nu am putut încărca pacienții</p>
            <p className="mt-1 text-[14px] text-subdued">Verifică conexiunea cu serverul și încearcă din nou.</p>
            <button
              className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-cloud bg-white px-3 py-1.5 text-[14px] font-normal text-vteal-800"
              onClick={() => void patientsQuery.refetch()}
              type="button"
            >
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={2} />
              Reîncearcă
            </button>
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="rounded-[20px] border border-cloud/70 bg-white px-4 py-6 text-center">
            <p className="text-[14px] font-medium text-ink">
              {isSearching ? "Niciun pacient găsit" : "Nu există încă pacienți în clinică"}
            </p>
            <p className="mt-1 text-[14px] text-subdued">
              {isSearching ? "Încearcă alt nume, telefon sau CNP." : "Primul pacient adăugat apare imediat aici."}
            </p>
            <button
              className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-cloud bg-white px-3 py-1.5 text-[14px] font-normal text-vteal-800"
              onClick={isSearching ? resetFilters : () => navigate("/pacienti/nou")}
              type="button"
            >
              {isSearching ? (
                "Resetează filtrele"
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
                  Adaugă primul pacient
                </>
              )}
            </button>
          </div>
        ) : (
          visibleItems.map(renderPatientRow)
        )}
      </div>

      {/* MED-UX-001: tabel dens pe desktop (12+ pacienti vizibili, fara spatii goale). */}
      <div className="mt-2.5 hidden px-4 lg:block lg:px-6">
        <div className="overflow-hidden rounded-[20px] border border-cloud/70 bg-white">
          <table className="w-full border-collapse">
            <thead>
              <tr className="bg-[#F7FAF9] text-left text-[14px] font-normal uppercase tracking-[0.06em] text-subdued">
                <th className="py-2 pl-4 pr-2">Pacient</th>
                <th className="px-2">Telefon</th>
                <th className="px-2">Ultima vizită</th>
                <th className="px-2">Următoarea</th>
                <th className="py-2 pl-2 pr-4 text-right">Fișă</th>
              </tr>
            </thead>
            <tbody>
              {visibleItems.length === 0 ? (
                <tr>
                  <td className="px-4 py-6 text-center text-[14px] text-subdued" colSpan={5}>
                    {isSearching ? "Niciun pacient găsit." : "Nu există încă pacienți în clinică."}
                  </td>
                </tr>
              ) : (
                visibleItems.map(renderPatientTableRow)
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Paginare:"1–12 din 4.325 pacienți"*/}
      {patientsQuery.data === undefined || totalCount <= PAGE_SIZE ? null : (
        <div className="mt-3 flex items-center justify-center gap-3 px-4 text-[14px] font-normal text-gunmetal/70">
          <button
            aria-label="Pagina anterioară"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-cloud bg-white transition disabled:opacity-40 lg:h-8 lg:w-8"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
            type="button"
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={2} />
          </button>

          <span className="min-w-0 max-w-[210px] flex-1 text-center">
            <FitText
              maxSize={14}
              minSize={9}
              text={`${rangeFrom}–${rangeTo} din ${formatNumber(totalCount)} pacienți`}
            />
          </span>

          <button
            aria-label="Pagina următoare"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-cloud bg-white transition disabled:opacity-40 lg:h-8 lg:w-8"
            disabled={page >= totalPages}
            onClick={() => setPage(page + 1)}
            type="button"
          >
            <ChevronRight className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>
      )}
    </div>
  );
};
