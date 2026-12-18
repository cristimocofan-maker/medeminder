import { useMemo, useState } from "react";
import { useMobileMenu } from "../../layouts/mobile-menu.context";
import { useAuth } from "../../auth/auth-context";
import { GradientHeader } from "../../shared/ui/mobile-kit";
import { PeriodNav, periodWindow, startOfDay } from "../../shared/ui/period-nav";
import type { PeriodMode } from "../../shared/ui/period-nav";
import { VoiceRequestsPanel } from "./VoiceRequestsPanel";
import { useNewVoiceRequestsCount } from "./use-new-voice-requests-count";

/**
 * MED-CALLS-002: cererile venite din apelurile vocale (solicitari de callback, cereri pentru
 * intervale care nu existau) intr-un ecran propriu.
 *
 * Inainte panoul era montat doar in pagina veche de programari (`/programari/lista`), care nu
 * era in meniu: receptia nu vedea deloc apelurile narulate. Acum are intrare proprie.
 *
 * MED-CALLS-003: in capul ecranului sta un rezumat al cererilor care asteapta actiune.
 *
 * MED-UX-082: aceeasi navigare pe perioade ca pe Acasa si Finante (Zi / Saptamina / Luna,
 * sageti si banda de 7 zile); filtrul se poate scoate cu „Toate zilele” din panou.
 */
export const VoiceRequestsPage = (): JSX.Element => {
  const { openMobileMenu } = useMobileMenu();
  const { session } = useAuth();
  const cereriNou = useNewVoiceRequestsCount();
  const [periodMode, setPeriodMode] = useState<PeriodMode>("zi");
  const [ancora, setAncora] = useState<Date>(() => startOfDay(new Date()));
  const [toateZilele, setToateZilele] = useState(false);

  const interval = useMemo(() => periodWindow(periodMode, ancora), [periodMode, ancora]);
  const createdFrom = toateZilele ? undefined : interval.from.toISOString();
  const createdTo = toateZilele ? undefined : new Date(interval.to.getTime() - 1).toISOString();
  const clinicName = session?.clinic.display_name ?? "Clinica";

  return (
    <div className="mx-auto min-h-screen w-full max-w-[720px] bg-app pb-28 lg:max-w-none lg:pb-10">
      <GradientHeader
        onMenu={openMobileMenu}
        eyebrow={clinicName}
        subtitle="Solicitări venite din apelurile vocale și de la recepție"
        title="Cereri"
        overlap
      >
        <PeriodNav
          ancora={ancora}
          label={interval.label}
          mode={periodMode}
          onAncoraChange={(next) => {
            setAncora(next);
            setToateZilele(false);
          }}
          onModeChange={(next) => {
            setPeriodMode(next);
            setToateZilele(false);
          }}
          trailing={`${cereriNou} ${cereriNou === 1 ? "cerere nouă" : "cereri noi"}`}
        />
      </GradientHeader>
      <div className="relative z-10 -mt-6 px-4 lg:px-6">
        {cereriNou > 0 ? (
          <div className="mb-2 flex items-center gap-2 rounded-2xl border border-[#F3D6DA] bg-[#FBE9EC] px-3 py-2">
            <span className="inline-flex min-w-[20px] items-center justify-center rounded-full bg-[#D9534F] px-1.5 text-[14px] font-normal leading-[20px] text-white">
              {cereriNou > 99 ? "99+" : cereriNou}
            </span>
            <span className="text-[14px] font-normal text-[#9B3B48]">
              {cereriNou === 1 ? "1 cerere așteaptă acțiune" : `${cereriNou} cereri așteaptă acțiune`}
            </span>
          </div>
        ) : null}
        <VoiceRequestsPanel
          createdFrom={createdFrom}
          createdTo={createdTo}
          onToateZilele={setToateZilele}
          periodLabel={interval.label}
          toateZilele={toateZilele}
        />
      </div>
    </div>
  );
};
