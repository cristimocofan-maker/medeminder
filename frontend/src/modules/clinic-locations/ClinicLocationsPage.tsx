import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Layers3, LoaderCircle, MapPin, Plus, Save, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import {
  createClinicLocation,
  listClinicLocations,
  removeClinicLocation,
  updateClinicLocation,
  type ClinicLocation,
  type ClinicLocationPayload,
} from "../clinic-locations/clinic-locations.api";
import { LocationServicesEditor } from "./LocationServicesEditor";
import { useAuth } from "../../auth/auth-context";
import { useToast } from "../../shared/ui/toast-provider";
import { FloatInput } from "../../shared/ui/float-field";

/**
 * MED-LOC-001: locatiile clinicii.
 *
 * Fiecare locatie are numele ei (ex. "Proctohelp - Craiova Centru"), adresa si telefonul.
 * Programul medicilor se configureaza separat pe fiecare locatie, din pagina de program a medicului.
 */

interface LocationForm {
  address: string;
  city: string;
  name: string;
  phone: string;
  /** MED-LOC-003: ce spune agentul cand pacientul intreaba "cum ajung?". */
  access_landmarks: string;
  access_transport: string;
  access_parking: string;
  access_entrance: string;
  maps_url: string;
}

const emptyForm: LocationForm = {
  address: "",
  city: "",
  name: "",
  phone: "",
  access_landmarks: "",
  access_transport: "",
  access_parking: "",
  access_entrance: "",
  maps_url: "",
};

type LocationAccessKey = "access_landmarks" | "access_transport" | "access_parking" | "access_entrance";

const ACCESS_FIELDS: Array<{ key: LocationAccessKey; label: string; placeholder: string }> = [
  { key: "access_landmarks", label: "Repere în zonă", placeholder: "ex. vis-a-vis de farmacie, lângă benzinărie" },
  { key: "access_transport", label: "Transport în comun", placeholder: "ex. tramvaiul 2, stația..." },
  { key: "access_parking", label: "Parcare", placeholder: "ex. în curtea clinicii, parcare publică la 100 m" },
  { key: "access_entrance", label: "Cum se intră", placeholder: "ex. etaj 1, interfon 18, intrarea din spate" },
];

/**
 * MED-LOC-003: blocul "Cum ajung pacienții".
 *
 * Textele ajung la agentul vocal (propozitia `spoken_access`) si, impreuna cu linkul de harta,
 * in SMS-ul trimis la cerere. Nimic nu se completeaza automat: ce e gol nu se rosteste.
 */
const LocationAccessFields = ({
  value,
  onChange,
}: {
  value: LocationForm;
  onChange: (patch: Partial<LocationForm>) => void;
}): JSX.Element => (
  <div className="mt-3 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-3">
    <p className="text-[14px] font-normal uppercase tracking-wide text-slate-500">Cum ajung pacienții</p>
    <p className="mt-1 text-[14px] text-slate-500">
      Ce spune agentul vocal când cineva întreabă de locație. Lasă gol câmpurile pentru care nu ai informație.
    </p>
    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
      {ACCESS_FIELDS.map((field) => (
        <FloatInput
          hint={field.placeholder}
          id={`access-${field.key}`}
          key={field.key}
          label={field.label}
          onChange={(event) => onChange({ [field.key]: event.target.value } as Partial<LocationForm>)}
          value={value[field.key]}
        />
      ))}
      <FloatInput
        hint="https://maps.app.goo.gl/..."
        id="access-maps-url"
        label="Link hartă (Google Maps)"
        onChange={(event) => onChange({ maps_url: event.target.value })}
        value={value.maps_url}
        wrapperClassName="sm:col-span-2"
      />
    </div>
    <p className="mt-2 text-[14px] text-slate-400">
      Linkul pleacă prin SMS doar dacă pacientul îl cere în apel. Trebuie să înceapă cu http:// sau https://.
    </p>
  </div>
);

