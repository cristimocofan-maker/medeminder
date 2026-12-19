import { ClinicLogoCard } from "./ClinicLogoCard";
import { ClinicProfileCard } from "./ClinicProfileCard";

/**
 * Setări → Date clinică.
 *
 * Aici stau DOAR datele clinicii (antetul fișei de consultație: nume, denumire legală, CUI, adresă,
 * telefon, email, website, regim TVA) și logo-ul clinicii.
 *
 * MED-SAAS-009: setările tehnice (fus orar, canal implicit, memento cu cât timp înainte, revenire
 * după cât timp) nu se mai afișează în aplicația clinicii — se fac exclusiv din Platformă, pe
 * clinica respectivă (cererea utilizatorului, 19.12.2026: „orice setare tehnica se face din Platforma
 * pe clinica respectiva”).
 */
export const ClinicSettingsPage = (): JSX.Element => (
  <section className="space-y-4">
    <ClinicProfileCard />
    <ClinicLogoCard />
  </section>
);
