import {
  dailyGapMinutes,
  dayDiffIso,
  describeScheduleRecurrenceRo,
  firstConflictDateIso,
  locationsSeparatedEnough,
  nextOccurrenceIso,
  scheduleOccursOn,
  schedulesConflict,
  type ScheduleRecurrenceFields,
} from "../../src/modules/doctor-schedules/doctor-schedules.recurrence";

/**
 * MED-SCHED-REC-001/002 — recurenta programului medicului.
 *
 * Surse (utilizator, 19.12.2026):
 *   „la dr tr severin, are program luni pe 21 din 2 in 2 saptamani”
 *   „la poiana mare 1 zi / luna”
 *   „pot sa fie la aceleasi ore dar cu siguranta nu si in aceeasi zi”
 *
 * 21.12.2026 este luni (verificat: 2026-12-21 → ISO weekday 1).
 */

describe("scheduleOccursOn — săptămânal", () => {
  const program: ScheduleRecurrenceFields = {
    weekday: 1,
    is_active: true,
    recurrence_weeks: 1,
    recurrence_anchor_date: null,
    recurrence_month_week: null,
  };

  it("are loc în fiecare luni", () => {
    expect(scheduleOccursOn(program, "2026-12-21")).toBe(true);
    expect(scheduleOccursOn(program, "2026-12-28")).toBe(true);
    expect(scheduleOccursOn(program, "2027-01-04")).toBe(true);
  });

  it("nu are loc în alte zile ale săptămânii", () => {
    expect(scheduleOccursOn(program, "2026-12-22")).toBe(false);
  });

  it("programul inactiv nu are loc niciodată", () => {
    expect(scheduleOccursOn({ ...program, is_active: false }, "2026-12-21")).toBe(false);
  });

  it("data de ancorare este limita de la care se aplică", () => {
    expect(scheduleOccursOn({ ...program, recurrence_anchor_date: "2026-12-21" }, "2026-12-14")).toBe(false);
    expect(scheduleOccursOn({ ...program, recurrence_anchor_date: "2026-12-21" }, "2026-12-21")).toBe(true);
  });
});

describe("scheduleOccursOn — din 2 în 2 săptămâni (luni, din 21.12.2026)", () => {
  const program: ScheduleRecurrenceFields = {
    weekday: 1,
    is_active: true,
    recurrence_weeks: 2,
    recurrence_anchor_date: "2026-12-21",
    recurrence_month_week: null,
  };

  it("are loc pe 21.12.2026 și pe 4.01.2027", () => {
    expect(scheduleOccursOn(program, "2026-12-21")).toBe(true);
    expect(scheduleOccursOn(program, "2027-01-04")).toBe(true);
    expect(scheduleOccursOn(program, "2027-01-18")).toBe(true);
  });

  it("nu are loc pe 28.12.2026 sau 11.01.2027", () => {
    expect(scheduleOccursOn(program, "2026-12-28")).toBe(false);
    expect(scheduleOccursOn(program, "2027-01-11")).toBe(false);
  });

  it("nu are loc înainte de data de ancorare", () => {
    expect(scheduleOccursOn(program, "2026-12-07")).toBe(false);
  });
});

describe("scheduleOccursOn — lunar", () => {
  const aTreiaLuni: ScheduleRecurrenceFields = {
    weekday: 1,
    is_active: true,
    recurrence_weeks: 1,
    recurrence_anchor_date: null,
    recurrence_month_week: 3,
  };

  it("a treia luni din lună: 21.12.2026 da, 4.01.2027 nu, 18.01.2027 da", () => {
    expect(scheduleOccursOn(aTreiaLuni, "2026-12-21")).toBe(true);
    expect(scheduleOccursOn(aTreiaLuni, "2027-01-04")).toBe(false);
    expect(scheduleOccursOn(aTreiaLuni, "2027-01-18")).toBe(true);
  });

  const ultimaLuni: ScheduleRecurrenceFields = {
    weekday: 1,
    is_active: true,
    recurrence_weeks: 1,
    recurrence_anchor_date: null,
    recurrence_month_week: 5,
  };

  it("ultima luni din lună: 28.12.2026 da, 21.12.2026 nu", () => {
    expect(scheduleOccursOn(ultimaLuni, "2026-12-28")).toBe(true);
    expect(scheduleOccursOn(ultimaLuni, "2026-12-21")).toBe(false);
  });
});

