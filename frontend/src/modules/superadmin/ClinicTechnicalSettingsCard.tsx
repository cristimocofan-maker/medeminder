import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { Select } from "../../shared/ui/select";
import { useToast } from "../../shared/ui/toast-provider";
import { getClinicTechnicalSettings, updateClinicTechnicalSettings } from "./superadmin.api";

/**
 * MED-SAAS-009: setările tehnice ale clinicii (fus orar, canal implicit, memento, revenire).
 *
 * Sursa cererii (utilizator, 19.12.2026): „orice setare tehnica se face din Platforma pe clinica
 * respectiva”. În aplicația clinicii aceste câmpuri nu se mai afișează; se văd și se schimbă doar
 * din platformă, pe clinica aleasă.
 *
 * Valorile sunt aceleași patru coloane din `clinic_settings` care se afișau înainte în
 * Setări → Date clinică; regulile de validare sunt cele vechiului ecran (timezone 1..100 caractere,
 * canal WhatsApp/SMS/Email, memento 1..168 ore, revenire 0..365 zile).
 */

const CANALE = ["WhatsApp", "SMS", "Email"] as const;

export const ClinicTechnicalSettingsCard = ({ clinicId }: { clinicId: number }): JSX.Element => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const query = useQuery({
    queryKey: ["superadmin-clinic-technical-settings", clinicId],
    queryFn: async () => getClinicTechnicalSettings(clinicId),
    enabled: Number.isInteger(clinicId) && clinicId > 0,
  });

  const [timezone, setTimezone] = useState("");
  const [canal, setCanal] = useState<string>("SMS");
  const [oreMemento, setOreMemento] = useState("24");
  const [zileRevenire, setZileRevenire] = useState("7");

  useEffect(() => {
    const date = query.data;

    if (date === undefined) {
      return;
    }

    setTimezone(date.timezone);
    setCanal(date.default_channel_type);
    setOreMemento(String(date.appointment_reminder_hours_before));
    setZileRevenire(String(date.follow_up_delay_days));
  }, [query.data]);

  const mutation = useMutation({
    mutationFn: async () =>
      updateClinicTechnicalSettings(clinicId, {
        timezone: timezone.trim(),
        default_channel_type: canal,
        appointment_reminder_hours_before: Number(oreMemento),
        follow_up_delay_days: Number(zileRevenire),
      }),
    onSuccess: async () => {
      showToast({ title: "Setările tehnice au fost salvate", variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["superadmin-clinic-technical-settings", clinicId] });
    },
    onError: (error: unknown) => {
      const message =
        typeof error === "object" && error !== null && "response" in error
          ? ((error as { response?: { data?: { message?: string } } }).response?.data?.message ?? "")
          : "";

      showToast({
        title: "Setările tehnice nu au putut fi salvate",
        description: message || "Verifică valorile introduse.",
        variant: "error",
      });
    },
  });

  return (
    <div className="sa-panel sa-anchor p-4" id="setari-tehnice">
      <p className="text-xs font-medium uppercase tracking-[0.12em] text-slate-400">
        8. Setări tehnice ale clinicii
      </p>
      <p className="mt-2 text-xs text-slate-400">
        Fus orar, canal implicit, memento și revenire. Aceste câmpuri se văd și se schimbă doar de aici; în
        aplicația clinicii nu mai apar.
      </p>

      {query.isLoading ? (
        <p className="mt-2 text-xs text-slate-400">Se încarcă setările tehnice...</p>
      ) : null}

      <div className="mt-3 grid gap-2">
        <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400">
          Fus orar (timezone)
          <input
            className="sa-input"
            onChange={(event) => setTimezone(event.target.value)}
            placeholder="Europe/Bucharest"
            value={timezone}
          />
        </label>
        <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400">
          Canal implicit
          <Select
            ariaLabel="Canalul implicit al clinicii"
            className="sa-select"
            onChange={(next) => setCanal(next)}
            options={CANALE.map((item) => ({ value: item, label: item }))}
            tone="dark"
            value={canal}
          />
        </label>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400">
            Memento cu (ore) înainte
            <input
              className="sa-input"
              max={168}
              min={1}
              onChange={(event) => setOreMemento(event.target.value)}
              type="number"
              value={oreMemento}
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-[0.1em] text-slate-400">
            Revenire după (zile)
            <input
              className="sa-input"
              max={365}
              min={0}
              onChange={(event) => setZileRevenire(event.target.value)}
              type="number"
              value={zileRevenire}
            />
          </label>
        </div>
      </div>

      <button
        className="sa-btn sa-btn-primary mt-3 w-full"
        disabled={mutation.isPending}
        onClick={() => mutation.mutate()}
        type="button"
      >
        {mutation.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
        {mutation.isPending ? "Se salvează..." : "Salvează setările tehnice"}
      </button>
    </div>
  );
};
