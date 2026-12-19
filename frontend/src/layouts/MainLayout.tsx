import {
  ArrowRight,
  Bell,
  CalendarDays,
  ChevronDown,
  MapPin,
  Wallet,
  Files,
  HeartPulse,
  Home,
  Inbox,
  LogOut,
  MessageSquareReply,
  MessageSquareText,
  PhoneCall,
  Plus,
  Receipt,
  RotateCcw,
  Settings2,
  ShieldCheck,
  Stethoscope,
  Users,
} from "lucide-react";
import { Menu, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/auth-context";
import { canAccessPath, canSeeDoctorArea as canSeeDoctorAreaForRole, resolveClinicRole } from "../auth/permissions";
import type { ClinicRole } from "../auth/permissions";
import { useNewVoiceRequestsCount } from "../modules/voice-requests/use-new-voice-requests-count";
import { useClinicBranding } from "../shared/branding/use-clinic-branding";
import { MobileMenuProvider } from "./mobile-menu.context";

/**
 * MED-UX-001: navigatia principala are 5 destinatii (iOS-like). Pe mobil sunt tab-uri jos,
 * pe desktop aceleasi grupuri in sidebar. Orice ecran se atinge in maximum 3 pasi:
 * tab -> sectiune -> detaliu.
 */
const primaryTabs = [
  { label: "Acasă", to: "/", icon: Home },
  { label: "Programări", to: "/programari", icon: CalendarDays },
  { label: "Pacienți", to: "/pacienti", icon: Users },
] as const;

/**
 * MED-UX-071: „Locații”, „Echipă” și „Specializări” nu mai stau în meniul principal — sînt
 * configurare, nu informație zilnică, și se deschid din Setări (hub-ul le are deja).
 */
const secondaryTabs = [
  // MED-UX-041: apelurile inaintea cererilor (cererile sunt apeluri care asteapta o decizie).
  { label: "Apeluri", to: "/apeluri", icon: PhoneCall },
  // MED-CALLS-002: cererile venite din apeluri, vizibile si pentru receptie.
  { label: "Cereri", to: "/cereri", icon: Inbox },
  { label: "Finanțe", to: "/finante", icon: Wallet },
  // MED-BILL-030: facturile primite de la AgentOK (cantitati + valoare).
  { label: "Facturi primite", to: "/facturi", icon: Receipt },
  // MED-UX-064: „Rapoarte” nu mai are intrare separată — este fila „Activitate” a zonei Finanțe.
  { label: "Activitate locații", to: "/locatii", icon: MapPin },
  { label: "Consultații", to: "/consultatii", icon: Stethoscope },
  { label: "Mesaje", to: "/mesaje", icon: MessageSquareText },
  { label: "Reveniri", to: "/reveniri", icon: RotateCcw },
  { label: "Răspunsuri", to: "/raspunsuri", icon: MessageSquareReply },
  { label: "Template-uri", to: "/template-uri", icon: Files },
  { label: "Setări", to: "/setari", icon: Settings2 },
] as const;

/**
 * Sectiunile care se configureaza din Setari (nu apar ca taburi separate).
 * Receptia are nevoie zilnic doar de Programari si Pacienti.
 */
const settingsSectionPaths = [
  "/setari",
  "/doctori",
  "/specializari",
  "/mesaje",
  "/template-uri",
  "/reveniri",
  "/raspunsuri",
] as const;

const resolvePageMeta = (pathname: string): { badge: string; title: string; description: string } => {
  if (pathname === "/") {
    return { badge: "Acasă", title: "Situația clinicii", description: "" };
  }

  if (pathname === "/pacienti") {
    return { badge: "Pacienți", title: "Pacienți", description: "Baza de pacienți a clinicii" };
  }

  if (pathname === "/programari") {
    return { badge: "Programări", title: "Programări", description: "Agenda clinicii" };
  }

  if (pathname.startsWith("/programari/")) {
    return { badge: "Programări", title: "Programare", description: "Detaliile programării" };
  }

  if (pathname === "/consultatii") {
    return { badge: "Consultații", title: "Consultații", description: "Fluxul consultațiilor" };
  }

  if (pathname === "/zona-medicului") {
    return { badge: "Zona medicului", title: "Pacienții de azi", description: "Consultațiile zilei" };
  }

  if (pathname === "/rapoarte") {
    return { badge: "Rapoarte", title: "Rapoarte", description: "Încasări pe zi, metodă de plată, medic și serviciu" };
  }

  if (pathname === "/locatii") {
    return { badge: "Locații", title: "Locații", description: "Programări pe punct de lucru" };
  }

  if (pathname === "/finante") {
    return { badge: "Finanțe", title: "Finanțe", description: "Încasări și distribuția pe metode de plată" };
  }

  if (pathname === "/cereri") {
    return { badge: "Cereri", title: "Cereri", description: "Solicitări venite din apeluri și de la recepție" };
  }

  if (pathname === "/documente") {
    return { badge: "Documente", title: "Documente de semnat", description: "Consimțăminte și foi de consultație" };
  }

  if (pathname === "/echipa") {
    return { badge: "Echipă", title: "Medici", description: "Echipa clinicii" };
  }

  if (pathname.startsWith("/echipa/")) {
    return { badge: "Medic", title: "Profilul medicului", description: "Program și performanță" };
  }

  if (pathname === "/doctori") {
    return { badge: "Medici", title: "Medici", description: "Administrarea medicilor" };
  }

  if (pathname.startsWith("/doctori/")) {
    return { badge: "Medic", title: "Fișa medicului", description: "" };
  }

  if (pathname === "/specializari") {
    return { badge: "Specializări", title: "Specializări", description: "Specializările clinicii" };
  }

  if (pathname === "/mesaje") {
    return { badge: "Mesaje", title: "Mesaje", description: "Mesajele clinicii" };
  }

  if (pathname === "/template-uri") {
    return { badge: "Template-uri", title: "Template-uri", description: "Șabloane email și WhatsApp" };
  }

  if (pathname === "/reveniri") {
    return { badge: "Reveniri", title: "Reveniri", description: "Urmărirea pacienților" };
  }

  if (pathname === "/raspunsuri") {
    return { badge: "Răspunsuri", title: "Răspunsuri", description: "Răspunsurile primite" };
  }

  if (pathname.startsWith("/setari")) {
    return { badge: "Setări", title: "Setările clinicii", description: "Configurarea clinicii" };
  }

  if (pathname === "/panou") {
    return { badge: "Panou", title: "Panou", description: "Privire de ansamblu" };
  }

  return { badge: "Clinică", title: "MedReminder", description: "" };
};

/**
 * MED-CALLS-003: cerc rosu cu numarul de cereri care asteapta actiune (status"nou").
 * Receptia vede imediat ca a intrat o cerere din apel, fara sa deschida ecranul.
 */
const CereriBadge = ({ count }: { count: number }): JSX.Element | null =>
  count <= 0 ? null : (
    <span className="ml-1 inline-flex min-w-[18px] items-center justify-center rounded-full bg-[#D9534F] px-1.5 text-[14px] font-normal leading-[18px] text-white">
      {count > 99 ? "99+" : count}
    </span>
  );

/**
 * MED-UX-069: in bara de jos, numarul de cereri sta in coltul dreapta-sus al icoanei
 * (ca o notificare), nu sub eticheta — acolo inghitea un rind si rupea alinierea taburilor.
 */
const CereriBadgeDot = ({ count }: { count: number }): JSX.Element | null =>
  count <= 0 ? null : (
    <span className="absolute -right-2.5 -top-1.5 grid h-[15px] min-w-[15px] place-items-center rounded-full bg-[#D9534F] px-1 text-[14px] font-normal leading-none text-white">
      {count > 99 ? "99+" : count}
    </span>
  );

export const MainLayout = (): JSX.Element => {
  const navigate = useNavigate();
  const location = useLocation();
  const { logout, session, isSuperAdmin, isHydrated, isImpersonating, stopImpersonating } = useAuth();
  const currentPage = resolvePageMeta(location.pathname);
  const isDashboardRoute = location.pathname === "/";
  /** MED-UI-010: ecranele mockup sunt full-bleed: isi deseneaza singure antetul cu gradient. */
  const isHomeRoute =
    isDashboardRoute ||
    location.pathname === "/echipa" ||
    location.pathname.startsWith("/echipa/") ||
    location.pathname === "/pacienti" ||
    location.pathname === "/programari" ||
    location.pathname === "/rapoarte" ||
    // MED-UI-042: Cereri are antetul ei (gradient) — layout-ul nu mai adauga al doilea titlu.
    location.pathname === "/cereri" ||
    location.pathname === "/zona-medicului" ||
    location.pathname === "/locatii" ||
    location.pathname === "/finante" ||
    location.pathname === "/documente";
  const useExpandedShell = true;
  const isDoctorsRoute =
    location.pathname === "/doctori" ||
    location.pathname === "/doctori/nou" ||
    location.pathname.startsWith("/doctori/");
  const isDoctorsListRoute = location.pathname === "/doctori";
  const isPatientsListRoute = location.pathname === "/pacienti";
  const isPatientRoute =
    location.pathname === "/pacienti" ||
    location.pathname === "/pacienti/nou" ||
    location.pathname.startsWith("/pacienti/");
  const isSpecializationsListRoute = location.pathname === "/specializari";
  /** Agenda isi deseneaza butonul de meniu pe acelasi rand cu navigarea pe zile. */
  const isAgendaRoute = location.pathname === "/programari" || location.pathname.startsWith("/programari/");
  /** MED-UX-094: ecranele care isi pun singure butonul de meniu in antetul cu gradient. */
  const meniuInAntet =
    location.pathname === "/consultatii" ||
    location.pathname === "/rapoarte" ||
    location.pathname === "/finante" ||
    location.pathname === "/cereri" ||
    location.pathname === "/locatii" ||
    location.pathname === "/documente" ||
    location.pathname === "/pacienti" ||
    location.pathname === "/echipa" ||
    location.pathname.startsWith("/echipa/");
  const hideLayoutHeader =
    isPatientRoute ||
    location.pathname === "/consultatii" ||
    location.pathname === "/rapoarte" ||
    location.pathname === "/programari" ||
    location.pathname === "/programari/nou_1" ||
    location.pathname.startsWith("/programari/") ||
    location.pathname === "/platforma" ||
    location.pathname.startsWith("/platforma/") ||
    // MED-UI-010: ecranele mockup isi deseneaza singure antetul cu gradient.
    location.pathname === "/echipa" ||
    location.pathname.startsWith("/echipa/") ||
    location.pathname === "/locatii" ||
    location.pathname === "/finante" ||
    // MED-UI-042: Cereri isi deseneaza singura antetul; layout-ul lasa doar butonul de meniu.
    location.pathname === "/cereri" ||
    location.pathname === "/documente";
  /**
   * MED-RBAC-001: rolul curent decide ce module vede utilizatorul.
   * Managerul clinicii vede tot (mai puțin zona de platformă); recepția și medicul
   * au liste restrânse, iar adresele scrise direct în afara zonei lor sunt blocate.
   */
  const role = resolveClinicRole(session?.user);
  // MED-BRAND-001: logo-ul si numele clinicii, pentru antetul meniului.
  const { branding, displayName: brandName } = useClinicBranding();
  // MED-CALLS-003: numarul de cereri noi (badge in meniu + pe ecranul Cereri).
  const cereriNou = useNewVoiceRequestsCount();

  /**
   * MED-RBAC-002: modul de lucru pentru un cont care este in acelasi timp manager si medic.
   * Comutatorul (â€žManager / Medicâ€) apare doar daca aplicatia stie medicul din spatele contului
   * (`users.doctor_id`); alegerea se tine minte local, ca sa nu o re-faci la fiecare login.
   */
  const [workMode, setWorkModeState] = useState<"manager" | "medic">(() => {
    const stored = window.localStorage.getItem("medreminder.work-mode");

    return stored === "medic" ? "medic" : "manager";
  });
  const canSwitchWorkMode = role === "administrator" && (session?.user.doctor_id ?? null) !== null;
  const isMedicMode = canSwitchWorkMode ? workMode === "medic" : role === "medic";
  const switchWorkMode = (mode: "manager" | "medic"): void => {
    setWorkModeState(mode);
    window.localStorage.setItem("medreminder.work-mode", mode);
    navigate(mode === "medic" ? "/zona-medicului" : "/");
  };

  // MED-RBAC-004: medicul din spatele contului (`users.doctor_id`) are intrare directa spre
  // propriul program, ca sa si-l poata modifica de pe telefon.
  const accountDoctorId = session?.user.doctor_id ?? null;
  // Modul medic: doar ce are nevoie medicul, in ordinea lui de lucru.
  const medicPrimaryTabs = [
    { label: "Zona medicului", to: "/zona-medicului", icon: Stethoscope },
    { label: "Programări", to: "/programari", icon: CalendarDays },
    { label: "Pacienți", to: "/pacienti", icon: Users },
    { label: "Consultații", to: "/consultatii", icon: Stethoscope },
  ];
  // MED-UX-032: medicul nu are ce face cu listele de clinica (mesaje/ reveniri/ raspunsuri);
  // i-au ramas doar zona lui, agenda, programul propriu si setarile.
  const medicSecondaryTabs = [
    ...(accountDoctorId === null
      ? []
      : [{ label: "Programul meu", to: `/doctori/${accountDoctorId}/program`, icon: CalendarDays }]),
    { label: "Setări", to: "/setari", icon: Settings2 },
  ];

  const tabsForRole = isMedicMode
    ? medicPrimaryTabs
    : primaryTabs.filter((item) => canAccessPath(role, item.to, accountDoctorId));
  const secondaryForRole = isMedicMode
    ? medicSecondaryTabs
    : secondaryTabs
        .filter((item) => (isSuperAdmin ? true : item.to !== "/template-uri"))
        .filter((item) => canAccessPath(role, item.to, accountDoctorId));
  const canSeeDoctorArea = canSeeDoctorAreaForRole(role) || isSuperAdmin;
  const doctorAreaItem = canSeeDoctorArea
    ? { label: "Zona medicului", to: "/zona-medicului", icon: Stethoscope }
    : null;
  const platformItem = isSuperAdmin ? { label: "Platforma", to: "/platforma", icon: ShieldCheck } : null;
  const moreItems = [
    ...secondaryForRole,
    ...(doctorAreaItem === null ? [] : [doctorAreaItem]),
    ...(platformItem === null ? [] : [platformItem]),
  ];

  /**
   * MED-UX-033: ordinea taburilor se stabileste pe rol. Managerul traieste in cifre
   * (situatia zilei, cereri noi, bani, rapoarte), deci acestea urca primele; agenda si
   * pacientii raman la un tap distanta pentru zilele in care intra in operativ.
   * Receptia si medicul isi pastreaza ordinea de lucru zilnica.
   */
  const managerPriority = [
    "/",
    "/programari",
    "/pacienti",
    "/cereri",
    "/finante",
    "/facturi",
    "/rapoarte",
    "/locatii",
    "/apeluri",
    "/echipa",
    "/consultatii",
    "/mesaje",
    "/reveniri",
    "/raspunsuri",
    "/setari/locatii",
  ] as const;

  type NavItem = { label: string; to: string; icon: typeof Home };
  const isManagerRole = !isMedicMode && role === "administrator";

  /** O singura lista de navigare, fara duplicate (in modul medic apareau doua intrari identice). */
  const navItems: NavItem[] = [];
  for (const item of [...tabsForRole, ...moreItems]) {
    if (!navItems.some((existing) => existing.to === item.to)) {
      navItems.push({ label: item.label, to: item.to, icon: item.icon });
    }
  }

  const managerRank = (to: string): number => {
    // Platforma sta prima pentru contul de platforma (nu se pierde in coada meniului).
    if (to === "/platforma" && isSuperAdmin) {
      return -1;
    }

    const index = managerPriority.indexOf(to as (typeof managerPriority)[number]);

    return index === -1 ? managerPriority.length : index;
  };
  const orderedNav: NavItem[] = isManagerRole
    ? [...navItems].sort((left, right) => managerRank(left.to) - managerRank(right.to))
    : navItems;

  /**
   * MED-UX-061: meniul nu mai are 16 intrari la acelasi nivel. Zilnicul sta sus, fara titlu;
   * restul se stringe in trei grupuri care se deschid doar cind le cauti (sau cind esti deja in ele),
   * ca managerul sa ajunga la „Cereri” sau „Încasări” fara sa citeasca tot meniul.
   */
  /**
   * MED-UX-072: meniul managerului este ordonat pe cit de des are nevoie de el.
   * Fara titlu stau lucrurile zilnice (agenda, pacientii, cererile din apeluri, banii zilei);
   * grupurile pliabile aduna ce se foloseste saptaminal (comunicare, analiza) si, la urma,
   * administrarea - setarile se fac o data si nu mai trebuie vazute luni intregi.
   */
  const NAV_GROUPS: ReadonlyArray<{ id: string; label: string; paths: readonly string[] }> = [
    { id: "comunicare", label: "Comunicare", paths: ["/apeluri", "/mesaje", "/reveniri", "/raspunsuri"] },
    { id: "analiza", label: "Analiza", paths: ["/rapoarte", "/locatii"] },
    {
      id: "administrare",
      label: "Administrare",
      paths: ["/facturi", "/template-uri", "/setari", "/echipa", "/specializari"],
    },
  ];
  const groupIdOf = (pathname: string): string | null =>
    NAV_GROUPS.find((group) => group.paths.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)))
      ?.id ?? null;
  const navGroups: Array<{ id: string; label: string | null; items: NavItem[] }> = [
    { id: "zilnic", label: null, items: orderedNav.filter((item) => groupIdOf(item.to) === null) },
    ...NAV_GROUPS.map((group) => ({
      id: group.id,
      label: group.label as string | null,
      items: orderedNav.filter((item) => groupIdOf(item.to) === group.id),
    })),
  ].filter((group) => group.items.length > 0);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const activeGroupId = groupIdOf(location.pathname);

    if (activeGroupId !== null) {
      setOpenGroups((current) => (current[activeGroupId] === true ? current : { ...current, [activeGroupId]: true }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  /** Bara de jos: 4 destinatii + „Mai multe”, alese dupa felul in care fiecare rol isi incepe ziua. */
  const mobilePriority: Record<ClinicRole, readonly string[]> = {
    administrator: ["/", "/programari", "/pacienti", "/cereri"],
    medic: ["/zona-medicului", "/programari", "/pacienti", "/consultatii"],
    receptie: ["/", "/programari", "/pacienti", "/mesaje"],
  };
  const bottomTabs: NavItem[] = (isMedicMode ? mobilePriority.medic : mobilePriority[role])
    .map((to) => orderedNav.find((item) => item.to === to))
    .filter((item): item is NavItem => item !== undefined)
    .slice(0, 4);
  const bottomTabPaths = new Set(bottomTabs.map((item) => item.to));
  const bottomMoreItems = orderedNav.filter((item) => !bottomTabPaths.has(item.to));
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isMoreSheetOpen, setIsMoreSheetOpen] = useState(false);

  const isRouteActive = (to: string): boolean => {
    if (to === "/setari") {
      // Cind un ecran are intrare proprie in meniu (ex. „Locații”), „Setări” nu se mai aprinde.
      const hasOwnEntry = orderedNav.some((item) => item.to !== "/setari" && item.to === location.pathname);

      return hasOwnEntry
        ? false
        : location.pathname === "/setari" ||
            settingsSectionPaths.some(
              (prefix) => location.pathname === prefix || location.pathname.startsWith(`${prefix}/`),
            );
    }

    return location.pathname === to || location.pathname.startsWith(`${to}/`);
  };

  const renderNavItem = (item: NavItem): JSX.Element => {
    const Icon = item.icon;
    const isActive = isRouteActive(item.to);

    return (
      <NavLink
        className={`flex items-center gap-3 rounded-[18px] border px-3.5 py-2.5 text-[14px] transition ${
          isActive
            ? "border-white/20 bg-white/16 font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]"
            : "border-transparent font-medium text-white/85 hover:bg-white/10 hover:text-white"
        }`}
        key={item.label}
        to={item.to}
      >
        <Icon className={`h-[18px] w-[18px] shrink-0 ${isActive ? "text-white" : "text-white/75"}`} />
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
        {item.to === "/cereri" ? <CereriBadge count={cereriNou} /> : null}
      </NavLink>
    );
  };

  useEffect(() => {
    setIsMobileSidebarOpen(false);
    setIsMoreSheetOpen(false);
  }, [location.pathname]);

  const handleLogout = async (): Promise<void> => {
    await logout();
    navigate("/login", { replace: true });
  };

  // MED-RBAC-001: adresele din afara zonei rolului curent sunt redirecționate la Acasă.
  // MED-RBAC-004: medicul are voie si pe propriul program (`/doctori/<doctor_id>/program`).
  if (isHydrated && !canAccessPath(role, location.pathname, accountDoctorId)) {
    return <Navigate replace to="/" />;
  }

  return (
    <div
      className={`min-h-screen ${
        isHomeRoute
          ? "px-0 py-0 lg:px-3 lg:py-3"
          : useExpandedShell
            ? "px-2 py-2 md:px-3 md:py-3"
            : "px-4 py-4 md:px-6 md:py-6"
      }`}
    >
      {isMobileSidebarOpen ? (
        <button
          aria-label="Închide navigarea"
          className="fixed inset-0 z-40 bg-slate-950/35 lg:hidden"
          onClick={() => setIsMobileSidebarOpen(false)}
          type="button"
        />
      ) : null}
      <div
        className={`grid min-h-[calc(100vh-1rem)] grid-cols-1 gap-3 ${useExpandedShell ? "w-full max-w-none lg:grid-cols-[260px_minmax(0,1fr)] xl:grid-cols-[280px_minmax(0,1fr)]" : "mx-auto max-w-7xl gap-4 lg:grid-cols-[280px_minmax(0,1fr)]"}`}
      >
        <aside
          className={`page-enter fixed inset-y-4 left-4 z-50 flex w-[min(19rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-[26px] border border-white/10 bg-gradient-to-b from-[#08302F] via-[#0B3F3E] to-[#127D7B] p-5 text-white transition-transform duration-200 lg:sticky lg:inset-y-auto lg:left-auto lg:top-3 lg:h-[calc(100vh-1.5rem)] lg:w-auto lg:translate-x-0 lg:p-6 ${isMobileSidebarOpen ? "translate-x-0" : "-translate-x-[120%] lg:translate-x-0"}`}
        >
          <div className="min-h-0 flex-1 overflow-y-auto pr-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div className="flex items-center gap-3">
              {/* MED-BRAND-001: logo-ul clinicii in locul marcii generice. */}
              {branding?.logo_url === null || branding?.logo_url === undefined ? (
                <div className="flex h-12 w-12 items-center justify-center rounded-[24px] bg-white/15 text-sm font-medium tracking-[0.06em] text-white">
                  {branding?.initials ?? <HeartPulse className="h-6 w-6" />}
                </div>
              ) : (
                <div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-[18px] bg-white p-1.5">
                  <img alt={brandName} className="max-h-full max-w-full object-contain" src={branding.logo_url} />
                </div>
              )}
              <div className="min-w-0">
                <p className="truncate text-[15px] font-medium leading-tight text-white">{brandName}</p>
                <p className="text-[14px] font-normal uppercase tracking-[0.2em] text-white/55">MedReminder</p>
              </div>
              <button
                aria-label="Închide meniul"
                className="ml-auto grid h-10 w-10 place-items-center rounded-full bg-white/15 text-white lg:hidden"
                onClick={() => setIsMobileSidebarOpen(false)}
                type="button"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-6 rounded-2xl border border-white/25 bg-white/95 px-4 py-3">
              <p className="text-[14px] font-normal uppercase tracking-[0.18em] text-slate-500">Clinica activă</p>
              <h3 className="mt-1 text-[17px] font-medium leading-tight text-ink">{session?.clinic.display_name}</h3>
              {/* MED-UX-051: identitatea contului sta in meniu pe mobil, nu in antetul fiecarei pagini. */}
              {session?.user.email === undefined ? null : (
                <p className="mt-1 truncate text-[14px] text-slate-500 lg:hidden">{session.user.email}</p>
              )}
              {isImpersonating ? (
                <button
                  className="mt-2 inline-flex items-center gap-1.5 text-[14px] font-normal text-amber-300 transition hover:text-amber-200"
                  onClick={() => {
                    stopImpersonating();
                    window.location.assign("/platforma");
                  }}
                  type="button"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Mod platformă · revino
                </button>
              ) : null}
            </div>

            {isSuperAdmin ? (
              <Link
                className="mt-3 flex items-center justify-between gap-2 rounded-2xl border border-white/25 bg-white/10 px-4 py-3 transition hover:bg-white/15"
                to="/platforma"
              >
                <span className="flex items-center gap-2">
                  <span className="rounded-xl bg-white/20 p-2 text-white">
                    <ShieldCheck className="h-4 w-4" />
                  </span>
                  <span>
                    <span className="block text-sm font-medium text-white">Admin platforma</span>
                    <span className="block text-[14px] text-white/70">clinici, costuri, facturare</span>
                  </span>
                </span>
                <ArrowRight className="h-4 w-4 text-white/80" />
              </Link>
            ) : null}

            {canSwitchWorkMode ? (
              /* MED-RBAC-002: comutator â€žManager / Medicâ€ (acelasi stil ca Zi/Saptamana/Luna). */
              <div className="mt-4 rounded-[18px] border border-white/20 bg-white/10 p-1">
                <div className="grid grid-cols-2 gap-1">
                  {(["manager", "medic"] as const).map((mode) => {
                    const active = isMedicMode === (mode === "medic");

                    return (
                      <button
                        className={`rounded-[14px] px-3 py-2 text-[14px] font-normal transition ${
                          active ? "bg-white text-[#0B3F3E]" : "text-white/70 hover:bg-white/10"
                        }`}
                        key={mode}
                        onClick={() => switchWorkMode(mode)}
                        type="button"
                      >
                        {mode === "manager" ? "Manager" : "Medic"}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <nav aria-label="Navigare principală" className="mt-6 space-y-1.5">
              {/* MED-UX-031/033/061: o singura lista de taburi, ordonata dupa rol, grupata pe zone. */}
              {navGroups.map((group) => {
                if (group.label === null) {
                  return (
                    <div className="space-y-1.5" key={group.id}>
                      {group.items.map((item) => renderNavItem(item))}
                    </div>
                  );
                }

                const isOpen = openGroups[group.id] === true;
                const hasActive = group.items.some((item) => isRouteActive(item.to));

                return (
                  <div className="pt-1.5" key={group.id}>
                    <button
                      aria-expanded={isOpen}
                      className="flex w-full items-center gap-2 rounded-[14px] px-3.5 py-2 text-[14px] font-normal uppercase tracking-[0.16em] text-white/55 transition hover:bg-white/10 hover:text-white/85"
                      onClick={() => setOpenGroups((current) => ({ ...current, [group.id]: !isOpen }))}
                      type="button"
                    >
                      <span className="min-w-0 flex-1 truncate text-left">{group.label}</span>
                      {group.id === "comunicare" && cereriNou > 0 ? <CereriBadge count={cereriNou} /> : null}
                      {hasActive && !isOpen ? (
                        <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#19D6A1]" />
                      ) : null}
                      <ChevronDown
                        aria-hidden="true"
                        className={`h-3.5 w-3.5 shrink-0 transition-transform ${isOpen ? "rotate-180" : ""}`}
                      />
                    </button>

                    {isOpen ? (
                      <div className="mt-1 space-y-1.5">{group.items.map((item) => renderNavItem(item))}</div>
                    ) : null}
                  </div>
                );
              })}
            </nav>
          </div>

          {/* MED-UX-030: iesirea din cont sta FIX jos, in afara zonei care deruleaza.
 Inainte butonul era in acelasi container cu meniul, asa ca la taburile cu multe
 intrari iesea din ecran si parea ca"dispare". */}
          <div className="mt-3 shrink-0 border-t border-white/15 pt-3">
            <button
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-white/25 bg-white/10 px-4 py-3 text-sm font-medium text-white transition hover:bg-white/20"
              onClick={handleLogout}
              type="button"
            >
              <LogOut className="h-5 w-5" />
              Ieșire din cont
            </button>
          </div>
        </aside>

        <div
          className={`page-enter flex min-h-full min-w-0 flex-col gap-4 pb-24 lg:pb-0 ${isHomeRoute ? "gap-0" : ""}`}
        >
          {isHomeRoute ? null : hideLayoutHeader ? (
            meniuInAntet ? null : (
              <div className="flex justify-start px-1 pt-1 lg:hidden">
                <button
                  className="button-secondary h-10 w-10 px-0"
                  onClick={() => setIsMobileSidebarOpen(true)}
                  type="button"
                >
                  <Menu className="h-5 w-5" />
                  <span className="sr-only">Meniu</span>
                </button>
              </div>
            )
          ) : (
            <header className="panel flex flex-col gap-4 p-4 md:flex-row md:items-center md:justify-between md:p-8">
              <div className="min-w-0 flex-1">
                {/* MED-UX-050: antet compact pe mobil — un singur rind pentru meniu + titlu,
 fara badge-ul care repeta titlul si fara cardul de utilizator (acesta este in meniu). */}
                <div className="flex items-start gap-3">
                  <button
                    aria-label="Deschide meniul"
                    className="button-secondary h-11 w-11 shrink-0 px-0 lg:hidden"
                    onClick={() => setIsMobileSidebarOpen(true)}
                    type="button"
                  >
                    <Menu className="h-5 w-5" />
                  </button>
                  <div className="min-w-0 flex-1">
                    {isDoctorsRoute ? null : (
                      <span className="badge-soft hidden md:inline-flex">{currentPage.badge}</span>
                    )}
                    <h1
                      className={`${isDoctorsRoute ? "" : "mt-3 md:mt-4"} text-2xl leading-tight tracking-[-0.01em] md:text-4xl`}
                    >
                      {currentPage.title}
                    </h1>
                    {isDoctorsRoute || currentPage.description === "" ? null : (
                      <p className="mt-1 truncate text-sm text-slate-500 md:mt-3 md:text-base">
                        {currentPage.description}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {isDoctorsListRoute ? (
                <Link className="button-primary shrink-0 whitespace-nowrap gap-2" to="/doctori/nou">
                  <Stethoscope className="h-5 w-5" />
                  Adaugă medic
                </Link>
              ) : isPatientsListRoute ? (
                <Link
                  className="button-primary shrink-0 whitespace-nowrap gap-2 px-4 py-2.5 text-sm"
                  to="/pacienti/nou"
                >
                  <Plus className="h-4 w-4" />
                  Pacient nou
                </Link>
              ) : isSpecializationsListRoute ? (
                <Link
                  className="button-primary shrink-0 gap-2 self-start whitespace-nowrap px-5 py-3"
                  to="/specializari/nou"
                >
                  <Plus className="h-5 w-5" />
                  Specializare nouă
                </Link>
              ) : isDoctorsRoute ? null : (
                <div className="panel-subtle hidden items-center gap-3 px-4 py-3 md:flex">
                  <div className="rounded-2xl bg-primarySoft p-3 text-primary">
                    <Bell className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-slate-500">Utilizator conectat</p>
                    <p className="text-base font-medium text-ink">{session?.user.email}</p>
                  </div>
                </div>
              )}
            </header>
          )}

          <main className="min-w-0 flex-1 overflow-x-clip">
            <MobileMenuProvider value={{ openMobileMenu: () => setIsMobileSidebarOpen(true) }}>
              <Outlet />
            </MobileMenuProvider>
          </main>
        </div>
      </div>

      {/* MED-UI-010: tab bar plutitor, glass, ca in specificatia iOS. */}
      <nav
        aria-label="Navigare principală mobil"
        className="fixed inset-x-3 bottom-2 z-40 rounded-[26px] border border-white/60 bg-white lg:hidden"
        style={{ marginBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="grid" style={{ gridTemplateColumns: `repeat(${bottomTabs.length + 1}, minmax(0, 1fr))` }}>
          {bottomTabs.map((item) => {
            const Icon = item.icon;
            const active = isRouteActive(item.to);

            return (
              <NavLink
                className={`flex min-h-[52px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[14px] font-normal transition ${
                  active ? "text-vteal-700" : "text-gunmetal/55"
                }`}
                key={item.label}
                to={item.to}
              >
                <span className="relative inline-flex">
                  <Icon className="h-[19px] w-[19px]" strokeWidth={active ? 2.1 : 1.7} />
                  {item.to === "/cereri" ? <CereriBadgeDot count={cereriNou} /> : null}
                </span>
                <span className={active ? "font-medium" : ""}>{item.label}</span>
              </NavLink>
            );
          })}

          <button
            className={`flex min-h-[52px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[14px] font-normal transition ${
              isMoreSheetOpen ? "text-vteal-700" : "text-gunmetal/55"
            }`}
            onClick={() => setIsMoreSheetOpen(true)}
            type="button"
          >
            <Menu className="h-[19px] w-[19px]" strokeWidth={1.7} />
            <span>Mai multe</span>
          </button>
        </div>
      </nav>

      {isMoreSheetOpen ? (
        <>
          <button
            aria-label="Închide meniul"
            className="fixed inset-0 z-40 bg-slate-950/35 lg:hidden"
            onClick={() => setIsMoreSheetOpen(false)}
            type="button"
          />
          <div
            className="fixed inset-x-0 bottom-0 z-50 rounded-t-3xl border-t border-slate-200 bg-white px-4 pt-3 lg:hidden"
            style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom))" }}
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-200" />
            {canSwitchWorkMode ? (
              <div className="mb-3 rounded-[18px] border border-slate-200 bg-white p-1">
                <div className="grid grid-cols-2 gap-1">
                  {(["manager", "medic"] as const).map((mode) => {
                    const active = isMedicMode === (mode === "medic");

                    return (
                      <button
                        className={`rounded-[14px] px-3 py-2 text-[14px] font-normal transition ${
                          active ? "bg-primary text-white" : "text-slate-500"
                        }`}
                        key={mode}
                        onClick={() => {
                          setIsMoreSheetOpen(false);
                          switchWorkMode(mode);
                        }}
                        type="button"
                      >
                        {mode === "manager" ? "Mod manager" : "Mod medic"}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
            <p className="mb-2 px-1 text-[14px] font-normal uppercase tracking-[0.18em] text-slate-400">Mai multe</p>
            <div className="grid grid-cols-2 gap-2">
              {bottomMoreItems.map((item) => {
                const Icon = item.icon;

                return (
                  <NavLink
                    className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-3 py-3 text-sm font-medium text-slate-700 transition active:bg-slate-50"
                    key={item.label}
                    to={item.to}
                  >
                    <Icon className="h-4 w-4 text-slate-400" />
                    {item.label}
                    {item.to === "/cereri" ? <CereriBadge count={cereriNou} /> : null}
                  </NavLink>
                );
              })}
            </div>
            <button className="button-secondary mt-3 w-full gap-2" onClick={handleLogout} type="button">
              <LogOut className="h-5 w-5" />
              Ieșire din cont
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
};