describe("schedulesConflict — același medic, aceeași zi, locații diferite", () => {
  const saptamanal: ScheduleRecurrenceFields = { weekday: 1, is_active: true, recurrence_weeks: 1 };
  const la2Saptamani = (anchor: string): ScheduleRecurrenceFields => ({
    weekday: 1,
    is_active: true,
    recurrence_weeks: 2,
    recurrence_anchor_date: anchor,
  });

  it("două programe săptămânale în aceeași zi se suprapun", () => {
    expect(schedulesConflict(saptamanal, saptamanal, "2026-12-19")).toBe(true);
  });

  it("luni din 2 în 2 săptămâni cu ancore în săptămâni diferite NU se suprapun", () => {
    expect(schedulesConflict(la2Saptamani("2026-12-21"), la2Saptamani("2026-12-28"), "2026-12-19")).toBe(false);
  });

  it("luni din 2 în 2 săptămâni cu aceeași paritate se suprapun", () => {
    expect(schedulesConflict(la2Saptamani("2026-12-21"), la2Saptamani("2027-01-04"), "2026-12-19")).toBe(true);
  });

  it("la 2 săptămâni vs la 4 săptămâni: cu o săptămână diferență nu se suprapun", () => {
    const la4Saptamani: ScheduleRecurrenceFields = {
      weekday: 1,
      is_active: true,
      recurrence_weeks: 4,
      recurrence_anchor_date: "2026-12-28",
    };
    expect(schedulesConflict(la2Saptamani("2026-12-21"), la4Saptamani, "2026-12-19")).toBe(false);
  });

  it("lunar vs săptămânal se suprapun în timp", () => {
    const lunar: ScheduleRecurrenceFields = { weekday: 1, is_active: true, recurrence_weeks: 1, recurrence_month_week: 1 };
    expect(schedulesConflict(lunar, saptamanal, "2026-12-19")).toBe(true);
  });

  it("din 2 în 2 luni vs „a doua luni din lună”: prima suprapunere e 12.04.2027", () => {
    const aDouaLuni: ScheduleRecurrenceFields = {
      weekday: 1,
      is_active: true,
      recurrence_weeks: 1,
      recurrence_month_week: 2,
    };
    expect(firstConflictDateIso(la2Saptamani("2026-12-21"), aDouaLuni, "2026-12-19")).toBe("2027-04-12");
  });

  it("două reguli lunare diferite (prima vs a treia luni) nu se suprapun", () => {
    const prima: ScheduleRecurrenceFields = { weekday: 1, is_active: true, recurrence_weeks: 1, recurrence_month_week: 1 };
    const aTreia: ScheduleRecurrenceFields = { weekday: 1, is_active: true, recurrence_weeks: 1, recurrence_month_week: 3 };
    expect(schedulesConflict(prima, aTreia, "2026-12-19")).toBe(false);
  });

  it("zile diferite ale săptămânii nu se suprapun", () => {
    expect(schedulesConflict(saptamanal, { ...saptamanal, weekday: 2 }, "2026-12-19")).toBe(false);
  });
});

/**
 * MED-SCHED-REC-003 — „medicul trebuie sa poate avea programari in aceeasi zi in 2 locatii daca
 * este un interval de 30 min intre ele” (utilizator, 19.12.2026).
 */
