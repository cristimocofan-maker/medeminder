import {
  isCompleteRoPhone,
  isPlaceholderPhone,
  localRoPhone,
  normalizePhoneDigits,
  patientPhoneOrEmpty,
  pickPatientPhone,
  spokenPhoneWords,
} from "../../src/modules/voice-booking/utils/voice-phone.utils";

/**
 * MED-VOICE-PHONE-003/005 — telefoanele din fluxul vocal, pe numerele reale din apelurile
 * din 05-06.11.2026:
 *   - pacientul a dictat intai 072733290 (9 cifre) si sistemul a creat "40072733290";
 *   - modelul a completat caller_phone cu numarul clinicii (0722145428);
 *   - agentul a recitat apoi un numar care nu era al pacientului.
 */

describe("normalizePhoneDigits", () => {
  it("pastreaza forma internationala romaneasca", () => {
    expect(normalizePhoneDigits("+40727332908")).toBe("40727332908");
    expect(normalizePhoneDigits("40727332908")).toBe("40727332908");
    expect(normalizePhoneDigits("0040727332908")).toBe("40727332908");
  });

  it("converteste numarul national complet (10 cifre)", () => {
    expect(normalizePhoneDigits("0727332908")).toBe("40727332908");
    expect(normalizePhoneDigits("0727 332 908")).toBe("40727332908");
    expect(normalizePhoneDigits("0351 430 076")).toBe("40351430076");
  });

  it("accepta numarul fara 0 in fata (9 cifre cu prefix de retea)", () => {
    expect(normalizePhoneDigits("727332908")).toBe("40727332908");
  });

  it("NU inventeaza un prefix pentru numarul incomplet de 9 cifre care incepe cu 0", () => {
    // In apelul din 05.11.2026, 072733290 devenea 40072733290 si trecea de validare.
    expect(normalizePhoneDigits("072733290")).toBe("072733290");
    expect(normalizePhoneDigits("072214542")).toBe("072214542");
  });

  it("nu arunca pe valori goale", () => {
    expect(normalizePhoneDigits("")).toBe("");
    expect(normalizePhoneDigits(null)).toBe("");
    expect(normalizePhoneDigits(undefined)).toBe("");
  });
});

describe("isCompleteRoPhone", () => {
  it("accepta numere romanești complete (mobil si fix)", () => {
    expect(isCompleteRoPhone("0727332908")).toBe(true);
    expect(isCompleteRoPhone("+40727332908")).toBe(true);
    expect(isCompleteRoPhone("0351430076")).toBe(true);
  });

  it("respinge numerele incomplete sau inventate", () => {
    expect(isCompleteRoPhone("072733290")).toBe(false);
    expect(isCompleteRoPhone("40072733290")).toBe(false);
    expect(isCompleteRoPhone("")).toBe(false);
    expect(isCompleteRoPhone("0722")).toBe(false);
  });
});

describe("isPlaceholderPhone", () => {
  it("respinge numerele de test si numerele incomplete", () => {
    expect(isPlaceholderPhone("0700000000")).toBe(true);
    expect(isPlaceholderPhone("072733290")).toBe(true);
    expect(isPlaceholderPhone("")).toBe(true);
  });

  it("accepta un numar real de pacient", () => {
    expect(isPlaceholderPhone("0727332908")).toBe(false);
  });
});

describe("localRoPhone", () => {
  it("intoarce forma nationala pentru rostire", () => {
    expect(localRoPhone("+40727332908")).toBe("0727332908");
    expect(localRoPhone("072733290")).toBe("");
  });
});

describe("spokenPhoneWords", () => {
  it("rosteste cifra cu cifra numarul validat", () => {
    expect(spokenPhoneWords("+40727332908")).toBe(
      "zero șapte doi șapte trei trei doi nouă zero opt",
    );
    expect(spokenPhoneWords("0722145428")).toBe(
      "zero șapte doi doi unu patru cinci patru doi opt",
    );
  });

  it("nu rosteste nimic pentru un numar incomplet (nu mai pocește numarul)", () => {
    expect(spokenPhoneWords("072733290")).toBe("");
    expect(spokenPhoneWords("")).toBe("");
    expect(spokenPhoneWords(null)).toBe("");
  });
});

