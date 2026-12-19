import type { AuthContext } from "../../shared/auth/auth.types";
import { AppException } from "../../shared/exceptions/app.exception";
import { ValidationException } from "../../shared/exceptions/validation.exception";
import { listRomanianLegalHolidays } from "./ro-legal-holidays";
import { NonWorkingDaysRepository } from "./non-working-days.repository";
import type {
  NonWorkingCalendar,
  NonWorkingDayCreateDto,
  NonWorkingDayEntryDto,
  NonWorkingDaysListDto,
} from "./types/non-working-days.types";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const isValidIsoDate = (value: string): boolean => {
  if (!DATE_PATTERN.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

const todayIso = (): string => new Date().toISOString().slice(0, 10);

const addDaysIso = (dateIso: string, days: number): string =>
  new Date(Date.parse(`${dateIso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const MAX_RANGE_DAYS = 400;

/**
 * MED-SCHED-NWD-001: zilele nelucratoare ale clinicii.
 *
 * Efectul unei zile:
 *   - sărbătorile legale (Codul Muncii art. 139) sunt INCHISE din oficiu;
 *   - o inregistrare `is_working_day = TRUE` (pe toata clinica sau pe o locatie) DESCHIDE ziua;
 *   - inregistrarile `is_working_day = FALSE` inchid ziua (toata clinica sau doar locatia).
 */
export class NonWorkingDaysService {
  constructor(private readonly repository: NonWorkingDaysRepository) {}

  async list(authContext: AuthContext, fromParam?: string, toParam?: string): Promise<NonWorkingDaysListDto> {
    const from = fromParam ?? todayIso();
    const to = toParam ?? addDaysIso(from, 180);

    this.assertRange(from, to);

    const entries = await this.repository.listByClinic(authContext.clinic_id, from, to);
    const legal_holidays = listRomanianLegalHolidays(from, to).map((holiday) => ({
      day_date: holiday.day_date,
      name: holiday.name,
      is_open_in_clinic: entries.some(
        (entry) =>
          entry.is_working_day === true &&
          entry.location_id === null &&
          entry.day_date === holiday.day_date,
      ),
    }));

    return { from, to, legal_holidays, entries };
  }

  async create(authContext: AuthContext, requestDto: NonWorkingDayCreateDto): Promise<NonWorkingDayEntryDto> {
    const dayDate = String(requestDto.day_date ?? "").trim();
    const name = String(requestDto.name ?? "").trim();

    if (!isValidIsoDate(dayDate)) {
      throw new ValidationException("day_date trebuie sa fie o data valida (YYYY-MM-DD).", "day_date");
    }

    if (name === "") {
      throw new ValidationException("name trebuie sa descrie ziua (ex. „Concediu”, „Inventar”).", "name");
    }

    if (name.length > 160) {
      throw new ValidationException("name poate avea cel mult 160 de caractere.", "name");
    }

    const locationId =
      requestDto.location_id === null || requestDto.location_id === undefined
        ? null
        : Number(requestDto.location_id);

    if (locationId !== null) {
      if (!Number.isInteger(locationId) || locationId <= 0) {
        throw new ValidationException("location_id trebuie sa fie o locatie valida.", "location_id");
      }

      const apartine = await this.repository.locationBelongsToClinic(authContext.clinic_id, locationId);

      if (!apartine) {
        throw new AppException(404, "LOCATION_NOT_FOUND", "Locatia nu exista in clinica.", []);
      }
    }

    const isWorkingDay = requestDto.is_working_day === true;
    const existent = await this.repository.findOne(authContext.clinic_id, dayDate, locationId);

    if (existent !== null) {
      const actualizat = await this.repository.update(
        authContext.clinic_id,
        existent.non_working_day_id,
        locationId,
        name,
        isWorkingDay,
      );

      if (actualizat !== null) {
        return actualizat;
      }
    }

    return this.repository.insert(authContext.clinic_id, dayDate, name, locationId, isWorkingDay);
  }

  async remove(authContext: AuthContext, nonWorkingDayId: number): Promise<{ removed: boolean }> {
    if (!Number.isInteger(nonWorkingDayId) || nonWorkingDayId <= 0) {
      throw new AppException(400, "VALIDATION_ERROR", "non_working_day_id invalid.", []);
    }

    const removed = await this.repository.remove(authContext.clinic_id, nonWorkingDayId);

    return { removed };
  }

  /**
   * Calendarul zilelor inchise pe intervalul cerut, gata de intrebat per zi si per locatie.
   * O singura interogare + sarbatorile legale calculate.
   */
  async getCalendar(clinicId: number, fromIso: string, toIso: string): Promise<NonWorkingCalendar> {
    const entries = fromIso <= toIso ? await this.repository.listByClinic(clinicId, fromIso, toIso) : [];
    const legale = listRomanianLegalHolidays(fromIso, toIso);

    const inchise = new Map<string, Array<{ location_id: number | null; name: string }>>();
    const deschise = new Map<string, Array<number | null>>();

    for (const legala of legale) {
      const lista = inchise.get(legala.day_date) ?? [];
      lista.push({ location_id: null, name: legala.name });
      inchise.set(legala.day_date, lista);
    }

    for (const entry of entries) {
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

      if (lista === undefined) {
        return false;
      }

      return lista.some(
        (locatie) => locatie === null || (locationId !== null && locatie === locationId),
      );
    };

    const motivInchis = (dateIso: string, locationId: number | null): string | null => {
      const lista = inchise.get(dateIso);

      if (lista === undefined) {
        return null;
      }

      const potrivite = lista.filter(
        (intrare) =>
          intrare.location_id === null || (locationId !== null && intrare.location_id === locationId),
      );

      return potrivite.length === 0 ? null : potrivite[0].name;
    };

    return {
      isClosed: (dateIso, locationId) => {
        if (esteDeschis(dateIso, locationId)) {
          return false;
        }

        return motivInchis(dateIso, locationId) !== null;
      },
      nameOf: (dateIso, locationId) => {
        if (esteDeschis(dateIso, locationId)) {
          return null;
        }

        return motivInchis(dateIso, locationId);
      },
    };
  }

  private assertRange(from: string, to: string): void {
    if (!isValidIsoDate(from) || !isValidIsoDate(to)) {
      throw new ValidationException("Intervalul trebuie sa fie in format YYYY-MM-DD.", "from");
    }

    if (to < from) {
      throw new ValidationException("Data de sfarsit trebuie sa fie dupa data de inceput.", "to");
    }

    const zile =
      (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;

    if (zile > MAX_RANGE_DAYS) {
      throw new ValidationException(`Intervalul poate avea cel mult ${MAX_RANGE_DAYS} de zile.`, "to");
    }
  }
}