describe("schedulesConflict — aceeași zi în 2 locații doar cu ≥ 30 min între programe", () => {
  const baza = { weekday: 1, is_active: true, recurrence_weeks: 1 };

  it("17:00–20:00 și 20:30–22:00 (exact 30 min libere) NU se suprapun", () => {
    const laPrima: ScheduleRecurrenceFields = { ...baza, start_time: "17:00", end_time: "20:00" };
    const laDoua: ScheduleRecurrenceFields = { ...baza, start_time: "20:30", end_time: "22:00" };

    expect(dailyGapMinutes(laPrima, laDoua)).toBe(30);
    expect(locationsSeparatedEnough(laPrima, laDoua)).toBe(true);
    expect(schedulesConflict(laPrima, laDoua, "2026-12-19")).toBe(false);
  });

  it("ordinea inversă (dimineața și seara) este tratată la fel", () => {
    const seara: ScheduleRecurrenceFields = { ...baza, start_time: "18:00", end_time: "20:00" };
    const dimineata: ScheduleRecurrenceFields = { ...baza, start_time: "09:00", end_time: "11:00" };

    expect(schedulesConflict(seara, dimineata, "2026-12-19")).toBe(false);
  });

  it("17:00–20:00 și 20:29–22:00 (29 min libere) SE suprapun", () => {
    const laPrima: ScheduleRecurrenceFields = { ...baza, start_time: "17:00", end_time: "20:00" };
    const laDoua: ScheduleRecurrenceFields = { ...baza, start_time: "20:29", end_time: "22:00" };

    expect(dailyGapMinutes(laPrima, laDoua)).toBe(29);
    expect(locationsSeparatedEnough(laPrima, laDoua)).toBe(false);
    expect(schedulesConflict(laPrima, laDoua, "2026-12-19")).toBe(true);
  });

  it("intervale suprapuse (10:00–16:00 vs 11:00–14:00) rămân conflict", () => {
    const laPrima: ScheduleRecurrenceFields = { ...baza, start_time: "10:00", end_time: "16:00" };
    const laDoua: ScheduleRecurrenceFields = { ...baza, start_time: "11:00", end_time: "14:00" };

    expect(dailyGapMinutes(laPrima, laDoua)).toBeLessThan(0);
    expect(schedulesConflict(laPrima, laDoua, "2026-12-19")).toBe(true);
  });

  it("fără ore în date, se păstrează comportamentul vechi (conflict pe aceeași zi)", () => {
    expect(schedulesConflict(baza, baza, "2026-12-19")).toBe(true);
    expect(dailyGapMinutes(baza, baza)).toBeNull();
  });

  it("30 min libere permit și recurențe care cad în aceeași zi (lunar vs săptămânal)", () => {
    const lunar: ScheduleRecurrenceFields = {
      weekday: 1,
      is_active: true,
      recurrence_weeks: 1,
      recurrence_month_week: 1,
      start_time: "09:00",
      end_time: "11:00",
    };
    const saptamanal: ScheduleRecurrenceFields = {
      weekday: 1,
      is_active: true,
      recurrence_weeks: 1,
      start_time: "11:30",
      end_time: "13:00",
    };

    expect(schedulesConflict(lunar, saptamanal, "2026-12-19")).toBe(false);
  });
});

describe("describeScheduleRecurrenceRo", () => {
  it("formulează textele pentru UI și agent", () => {
    expect(describeScheduleRecurrenceRo({ weekday: 1, is_active: true, recurrence_weeks: 1 })).toBe(
      "în fiecare săptămână",
    );
    expect(
      describeScheduleRecurrenceRo({
        weekday: 1,
        is_active: true,
        recurrence_weeks: 2,
        recurrence_anchor_date: "2026-12-21",
      }),
    ).toBe("la fiecare 2 săptămâni (din 21.12.2026)");
    expect(
      describeScheduleRecurrenceRo({ weekday: 1, is_active: true, recurrence_weeks: 1, recurrence_month_week: 3 }),
    ).toBe("lunar: a treia luni din lună");
    expect(
      describeScheduleRecurrenceRo({ weekday: 1, is_active: true, recurrence_weeks: 1, recurrence_month_week: 5 }),
    ).toBe("lunar: ultima luni din lună");
  });
});

describe("nextOccurrenceIso", () => {
  it("întoarce prima apariție din interval", () => {
    const program: ScheduleRecurrenceFields = {
      weekday: 1,
      is_active: true,
      recurrence_weeks: 2,
      recurrence_anchor_date: "2026-12-21",
    };

    expect(nextOccurrenceIso(program, "2026-12-19", 30)).toBe("2026-12-21");
    expect(nextOccurrenceIso(program, "2026-12-22", 30)).toBe("2027-01-04");
  });
});

describe("dayDiffIso", () => {
  it("calculează diferența în zile între date locale", () => {
    expect(dayDiffIso("2026-12-21", "2027-01-04")).toBe(14);
    expect(dayDiffIso("2026-12-21", "2026-12-28")).toBe(7);
  });
});
