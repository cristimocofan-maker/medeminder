import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Select } from "../../shared/ui/select";
import {
  AudioLines,
  BadgeCheck,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Headset,
  MapPin,
  Wallet,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { cancelAppointment, checkInAppointment, listAppointments } from "../appointments/appointments.api";
import { createAppointmentPayment } from "../appointments/appointment-payments.api";
import type { AppointmentListItem } from "../appointments/appointments.types";
import { listDoctors } from "../doctors/doctors.api";
import { getDoctorSchedules } from "../doctor-schedules/doctor-schedules.api";
import { listClinicLocations } from "../clinic-locations/clinic-locations.api";
import { FilterChip, FitText, GradientHeader, Segmented } from "../../shared/ui/mobile-kit";
// MED-SLOT-011: intervalele ocupate din MedSoft, ca randuri in agenda.
import { useMedsoftBusy } from "../appointments/use-medsoft-busy";
// MED-TZ-003: ora României peste tot (cheile de zi, orele afișate, ziua de azi).
import { roAddDays, roDateKey, roIsoWeekday, roStartOfDay, roTimeKey } from "../../shared/time/ro-time";

/**
 * MED-UI-010 / ECRAN 2 — Programari (mobil).
 * Segmented Zi/Saptamana/Luna, ribbon cu zile, filtre rapide si lista pe ore.
 * Statusul sta pe linia locatiei, ca numele pacientului sa aiba toata latimea.
 */

type View = "day" | "week" | "month";
type StatusFilter = "all" | "confirmed" | "arrived" | "pending" | "cancelled";

// MED-TZ-003: zilele se calculeaza in ora Romaniei, nu in fusul telefonului.
const startOfDay = (value: Date): Date => roStartOfDay(value);
const addDays = (value: Date, days: number): Date => roAddDays(value, days);
const isoWeekday = (date: Date): number => roIsoWeekday(date);

const formatTime = (value: string): string => roTimeKey(value);

const dayLetter = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", weekday: "short" });
const dayNumber = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", day: "2-digit" });
const longDay = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", weekday: "long", day: "2-digit", month: "2-digit" });
const monthYear = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", month: "2-digit", year: "numeric" });
const shortDayLabel = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", weekday: "long", day: "2-digit", month: "2-digit" });

/** MED-UI-011/013 + MED-TZ-003: cheia unei zile (YYYY-MM-DD, ora României) pentru grupare si coloane. */
const dayKeyOf = (value: string | Date): string => roDateKey(value);

/**
 * MED-UI-011: eticheta zilei din timeline. „Azi"/„Maine"sunt primele, apoi ziua si data -
 * asistenta vede imediat pe ce zi se uita, fara sa calculeze.
 */
const dayGroupLabel = (date: Date, today: Date): string => {
  const diff = Math.round((startOfDay(date).getTime() - startOfDay(today).getTime()) / 86400000);
  const label = capitalize(shortDayLabel.format(date));

  if (diff === 0) {
    return `Azi · ${label}`;
  }

  if (diff === 1) {
    return `Maine · ${label}`;
  }

  return label;
};

const capitalize = (value: string): string => (value === "" ? value : value.charAt(0).toUpperCase() + value.slice(1));

/**
 * MED-UI-013: eticheta compacta pentru coloana unei zile din orarul saptamanii
 * („Azi · Mie 4", „Joi 5") - incape fara trunchiere in coloanele inguste.
 */
const dayColumnLabel = (date: Date, today: Date): string => {
  const diff = Math.round((startOfDay(date).getTime() - startOfDay(today).getTime()) / 86400000);
  const short = `${capitalize(dayLetter.format(date).replace(".", ""))} ${dayNumber.format(date)}`;

  if (diff === 0) {
    return `Azi · ${short}`;
  }

  if (diff === 1) {
    return `Maine · ${short}`;
  }

  return short;
};

const statusOf = (
  appointment: AppointmentListItem,
): { label: string; short: string; tone: "ok" | "teal" | "warn" | "bad"; color: string } => {
  if (appointment.appointment_status === "Anulată") {
    return { label: "Anulată", short: "Anulată", tone: "bad", color: "#D9534F" };
  }

  if (appointment.checked_in_at !== null) {
    return { label: "Sosit", short: "Sosit", tone: "ok", color: "#163E4A" };
  }

  if (appointment.consult_finalized_at !== null) {
    return { label: "Finalizată", short: "Finaliz.", tone: "teal", color: "#008F91" };
  }

  if (appointment.confirmation_status === "Răspuns DA") {
    return { label: "Confirmată", short: "Confirm.", tone: "teal", color: "#19D6A1" };
  }

  return { label: "Neconfirmată", short: "Neconf.", tone: "warn", color: "#E39B2E" };
};

const STATUS_PILL_TONES = {
  ok: "bg-[#E4F6EE] text-[#12654C]",
  teal: "bg-vteal-100 text-vteal-800",
  warn: "bg-[#FDF1DE] text-[#8A5A12]",
  bad: "bg-[#FBE9EC] text-[#9B3B48]",
} as const;

/**
 * MED-UI-010: selectia din ecranul de programari (Zi/Saptamana/Luna, data, locatie,
 * medic, status) ramane aleasa si dupa navigare sau refresh: o punem in URL (deci
 * link-ul poate fi trimis mai departe) si in localStorage (pentru revenirea din meniu).
 */
const FILTERS_STORAGE_KEY = "medreminder.programari.filters";
const VIEW_OPTIONS: readonly View[] = ["day", "week", "month"];
const STATUS_OPTIONS: readonly StatusFilter[] = ["all", "confirmed", "arrived", "pending", "cancelled"];

interface StoredFilters {
  view: View;
  date: string;
  locationId: number | "all";
  doctorId: number | "all";
  status: StatusFilter;
}

const parseOption = <TOption extends string>(
  value: string | null,
  allowed: readonly TOption[],
  fallback: TOption,
): TOption => (value !== null && allowed.includes(value as TOption) ? (value as TOption) : fallback);

const parseIdOption = (value: string | null, fallback: number | "all"): number | "all" => {
  if (value === null) {
    return fallback;
  }

  if (value === "all") {
    return "all";
  }

  const parsed = Number(value);

  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

const toDateParam = (value: Date): string => roDateKey(value);

const parseDateParam = (value: string | null, fallback: Date): Date => {
  if (value === null || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return fallback;
  }

  const parsed = new Date(`${value}T00:00:00`);

  return Number.isNaN(parsed.getTime()) ? fallback : startOfDay(parsed);
};

const readStoredFilters = (): StoredFilters | null => {
  try {
    const raw = window.localStorage.getItem(FILTERS_STORAGE_KEY);

    if (raw === null) {
      return null;
    }

    const parsed = JSON.parse(raw) as Partial<StoredFilters>;

    return {
      view: parseOption(parsed.view ?? null, VIEW_OPTIONS, "day"),
      date: typeof parsed.date === "string" ? parsed.date : "",
      locationId: typeof parsed.locationId === "number" ? parsed.locationId : "all",
      doctorId: typeof parsed.doctorId === "number" ? parsed.doctorId : "all",
      status: parseOption(parsed.status ?? null, STATUS_OPTIONS, "all"),
    };
  } catch {
    return null;
  }
};

export const ProgramariMobilePage = (): JSX.Element => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const stored = useMemo(readStoredFilters, []);
  const today = useMemo(() => startOfDay(new Date()), []);

  const [view, setView] = useState<View>(() =>
    parseOption(searchParams.get("view"), VIEW_OPTIONS, stored?.view ?? "day"),
  );
  const [selectedDate, setSelectedDate] = useState<Date>(() =>
    parseDateParam(searchParams.get("date"), parseDateParam(stored?.date ?? null, today)),
  );
  const [locationId, setLocationId] = useState<number | "all">(() =>
    parseIdOption(searchParams.get("loc"), stored?.locationId ?? "all"),
  );
  const [doctorId, setDoctorId] = useState<number | "all">(() =>
    parseIdOption(searchParams.get("doc"), stored?.doctorId ?? "all"),
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(() =>
    parseOption(searchParams.get("status"), STATUS_OPTIONS, stored?.status ?? "all"),
  );

  /**
   * MED-UX-036: cand ziua afisata e goala, cautam urmatoarea programare din aplicatie
   * (oricand in viitor), ca utilizatorul sa o gaseasca imediat.
   */
  const nextUpcomingQuery = useQuery({
    queryKey: ["programari-urmatoare", locationId, doctorId],
    queryFn: async () => {
      const response = await listAppointments({
        page: 1,
        page_size: 5,
        sort_by: "start_date_time",
        sort_direction: "asc",
        start_date_time_from: new Date().toISOString(),
        ...(locationId === "all" ? {} : { location_id: locationId }),
        ...(doctorId === "all" ? {} : { doctor_id: doctorId }),
      });

      return response.items;
    },
    enabled: true,
    staleTime: 30_000,
  });
  const nextUpcoming = nextUpcomingQuery.data?.[0] ?? null;
  const nextUpcomingLabel =
    nextUpcoming === null
      ? ""
      : new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", weekday: "long", day: "2-digit", month: "2-digit" }).format(
          new Date(nextUpcoming.start_date_time),
        );

  useEffect(() => {
    const params = new URLSearchParams();
    const dateParam = toDateParam(selectedDate);

    if (view !== "day") {
      params.set("view", view);
    }

    if (dateParam !== toDateParam(today)) {
      params.set("date", dateParam);
    }

    if (locationId !== "all") {
      params.set("loc", String(locationId));
    }

    if (doctorId !== "all") {
      params.set("doc", String(doctorId));
    }

    if (statusFilter !== "all") {
      params.set("status", statusFilter);
    }

    setSearchParams(params, { replace: true });

    try {
      window.localStorage.setItem(
        FILTERS_STORAGE_KEY,
        JSON.stringify({ view, date: dateParam, locationId, doctorId, status: statusFilter } satisfies StoredFilters),
      );
    } catch {
      // In mod privat localStorage poate fi blocat; URL-ul rămâne sursa de adevăr.
    }
  }, [view, selectedDate, locationId, doctorId, statusFilter, today, setSearchParams]);

  const rangeStart = useMemo(() => {
    if (view === "day") {
      return startOfDay(selectedDate);
    }

    if (view === "week") {
      const monday = addDays(startOfDay(selectedDate), -(isoWeekday(selectedDate) - 1));
      const todayStart = startOfDay(new Date());

      /**
       * MED-UX-007: in saptamana CURENTA, prima zi afisata este AZI - nu mai pornim cu zilele deja
       * trecute (luni-miercuri goale pe 5 noiembrie). Saptamanile din trecut si cele viitoare
       * rămân complete, ca istoricul sa fie in continuare accesibil.
       */
      const isCurrentWeek =
        monday.getTime() <= todayStart.getTime() && addDays(monday, 7).getTime() > todayStart.getTime();

      return isCurrentWeek ? todayStart : monday;
    }

    // MED-UX-072: luna curentă pornește de AZI (fără zile deja trecute în selecția implicită).
    const lunaStart = roStartOfDay(`${roDateKey(selectedDate).slice(0, 8)}01`);
    const aziStart = startOfDay(new Date());
    const esteLunaCurenta = roDateKey(aziStart).slice(0, 7) === roDateKey(selectedDate).slice(0, 7);

    return esteLunaCurenta ? aziStart : lunaStart;
  }, [selectedDate, view]);

  const rangeEnd = useMemo(() => {
    if (view === "day") {
      return addDays(rangeStart, 1);
    }

    if (view === "week") {
      return addDays(rangeStart, 7);
    }

    const [an, luna] = roDateKey(rangeStart).split("-").map(Number);
    const lunaNoua = luna === 12 ? `${an + 1}-01-01` : `${an}-${String(luna + 1).padStart(2, "0")}-01`;

    return roStartOfDay(lunaNoua);
  }, [rangeStart, view]);

  const appointmentsQuery = useQuery({
    queryKey: ["programari-mobile", rangeStart.toISOString(), rangeEnd.toISOString(), locationId, doctorId],
    queryFn: async () => {
      const response = await listAppointments({
        page: 1,
        page_size: 300,
        start_date_time_from: rangeStart.toISOString(),
        start_date_time_to: rangeEnd.toISOString(),
        location_id: locationId === "all" ? undefined : locationId,
        doctor_id: doctorId === "all" ? undefined : doctorId,
        sort_by: "start_date_time",
        sort_direction: "asc",
      });

      return response.items;
    },
    staleTime: 30_000,
  });

  const locationsQuery = useQuery({
    queryKey: ["programari-locatii"],
    queryFn: listClinicLocations,
    staleTime: 10 * 60_000,
  });

  const doctorsQuery = useQuery({
    queryKey: ["programari-medici"],
    queryFn: () => listDoctors({ page: 1, page_size: 300, sort_by: "doctor_id", sort_direction: "asc" }),
    staleTime: 5 * 60_000,
  });

  /**
   * MED-LOC-001: cand e aleasa o locatie, filtrul de medici arata doar medicii care au
   * program (doctor_schedules) in acea locatie, nu toata echipa clinicii.
   */
  const locationDoctorsQuery = useQuery({
    queryKey: ["programari-medici-locatie", locationId, doctorsQuery.dataUpdatedAt],
    enabled: locationId !== "all" && doctorsQuery.data !== undefined,
    queryFn: async () => {
      if (locationId === "all") {
        return [];
      }

      const allDoctors = doctorsQuery.data?.items ?? [];
      const checks = await Promise.all(
        allDoctors.map(async (doctor) => {
          try {
            const response = await getDoctorSchedules(doctor.doctor_id, locationId);

            return response.schedules.some((schedule) => schedule.is_active) ? doctor.doctor_id : null;
          } catch {
            // Daca verificarea esueaza, medicul rămâne in lista (nu ascundem oameni din cauza unei erori).
            return doctor.doctor_id;
          }
        }),
      );

      return checks.filter((doctorIdValue): doctorIdValue is number => doctorIdValue !== null);
    },
    staleTime: 5 * 60_000,
  });

  const locationDoctorIds = useMemo(() => new Set(locationDoctorsQuery.data ?? []), [locationDoctorsQuery.data]);

  const appointments = appointmentsQuery.data ?? [];
  const locations = (locationsQuery.data ?? []).filter((location) => location.is_active !== false);
  const doctors = doctorsQuery.data?.items ?? [];
  const doctorsForLocation = useMemo(() => {
    if (locationId === "all" || locationDoctorsQuery.data === undefined) {
      return doctors;
    }

    return doctors.filter((doctor) => locationDoctorIds.has(doctor.doctor_id));
  }, [doctors, locationDoctorIds, locationDoctorsQuery.data, locationId]);

  /** Daca locatia se schimba si medicul ales nu are program acolo, revenim la"toti medicii". */
  useEffect(() => {
    if (locationId === "all" || locationDoctorsQuery.data === undefined) {
      return;
    }

    if (doctorId !== "all" && !locationDoctorIds.has(doctorId)) {
      setDoctorId("all");
    }
  }, [doctorId, locationDoctorIds, locationDoctorsQuery.data, locationId]);

  /** Ribbon-ul arata saptamana zilei selectate (Luni-Duminica), si in vizualizarea pe zi. */
  const ribbonStart = useMemo(
    // MED-UX-007: bara de zile tine pasul cu fereastra afisata (in saptamana curenta incepe de azi).
    () =>
      view === "month"
        ? rangeStart
        : view === "week"
          ? rangeStart
          : addDays(startOfDay(selectedDate), -(isoWeekday(selectedDate) - 1)),
    [rangeStart, selectedDate, view],
  );

  const dayList = useMemo(
    () => {
      // MED-UX-072: în luna curentă lista pornește de azi; numărul de zile rimare din ziua de start.
      const [an, luna] = roDateKey(rangeStart).split("-").map(Number);
      const zileLuna = new Date(Date.UTC(an, luna, 0)).getUTCDate();
      const ziStart = Number(roDateKey(rangeStart).slice(8, 10));
      const length = view === "month" ? Math.max(1, zileLuna - ziStart + 1) : 7;

      return Array.from({ length }, (_value, index) => addDays(ribbonStart, index));
    },
    [ribbonStart, rangeStart, view],
  );

  /** MED-UX-022: programarile din perioada selectata, INAINTE de filtrarea pe status. */
  const dayAppointments = useMemo(
    () =>
      view === "day"
        ? appointments.filter((item) => startOfDay(new Date(item.start_date_time)).getTime() === selectedDate.getTime())
        : appointments,
    [appointments, selectedDate, view],
  );

  /**
   * MED-UX-022: in lista zilei raman doar programarile valide (de confirmat, de sosit,
   * rezolvate, in consultatie). Anulatele au tab separat si nu mai incurca ecranul principal -
   * apar doar cand filtrul este chiar"Anulate".
   */
  const visible = useMemo(() => {
    return dayAppointments.filter((item) => {
      const esteAnulata = item.appointment_status === "Anulată";

      if (statusFilter === "all") {
        return !esteAnulata;
      }

      if (statusFilter === "confirmed") {
        return !esteAnulata && item.confirmation_status === "Răspuns DA" && item.checked_in_at === null;
      }

      if (statusFilter === "arrived") {
        return !esteAnulata && item.checked_in_at !== null;
      }

      if (statusFilter === "cancelled") {
        return esteAnulata;
      }

      return !esteAnulata && item.confirmation_status !== "Răspuns DA";
    });
  }, [dayAppointments, statusFilter]);

  /**
   * MED-SLOT-011: programarile din MedSoft apar ca randuri normale in agenda
   * (managerul si medicul trebuie sa vada ca ziua nu e goala), marcate la sursa „MedSoft”
   * si FARA nume de pacient (API-ul lor nu il ofera).
   */
  const medsoftBusyQuery = useMedsoftBusy(
    selectedDate,
    view === "day" ? 1 : view === "week" ? 7 : 31,
    doctorId === "all" ? null : doctorId,
  );

  const medsoftItems = useMemo<AppointmentListItem[]>(() => {
    return medsoftBusyQuery.blocks.map((block, index) => ({
      appointment_id: -(index + 1),
      clinic_id: 0,
      patient_id: 0,
      patient_display_name: "",
      doctor_id: block.doctor_id,
      doctor_display_name: block.doctor_name,
      location_id: null,
      location_name: "",
      start_date_time: block.start_date_time,
      end_date_time: block.end_date_time,
      appointment_status: "Ocupat",
      confirmation_status: "MedSoft",
      appointment_notes: "[medsoft:]",
      checked_in_at: null,
      in_cabinet_at: null,
      consult_finalized_at: null,
      results_finalized_at: null,
      paid_total: 0,
      paid_cash: 0,
      paid_card: 0,
      paid_transfer: 0,
      services_total: 0,
    })) as unknown as AppointmentListItem[];
  }, [medsoftBusyQuery.blocks]);
  const visibleByDay = useMemo(() => {
    const byDay = new Map<string, AppointmentListItem[]>();

    for (const appointment of visible) {
      const key = dayKeyOf(appointment.start_date_time);
      const list = byDay.get(key) ?? [];

      list.push(appointment);
      byDay.set(key, list);
    }

    for (const list of byDay.values()) {
      list.sort((left, right) => new Date(left.start_date_time).getTime() - new Date(right.start_date_time).getTime());
    }

    return byDay;
  }, [visible]);

  /** Zilele care au programari, in ordine (timeline pe mobil si coloane pe desktop). */
  const [selectedAppointmentId, setSelectedAppointmentId] = useState<number | null>(null);
  const selectedAppointment = visible.find((item) => item.appointment_id === selectedAppointmentId) ?? null;

  const dayGroups = useMemo(() => {
    const grupuri = new Map<string, AppointmentListItem[]>();

    for (const [key, items] of visibleByDay.entries()) {
      grupuri.set(key, [...items]);
    }

    for (const item of medsoftItems) {
      const key = dayKeyOf(item.start_date_time);
      const lista = grupuri.get(key) ?? [];

      lista.push(item);
      grupuri.set(key, lista);
    }

    for (const lista of grupuri.values()) {
      lista.sort((left, right) => new Date(left.start_date_time).getTime() - new Date(right.start_date_time).getTime());
    }

    return Array.from(grupuri.entries())
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, items]) => ({ key, date: roStartOfDay(key), items }));
  }, [visibleByDay, medsoftItems]);

  /** MED-UI-013: toate cele 7 zile ale saptamanii afisate, ca sa existe o coloana pentru fiecare zi. */

  const activeCount = appointments.filter((item) => item.appointment_status !== "Anulată").length;
  const dayLocations = new Set(visible.map((item) => item.location_id)).size;
  const selectedLocationName =
    locationId === "all"
      ? "Toate locațiile"
      : (locations.find((location) => location.location_id === locationId)?.name ?? "Toate locațiile");
  const selectedDoctorName =
    doctorId === "all"
      ? "Toți medicii"
      : `Dr. ${doctors.find((doctor) => doctor.doctor_id === doctorId)?.doctor_display_name ?? ""}`;

  const shift = (direction: -1 | 1): void => {
    setSelectedDate((current) => addDays(current, view === "week" ? direction * 7 : direction));
  };

  const cycleFilter = (): void => {
    const order: StatusFilter[] = ["all", "confirmed", "arrived", "pending", "cancelled"];
    setStatusFilter(order[(order.indexOf(statusFilter) + 1) % order.length]);
  };

  const statusLabel = {
    all: "Status",
    confirmed: "Confirmate",
    arrived: "Sosiți",
    pending: "Neconfirmate",
    cancelled: "Anulate",
  }[statusFilter];

  /**
   * MED-UI-020: bara de stare a zilei. Recepția nu are nevoie de trenduri (+12% față de
   * perioada anterioară), ci de"ce am acum de făcut": câți au sosit, câte confirmări au
   * rămas, câte au fost anulate și care e următoarea programare. Se calculează din lista
   * deja încărcată, fără nicio cerere nouă către server.
   */
  const liveStats = (() => {
    let sositi = 0;
    let neconfirmate = 0;
    let anulate = 0;
    let valide = 0;

    // MED-UX-022: se numara pe TOATE programarile zilei, nu pe lista filtrata - altfel chipurile
    // ar arata 0 cand esti pe un filtru.
    for (const item of dayAppointments) {
      const status = statusOf(item);

      if (status.label === "Anulată") {
        anulate += 1;
      } else {
        valide += 1;

        if (status.label === "Sosit") {
          sositi += 1;
        } else if (status.label === "Neconfirmată") {
          neconfirmate += 1;
        }
      }
    }

    /**
     * MED-UX-023:"Urmatoarea"= primul pacient care inca NU a sosit, din ziua pe care te uiti.
     *
     * Inainte se filtra dupa"ora de start >= acum", asa ca:
     * - pacientul intarziat (09:20, acum 09:35, inca in sala de asteptare) era SARIT;
     * - in vizualizarea pe saptamana/luna putea sari in alta zi.
     * Acum conteaza doar starea reala: nu e anulata, nu a sosit, nu are consultatia incheiata.
     */
    const ziUrmatoareMs = startOfDay(selectedDate).getTime();
    const urmatoarea =
      dayAppointments
        .filter(
          (item) =>
            startOfDay(new Date(item.start_date_time)).getTime() === ziUrmatoareMs &&
            item.appointment_status !== "Anulată" &&
            item.checked_in_at === null &&
            item.consult_finalized_at === null,
        )
        .sort((left, right) => left.start_date_time.localeCompare(right.start_date_time))[0] ?? null;

    return { anulate, neconfirmate, sositi, urmatoarea, valide };
  })();

  const liveChip = (active: boolean): string =>
    `inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[14px] font-normal transition ${
      active
        ? "border-vteal-300 bg-vteal-50 text-vteal-800"
        : "border-cloud bg-white text-gunmetal/75 hover:border-vteal-200"
    }`;

  /**
   * MED-UX-021: actiunile de receptie se fac din panoul de detaliu, fara sa deschizi formularul
   * programarii. Inainte: sosit / incasare / anulare insemna 3-4 clickuri si un ecran schimbat.
   */
  const queryClient = useQueryClient();
  const [plataDeschisa, setPlataDeschisa] = useState(false);
  const [plataSuma, setPlataSuma] = useState("");
  const [plataMetoda, setPlataMetoda] = useState<"numerar" | "card" | "transfer">("numerar");
  const [actiuneMesaj, setActiuneMesaj] = useState<string | null>(null);

  const reimprospateaza = (): void => {
    void queryClient.invalidateQueries({ queryKey: ["programari-mobile"] });
  };

  const sosireMutation = useMutation({
    mutationFn: (appointmentId: number) => checkInAppointment(appointmentId),
    onError: () => setActiuneMesaj("Nu am putut marca sosirea."),
    onSuccess: () => {
      setActiuneMesaj("Sosire înregistrată.");
      reimprospateaza();
    },
  });

  const anulareMutation = useMutation({
    mutationFn: (appointmentId: number) => cancelAppointment(appointmentId),
    onError: () => setActiuneMesaj("Nu am putut anula programarea."),
    onSuccess: () => {
      setActiuneMesaj("Programare anulată.");
      reimprospateaza();
    },
  });

  const plataMutation = useMutation({
    mutationFn: (input: { appointmentId: number; amount: number }) =>
      createAppointmentPayment(input.appointmentId, { amount: input.amount, method: plataMetoda }),
    onError: () => setActiuneMesaj("Încasarea nu a putut fi salvată."),
    onSuccess: () => {
      setActiuneMesaj("Încasare înregistrată.");
      setPlataDeschisa(false);
      setPlataSuma("");
      reimprospateaza();
    },
  });

  // La schimbarea programarii selectate, formularul de incasare porneste curat.
  useEffect(() => {
    setPlataDeschisa(false);
    setActiuneMesaj(null);
  }, [selectedAppointmentId]);

  return (
    <div className="mx-auto min-h-screen w-full max-w-[720px] bg-app pb-32 lg:max-w-none lg:pb-8">
      <GradientHeader eyebrow="Calendarul clinicii" title="Programări" tight>
        <div className="mt-4 flex items-center justify-between gap-2">
          <Segmented
            onChange={(next) => setView(next)}
            options={[
              { value: "day", label: "Zi" },
              { value: "week", label: "Săptămână" },
              { value: "month", label: "Lună" },
            ]}
            value={view}
          />
          <div className="flex items-center gap-1">
            <button
              aria-label="Perioada anterioară"
              className="grid h-11 w-11 place-items-center rounded-full bg-white/15 text-white lg:h-8 lg:w-8"
              onClick={() => shift(-1)}
              type="button"
            >
              <ChevronLeft className="h-4 w-4" strokeWidth={2} />
            </button>
            <button
              aria-label="Perioada următoare"
              className="grid h-11 w-11 place-items-center rounded-full bg-white/15 text-white lg:h-8 lg:w-8"
              onClick={() => shift(1)}
              type="button"
            >
              <ChevronRight className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>
        </div>

        {/* MED-UX-070: data perioadei (ex. „21 – 27.12.2026”) stă CENTRATĂ sub selectorul
            Zi / Săptămînă / Lună; numărul de programări rămîne în dreapta, pe același rînd. */}
        <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-baseline gap-2">
          <span aria-hidden="true" />
          <span className="min-w-0">
            <FitText
              className="text-center font-normal text-white/80"
              maxSize={14}
              minSize={9}
              text={
                view === "day"
                  ? capitalize(longDay.format(selectedDate))
                  : view === "week"
                    ? `${dayNumber.format(rangeStart)} – ${dayNumber.format(addDays(rangeStart, 6))} ${monthYear.format(rangeStart)}`
                    : capitalize(monthYear.format(rangeStart))
              }
            />
          </span>
          <p className="shrink-0 justify-self-end whitespace-nowrap text-[14px] font-normal text-white">
            {activeCount} {activeCount === 1 ? "programare" : "programări"}
          </p>
        </div>

        {/* MED-UX-070: banda de zile din antet ocupă toată lățimea ecranului cînd arată o săptămînă
            (Zi / Săptămînă); doar luna (28–31 de zile) derulează orizontal, cu lățime fixă. */}
        <div
          className={`mt-1.5 gap-1 pb-1 ${
            dayList.length <= 7
              ? "grid w-full grid-cols-7"
              : "flex overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          }`}
        >
          {dayList.map((day) => {
            const selected = day.getTime() === selectedDate.getTime();
            const isToday = day.getTime() === today.getTime();

            return (
              <button
                className={`flex flex-col items-center gap-1 py-1 ${
                  dayList.length <= 7 ? "min-w-0" : "w-[40px] shrink-0"
                }`}
                key={day.toISOString()}
                onClick={() => {
                  setSelectedDate(day);

                  if (view === "month") {
                    setView("day");
                  }
                }}
                type="button"
              >
                <span className={`text-[14px] font-normal uppercase ${selected ? "text-white" : "text-white/80"}`}>
                  {dayLetter.format(day).replace(".", "").slice(0, 2)}
                </span>
                <span
                  className={`grid h-7 w-7 place-items-center rounded-full text-[14px] transition ${
                    selected
                      ? "bg-white font-medium text-vteal-900"
                      : isToday
                        ? "border border-white/70 font-medium text-white"
                        : "font-medium text-white/85"
                  }`}
                >
                  {dayNumber.format(day)}
                </span>
              </button>
            );
          })}
        </div>
      </GradientHeader>

      {/* filtre rapide */}
      <div className="relative z-10 mt-3 px-4 lg:px-6">
        <div className="rounded-[20px] border border-white/60 bg-white p-2.5 ">
          <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div className="flex h-[32px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-cloud bg-white px-3 text-[14px] font-normal text-gunmetal/80">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-vteal-600" strokeWidth={1.8} />
              <Select
                ariaLabel="Filtru locație"
                className="max-w-[142px] bg-transparent pr-0 text-[14px] font-normal text-gunmetal/80 outline-none"
                onChange={(next) => setLocationId(next === "all" ? "all" : Number(next))}
                options={[
                  { value: "all", label: "Toate locațiile" },
                  ...locations.map((location) => ({ value: String(location.location_id), label: location.name })),
                ]}
                value={locationId === "all" ? "all" : String(locationId)}
              />
            </div>

            <div className="flex h-[32px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-cloud bg-white px-3 text-[14px] font-normal text-gunmetal/80">
              <Select
                ariaLabel="Filtru medic"
                className="max-w-[128px] bg-transparent pr-0 text-[14px] font-normal text-gunmetal/80 outline-none"
                onChange={(next) => setDoctorId(next === "all" ? "all" : Number(next))}
                options={[
                  {
                    value: "all",
                    label:
                      locationId !== "all" && locationDoctorsQuery.data !== undefined && doctorsForLocation.length === 0
                        ? "Niciun medic cu program aici"
                        : "Toți medicii",
                  },
                  ...doctorsForLocation.map((doctor) => ({
                    value: String(doctor.doctor_id),
                    label: `Dr. ${doctor.doctor_display_name}`,
                  })),
                ]}
                value={doctorId === "all" ? "all" : String(doctorId)}
              />
            </div>

            <FilterChip active={statusFilter !== "all"} label={statusLabel} onClick={cycleFilter} />
          </div>
        </div>
      </div>

      {/* MED-UI-020: stare live (1 click = filtru), nu trenduri de raport financiar. */}
      <div className="mt-3 px-4 lg:px-6">
        <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <button className={liveChip(statusFilter === "all")} onClick={() => setStatusFilter("all")} type="button">
            Valide <span className="tabular-nums">{liveStats.valide}</span>
          </button>
          <button
            className={liveChip(statusFilter === "arrived")}
            onClick={() => setStatusFilter(statusFilter === "arrived" ? "all" : "arrived")}
            type="button"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#12654C]" />
            Sosiți <span className="tabular-nums">{liveStats.sositi}</span>
          </button>
          <button
            className={liveChip(statusFilter === "pending")}
            onClick={() => setStatusFilter(statusFilter === "pending" ? "all" : "pending")}
            type="button"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#E39B2E]" />
            De confirmat <span className="tabular-nums">{liveStats.neconfirmate}</span>
          </button>
          <button
            className={liveChip(statusFilter === "cancelled")}
            onClick={() => setStatusFilter(statusFilter === "cancelled" ? "all" : "cancelled")}
            type="button"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#D9534F]" />
            Anulate <span className="tabular-nums">{liveStats.anulate}</span>
          </button>
          {liveStats.urmatoarea === null ? (
            liveStats.valide === 0 ? null : (
              <span className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full border border-[#BEE3D2] bg-[#E4F6EE] px-3 text-[14px] font-normal text-[#12654C]">
                Toți au sosit
              </span>
            )
          ) : (
            <button
              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-vteal-700 px-3 text-[14px] font-normal text-white"
              onClick={() => {
                setSelectedDate(new Date(liveStats.urmatoarea!.start_date_time));
                setView("day");
              }}
              title={
                liveStats.urmatoarea.confirmation_status === "Răspuns DA"
                  ? "Primul pacient care încă nu a sosit (confirmat)"
                  : "Primul pacient care încă nu a sosit — încă neconfirmat"
              }
              type="button"
            >
              Următoarea <span className="tabular-nums">{formatTime(liveStats.urmatoarea.start_date_time)}</span>
              <span className="max-w-[110px] truncate font-medium text-white/85">
                {liveStats.urmatoarea.patient_display_name}
              </span>
              {liveStats.urmatoarea.confirmation_status === "Răspuns DA" ? null : (
                <span aria-label="neconfirmată" className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#FFC46B]" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* MED-UI-011: timeline pe zile - ordine cronologica, usor de citit si de personal ne tehnic */}
      <div className="mt-4 px-4 pb-6 lg:px-6">
        <div className="mx-auto w-full max-w-3xl lg:mx-0 lg:max-w-none">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="whitespace-nowrap text-[15px] font-medium tracking-[-0.01em] text-ink">
              {view === "day" ? capitalize(longDay.format(selectedDate)) : "Orar pe zile"}
            </h2>
            <p className="shrink-0 whitespace-nowrap text-[14px] font-normal text-gunmetal/60">
              {visible.length} {visible.length === 1 ? "programare" : "programări"}
              {view === "day"
                ? ` · ${dayLocations} ${dayLocations === 1 ? "locație" : "locații"}`
                : ` · ${dayGroups.length} ${dayGroups.length === 1 ? "zi" : "zile"}`}
            </p>
          </div>

          {appointmentsQuery.isPending ? (
            <div className="mt-3 space-y-2">
              {[0, 1, 2].map((key) => (
                <div className="h-[74px] animate-pulse rounded-[18px] bg-white/70" key={key} />
              ))}
            </div>
          ) : dayGroups.length === 0 ? (
            <div className="mt-3 rounded-[18px] border border-cloud/70 bg-white px-4 py-6 text-center">
              <p className="whitespace-nowrap text-[14px] font-medium text-gunmetal/70">
                Nicio programare în perioada selectată.
              </p>
              <p className="mt-1 whitespace-nowrap text-[14px] text-subdued">
                {selectedLocationName} · {selectedDoctorName}
              </p>
              {/* MED-UX-036: daca ziua e goala, aratam urmatoarea programare din aplicatie,
 ca sa nu para ca programarea facuta la telefon „a disparut”. */}
              {nextUpcoming === null ? null : (
                <div className="mx-auto mt-3 max-w-md rounded-[14px] border border-[#B9E7DA] bg-[#F2FBF7] px-3 py-2 text-left">
                  <p className="text-[14px] font-normal uppercase tracking-[0.08em] text-[#12654C]">
                    Următoarea programare din aplicație
                  </p>
                  <p className="mt-0.5 text-[14px] font-normal text-ink">
                    {nextUpcomingLabel} · {formatTime(nextUpcoming.start_date_time)}–
                    {formatTime(nextUpcoming.end_date_time)}
                  </p>
                  <button
                    className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-vteal-700 px-3 py-1.5 text-[14px] font-normal text-white"
                    onClick={() => setSelectedDate(new Date(nextUpcoming.start_date_time))}
                    type="button"
                  >
                    Vezi ziua
                  </button>
                </div>
              )}
              {/* MED-UX-012: ecranul gol trebuie sa-ti spuna ce poti face, nu doar ca e gol. */}
              <button
                className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-vteal-700 px-3.5 py-2 text-[14px] font-normal text-white transition active:opacity-90"
                onClick={() => navigate("/programari/nou_1")}
                type="button"
              >
                Programare nouă
              </button>
            </div>
          ) : (
            <>
              {/* Mobil: blocuri de zi cu timeline cronologic (toate vizualizarile) */}
              <div className="mt-3 lg:hidden">
                {dayGroups.map((group) => (
                  <section className="mb-3 break-inside-avoid lg:mb-4" key={group.key}>
                    {view === "day" ? null : (
                      <div className="mb-2 flex items-center justify-between gap-2 rounded-[14px] border border-cloud/70 bg-white/85 px-3 py-2 lg:py-1.5">
                        <span className="truncate text-[14px] font-normal text-ink">
                          {dayGroupLabel(group.date, today)}
                        </span>
                        <span className="shrink-0 text-[14px] font-normal text-subdued">
                          {group.items.length} {group.items.length === 1 ? "programare" : "programări"}
                        </span>
                      </div>
                    )}

                    <ol className="space-y-1.5 lg:space-y-1">
                      {group.items.map((appointment) => {
                        // MED-SLOT-011: randurile din MedSoft — ocupat, fara nume, sursa „MedSoft”.
                        if (appointment.appointment_id < 0) {
                          return (
                            <li className="flex items-stretch gap-2" key={`medsoft-${appointment.appointment_id}`}>
                              <span className="w-[54px] shrink-0 pt-[3px] text-right lg:w-[80px]">
                                <span className="block text-[15px] font-medium leading-tight tabular-nums text-gunmetal/70 lg:hidden">
                                  {formatTime(appointment.start_date_time)}
                                </span>
                                <span className="block text-[14px] font-normal tabular-nums text-subdued lg:hidden">
                                  {formatTime(appointment.end_date_time)}
                                </span>
                                <span className="hidden text-[14px] font-normal leading-tight tabular-nums text-gunmetal/70 lg:block">
                                  {formatTime(appointment.start_date_time)}–{formatTime(appointment.end_date_time)}
                                </span>
                              </span>

                              <span className="relative flex w-4 shrink-0 justify-center">
                                <span className="absolute -top-1 -bottom-1 w-px bg-cloud" aria-hidden />
                                <span className="relative z-10 mt-[9px] h-3 w-3 rounded-full bg-[#C9CDD4] ring-2 ring-white" />
                              </span>

                              <div className="flex min-w-0 flex-1 items-start gap-2.5 rounded-[16px] border border-dashed border-[#D6DEE6] bg-[#F6F7F9] px-3 py-2 lg:px-2.5 lg:py-1.5">
                                <span className="min-w-0 flex-1">
                                  <span className="flex items-start justify-between gap-2">
                                    <span className="min-w-0 flex-1 text-[14px] font-medium leading-snug text-gunmetal/60">
                                      — fără nume —
                                    </span>
                                    <span className="shrink-0 self-start whitespace-nowrap rounded-full bg-[#E7EAF0] px-1.5 py-[1px] text-[14px] font-normal text-[#4A5568]">
                                      Ocupat
                                    </span>
                                  </span>
                                  <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[14px] text-subdued">
                                    <span className="truncate font-medium text-[#3D4B57]">
                                      {appointment.doctor_display_name}
                                    </span>
                                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#EDF1F5] px-1.5 py-[1px] text-[14px] font-normal uppercase tracking-[0.04em] text-[#4A5568]">
                                      <Headset className="h-3 w-3" strokeWidth={2} />
                                      MedSoft
                                    </span>
                                  </span>
                                </span>
                              </div>
                            </li>
                          );
                        }

                        const status = statusOf(appointment);

                        return (
                          <li className="flex items-stretch gap-2" key={appointment.appointment_id}>
                            <span className="w-[54px] shrink-0 pt-[3px] text-right lg:w-[80px]">
                              {/* mobil: ora start peste ora final; desktop: intervalul pe un rand */}
                              <span className="block text-[15px] font-medium leading-tight tabular-nums text-ink lg:hidden">
                                {formatTime(appointment.start_date_time)}
                              </span>
                              <span className="block text-[14px] font-normal tabular-nums text-subdued lg:hidden">
                                {formatTime(appointment.end_date_time)}
                              </span>
                              <span className="hidden text-[14px] font-normal leading-tight tabular-nums text-ink lg:block">
                                {formatTime(appointment.start_date_time)}–{formatTime(appointment.end_date_time)}
                              </span>
                            </span>

                            <span className="relative flex w-4 shrink-0 justify-center">
                              <span className="absolute -top-1 -bottom-1 w-px bg-cloud" aria-hidden />
                              <span
                                className="relative z-10 mt-[9px] h-3 w-3 rounded-full ring-2 ring-white"
                                style={{ backgroundColor: status.color }}
                              />
                            </span>

                            <button
                              className="flex min-w-0 flex-1 items-start gap-2.5 rounded-[16px] border border-cloud/70 bg-white px-3 py-2 text-left transition active:scale-[0.995] lg:px-2.5 lg:py-1.5"
                              onClick={() => navigate(`/programari/${appointment.appointment_id}`)}
                              type="button"
                            >
                              <span className="min-w-0 flex-1">
                                <span className="flex items-start justify-between gap-2">
                                  <span className="min-w-0 flex-1 text-[14px] font-medium leading-snug text-ink">
                                    {appointment.patient_display_name}
                                  </span>
                                  {/* MED-UX-013: sursa + confirmarea, si pe cardul de mobil (acelasi limbaj vizual). */}
                                  <span className="mt-0.5 flex shrink-0 items-center gap-1 text-[14px] font-normal tracking-[0.02em] text-subdued">
                                    {(appointment.appointment_notes ?? "").trim().startsWith("[voice:") ? (
                                      <AudioLines className="h-3 w-3 text-vteal-600" strokeWidth={2.2} />
                                    ) : (
                                      <Headset className="h-3 w-3 text-gunmetal/40" strokeWidth={2.2} />
                                    )}
                                    {appointment.confirmation_status === "Răspuns DA" ? (
                                      <BadgeCheck className="ml-0.5 h-3 w-3 text-[#0E8F6C]" strokeWidth={2.2} />
                                    ) : null}
                                  </span>
                                  <span
                                    className={`shrink-0 self-start whitespace-nowrap rounded-full px-1.5 py-[1px] text-[14px] font-normal ${
                                      STATUS_PILL_TONES[status.tone]
                                    }`}
                                    title={status.label}
                                  >
                                    {status.short}
                                  </span>
                                </span>
                                {/* MED-UI-012: medic + locatie pe acelasi rand (compact pe desktop) */}
                                <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[14px] leading-snug">
                                  <span className="min-w-0 truncate font-medium text-gunmetal/65">
                                    Dr. {appointment.doctor_display_name}
                                  </span>
                                  <span className="flex min-w-0 items-center gap-1">
                                    <MapPin className="h-3 w-3 shrink-0 text-subdued" strokeWidth={1.8} />
                                    <span className="min-w-0 truncate font-medium text-subdued">
                                      {appointment.location_name ?? appointment.location_city ?? "—"}
                                    </span>
                                  </span>
                                </span>
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ol>
                  </section>
                ))}
              </div>

              {/* MED-UX-005: pe desktop coloanele zilelor stau in stanga, iar detaliul programarii
 selectate in dreapta - contextul rămâne pe ecran, fara sa te scoata din lista. */}
              <div className="mt-3 hidden lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-4">
                <div className="lg:grid lg:auto-cols-[minmax(280px,340px)] lg:grid-flow-col lg:justify-start lg:gap-2.5 lg:overflow-x-auto lg:pb-2">
                  {dayGroups.map((column) => (
                    <section className="flex min-w-0 flex-col" key={column.key}>
                      {/* MED-UI-013: antetul coloanei deschide acea zi in vizualizarea „Zi"*/}
                      <button
                        className={`mb-2 flex w-full items-center justify-between gap-2 rounded-[14px] border px-2.5 py-1.5 text-left transition ${
                          column.date.getTime() === today.getTime()
                            ? "border-primary/30 bg-primarySoft hover:border-primary/50"
                            : "border-cloud/70 bg-white/85 hover:border-primary/40"
                        } ${view === "day" ? "cursor-default" : ""}`}
                        onClick={() => {
                          setSelectedDate(column.date);

                          if (view !== "day") {
                            setView("day");
                          }
                        }}
                        title={view === "day" ? undefined : `Deschide ziua ${dayColumnLabel(column.date, today)}`}
                        type="button"
                      >
                        <span className="truncate text-[14px] font-normal text-ink">
                          {dayColumnLabel(column.date, today)}
                        </span>
                        <span className="shrink-0 text-[14px] font-normal text-subdued">{column.items.length}</span>
                      </button>

                      <ol className="space-y-1.5">
                        {column.items.map((appointment) => {
                          const status = statusOf(appointment);

                          return (
                            <li key={appointment.appointment_id}>
                              <button
                                className="w-full rounded-[14px] border border-cloud/70 bg-white px-2.5 py-1.5 text-left transition hover:border-primary/40 active:scale-[0.995]"
                                onClick={() => setSelectedAppointmentId(appointment.appointment_id)}
                                type="button"
                              >
                                <span className="flex items-center justify-between gap-1">
                                  <span className="min-w-0 truncate text-[14px] font-normal tabular-nums text-ink">
                                    {/* MED-UI-013: in luna coloanele sunt inguste -> doar ora de start */}
                                    {view === "month"
                                      ? formatTime(appointment.start_date_time)
                                      : `${formatTime(appointment.start_date_time)}–${formatTime(appointment.end_date_time)}`}
                                  </span>
                                  <span
                                    className={`shrink-0 whitespace-nowrap rounded-full px-1 py-[1px] text-[14px] font-normal ${
                                      STATUS_PILL_TONES[status.tone]
                                    }`}
                                    title={status.label}
                                  >
                                    {status.short}
                                  </span>
                                </span>
                                <span className="mt-0.5 block truncate text-[14px] font-normal leading-snug text-ink">
                                  {appointment.patient_display_name}
                                </span>
                                <span className="block truncate text-[14px] font-normal text-gunmetal/65">
                                  Dr. {appointment.doctor_display_name}
                                </span>
                                {/**
                                 * MED-UX-013: sursa programarii, direct pe card. Programarile facute de
                                 * agentul vocal au marcajul [voice:<id>] in note (venit din voice-booking),
                                 * restul sunt de la receptie. Iconitele sunt din biblioteca aplicatiei.
                                 */}
                                <span className="mt-1 flex items-center gap-1 text-[14px] font-normal tracking-[0.02em] text-subdued">
                                  {(appointment.appointment_notes ?? "").trim().startsWith("[voice:") ? (
                                    <>
                                      <AudioLines className="h-3 w-3 text-vteal-600" strokeWidth={2.2} />
                                      Agent vocal
                                    </>
                                  ) : (
                                    <>
                                      <Headset className="h-3 w-3 text-gunmetal/40" strokeWidth={2.2} />
                                      Recepție
                                    </>
                                  )}
                                  {appointment.confirmation_status === "Răspuns DA" ? (
                                    <>
                                      <BadgeCheck className="ml-1 h-3 w-3 text-[#0E8F6C]" strokeWidth={2.2} />
                                      Confirmat
                                    </>
                                  ) : null}
                                </span>
                                <span className="block truncate text-[14px] text-subdued">
                                  {appointment.location_name ?? appointment.location_city ?? "—"}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ol>
                    </section>
                  ))}
                </div>

                {/* MED-UX-005: detaliul programarii selectate + actiuni, fara schimbare de ecran. */}
                <aside className="lg:sticky lg:top-4">
                  <div className="rounded-[18px] border border-cloud/70 bg-white p-3.5">
                    <p className="text-[14px] font-normal uppercase tracking-[0.1em] text-subdued">
                      Detaliu programare
                    </p>
                    {selectedAppointment === null ? (
                      <p className="mt-2 text-[14px] leading-snug text-subdued">
                        Alege o programare din coloane ca sa vezi detaliul si actiunile aici, fara sa pierzi lista din
                        fata.
                      </p>
                    ) : (
                      <>
                        <p className="mt-2 text-[15px] font-medium leading-snug text-ink">
                          {selectedAppointment.patient_display_name}
                        </p>
                        <p className="mt-0.5 text-[14px] font-normal tabular-nums text-subdued">
                          {formatTime(selectedAppointment.start_date_time)}–
                          {formatTime(selectedAppointment.end_date_time)} ·{""}
                          {new Date(selectedAppointment.start_date_time).toLocaleDateString("ro-RO", {
                            timeZone: "Europe/Bucharest",
                            weekday: "long",
                            day: "2-digit",
                            month: "2-digit",
                          })}
                        </p>
                        <p className="mt-1 text-[14px] text-gunmetal/75">
                          Dr. {selectedAppointment.doctor_display_name}
                        </p>
                        {selectedAppointment.location_name === null ||
                        selectedAppointment.location_name === undefined ? null : (
                          <p className="text-[14px] text-gunmetal/75">{selectedAppointment.location_name}</p>
                        )}
                        <span className="mt-2 inline-flex">
                          <span
                            className={`rounded-full px-2 py-[3px] text-[14px] font-normal ${
                              STATUS_PILL_TONES[statusOf(selectedAppointment).tone]
                            }`}
                          >
                            {statusOf(selectedAppointment).label}
                          </span>
                        </span>

                        {/* MED-UX-021: actiunile de receptie, direct din panou (1 click). */}
                        <div className="mt-3 grid grid-cols-2 gap-1.5">
                          <button
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-vteal-700 px-2 py-2 text-[14px] font-normal text-white transition active:opacity-90 disabled:opacity-50"
                            disabled={selectedAppointment.checked_in_at !== null || sosireMutation.isPending}
                            onClick={() => {
                              setActiuneMesaj(null);
                              sosireMutation.mutate(selectedAppointment.appointment_id);
                            }}
                            type="button"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2.2} />
                            {selectedAppointment.checked_in_at === null ? "Sosit" : "A sosit"}
                          </button>
                          <button
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-cloud bg-white px-2 py-2 text-[14px] font-normal text-vteal-800 transition active:bg-vteal-50"
                            onClick={() => {
                              setActiuneMesaj(null);
                              const rest = Math.max(
                                0,
                                Number(selectedAppointment.services_total ?? 0) -
                                  Number(selectedAppointment.paid_total ?? 0),
                              );
                              setPlataSuma(rest > 0 ? String(rest) : "");
                              setPlataDeschisa((deschisa) => !deschisa);
                            }}
                            type="button"
                          >
                            <Wallet className="h-3.5 w-3.5" strokeWidth={2.2} />
                            Încasează
                          </button>
                          <button
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-cloud bg-white px-2 py-2 text-[14px] font-normal text-gunmetal/80 transition active:bg-cloud/40"
                            onClick={() => navigate(`/programari/${selectedAppointment.appointment_id}`)}
                            type="button"
                          >
                            <CalendarClock className="h-3.5 w-3.5" strokeWidth={2.2} />
                            Mută
                          </button>
                          <button
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#F3D6DA] bg-[#FBE9EC] px-2 py-2 text-[14px] font-normal text-[#9B3B48] transition active:opacity-80 disabled:opacity-50"
                            disabled={selectedAppointment.appointment_status === "Anulată" || anulareMutation.isPending}
                            onClick={() => {
                              if (window.confirm("Anulezi această programare?")) {
                                setActiuneMesaj(null);
                                anulareMutation.mutate(selectedAppointment.appointment_id);
                              }
                            }}
                            type="button"
                          >
                            <XCircle className="h-3.5 w-3.5" strokeWidth={2.2} />
                            Anulează
                          </button>
                        </div>

                        {plataDeschisa ? (
                          <div className="mt-2 rounded-xl border border-cloud/80 bg-app/60 p-2">
                            <div className="flex items-center gap-1.5">
                              <input
                                className="h-8 w-full min-w-0 rounded-lg border border-cloud bg-white px-2 text-[14px] tabular-nums text-ink outline-none"
                                inputMode="decimal"
                                onChange={(event) => setPlataSuma(event.target.value)}
                                placeholder="Sumă"
                                value={plataSuma}
                              />
                              <Select
                                className="h-8 shrink-0 rounded-lg border border-cloud bg-white px-1.5 text-[14px] font-normal text-ink outline-none"
                                onChange={(next) => setPlataMetoda(next as "numerar" | "card" | "transfer")}
                                options={[
                                  { value: "numerar", label: "Numerar" },
                                  { value: "card", label: "Card" },
                                  { value: "transfer", label: "Transfer" },
                                ]}
                                value={plataMetoda}
                              />
                            </div>
                            <div className="mt-1.5 flex items-center justify-between gap-2">
                              <span className="text-[14px] text-subdued">
                                De încasat:{""}
                                {Math.max(
                                  0,
                                  Number(selectedAppointment.services_total ?? 0) -
                                    Number(selectedAppointment.paid_total ?? 0),
                                )}
                                {""}
                                lei
                              </span>
                              <button
                                className="inline-flex items-center rounded-lg bg-vteal-700 px-2.5 py-1 text-[14px] font-normal text-white disabled:opacity-50"
                                disabled={plataMutation.isPending || Number(plataSuma.replace(",", ".")) <= 0}
                                onClick={() =>
                                  plataMutation.mutate({
                                    amount: Number(plataSuma.replace(",", ".")),
                                    appointmentId: selectedAppointment.appointment_id,
                                  })
                                }
                                type="button"
                              >
                                Salvează
                              </button>
                            </div>
                          </div>
                        ) : null}

                        {actiuneMesaj === null ? null : (
                          <p className="mt-2 text-[14px] font-normal text-vteal-800">{actiuneMesaj}</p>
                        )}

                        <div className="mt-2 flex flex-col gap-1.5">
                          <button
                            className="button-secondary w-full justify-center gap-2"
                            onClick={() => navigate(`/pacienti/${selectedAppointment.patient_id}`)}
                            type="button"
                          >
                            Fișa pacientului
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </aside>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
