/**
 * MED-GCAL-005: interogari pentru rezolvarea identitatii fizice a medicului.
 * Istoricul este folosit INTENTIONAT: dupa revocare, aceeasi persoana fizica
 * trebuie sa ramana sub aceeasi cheie de lock, altfel protectia ar fi ocolita.
 */

export const practitionerForDoctorQuery = `
  SELECT practitioner_id
  FROM doctor_practitioner_links
  WHERE doctor_id = $1 AND practitioner_id IS NOT NULL
  ORDER BY link_id DESC
  LIMIT 1;
`;

export const doctorIdsForPractitionerQuery = `
  SELECT DISTINCT doctor_id
  FROM doctor_practitioner_links
  WHERE practitioner_id = $1 AND doctor_id IS NOT NULL
  ORDER BY doctor_id;
`;

export const activePractitionerForDoctorQuery = `
  SELECT practitioner_id
  FROM doctor_practitioner_links
  WHERE doctor_id = $1 AND status = 'active' AND practitioner_id IS NOT NULL
  ORDER BY link_id DESC
  LIMIT 1;
`;
