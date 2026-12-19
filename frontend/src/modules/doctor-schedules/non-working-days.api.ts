import { apiClient } from "../../api/client";
import type { ApiSuccessResponse } from "../../shared/types/api";

/** MED-SCHED-NWD-001: zilele nelucratoare ale clinicii (sarbatori legale + inchideri). */

export interface NonWorkingDayEntry {
  non_working_day_id: number;
  day_date: string;
  name: string;
  /** null = toata clinica */
  location_id: number | null;
  /** true = exceptie: clinica/locatia LUCRĂ in ziua aceea */
  is_working_day: boolean;
}

export interface LegalHolidayEntry {
  day_date: string;
  name: string;
  is_open_in_clinic: boolean;
}

export interface NonWorkingDaysResponse {
  from: string;
  to: string;
  legal_holidays: LegalHolidayEntry[];
  entries: NonWorkingDayEntry[];
}

export interface AddNonWorkingDayPayload {
  day_date: string;
  name: string;
  location_id?: number | null;
  is_working_day?: boolean;
}

export const getNonWorkingDays = async (from: string, to: string): Promise<NonWorkingDaysResponse> => {
  const response = await apiClient.get<ApiSuccessResponse<NonWorkingDaysResponse>>("/non-working-days", {
    params: { from, to },
  });

  return response.data.data;
};

export const addNonWorkingDay = async (payload: AddNonWorkingDayPayload): Promise<NonWorkingDayEntry> => {
  const response = await apiClient.post<ApiSuccessResponse<NonWorkingDayEntry>>("/non-working-days", payload);

  return response.data.data;
};

export const deleteNonWorkingDay = async (nonWorkingDayId: number): Promise<{ removed: boolean }> => {
  const response = await apiClient.delete<ApiSuccessResponse<{ removed: boolean }>>(
    `/non-working-days/${nonWorkingDayId}`,
  );

  return response.data.data;
};

/** Calendarul efectiv al zilelor inchise (aceeasi logica ca NonWorkingDaysService.getCalendar). */
export interface NonWorkingCalendar {
  isClosed(dateIso: string, locationId: number | null): boolean;
  nameOf(dateIso: string, locationId: number | null): string | null;
}

export const buildNonWorkingCalendar = (response: NonWorkingDaysResponse | undefined): NonWorkingCalendar => {
  const inchise = new Map<string, Array<{ location_id: number | null; name: string }>>();
  const deschise = new Map<string, Array<number | null>>();

  for (const legala of response?.legal_holidays ?? []) {
    const lista = inchise.get(legala.day_date) ?? [];
    lista.push({ location_id: null, name: legala.name });
    inchise.set(legala.day_date, lista);
  }

  for (const entry of response?.entries ?? []) {
    if (entry.is_working_day) {
      const lista = deschise.get(entry.day_date) ?? [];
      lista.push(entry.location_id);
      deschise.set(entry.day_date, lista);
      continue;
    }

    const lista = inchise.get(entry.day_date) ?? [];
    lista.push({ location_id: entry.location_id, name: entry.name });
    inchise.set(entry.day_date, lista);
  }

  const esteDeschis = (dateIso: string, locationId: number | null): boolean => {
    const lista = deschise.get(dateIso);

    return lista !== undefined && lista.some((locatie) => locatie === null || (locationId !== null && locatie === locationId));
  };

  const motivInchis = (dateIso: string, locationId: number | null): string | null => {
    const lista = inchise.get(dateIso);

    if (lista === undefined) {
      return null;
    }

    const potrivite = lista.filter(
      (intrare) => intrare.location_id === null || (locationId !== null && intrare.location_id === locationId),
    );

    return potrivite.length === 0 ? null : potrivite[0].name;
  };

  return {
    isClosed: (dateIso, locationId) => !esteDeschis(dateIso, locationId) && motivInchis(dateIso, locationId) !== null,
    nameOf: (dateIso, locationId) => (esteDeschis(dateIso, locationId) ? null : motivInchis(dateIso, locationId)),
  };
};
