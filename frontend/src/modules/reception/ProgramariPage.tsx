import { ProgramariMobilePage } from "./ProgramariMobilePage";

/**
 * MED-UI-010 / ECRAN 2: Programările folosesc ecranul din mockup la toate
 * lățimile (la fel ca Acasă / Echipă / Pacienți / Rapoarte), fără agenda veche
 * de desktop. Agenda veche este păstrată în ReceptionAgendaPage.tsx (referință).
 */
export const ProgramariPage = (): JSX.Element => <ProgramariMobilePage />;
