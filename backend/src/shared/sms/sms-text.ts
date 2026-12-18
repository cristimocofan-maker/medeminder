/**
 * MED-SMS-001: text de SMS cu numar de segmente controlat.
 *
 * Diacriticele romanesti (ă, ș, ț) nu fac parte din alfabetul GSM-7, deci un singur astfel de
 * caracter obliga intregul mesaj la codificare UCS-2 (70 caractere pe segment, nu 160).
 * Pentru confirmari scurte („intr-un singur SMS”) transliteram textul in GSM-7 si verificam
 * lungimea; daca tot nu incape, se folosesc variante prescurtate.
 */

const GSM7_BASIC =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?" +
  "¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";

const GSM7_EXTENDED = "^{}\\[~]|€";

const GSM7_SET = new Set([...GSM7_BASIC]);
const GSM7_EXTENDED_SET = new Set([...GSM7_EXTENDED]);

const TRANSLITERATION: Record<string, string> = {
  Ă: "A",
  Â: "A",
  Î: "I",
  Ș: "S",
  Ț: "T",
  ă: "a",
  â: "a",
  î: "i",
  ș: "s",
  ț: "t",
  Ş: "S",
  Ţ: "T",
  ş: "s",
  ţ: "t",
  ằ: "a",
};

export interface SmsSegmentInfo {
  encoding: "gsm7" | "ucs2";
  length: number;
  segments: number;
  single: boolean;
}

/** Elimina diacriticele romanesti, ca textul sa intre in alfabetul GSM-7. */
export const transliterateToGsm7 = (text: string): string => {
  let output = "";

  for (const character of text.normalize("NFC")) {
    output += TRANSLITERATION[character] ?? character;
  }

  return output;
};

const isGsm7 = (text: string): boolean => {
  for (const character of text) {
    if (!GSM7_SET.has(character) && !GSM7_EXTENDED_SET.has(character)) {
      return false;
    }
  }

  return true;
};

export const smsSegmentInfo = (text: string): SmsSegmentInfo => {
  if (isGsm7(text)) {
    let units = 0;

    for (const character of text) {
      units += GSM7_EXTENDED_SET.has(character) ? 2 : 1;
    }

    const segments = units <= 160 ? 1 : Math.ceil(units / 153);

    return { encoding: "gsm7", length: units, segments, single: segments === 1 };
  }

  const units = [...text].length;
  const segments = units <= 70 ? 1 : Math.ceil(units / 67);

  return { encoding: "ucs2", length: units, segments, single: segments === 1 };
};

/**
 * Alege prima varianta care incape intr-un singur SMS, in ordinea primita.
 * Daca niciuna nu incape, o returneaza pe ultima (cea mai scurta).
 */
export const pickSingleSmsText = (variants: string[]): string => {
  const candidates = variants.filter((variant) => variant.trim() !== "");

  for (const candidate of candidates) {
    if (smsSegmentInfo(candidate).single) {
      return candidate;
    }
  }

  return candidates[candidates.length - 1] ?? "";
};

export const WEEKDAYS_RO = [
  "duminica",
  "luni",
  "marti",
  "miercuri",
  "joi",
  "vineri",
  "sambata",
] as const;

/** index 1 = luni (ISO), 7 = duminica */
export const weekdayRo = (isoWeekday: number): string => WEEKDAYS_RO[isoWeekday % 7] ?? "";
