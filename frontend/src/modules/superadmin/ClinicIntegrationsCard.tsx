import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Eye, LoaderCircle, PlugZap, Save, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useToast } from "../../shared/ui/toast-provider";
import {
  deleteClinicIntegration,
  getClinicIntegrations,
  getClinicLocationsForIntegrations,
  previewClinicIntegration,
  saveClinicIntegration,
  testClinicIntegration,
} from "./superadmin.api";
import type {
  ClinicIntegrationPreview,
  ClinicIntegrationView,
  ClinicLocationOption,
} from "./clinic-integrations.types";

/**
 * MED-INTEG-005: cardul „Conectare API" din pagina clinicii (platforma).
 *
 * Se configureaza PE LOCATIE: fiecare locatie are propriile date de conectare (adresa API,
 * path-ul clinicii, cheia API primita de la furnizor). Datele de conectare se vad doar aici,
 * in platforma — clientul (clinica) nu le vede.
 */
export const ClinicIntegrationsCard = ({ clinicId }: { clinicId: number }): JSX.Element => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [locationId, setLocationId] = useState<number | null>(null);
  const [baseUrl, setBaseUrl] = useState("");
  const [clientPath, setClientPath] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [isActive, setIsActive] = useState(false);
  // MED-INTEG-003: scrierea in sistemul clinicii este oprita implicit (doar citire).
  const [writeEnabled, setWriteEnabled] = useState(false);

  const locationsQuery = useQuery({
    queryKey: ["superadmin-clinic-locations", clinicId],
    queryFn: () => getClinicLocationsForIntegrations(clinicId),
  });
  const locatii: ClinicLocationOption[] = locationsQuery.data ?? [];

  useEffect(() => {
    if (locationId === null && locatii.length > 0) {
      setLocationId(locatii[0].location_id);
    }
  }, [locatii, locationId]);

  const integrationsQuery = useQuery({
    queryKey: ["superadmin-clinic-integrations", clinicId, locationId],
    queryFn: () => getClinicIntegrations(clinicId, locationId as number),
    enabled: locationId !== null,
  });

  const integration: ClinicIntegrationView | undefined = integrationsQuery.data?.[0];
  const provider = integration?.provider ?? "medsoft";

  useEffect(() => {
    if (integration === undefined) {
      setBaseUrl("");
      setClientPath("");
      setIsActive(false);
      setWriteEnabled(false);
      setApiKey("");
      return;
    }

    setBaseUrl(integration.base_url);
    setClientPath(integration.client_path);
    setIsActive(integration.is_active);
    setWriteEnabled(integration.config?.write_enabled === true);
    setApiKey("");
  }, [integration?.updated_at, integration?.provider, locationId]);

  const invalidate = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: ["superadmin-clinic-integrations", clinicId] });
  };

  const saveMutation = useMutation({
    mutationFn: () =>
      saveClinicIntegration(clinicId, locationId as number, provider, {
        base_url: baseUrl,
        client_path: clientPath,
        is_active: isActive,
        config: { ...(integration?.config ?? {}), write_enabled: writeEnabled },
        ...(apiKey.trim() === "" ? {} : { api_key: apiKey.trim() }),
      }),
    onSuccess: async () => {
      setApiKey("");
      await invalidate();
      showToast({ title: "Conexiunea a fost salvata", variant: "success" });
    },
    onError: () => {
      showToast({ title: "Conexiunea nu a putut fi salvata", variant: "error" });
    },
  });

  const testMutation = useMutation({
    mutationFn: () => testClinicIntegration(clinicId, locationId as number, provider),
    onSuccess: async (result) => {
      await invalidate();
      showToast({
        title: result.ok ? "Conexiune OK" : "Conexiunea a esuat",
        description: result.message,
        variant: result.ok ? "success" : "error",
      });
    },
    onError: () => {
      showToast({ title: "Testul de conexiune nu a putut rula", variant: "error" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteClinicIntegration(clinicId, locationId as number, provider),
    onSuccess: async () => {
      await invalidate();
      showToast({ title: "Conexiunea a fost stearsa", variant: "success" });
    },
    onError: () => {
      showToast({ title: "Conexiunea nu a putut fi stearsa", variant: "error" });
    },
  });

  // MED-INTEG-003: previzualizarea citeste doar — nu creeaza pacienti si nu creeaza programari.
  const [preview, setPreview] = useState<ClinicIntegrationPreview | null>(null);
  const previewMutation = useMutation({
    mutationFn: () => previewClinicIntegration(clinicId, locationId as number, provider),
    onSuccess: (result) => {
      setPreview(result);
    },
    onError: () => {
      setPreview(null);
      showToast({ title: "Citirea datelor din sistemul clinicii a esuat", variant: "error" });
    },
  });

  // MED-INTEG-005: previzualizarea este per locatie — se curata cand se schimba locatia.
  useEffect(() => {
    setPreview(null);
  }, [locationId]);

  const inputClass =
    "w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-white/35 focus:outline-none";
  const labelClass = "text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400";

  /**
   * MED-INTEG-004: „nume client" este partea de clinica din adresa MedSoft.
   * Aratam exact URL-ul care se va apela, ca sa nu se confunde cu emailul sau cu linkul complet.
   */
  const baseAdresa = (baseUrl.trim() === "" ? "https://web.med-soft.ro" : baseUrl.trim()).replace(/\/+$/, "");
  const numeClient = clientPath.trim();
  const urlPreview = `${baseAdresa}/integrations/programari-online/public/${numeClient === "" ? "{nume_client}" : numeClient}/clinicLocations`;
  const clientPathWarning =
    numeClient === ""
      ? ""
      : numeClient.includes("@")
        ? "Aici se pune identificatorul clinicii din MedSoft (ex. clinicamea), nu emailul."
        : numeClient.includes("/") || /^https?:/i.test(numeClient) || /\.[a-z]{2,4}$/i.test(numeClient)
          ? "Doar partea de clinică din adresă (ex. clinicamea), fără link și fără domeniu."
          : "";

  if (locationId === null) {
    return (
      <div className="sa-panel sa-anchor p-5" id="conectare-api">
        <p className="text-xs font-medium uppercase tracking-[0.12em] text-slate-400">Conectare API</p>
        <p className="mt-2 text-sm text-slate-400">
          {locationsQuery.isLoading
            ? "Se incarca locatiile clinicii…"
            : "Clinica nu are locatii configurate. Adauga intai o locatie, apoi configurezi conexiunea API."}
        </p>
      </div>
    );
  }

  return (
    <div className="sa-panel sa-anchor p-5" id="conectare-api">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-slate-400">Conectare API</p>
          <p className="mt-1 max-w-3xl text-sm text-slate-400">
            Legatura unei locatii cu programarea online din sistemul ei (MedSoft): adresa API, path-ul clinicii si
            cheia primita de la furnizor. Se configureaza separat pentru fiecare locatie.
          </p>
        </div>
        <span
          className={`sa-badge ${
            integration?.is_active === true ? "sa-badge-ok" : integration?.configured === true ? "sa-badge-off" : ""
          }`}
        >
          {integration?.is_active === true
            ? "Activa"
            : integration?.configured === true
              ? "Configurata, inactiva"
              : "Neconfigurata"}
        </span>
      </div>

      {/* MED-INTEG-005: fiecare locatie are propriile date de conectare API. */}
      <div className="mt-4 max-w-md">
        <label className="block">
          <span className={labelClass}>Locatia</span>
          <select
            className={`mt-1 ${inputClass} [&>option]:bg-slate-900 [&>option]:text-white`}
            onChange={(event) => setLocationId(Number(event.target.value))}
            value={locationId}
          >
            {locatii.map((locatie) => (
              <option key={locatie.location_id} value={locatie.location_id}>
                {locatie.name} — {locatie.city}
                {locatie.is_active ? "" : " (inactiva)"}
              </option>
            ))}
          </select>
        </label>
        <p className="mt-1 text-[11px] text-slate-500">
          Datele de conectare se vad doar in platforma (superadmin). Clientul nu le vede.
        </p>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
        <label className="block">
          <span className={labelClass}>Adresa API</span>
          <input
            className={`mt-1 ${inputClass}`}
            onChange={(event) => setBaseUrl(event.target.value)}
            placeholder="https://web.med-soft.ro"
            value={baseUrl}
          />
        </label>
        <label className="block">
          <span className={labelClass}>{integration?.client_path_label ?? "Nume client (Client path)"}</span>
          <input
            className={`mt-1 ${inputClass}`}
            onChange={(event) => setClientPath(event.target.value)}
            placeholder="ex. clinicamea"
            value={clientPath}
          />
          {clientPathWarning === "" ? (
            <span className="mt-1 block text-[11px] text-slate-500">
              Identificatorul clinicii din MedSoft (partea din adresa de după „web.med-soft.ro/").
            </span>
          ) : (
            <span className="mt-1 block text-[11px] font-medium text-amber-300">{clientPathWarning}</span>
          )}
        </label>
        <label className="block">
          <span className={labelClass}>Cheie API</span>
          <input
            className={`mt-1 ${inputClass}`}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder={
              integration?.has_api_key === true
                ? `Salvata (${integration.api_key_hint}) - lasă gol ca să o păstrezi`
                : "Cheia primita de la MedSoft"
            }
            type="password"
            value={apiKey}
          />
        </label>
        <div className="flex items-end">
          <label className="flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white">
            <input
              checked={isActive}
              className="h-4 w-4 accent-emerald-400"
              onChange={(event) => setIsActive(event.target.checked)}
              type="checkbox"
            />
            Conexiune activa
          </label>
        </div>
        <div className="lg:col-span-2">
          <label className="flex items-start gap-2 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">
            <input
              checked={writeEnabled}
              className="mt-0.5 h-4 w-4 accent-amber-400"
              onChange={(event) => setWriteEnabled(event.target.checked)}
              type="checkbox"
            />
            <span>
              <span className="font-medium">Permite scrierea în sistemul clinicii</span>
              <span className="mt-0.5 block text-xs text-amber-100/80">
                Oprit implicit: integrarea doar citește programul. Când e pornit, aplicația poate crea programări reale
                în MedSoft — nu se folosește niciodată cu date de test.
              </span>
            </span>
          </label>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm font-medium text-white transition hover:bg-white/20 disabled:opacity-50"
          disabled={saveMutation.isPending}
          onClick={() => saveMutation.mutate()}
          type="button"
        >
          {saveMutation.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Salvează conexiunea
        </button>
        <button
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 px-3 py-2 text-sm font-medium text-white transition hover:bg-white/10 disabled:opacity-50"
          disabled={testMutation.isPending || integration?.configured !== true}
          onClick={() => testMutation.mutate()}
          type="button"
        >
          {testMutation.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <PlugZap className="h-4 w-4" />}
          Testează conexiunea
        </button>
        <button
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 px-3 py-2 text-sm font-medium text-white transition hover:bg-white/10 disabled:opacity-50"
          disabled={previewMutation.isPending || integration?.configured !== true}
          onClick={() => previewMutation.mutate()}
          type="button"
        >
          {previewMutation.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />}
          Previzualizează datele (doar citire)
        </button>
        {integration?.configured === true ? (
          <button
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/40 px-3 py-2 text-sm font-medium text-rose-200 transition hover:bg-rose-500/10 disabled:opacity-50"
            disabled={deleteMutation.isPending}
            onClick={() => deleteMutation.mutate()}
            type="button"
          >
            <Trash2 className="h-4 w-4" />
            Șterge
          </button>
        ) : null}
      </div>

      {integration !== undefined && integration.last_test_message !== "" ? (
        <p
          className={`mt-3 flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${
            integration.last_test_status === "ok"
              ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-200"
              : "border-rose-400/30 bg-rose-500/10 text-rose-200"
          }`}
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {integration.last_test_message}
            {integration.last_test_at === null ? null : (
              <span className="ml-1 text-xs opacity-70">
                ({new Date(integration.last_test_at).toLocaleString("ro-RO", { timeZone: "Europe/Bucharest" })})
              </span>
            )}
          </span>
        </p>
      ) : null}

      <p className="mt-3 text-xs text-slate-500">{integration?.docs_note ?? ""}</p>

      {/* MED-INTEG-004: previzualizarea URL-ului care se va apela, cu valorile introduse. */}
      <p className="mt-2 break-all rounded-lg border border-white/10 bg-black/20 px-3 py-2 font-mono text-[11px] text-slate-300">
        GET {urlPreview}
      </p>

      {preview === null ? null : (
        <div className="mt-3 rounded-xl border border-white/10 bg-white/5 p-3">
          <p className="text-xs font-medium uppercase tracking-[0.1em] text-slate-400">
            Date citite din sistemul clinicii (doar citire — nu s-a modificat nimic)
          </p>
          <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-3">
            <div className="rounded-lg bg-black/20 px-3 py-2">
              <p className="text-[11px] uppercase tracking-[0.08em] text-slate-400">Puncte de lucru</p>
              <p className="text-lg font-medium text-white">{preview.locations.length}</p>
              <p className="text-xs text-slate-400">
                {preview.locations
                  .map((location) => location.name)
                  .join(", ")
                  .slice(0, 120)}
              </p>
            </div>
            <div className="rounded-lg bg-black/20 px-3 py-2">
              <p className="text-[11px] uppercase tracking-[0.08em] text-slate-400">Medici</p>
              <p className="text-lg font-medium text-white">{preview.doctors.length}</p>
              <p className="text-xs text-slate-400">
                {preview.doctors
                  .slice(0, 4)
                  .map((doctor) => doctor.name)
                  .join(", ")}
              </p>
            </div>
            <div className="rounded-lg bg-black/20 px-3 py-2">
              <p className="text-[11px] uppercase tracking-[0.08em] text-slate-400">Scopuri / tarife</p>
              <p className="text-lg font-medium text-white">
                {preview.scopes.length} / {preview.prices_count}
              </p>
              <p className="text-xs text-slate-400">
                {preview.scopes
                  .slice(0, 3)
                  .map((scope) => scope.name)
                  .join(", ")}
              </p>
            </div>
          </div>
          {preview.warnings.length === 0 ? null : (
            <ul className="mt-2 space-y-1 text-xs text-amber-200">
              {preview.warnings.map((warning) => (
                <li key={warning}>• {warning}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