/**
 * MED-VOICE-PHONE-006 — apelul din 06.11.2026, 18:18: clientul a spus "numarul de pe care sun",
 * modelul a trimis numarul clinicii, backendul a respins rezervarea, iar agentul a spus
 * "intervalul s-a ocupat" si apelul s-a terminat fara programare.
 */
describe("pickPatientPhone", () => {
  const clinică = ["0722145428", "+40351060014"];

  it("foloseste numarul spus de pacient cand este complet si nu este al clinicii", () => {
    expect(pickPatientPhone(clinică, "0727332908", "0765336227")).toBe("0727332908");
  });

  it("cade pe numarul de pe care s-a primit apelul cand modelul trimite numarul clinicii", () => {
    expect(pickPatientPhone(clinică, "0722145428", "0765336227")).toBe("0765336227");
    expect(pickPatientPhone(clinică, "+40351060014", "0765336227")).toBe("0765336227");
  });

  it("recunoaste numarul clinicii indiferent de format (national, +40, 0040)", () => {
    expect(pickPatientPhone(["0722145428"], "+40722145428", "0765336227")).toBe("0765336227");
    expect(pickPatientPhone(["0722145428"], "0040722145428", "0765336227")).toBe("0765336227");
  });

  it("cade pe numarul apelantului cand pacientul nu a dat un numar valid", () => {
    expect(pickPatientPhone(clinică, "", "0765336227")).toBe("0765336227");
    expect(pickPatientPhone(clinică, null, "0765336227")).toBe("0765336227");
    expect(pickPatientPhone(clinică, "072733290", "0765336227")).toBe("0765336227");
  });

  it("returneaza null cand nici numarul spus, nici apelantul nu sunt utilizabile", () => {
    expect(pickPatientPhone(clinică, "0722145428", "")).toBeNull();
    expect(pickPatientPhone(clinică, "0722145428", "0722145428")).toBeNull();
    expect(pickPatientPhone(clinică, "", "")).toBeNull();
    expect(pickPatientPhone(clinică, "072733290", "072733290")).toBeNull();
  });
});

/**
 * MED-VOICE-PHONE-007 — apelul din 19.12.2026, 11:25 (3:24), primit prin numarul clinicii
 * 0351 430 076 deviat catre agent (+40351060014): caller_id si numarul trimis erau amandoua
 * numarul clinicii, iar backendul respingea cu PATIENT_PHONE_IS_CLINIC (agentul a spus
 * „eroare tehnica” si nu s-a facut nicio programare).
 */
describe("patientPhoneOrEmpty", () => {
  const clinică = ["0351 430 076", "0754402519", "0722145428"];

  it("nu respinge apelul prin numarul clinicii: intoarce gol, NU numarul clinicii", () => {
    expect(patientPhoneOrEmpty(clinică, "0351430076", "0351430076")).toBe("");
    expect(patientPhoneOrEmpty(clinică, "0351 430 076", "+40351430076")).toBe("");
    expect(patientPhoneOrEmpty(clinică, "", "0351430076")).toBe("");
  });

  it("foloseste numarul personal spus de pacient, chiar daca apelul vine prin numarul clinicii", () => {
    expect(patientPhoneOrEmpty(clinică, "0727332908", "0351430076")).toBe("0727332908");
  });

  it("cade pe caller_id cand acesta este numarul pacientului (apel direct)", () => {
    expect(patientPhoneOrEmpty(clinică, "", "0765336227")).toBe("0765336227");
    expect(patientPhoneOrEmpty(clinică, "0351430076", "0765336227")).toBe("0765336227");
  });
});

