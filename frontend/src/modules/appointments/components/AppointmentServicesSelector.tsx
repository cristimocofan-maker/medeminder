import { useQuery } from "@tanstack/react-query";
import { Check, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { DoctorListItem } from "../../doctors/doctors.types";
import { useDoctorServiceOverridesRegistry } from "../../doctors/components/doctor-services.store";
import { resolveDoctorServices } from "../../doctors/components/resolve-doctor-services";
import { listSpecializationServices } from "../../specializations/specializations.api";
import { getSpecializationTheme } from "../../specializations/components/specialization-theme";

export interface SelectedAppointmentService {
  durationMinutes: number | null;
  id: string;
  name: string;
  price: number;
}

interface AppointmentServicesSelectorProps {
  compact?: boolean;
  doctor: DoctorListItem | null;
  initialSelectedServiceIds?: Array<number | string>;
  onSelectedServicesChange?: (services: SelectedAppointmentService[]) => void;
  slotDurationMinutes: number | null;
  subtitle?: string;
  title?: string;
}

const formatPrice = (price: number): string => {
  return `${new Intl.NumberFormat("ro-RO").format(price)} lei`;
};

export const AppointmentServicesSelector = ({
  compact = false,
  doctor,
  initialSelectedServiceIds = [],
  onSelectedServicesChange,
  slotDurationMinutes,
  subtitle = "Serviciile afișate sunt cele efective pentru medicul selectat, după aplicarea override-urilor locale.",
  title = "Servicii medicale",
}: AppointmentServicesSelectorProps): JSX.Element => {
  const { ensureLoaded, getOverrides } = useDoctorServiceOverridesRegistry();

  // serviciile medicului se incarca din baza (preturi/durati proprii, servicii ascunse sau exclusive)
  useEffect(() => {
    if (doctor !== null) {
      ensureLoaded(doctor.doctor_id);
    }
  }, [doctor, ensureLoaded]);
  const [searchValue, setSearchValue] = useState("");
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>(() => initialSelectedServiceIds.map(String));
  const onSelectedServicesChangeRef = useRef(onSelectedServicesChange);
  onSelectedServicesChangeRef.current = onSelectedServicesChange;
  const initialSelectionKey = initialSelectedServiceIds.map(String).join("|");
  const theme = getSpecializationTheme(doctor?.specialization_display_name ?? null);
  const specializationServicesQuery = useQuery({
    queryKey: ["specialization-services", doctor?.specialization_id],
    queryFn: async () => listSpecializationServices(doctor!.specialization_id),
    enabled: doctor !== null,
  });

  const resolvedServices = useMemo(() => {
    if (doctor === null) {
      return [];
    }

    return resolveDoctorServices(doctor, specializationServicesQuery.data ?? [], getOverrides(doctor.doctor_id));
  }, [doctor, getOverrides, specializationServicesQuery.data]);

  const selectedServices = useMemo(
    () => resolvedServices.filter((service) => selectedServiceIds.includes(String(service.id))),
    [resolvedServices, selectedServiceIds],
  );

  // Selectia persistata din DB devine selectia curenta (o singura data per set de id-uri).
  useEffect(() => {
    setSelectedServiceIds(initialSelectionKey === "" ? [] : initialSelectionKey.split("|"));
  }, [initialSelectionKey]);

  useEffect(() => {
    onSelectedServicesChangeRef.current?.(
      selectedServices.map((service) => ({
        durationMinutes: service.duration_minutes ?? null,
        id: String(service.id),
        name: service.name,
        price: service.price,
      })),
    );
  }, [selectedServices]);

  const normalizedSearchValue = searchValue.trim().toLocaleLowerCase("ro-RO");
  const filteredServices = useMemo(() => {
    if (normalizedSearchValue === "") {
      return resolvedServices;
    }

    return resolvedServices.filter((service) =>
      service.name.toLocaleLowerCase("ro-RO").includes(normalizedSearchValue),
    );
  }, [normalizedSearchValue, resolvedServices]);

  const totalPrice = selectedServices.reduce((total, service) => total + service.price, 0);

  const toggleService = (serviceId: number | string): void => {
    const normalizedId = String(serviceId);

    setSelectedServiceIds((currentValue) => {
      if (currentValue.includes(normalizedId)) {
        return currentValue.filter((currentServiceId) => currentServiceId !== normalizedId);
      }

      return [...currentValue, normalizedId];
    });
  };

  return (
    <section
      className={`rounded-[32px] border ${theme.borderClassName} ${theme.surfaceClassName} ${compact ? "h-full p-4" : "p-5 md:p-6"}`}
    >
      <div>
        <h3 className={`${compact ? "text-lg" : "mt-4 text-xl"} font-medium text-ink`}>{title}</h3>
        {compact ? null : <p className="mt-2 text-sm text-slate-500">{subtitle}</p>}
      </div>

      {doctor === null ? (
        <div className="mt-5 rounded-3xl border border-dashed border-slate-200 bg-white/80 px-4 py-6 text-sm text-slate-500">
          Alege medicul pentru a vedea serviciile efective disponibile.
        </div>
      ) : resolvedServices.length === 0 ? (
        <div className="mt-5 rounded-3xl border border-dashed border-slate-200 bg-white/80 px-4 py-6 text-sm text-slate-500">
          Nu există servicii active disponibile pentru medicul selectat.
        </div>
      ) : (
        <>
          <div className="mt-4">
            <label
              className="flex items-center justify-between gap-2 text-sm font-medium uppercase tracking-[0.18em] text-slate-500"
              htmlFor={`appointment-services-search-${compact ? "compact" : "default"}`}
            >
              <span>Căutare servicii</span>
              {compact ? (
                <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[14px] font-normal tracking-normal text-slate-700">
                  {filteredServices.length} {filteredServices.length === 1 ? "serviciu" : "servicii"}
                </span>
              ) : null}
            </label>
            <div className="relative mt-2">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                className={`input-base pl-11 ${compact ? "min-h-11 py-2.5 text-sm" : ""}`}
                id={`appointment-services-search-${compact ? "compact" : "default"}`}
                onChange={(event) => setSearchValue(event.target.value)}
                placeholder="Caută după nume serviciu"
                value={searchValue}
              />
            </div>
          </div>

          <div className="mt-4 flex flex-col gap-3 xl:flex-row xl:items-start">
            <div className="min-w-0 w-full xl:max-w-[560px] xl:flex-1">
              {/* MED-UX-014: cap de tabel, ca sa se citeasca usor ce e fiecare coloana. */}
              <div className="mb-1 flex items-center gap-2.5 px-2.5 text-[14px] font-normal uppercase tracking-[0.12em] text-slate-400">
                <span className="w-[18px] shrink-0" />
                <span className="min-w-0 flex-1">Serviciu</span>
                <span className="w-[52px] shrink-0 text-right">Durată</span>
                <span className="w-[86px] shrink-0 text-right">Preț</span>
              </div>
              <div className={`overflow-y-auto pr-1 ${compact ? "max-h-[300px]" : "max-h-[420px]"}`}>
                <div className="space-y-1">
                  {filteredServices.map((service) => {
                    const isSelected = selectedServiceIds.includes(String(service.id));

                    return (
                      <button
                        aria-checked={isSelected}
                        className={`flex w-full items-center gap-2.5 border text-left transition ${
                          compact ? "rounded-lg px-2.5 py-1.5" : "rounded-xl px-3 py-2"
                        } ${
                          isSelected
                            ? "border-primary/60 bg-[#F4F6F0] shadow-[inset_0_0_0_1px_rgba(154,52,18,0.15)]"
                            : "border-[#E9ECE5] bg-white hover:border-primary/30 hover:bg-[#F8F9F4]"
                        }`}
                        key={service.id}
                        onClick={() => toggleService(service.id)}
                        role="checkbox"
                        title={service.name}
                        type="button"
                      >
                        {/* MED-UX-014: un singur rand - bifa, nume, durata, pret. */}
                        <span
                          aria-hidden="true"
                          className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border transition ${
                            isSelected ? "border-primary bg-primary text-white" : "border-[#D2D7CD] bg-white"
                          }`}
                        >
                          {isSelected ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[14px] font-medium leading-tight text-ink">
                          {service.name}
                        </span>
                        <span className="w-[52px] shrink-0 text-right text-[14px] font-normal tabular-nums text-[#6E8189]">
                          {service.duration_minutes !== undefined ? `${service.duration_minutes} min` : "—"}
                        </span>
                        <span className="w-[86px] shrink-0 text-right text-[14px] font-normal tabular-nums text-ink">
                          {formatPrice(service.price)}
                        </span>
                      </button>
                    );
                  })}

                  {filteredServices.length === 0 ? (
                    <div className="rounded-3xl border border-dashed border-slate-200 bg-white/80 px-4 py-6 text-sm text-slate-500">
                      Nu există servicii care corespund căutării curente.
                    </div>
                  ) : null}
                </div>
              </div>

              {/* MED-UX-014: fara texte de instructiune - lista se vede singura. */}
            </div>

            <div
              className={`w-full rounded-3xl border xl:w-[300px] xl:shrink-0 ${theme.softPanelClassName} ${compact ? "p-3" : "p-4"}`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium uppercase tracking-[0.18em] text-slate-500">Selecție curentă</p>
                {selectedServices.length > 0 ? (
                  <button
                    className="rounded-lg px-2 py-0.5 text-[14px] font-normal text-[#0F4C5C] transition hover:bg-white"
                    onClick={() => setSelectedServiceIds([])}
                    type="button"
                  >
                    Golește
                  </button>
                ) : null}
              </div>

              {selectedServices.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">Niciun serviciu selectat.</p>
              ) : (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {selectedServices.map((service) => (
                    <button
                      aria-label={`Elimină ${service.name}`}
                      className={`max-w-full truncate rounded-full font-normal ${compact ? "px-2.5 py-1 text-[14px]" : "px-3 py-1.5 text-[14px]"} ${theme.badgeClassName}`}
                      key={service.id}
                      onClick={() => toggleService(service.id)}
                      type="button"
                    >
                      {service.name}
                    </button>
                  ))}
                </div>
              )}

              <div
                className={`mt-2 flex items-center justify-between gap-2 rounded-2xl bg-white/90 ${compact ? "px-3 py-2" : "px-4 py-3"}`}
              >
                <div className="min-w-0">
                  <p className="text-[14px] font-normal uppercase tracking-[0.14em] text-[#6E8189]">Total de plată</p>
                  <p className={`${compact ? "mt-0.5 text-2xl" : "mt-1 text-3xl"} font-medium leading-none text-ink`}>
                    {formatPrice(totalPrice)}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-[#EAF4F3] px-3 py-1 text-[14px] font-normal text-[#0F4C5C]">
                  {selectedServices.length} {selectedServices.length === 1 ? "serviciu" : "servicii"}
                </span>
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
};
