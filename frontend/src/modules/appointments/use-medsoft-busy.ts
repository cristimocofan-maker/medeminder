import { useQuery } from "@tanstack/react-query";
import { apiClient } from "../../api/client";
import type { ApiSuccessResponse } from "../../shared/types/api";
// MED-TZ-003: zilele se calculează în ora României, nu în fusul telefonului.
import { roDateKey } from "../../shared/time/ro-time";

/** MED-SLOT-006: un bloc ocupat in MedSoft (fara date de pacient - API-ul lor nu le ofera). */
export interface MedsoftBusyBlock {
  doctor_id: number;
  doctor_name: string;
  start_date_time: string;
  end_date_time: string;
  /** MED-UX-067: locația fereastrei din care vine blocul. */
  location_id?: number | null;
  label: string;
}

const isoDate = (value: Date): string => roDateKey(value);

/**
 * Intervalele ocupate din MedSoft pentru o zi (sau un interval de zile) si pasul grilei
 * fiecarui medic (SlotDuration), ca receptia sa vada exact orele pe care le vede agentul.
 */
export const useMedsoftBusy = (
  date: Date,
  days: number,
  doctorId: number | null,
): {
  blocks: MedsoftBusyBlock[];
  steps: Array<{ doctor_id: number; step_minutes: number }>;
  stepFor: (id: number) => number | null;
  isLoading: boolean;
} => {
  const from = isoDate(date);
  const to = isoDate(new Date(date.getFullYear(), date.getMonth(), date.getDate() + Math.max(0, days - 1)));
  const query = useQuery({
    queryKey: ["medsoft-busy", from, to, doctorId],
    queryFn: async () => {
      const response = await apiClient.get<
        ApiSuccessResponse<{
          blocks: MedsoftBusyBlock[];
          slot_steps: Array<{ doctor_id: number; step_minutes: number }>;
        }>
      >("/medsoft-busy", {
        params: { from, to, ...(doctorId === null ? {} : { doctor_id: doctorId }) },
      });

      return response.data.data;
    },
    staleTime: 60_000,
    retry: false,
  });

  const steps = query.data?.slot_steps ?? [];

  return {
    blocks: query.data?.blocks ?? [],
    steps,
    stepFor: (id: number) => steps.find((item) => item.doctor_id === id)?.step_minutes ?? null,
    isLoading: query.isPending,
  };
};
