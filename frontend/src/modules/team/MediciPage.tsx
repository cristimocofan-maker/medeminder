import { useQuery } from "@tanstack/react-query";
import { useMobileMenu } from "../../layouts/mobile-menu.context";
import { ChevronRight, Search, SlidersHorizontal, UserRound } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { listDoctors, listSpecializationOptions } from "../doctors/doctors.api";
import { listClinicLocations } from "../clinic-locations/clinic-locations.api";
import { listAppointments } from "../appointments/appointments.api";
import { Avatar, CardList, FilterChip, GradientHeader, ListRow, OverlapCard, Pill } from "../../shared/ui/mobile-kit";
// MED-TZ-003: ora României peste tot.
import { roAddDays, roStartOfDay } from "../../shared/time/ro-time";

/**
 * MED-UI-010: ecranul "Medici" din mockup - cautare, filtre pe specialitate,
 * lista cu initiale si numarul de programari din perioada.
 */

// MED-TZ-003: zilele se calculează în ora României, nu în fusul telefonului.
const startOfDay = (value: Date): Date => roStartOfDay(value);
const addDays = (value: Date, days: number): Date => roAddDays(value, days);

export const MediciPage = (): JSX.Element => {
  const { openMobileMenu } = useMobileMenu();
  const navigate = useNavigate();
  const [term, setTerm] = useState("");
  const [specialty, setSpecialty] = useState<string>("all");

  const today = useMemo(() => startOfDay(new Date()), []);
  const inSevenDays = useMemo(() => addDays(today, 7), [today]);

  const doctorsQuery = useQuery({
    queryKey: ["medici-mobile"],
    queryFn: () => listDoctors({ page: 1, page_size: 300, sort_by: "doctor_id", sort_direction: "asc" }),
    staleTime: 5 * 60_000,
  });

  const specialtiesQuery = useQuery({
    queryKey: ["medici-specialitati"],
    queryFn: listSpecializationOptions,
    staleTime: 10 * 60_000,
  });

  const locationsQuery = useQuery({
    queryKey: ["medici-locatii"],
    queryFn: listClinicLocations,
    staleTime: 10 * 60_000,
  });

  const appointmentsQuery = useQuery({
    queryKey: ["medici-programari", today.toISOString()],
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

  const doctors = doctorsQuery.data?.items ?? [];
  const locations = locationsQuery.data ?? [];
  const appointments = appointmentsQuery.data ?? [];

  const loadByDoctor = useMemo(() => {
    const map = new Map<number, number>();

    for (const appointment of appointments) {
      if (appointment.appointment_status === "Anulată") {
        continue;
      }

      map.set(appointment.doctor_id, (map.get(appointment.doctor_id) ?? 0) + 1);
    }

    return map;
  }, [appointments]);

  const specialtyChips = useMemo(() => {
    const counts = new Map<string, number>();

    for (const doctor of doctors) {
      const name = doctor.specialization_display_name;

      if (name === undefined || name === null || name === "") {
        continue;
      }

      counts.set(name, (counts.get(name) ?? 0) + 1);
    }

    return [...counts.entries()]
      .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0], "ro"))
      .slice(0, 8)
      .map(([name, count]) => ({ name, count }));
  }, [doctors]);

  const visible = useMemo(() => {
    const needle = term.trim().toLowerCase();

    return doctors.filter((doctor) => {
      const matchesTerm =
        needle === "" ||
        doctor.doctor_display_name.toLowerCase().includes(needle) ||
        (doctor.specialization_display_name ?? "").toLowerCase().includes(needle);
      const matchesSpecialty = specialty === "all" || doctor.specialization_display_name === specialty;

      return matchesTerm && matchesSpecialty;
    });
  }, [doctors, specialty, term]);

  const activeLocations = locations.filter((location) => location.is_active !== false).length;

  return (
    <div className="mx-auto min-h-screen w-full max-w-[720px] bg-app pb-28 lg:max-w-none lg:pb-8">
      <GradientHeader
        onMenu={openMobileMenu}
        eyebrow="Echipă"
        title="Medici"
        subtitle={`${doctors.length} medici · ${activeLocations} locații active`}
        action={
          <button
            aria-label="Adaugă medic"
            className="mt-6 grid h-10 w-10 place-items-center rounded-full bg-white/15 text-lg font-medium transition hover:bg-white/25"
            onClick={() => navigate("/doctori/nou")}
            type="button"
          >
            +
          </button>
        }
      />

      <div className="relative z-10 -mt-10 px-4 lg:px-6">
        <OverlapCard className="!p-3">
          <div className="flex items-center gap-2 rounded-2xl bg-app px-3 py-2.5">
            <Search className="h-4 w-4 text-subdued" />
            <input
              className="w-full bg-transparent text-[14px] font-normal text-vteal-900 outline-none placeholder:text-subdued"
              onChange={(event) => setTerm(event.target.value)}
              placeholder="Caută medic, specialitate..."
              value={term}
            />
            <SlidersHorizontal className="h-4 w-4 text-subdued" />
          </div>
        </OverlapCard>
      </div>

      <div className="mt-4 flex gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:px-6">
        <FilterChip
          active={specialty === "all"}
          count={doctors.length}
          label="Toți"
          onClick={() => setSpecialty("all")}
        />
        {specialtyChips.map((chip) => (
          <FilterChip
            active={specialty === chip.name}
            count={chip.count}
            key={chip.name}
            label={chip.name}
            onClick={() => setSpecialty(specialty === chip.name ? "all" : chip.name)}
          />
        ))}
      </div>

      <div className="mt-3 px-4 lg:px-6">
        {doctorsQuery.isPending ? (
          <CardList>
            <ListRow title="Se încarcă medicii…" />
          </CardList>
        ) : visible.length === 0 ? (
          <CardList>
            <ListRow title="Niciun medic găsit" subtitle="Încearcă alt nume sau altă specialitate." />
          </CardList>
        ) : (
          <CardList>
            {visible.map((doctor, index) => {
              const load = loadByDoctor.get(doctor.doctor_id) ?? 0;

              return (
                <div className={index === 0 ? "" : "border-t border-vteal-100"} key={doctor.doctor_id}>
                  <ListRow
                    leading={<Avatar name={doctor.doctor_display_name} />}
                    onClick={() => navigate(`/echipa/${doctor.doctor_id}`)}
                    subtitle={doctor.specialization_display_name ?? ""}
                    title={`Dr. ${doctor.doctor_display_name}`}
                    trailing={
                      <span className="flex shrink-0 items-center gap-1.5">
                        {load > 0 ? <Pill label={`${load} progr.`} tone="teal" /> : null}
                        {doctor.is_active === false ? <Pill label="Inactiv" /> : null}
                        <ChevronRight className="h-4 w-4 text-vteal-300" />
                      </span>
                    }
                  />
                </div>
              );
            })}
          </CardList>
        )}
      </div>

      <div className="mt-4 flex items-center justify-center gap-1.5 px-4 text-[14px] font-normal text-subdued">
        <UserRound className="h-3.5 w-3.5" />
        Programări numărate pentru următoarele 7 zile
      </div>
    </div>
  );
};
