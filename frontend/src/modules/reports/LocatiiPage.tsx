import { useQuery } from "@tanstack/react-query";
import { useMobileMenu } from "../../layouts/mobile-menu.context";
import { ChevronRight, MapPin } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { listAppointments } from "../appointments/appointments.api";
import { listClinicLocations, type ClinicLocation } from "../clinic-locations/clinic-locations.api";
import { FilterChip, GradientHeader, OverlapCard } from "../../shared/ui/mobile-kit";
// MED-TZ-003: ora României peste tot.
import { roAddDays, roStartOfDay } from "../../shared/time/ro-time";

/**
 * MED-UI-010: "Programari - Locatii" din mockup: fiecare punct de lucru cu
 * numarul de programari, pacientii unici si incasarile din perioada afisata.
 */

// MED-TZ-003: zilele se calculează în ora României, nu în fusul telefonului.
const startOfDay = (value: Date): Date => roStartOfDay(value);
const addDays = (value: Date, days: number): Date => roAddDays(value, days);

const formatMoney = (value: number): string =>
  new Intl.NumberFormat("ro-RO", { maximumFractionDigits: 0 }).format(value);

const ziScurta = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", day: "2-digit", month: "2-digit" });
const ziLunga = new Intl.DateTimeFormat("ro-RO", {
  timeZone: "Europe/Bucharest",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

export const LocatiiPage = (): JSX.Element => {
  const { openMobileMenu } = useMobileMenu();
  const navigate = useNavigate();
  const [selected, setSelected] = useState<number | "all">("all");

  const today = useMemo(() => startOfDay(new Date()), []);
  const inSevenDays = useMemo(() => addDays(today, 7), [today]);
  // MED-TZ-003 + cererea utilizatorului (19.12.2026): intervalul selectat se vede pe ecran.
  // Fereastra citită e [azi, azi + 7 zile) — 7 zile calendaristice, ultima zi e azi + 6.
  const intervalLabel = `${ziScurta.format(today)} – ${ziLunga.format(addDays(today, 6))}`;

  const locationsQuery = useQuery({
    queryKey: ["locatii-page"],
    queryFn: listClinicLocations,
    staleTime: 10 * 60_000,
  });

  const appointmentsQuery = useQuery({
    queryKey: ["locatii-programari", today.toISOString()],
    queryFn: async () => {
      const response = await listAppointments({
        page: 1,
        page_size: 300,
        start_date_time_from: today.toISOString(),
        start_date_time_to: inSevenDays.toISOString(),
        sort_by: "start_date_time",
        sort_direction: "asc",
      });

      return response.items;
    },
    staleTime: 60_000,
  });

  const locations = (locationsQuery.data ?? []).filter((location) => location.is_active !== false);
  const appointments = appointmentsQuery.data ?? [];

  const stats = useMemo(() => {
    const map = new Map<number, { total: number; patients: Set<number>; money: number }>();

    for (const appointment of appointments) {
      if (appointment.appointment_status === "Anulată") {
        continue;
      }

      const locationId = appointment.location_id;

      if (locationId === null || locationId === undefined) {
        continue;
      }

      const entry = map.get(locationId) ?? { total: 0, patients: new Set<number>(), money: 0 };

      entry.total += 1;
      entry.patients.add(appointment.patient_id);
      entry.money += Number(appointment.paid_total ?? 0);
      map.set(locationId, entry);
    }

    return map;
  }, [appointments]);

  const visible = selected === "all" ? locations : locations.filter((location) => location.location_id === selected);
  const totalAppointments = [...stats.values()].reduce((sum, entry) => sum + entry.total, 0);
  const totalMoney = [...stats.values()].reduce((sum, entry) => sum + entry.money, 0);

  /** MED-UX-LOC-001: comparatie fara diacritice pentru „Craiova”. */
  const normalizeaza = (value: string | null | undefined): string =>
    (value ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();

  // MED-UX-LOC-001: Craiova este locatia principala — cardul cel mai mare; restul, carduri mai mici.
  // Daca nu exista Craiova, principala este locatia cu cele mai multe programari din perioada.
  const principala: ClinicLocation | null =
    locations.find((location) => normalizeaza(location.city ?? location.name).includes("craiova")) ??
    [...locations].sort(
      (left, right) => (stats.get(right.location_id)?.total ?? 0) - (stats.get(left.location_id)?.total ?? 0),
    )[0] ??
    null;
  const principalaVizibila =
    principala !== null && visible.some((location) => location.location_id === principala.location_id)
      ? principala
      : null;
  const secundare = visible.filter((location) => location.location_id !== principalaVizibila?.location_id);

  const deschide = (location: ClinicLocation): void => {
    // MED-UX-LOC-001: cardul duce la programarile locatiei (filtrul `loc` exista in /programari).
    navigate(`/programari?loc=${location.location_id}`);
  };

  return (
    <div className="mx-auto min-h-screen w-full max-w-[720px] bg-app pb-28 lg:max-w-none lg:pb-8">
      <GradientHeader
        onMenu={openMobileMenu}
        eyebrow="Programări"
        title="Locații"
        subtitle={`${intervalLabel} · ${totalAppointments} ${totalAppointments === 1 ? "programare" : "programări"} · ${formatMoney(totalMoney)} lei`}
        overlap
      />

      <div className="relative z-10 -mt-6 px-4 lg:px-6">
        <OverlapCard className="!p-2.5">
          <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <FilterChip active={selected === "all"} label="Toate" onClick={() => setSelected("all")} />
            {locations.slice(0, 6).map((location) => (
              <FilterChip
                active={selected === location.location_id}
                key={location.location_id}
                label={location.city ?? location.name}
                onClick={() => setSelected(selected === location.location_id ? "all" : location.location_id)}
              />
            ))}
          </div>
          <p
            className="mt-2 flex items-center justify-center gap-1.5 text-[14px] font-normal text-subdued"
            data-testid="locatii-interval"
          >
            {intervalLabel}
          </p>
        </OverlapCard>
      </div>

      <div className="mt-4 space-y-2 px-4 lg:px-6">
        {locationsQuery.isPending ? (
          <div className="h-[150px] animate-pulse rounded-[22px] bg-white/70" />
        ) : visible.length === 0 ? (
          <div className="rounded-[18px] border border-cloud/70 bg-white px-4 py-8 text-center text-[14px] font-normal text-gunmetal/70">
            Nu există locații active.
          </div>
        ) : (
          <>
            {principalaVizibila === null ? null : (
              <button
                className="w-full rounded-[22px] border border-[#0B3B3B]/20 bg-gradient-to-br from-[#0B3B3B] via-[#0E5A66] to-[#087F8D] p-4 pb-5 text-left text-white shadow-sm transition active:scale-[0.995]"
                data-testid="locatie-card-principala"
                onClick={() => deschide(principalaVizibila)}
                type="button"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="grid h-11 w-11 place-items-center rounded-2xl bg-white/15">
                    <MapPin className="h-5 w-5" />
                  </span>
                  <ChevronRight className="h-5 w-5 text-white/70" />
                </div>
                <p className="mt-3 text-[20px] font-medium leading-tight">{principalaVizibila.name}</p>
                <p className="truncate text-[14px] font-normal text-white/75">
                  {[principalaVizibila.city, principalaVizibila.address].filter((parte) => parte !== null && parte !== "").join(" · ")}
                </p>
                <p className="mt-2 text-[14px] font-normal text-white/90">
                  {stats.get(principalaVizibila.location_id)?.total ?? 0}{" "}
                  {(stats.get(principalaVizibila.location_id)?.total ?? 0) === 1 ? "programare" : "programări"} ·{" "}
                  {stats.get(principalaVizibila.location_id)?.patients.size ?? 0}{" "}
                  {(stats.get(principalaVizibila.location_id)?.patients.size ?? 0) === 1 ? "pacient" : "pacienți"} ·{" "}
                  {formatMoney(stats.get(principalaVizibila.location_id)?.money ?? 0)} lei
                </p>
              </button>
            )}

            {secundare.length === 0 ? null : (
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
                {secundare.map((location) => {
                  const entry = stats.get(location.location_id);
                  const count = entry?.total ?? 0;
                  const money = entry?.money ?? 0;

                  return (
                    <button
                      className="flex h-full min-h-[92px] flex-col justify-between rounded-[18px] border border-cloud/70 bg-white p-3 text-left transition active:bg-vteal-100/50"
                      data-testid="locatie-card"
                      key={location.location_id}
                      onClick={() => deschide(location)}
                      type="button"
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-vteal-100 text-vteal-700">
                          <MapPin className="h-4 w-4" />
                        </span>
                        <ChevronRight className="h-4 w-4 shrink-0 text-vteal-300" />
                      </span>
                      <span className="mt-2 block">
                        <span className="block truncate text-[14px] font-medium text-ink">{location.name}</span>
                        <span className="block truncate text-[14px] font-normal text-gunmetal/60">
                          {count} {count === 1 ? "programare" : "programări"} · {formatMoney(money)} lei
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