const accessSummary = (locatie: ClinicLocation): string => {
  const parti = [locatie.access_landmarks, locatie.access_transport, locatie.access_parking, locatie.access_entrance]
    .map((parte) => (parte ?? "").trim())
    .filter((parte) => parte !== "");
  const areLink = (locatie.maps_url ?? "").trim() !== "";

  if (parti.length === 0 && !areLink) {
    return "";
  }

  const text = parti.join(" · ");

  if (!areLink) {
    return text;
  }

  return text === "" ? "Link hartă adăugat" : `${text} · link hartă`;
};

export const ClinicLocationsPage = (): JSX.Element => {
  const queryClient = useQueryClient();
  const { isSuperAdmin } = useAuth();
  const { showToast } = useToast();
  const [form, setForm] = useState<LocationForm>(emptyForm);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [servicesLocationId, setServicesLocationId] = useState<number | null>(null);
  const [editForm, setEditForm] = useState<LocationForm>(emptyForm);

  const locationsQuery = useQuery({ queryKey: ["clinic-locations"], queryFn: listClinicLocations });

  useEffect(() => {
    if (editingId === null) {
      return;
    }

    const locatie = locationsQuery.data?.find((item) => item.location_id === editingId);

    if (locatie !== undefined) {
      setEditForm({
        name: locatie.name,
        address: locatie.address ?? "",
        city: locatie.city ?? "",
        phone: locatie.phone ?? "",
        access_landmarks: locatie.access_landmarks ?? "",
        access_transport: locatie.access_transport ?? "",
        access_parking: locatie.access_parking ?? "",
        access_entrance: locatie.access_entrance ?? "",
        maps_url: locatie.maps_url ?? "",
      });
    }
  }, [editingId, locationsQuery.data]);

  const createMutation = useMutation({
    mutationFn: async () => createClinicLocation(form),
    onSuccess: async () => {
      showToast({ title: "Locatia a fost adaugata", variant: "success" });
      setForm(emptyForm);
      await queryClient.invalidateQueries({ queryKey: ["clinic-locations"] });
    },
    onError: () => {
      showToast({
        title: "Locatia nu a putut fi adaugata",
        description: "Verifica numele (nu poate fi duplicat).",
        variant: "error",
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async (input: { locationId: number; payload: ClinicLocationPayload; isActive?: boolean }) =>
      updateClinicLocation(input.locationId, { ...input.payload, is_active: input.isActive }),
    onSuccess: async () => {
      showToast({ title: "Locatia a fost salvata", variant: "success" });
      setEditingId(null);
      await queryClient.invalidateQueries({ queryKey: ["clinic-locations"] });
    },
    onError: () => {
      showToast({ title: "Locatia nu a putut fi salvata", variant: "error" });
    },
  });

  const removeMutation = useMutation({
    mutationFn: async (locationId: number) => removeClinicLocation(locationId),
    onSuccess: async (result) => {
      showToast({
        title: result.deactivated ? "Locatia are program, a fost dezactivata" : "Locatia a fost stearsa",
        description: result.deactivated
          ? "Programul ramane pe locatie, dar nu mai apare la programari noi."
          : undefined,
        variant: "success",
      });
      await queryClient.invalidateQueries({ queryKey: ["clinic-locations"] });
    },
    onError: () => {
      showToast({ title: "Locatia nu a putut fi stearsa", variant: "error" });
    },
  });

  const locatii = locationsQuery.data ?? [];

  return (
    <section className="space-y-4">
      <div className="sticky top-3 z-10 rounded-[28px] border border-slate-200 bg-white p-4 ">
        <div className="flex flex-col gap-2">
          <span className="badge-soft inline-flex w-fit items-center gap-1.5">
            <Building2 className="h-3.5 w-3.5" /> Locatii
          </span>
          <h2>Locatiile clinicii</h2>
          <p className="max-w-3xl text-sm text-slate-500">
            Aici adaugi punctele de lucru ale clinicii (cu nume si adresa proprie). Dupa aceea, in pagina de program a
            fiecarui medic alegi locatia si stabilesti orele pentru fiecare zi.
          </p>
        </div>
      </div>

      <div className="rounded-[28px] border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-medium uppercase tracking-wide text-slate-500">Adauga o locatie</h3>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <FloatInput
            hint="Proctohelp - Craiova Centru"
            id="locatie-noua-nume"
            label="Nume locație"
            onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
            value={form.name}
          />
          <FloatInput
            hint="Craiova"
            id="locatie-noua-oras"
            label="Oraș"
            onChange={(event) => setForm((current) => ({ ...current, city: event.target.value }))}
            value={form.city}
          />
          <FloatInput
            hint="Str. Exemplu nr. 10"
            id="locatie-noua-adresa"
            label="Adresă"
            onChange={(event) => setForm((current) => ({ ...current, address: event.target.value }))}
            value={form.address}
          />
          <FloatInput
            hint="+40351060014"
            id="locatie-noua-telefon"
            label="Telefon"
            onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))}
            value={form.phone}
          />
        </div>
        <LocationAccessFields onChange={(patch) => setForm((current) => ({ ...current, ...patch }))} value={form} />
        <button
          className="button-primary mt-3 gap-2"
          disabled={form.name.trim() === "" || createMutation.isPending}
          onClick={() => createMutation.mutate()}
          type="button"
        >
          <Plus className="h-4 w-4" />
          {createMutation.isPending ? "Se adauga..." : "Adauga locatia"}
        </button>
      </div>

      <div className="rounded-[28px] border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-medium uppercase tracking-wide text-slate-500">Locatiile existente</h3>

        {locationsQuery.isLoading ? (
          <div className="mt-4 flex items-center gap-2 text-sm text-slate-500">
            <LoaderCircle className="h-4 w-4 animate-spin" /> Se incarca...
          </div>
        ) : locatii.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">Nu exista inca locatii. Adauga prima locatie mai sus.</p>
        ) : (
          <div className="mt-3 divide-y divide-slate-100">
            {locatii.map((locatie: ClinicLocation) => {
              const inEditare = editingId === locatie.location_id;
              const rezumatAcces = accessSummary(locatie);

              return (
                <div className="py-3" key={locatie.location_id}>
                  {inEditare ? (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                      <FloatInput
                        id={`locatie-edit-nume-${locatie.location_id}`}
                        label="Nume locație"
                        onChange={(event) => setEditForm((current) => ({ ...current, name: event.target.value }))}
                        value={editForm.name}
                      />
                      <FloatInput
                        id={`locatie-edit-oras-${locatie.location_id}`}
                        label="Oraș"
                        onChange={(event) => setEditForm((current) => ({ ...current, city: event.target.value }))}
                        value={editForm.city}
                      />
                      <FloatInput
                        id={`locatie-edit-adresa-${locatie.location_id}`}
                        label="Adresă"
                        onChange={(event) => setEditForm((current) => ({ ...current, address: event.target.value }))}
                        value={editForm.address}
                      />
                      <FloatInput
                        id={`locatie-edit-telefon-${locatie.location_id}`}
                        label="Telefon"
                        onChange={(event) => setEditForm((current) => ({ ...current, phone: event.target.value }))}
                        value={editForm.phone}
                      />
                      <div className="sm:col-span-2 lg:col-span-4">
                        <LocationAccessFields
                          onChange={(patch) => setEditForm((current) => ({ ...current, ...patch }))}
                          value={editForm}
                        />
                      </div>
                      <div className="flex gap-2 sm:col-span-2 lg:col-span-4">
                        <button
                          className="button-primary gap-2"
                          disabled={updateMutation.isPending}
                          onClick={() => updateMutation.mutate({ locationId: locatie.location_id, payload: editForm })}
                          type="button"
                        >
                          <Save className="h-4 w-4" /> Salveaza
                        </button>
                        <button className="button-secondary" onClick={() => setEditingId(null)} type="button">
                          Renunta
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="flex items-center gap-2 text-sm font-medium text-slate-800">
                          <MapPin className="h-4 w-4 text-slate-400" />
                          {locatie.name}
                          {locatie.is_active ? null : (
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[14px] font-normal text-slate-500">
                              inactiva
                            </span>
                          )}
                        </p>
                        <p className="mt-1 text-[14px] text-slate-500">
                          {[locatie.address, locatie.city].filter((part) => part !== null && part !== "").join(", ") ||
                            "Fara adresa"}
                          {locatie.phone === null || locatie.phone === "" ? "" : ` · ${locatie.phone}`}
                        </p>
                        {rezumatAcces === "" ? (
                          <p className="mt-1 text-[14px] font-normal text-amber-600">
                            Fără informații „cum ajung” — agentul vocal poate da doar adresa.
                          </p>
                        ) : (
                          <p className="mt-1 max-w-xl text-[14px] text-slate-400">{rezumatAcces}</p>
                        )}
                      </div>
                      {/* MED-UX-075: toate actiunile stau pe un singur rind (butoane compacte). */}
                      <div className="flex flex-nowrap items-center gap-1.5">
                        <button
                          className="inline-flex min-h-9 items-center whitespace-nowrap rounded-full border border-[#d6dad2] bg-white px-3 text-[14px] font-normal text-ink transition hover:border-accent/50 hover:bg-primarySoft/60"
                          onClick={() => setEditingId(locatie.location_id)}
                          type="button"
                        >
                          Editează
                        </button>
                        {/* MED-UI-010: catalogul de specializari/servicii („servicii folosite”) e doar pentru platforma. */}
                        {isSuperAdmin ? (
                          <button
                            aria-label="Specializări și servicii"
                            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-[#d6dad2] bg-white text-[#33454C] transition hover:border-accent/50 hover:bg-primarySoft/60"
                            onClick={() =>
                              setServicesLocationId(
                                servicesLocationId === locatie.location_id ? null : locatie.location_id,
                              )
                            }
                            title="Specializări și servicii"
                            type="button"
                          >
                            <Layers3 className="h-4 w-4" />
                          </button>
                        ) : null}
                        <button
                          className="inline-flex min-h-9 items-center whitespace-nowrap rounded-full border border-[#d6dad2] bg-white px-3 text-[14px] font-normal text-ink transition hover:border-accent/50 hover:bg-primarySoft/60"
                          onClick={() =>
                            updateMutation.mutate({
                              locationId: locatie.location_id,
                              payload: {
                                name: locatie.name,
                                address: locatie.address ?? "",
                                city: locatie.city ?? "",
                                phone: locatie.phone ?? "",
                              },
                              isActive: !locatie.is_active,
                            })
                          }
                          type="button"
                        >
                          {locatie.is_active ? "Dezactivează" : "Reactivează"}
                        </button>
                        <button
                          aria-label={`Șterge locația ${locatie.name}`}
                          className="inline-flex min-h-9 items-center gap-1 whitespace-nowrap rounded-full border border-[#d6dad2] bg-white px-3 text-[14px] font-normal text-rose-600 transition hover:border-rose-300 hover:bg-rose-50"
                          onClick={() => {
                            if (window.confirm(`Stergi locatia ${locatie.name}?`)) {
                              removeMutation.mutate(locatie.location_id);
                            }
                          }}
                          type="button"
                        >
                          <Trash2 className="h-4 w-4" /> Șterge
                        </button>
                      </div>
                    </div>
                  )}

                  {isSuperAdmin && servicesLocationId === locatie.location_id ? (
                    <LocationServicesEditor location={locatie} onClose={() => setServicesLocationId(null)} />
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
