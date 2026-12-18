import { z } from "zod";
import { parsePatientDemographicsFromCnp, normalizePatientCnpInput } from "./patient-demographics";

const emptyStringToNull = (value: string): string | null => {
  const trimmedValue = value.trim();

  return trimmedValue === "" ? null : trimmedValue;
};

const normalizePhoneInput = (value: string): string => value.trim().replace(/[\s()-]/g, "");

const patientNamePattern = /^[A-Za-zĂÂÎȘȚăâîșț' -]+$/;
const cityPattern = /^[A-Za-zĂÂÎȘȚăâîșț' -]+$/;
const phonePattern = /^(?:\+?40|0)\d{9}$/;

export const patientFormSchema = z.object({
  patient_display_name: z
    .string()
    .trim()
    .min(3, "Introdu numele complet al pacientului.")
    .max(80, "Numele pacientului poate avea cel mult 80 de caractere.")
    .refine((value) => patientNamePattern.test(value), "Introdu doar litere și spații în numele pacientului."),
  cnp: z
    .string()
    .transform((value) => normalizePatientCnpInput(value))
    .refine((value) => parsePatientDemographicsFromCnp(value) !== null, "Introdu un CNP valid."),
  city: z
    .string()
    .trim()
    .min(2, "Introdu orașul pacientului.")
    .max(60, "Orașul poate avea cel mult 60 de caractere.")
    .refine((value) => cityPattern.test(value), "Introdu doar litere și spații în câmpul oraș."),
  phone_number: z
    .string()
    .transform((value) => normalizePhoneInput(value))
    .refine((value) => phonePattern.test(value), "Introdu un număr de telefon valid din România."),
  email: z
    .string()
    .transform(emptyStringToNull)
    .transform((value) => (value === null ? null : value.toLowerCase()))
    .refine((value) => value === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), "Introdu o adresă de email validă.")
    .nullable(),
  blood_type: z
    .string()
    .transform(emptyStringToNull)
    .refine((value) => value === null || value.length <= 20, "Grupa sanguină poate avea cel mult 20 de caractere.")
    .nullable(),
  allergies: z
    .string()
    .transform(emptyStringToNull)
    .refine((value) => value === null || value.length <= 500, "Alergiile pot avea cel mult 500 de caractere.")
    .nullable(),
  chronic_conditions: z
    .string()
    .transform(emptyStringToNull)
    .refine((value) => value === null || value.length <= 500, "Afecțiunile cronice pot avea cel mult 500 de caractere.")
    .nullable(),
  current_medication: z
    .string()
    .transform(emptyStringToNull)
    .refine((value) => value === null || value.length <= 500, "Medicația curentă poate avea cel mult 500 de caractere.")
    .nullable(),
  notes: z
    .string()
    .transform(emptyStringToNull)
    .refine((value) => value === null || value.length <= 600, "Notițele pot avea cel mult 600 de caractere.")
    .nullable(),
  is_active: z.boolean(),
});

export type PatientFormValues = z.infer<typeof patientFormSchema>;
