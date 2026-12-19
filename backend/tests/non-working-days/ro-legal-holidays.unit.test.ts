import {
  isRomanianLegalHoliday,
  listRomanianLegalHolidays,
} from "../../src/modules/non-working-days/ro-legal-holidays";

/**
 * MED-SCHED-NWD-001 — sărbătorile legale din România.
 * Sursa listei: Codul Muncii art. 139 alin. (1); zilele verificate pe zileliberelegale.ro:
 * 2026 = 16 zile distincte (1 iunie = Ziua Copilului și a doua zi de Rusalii), 2027 = 17 zile.
 */

describe("listRomanianLegalHolidays — 2026", () => {
  const hol = listRomanianLegalHolidays("2026-01-01", "2026-12-31");

  it("are 16 zile distincte", () => {
    expect(hol).toHaveLength(16);
  });

  it("conține zilele fixe și zilele de Paște (12 aprilie 2026)", () => {
    const pe = new Map(hol.map((h) => [h.day_date, h.name]));

    expect(pe.get("2026-01-01")).toBe("Anul Nou");
    expect(pe.get("2026-01-02")).toBe("Anul Nou");
    expect(pe.get("2026-01-06")).toBe("Boboteaza");
    expect(pe.get("2026-01-07")).toBe("Sfântul Ioan Botezătorul");
    expect(pe.get("2026-01-24")).toBe("Ziua Unirii Principatelor Române");
    expect(pe.get("2026-04-10")).toBe("Vinerea Mare");
    expect(pe.get("2026-04-12")).toBe("Paștele ortodox");
    expect(pe.get("2026-04-13")).toBe("A doua zi de Paște");
    expect(pe.get("2026-05-01")).toBe("Ziua Muncii");
    expect(pe.get("2026-05-31")).toBe("Rusaliile");
    expect(pe.get("2026-06-01")).toContain("Ziua Copilului");
    expect(pe.get("2026-06-01")).toContain("A doua zi de Rusalii");
    expect(pe.get("2026-08-15")).toBe("Adormirea Maicii Domnului");
    expect(pe.get("2026-11-30")).toBe("Sfântul Andrei");
    expect(pe.get("2026-12-01")).toBe("Ziua Națională a României");
    expect(pe.get("2026-12-25")).toBe("Crăciunul");
    expect(pe.get("2026-12-26")).toBe("Crăciunul");
  });
});

describe("listRomanianLegalHolidays — 2027", () => {
  const hol = listRomanianLegalHolidays("2027-01-01", "2027-12-31");

  it("are 17 zile distincte", () => {
    expect(hol).toHaveLength(17);
  });

  it("Paștele ortodox 2027 este pe 2 mai", () => {
    expect(isRomanianLegalHoliday("2027-05-02")?.name).toBe("Paștele ortodox");
    expect(isRomanianLegalHoliday("2027-04-30")?.name).toBe("Vinerea Mare");
  });
});

describe("listRomanianLegalHolidays — interval", () => {
  it("filtrează doar zilele din interval", () => {
    const hol = listRomanianLegalHolidays("2026-12-19", "2026-12-27");

    expect(hol.map((h) => h.day_date)).toEqual(["2026-12-25", "2026-12-26"]);
  });

  it("acceptă intervale care trec de la un an la altul", () => {
    const hol = listRomanianLegalHolidays("2026-12-19", "2027-01-10");

    expect(hol.map((h) => h.day_date)).toEqual([
      "2026-12-25",
      "2026-12-26",
      "2027-01-01",
      "2027-01-02",
      "2027-01-06",
      "2027-01-07",
    ]);
  });

  it("întoarce listă goală pentru interval invalid", () => {
    expect(listRomanianLegalHolidays("2026-12-31", "2026-01-01")).toEqual([]);
  });
});
