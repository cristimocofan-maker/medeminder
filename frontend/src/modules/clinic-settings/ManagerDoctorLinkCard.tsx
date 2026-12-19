import { useMutation, useQuery } from "@tanstack/react-query";
import { LoaderCircle, Save, Stethoscope } from "lucide-react";
import { useEffect, useState } from "react";
import { apiClient } from "../../api/client";
import { useAuth } from "../../auth/auth-context";
import { resolveClinicRole } from "../../auth/permissions";
import type { ApiSuccessResponse } from "../../shared/types/api";
import { useToast } from "../../shared/ui/toast-provider";
import { listDoctors } from "../doctors/doctors.api";

/**
 * MED-RBAC-005: „Sunt și medic în clinică".
 *
 * Managerul clinicii își alege singur dacă contul lui este legat și de un medic
 * (`users.doctor_id`). Este opțional: fără bifă, contul rămâne doar de manager.
 * Doar managerul poate face alegerea — pentru celelalte roluri cardul nu apare, iar
 * serverul (`PATCH /auth/me/doctor`) răspunde 403.
 *
 * Când legătura există, în meniu apare comutatorul „Manager / Medic" (MainLayout), iar în
 * modul medic se deschide zona medicului pentru medicul ales.
 */
interface ManagerDoctorResponse {
  doctor_id: number | null;
}

export const ManagerDoctorLinkCard = (): JSX.Element | null => {
  const { session, refreshSession } = useAuth();
  const { showToast } = useToast();
  const role = resolveClinicRole(session?.user);
  const doctorLegat = session?.user.doctor_id ?? null;

  const [esteMedic, setEsteMedic] = useState(doctorLegat !== null);
  const [doctorId, setDoctorId] = useState<number | null>(doctorLegat);

  useEffect(() => {
    setEsteMedic(doctorLegat !== null);
    setDoctorId(doctorLegat);
  }, [doctorLegat]);

  const doctorsQuery = useQuery({
    queryKey: ["manager-doctor-link-doctors"],
    queryFn: () => listDoctors({ page: 1, page_size: 100 }),
    enabled: role === "administrator",
  });
  const doctors = (doctorsQuery.data?.items ?? []).filter((doctor) => doctor.is_active);
  const numeDoctorLegat =
    doctorLegat === null ? null : (doctors.find((doctor) => doctor.doctor_id === doctorLegat)?.doctor_display_name ?? null);

  const mutation = useMutation({
    mutationFn: async (doctorIdDeSalvat: number | null): Promise<ManagerDoctorResponse> => {
      const response = await apiClient.patch<ApiSuccessResponse<ManagerDoctorResponse>>("/auth/me/doctor", {
        doctor_id: doctorIdDeSalvat,
      });

      return response.data.data;
    },
    onSuccess: async (result) => {
      await refreshSession();
      showToast({
        variant: "success",
        title: result.doctor_id === null ? "Contul nu mai este legat de un medic" : "Contul este legat de medicul ales",
        description:
          result.doctor_id === null
            ? "Rămâi doar cu modul manager."
            : "În meniu apare comutatorul „Manager / Medic”.",
      });
    },
    onError: () => {
      showToast({
        variant: "error",
        title: "Nu am putut salva alegerea",
        description: "Doar managerul clinicii poate alege dacă este și medic. Încearcă din nou.",
      });
    },
  });

  // Cardul este exclusiv al managerului clinicii (medicul și recepția nu aleg acest lucru).
  if (session === null || role !== "administrator") {
    return null;
  }

  const doctorDeSalvat = esteMedic ? doctorId : null;
  const seSchimba = doctorDeSalvat !== doctorLegat;
  const poateSalva = seSchimba && (!esteMedic || doctorId !== null) && !mutation.isPending;

  return (
    <section className="panel p-3 md:p-4">
      <div className="flex items-start gap-3">
        <div className="rounded-2xl bg-primarySoft p-2.5 text-primary">
          <Stethoscope className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <span className="badge-soft">Contul meu</span>
          <h2 className="mt-2 text-xl">Sunt și medic în clinică</h2>
          <p className="mt-1 text-[14px] text-[#46585F]">
            Opțional. Doar managerul clinicii poate alege acest lucru. Dacă bifezi, în meniu apare
            comutatorul „Manager / Medic”, iar în modul medic lucrezi pentru medicul ales.
          </p>
        </div>
      </div>

      <div className="mt-3 space-y-2">
        <label className="flex items-center gap-2 text-[14px] font-normal text-ink" htmlFor="manager-is-doctor">
          <input
            checked={esteMedic}
            id="manager-is-doctor"
            onChange={(event) => {
              const bifat = event.target.checked;

              setEsteMedic(bifat);

              if (!bifat) {
                setDoctorId(null);
              }
            }}
            type="checkbox"
          />
          Sunt și medic în clinică
        </label>

        {esteMedic ? (
          <label className="block max-w-md text-[14px] font-normal text-[#2B3438]" htmlFor="manager-doctor">
            Medicul din spatele contului
            <select
              className="input-base mt-1"
              id="manager-doctor"
              onChange={(event) => setDoctorId(event.target.value === "" ? null : Number(event.target.value))}
              value={doctorId === null ? "" : String(doctorId)}
            >
              <option value="">Alege medicul…</option>
              {doctors.map((doctor) => (
                <option key={doctor.doctor_id} value={doctor.doctor_id}>
                  {doctor.doctor_display_name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[14px] text-[#5C6A6E]">
          {doctorLegat === null
            ? "Contul nu este legat de niciun medic."
            : `Legat acum de: ${numeDoctorLegat === null ? `medicul #${doctorLegat}` : `Dr. ${numeDoctorLegat}`}.`}
        </p>
        <button
          className="button-primary min-h-0 gap-2 px-4 py-2 text-[14px]"
          disabled={!poateSalva}
          onClick={() => mutation.mutate(doctorDeSalvat)}
          type="button"
        >
          {mutation.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Salvează
        </button>
      </div>
    </section>
  );
};
