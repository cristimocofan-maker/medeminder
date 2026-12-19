import { ChevronDown, Menu } from "lucide-react";
import { useId, useLayoutEffect, useRef } from "react";
import type { ReactNode } from "react";
import { SelectPopup, useSelectPopup } from "./select";
import type { SelectOption } from "./select";

/**
 * MED-UI-010: primitivele vizuale din specificatia"Premium iOS Medical".
 * Tokeni: Deep Teal #163E4A / #087F8D / Veren Teal #19D6A1, Cloud #DCE6E6,
 * Warm Ivory #F8F6F2, Charcoal #14130F, Gunmetal #2C363A.
 * Regula de greutate: 400-500 pentru text, 600 doar pentru titluri si cifre.
 */

export const GRADIENT_PRIMARY = "linear-gradient(135deg, #163E4A 0%, #087F8D 58%, #19D6A1 100%)";
export const GRADIENT_ACCENT = "linear-gradient(135deg, #19D6A1 0%, #008C9B 100%)";

export const AVATAR_TONES = [
  "bg-[#EAF4F4] text-[#0B4F58]",
  "bg-[#E9EDFB] text-[#3A4B8F]",
  "bg-[#FDF1DE] text-[#8A5A12]",
  "bg-[#FBE9EC] text-[#9B3B48]",
  "bg-[#E4F6EE] text-[#12654C]",
  "bg-[#E7F2FB] text-[#1D5C86]",
  "bg-[#F5EAF8] text-[#6B3A80]",
  "bg-[#E3F5F4] text-[#12656A]",
] as const;

const initialsOf = (name: string): string => {
  const parts = name
    .replace(/^Dr\.?\s*/i, "")
    .split(/\s+/)
    .filter((part) => part.length > 0);

  if (parts.length === 0) {
    return "?";
  }

  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }

  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
};

const toneFor = (seed: string): string => {
  let hash = 0;

  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) % 997;
  }

  return AVATAR_TONES[hash % AVATAR_TONES.length];
};

export const Avatar = ({
  name,
  size = "md",
  tone,
}: {
  name: string;
  size?: "sm" | "md" | "lg" | "xl";
  tone?: string;
}): JSX.Element => {
  const classes =
    size === "sm"
      ? "h-8 w-8 text-[14px]"
      : size === "lg"
        ? "h-14 w-14 text-[15px]"
        : size === "xl"
          ? "h-20 w-20 text-[20px]"
          : "h-10 w-10 text-[14px]";

  return (
    <span
      className={`grid shrink-0 place-items-center rounded-full font-medium tracking-[-0.01em] ${classes} ${
        tone ?? toneFor(name)
      }`}
    >
      {initialsOf(name)}
    </span>
  );
};

/**
 * Antetul premium: gradient Deep Teal + geometrie fluida discreta,
 * fara benzi vizibile si fara elemente decorative in exces.
 */
export const GradientHeader = ({
  eyebrow,
  title,
  subtitle,
  action,
  children,
  tight = false,
  overlap = false,
  onMenu,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children?: ReactNode;
  /** MED-UX-074: fara spatiu pentru card suprapus — continutul incepe direct sub antet. */
  tight?: boolean;
  /** MED-UX-085: antetul se termina imediat sub continut, pentru cardurile care se suprapun. */
  overlap?: boolean;
  /** MED-UX-094: butonul de meniu sta pe acelasi rind cu numele clinicii, nu pe un rind gol. */
  onMenu?: () => void;
}): JSX.Element => (
  <div
    className={`relative isolate overflow-hidden rounded-b-[30px] px-5 pt-[max(20px,env(safe-area-inset-top))] text-white lg:px-8 lg:pt-7 ${
      overlap ? "pb-11" : tight ? "pb-7" : "pb-9 lg:pb-10"
    }`}
    style={{ backgroundImage: GRADIENT_PRIMARY }}
  >
    <span className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-[radial-gradient(circle,rgba(3,246,235,0.28),transparent_62%)]" />
    <span className="pointer-events-none absolute -bottom-24 -left-14 h-52 w-52 rounded-full border border-white/10" />
    <span className="pointer-events-none absolute -bottom-16 left-10 h-40 w-40 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.16),transparent_68%)]" />

    <div className="relative flex items-start justify-between gap-3">
      {onMenu === undefined ? null : (
        <button
          aria-label="Deschide meniul"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/25 bg-white/15 text-white transition active:bg-white/25 lg:hidden"
          onClick={onMenu}
          type="button"
        >
          <Menu className="h-[18px] w-[18px]" strokeWidth={1.9} />
        </button>
      )}
      <div className="min-w-0 flex-1">
        {eyebrow === undefined ? null : (
          <FitText
            className="font-normal uppercase tracking-[0.2em] text-white/75"
            maxSize={14}
            minSize={9}
            text={eyebrow}
          />
        )}
        <span className="mt-1.5 block">
          <FitText className="font-medium leading-[1.08] tracking-[-0.025em]" maxSize={27} minSize={14} text={title} />
        </span>
        {subtitle === undefined ? null : (
          <span className="mt-1 block">
            <FitText className="font-normal text-white/80" maxSize={14} minSize={9} text={subtitle} />
          </span>
        )}
      </div>
      {action}
    </div>
    {children}
  </div>
);

/** Card translucid (Liquid Glass) care se suprapune peste gradient. */
export const OverlapCard = ({ children, className = "" }: { children: ReactNode; className?: string }): JSX.Element => (
  <div className={`rounded-[22px] border border-white/60 bg-white p-4 lg:p-5 ${className}`}>{children}</div>
);

/** Card de continut pe fundal deschis (date medicale: contrast ridicat). */
export const SurfaceCard = ({ children, className = "" }: { children: ReactNode; className?: string }): JSX.Element => (
  <div className={`rounded-[20px] border border-cloud/70 bg-white p-4 ${className}`}>{children}</div>
);

export const SectionTitle = ({
  title,
  actionLabel,
  onAction,
}: {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
}): JSX.Element => (
  <div className="flex items-center justify-between gap-2">
    <h2 className="whitespace-nowrap text-[17px] font-medium tracking-[-0.015em] text-ink">{title}</h2>
    {actionLabel === undefined || onAction === undefined ? null : (
      <button className="whitespace-nowrap text-[14px] font-normal text-vteal-600" onClick={onAction} type="button">
        {actionLabel}
      </button>
    )}
  </div>
);

/** Segmented control translucid (Zi / Săptămână / Lună). */
export const Segmented = <TValue extends string>({
  options,
  value,
  onChange,
  tone = "onDark",
}: {
  options: ReadonlyArray<{ value: TValue; label: string }>;
  value: TValue;
  onChange: (next: TValue) => void;
  tone?: "onDark" | "onLight";
}): JSX.Element => (
  <div
    className={`flex rounded-full p-[3px] ${tone === "onDark" ? "border border-white/25 bg-white/15 " : "bg-cloud/60"}`}
  >
    {options.map((option) => {
      const active = option.value === value;

      return (
        <button
          className={`min-h-[32px] whitespace-nowrap rounded-full px-[14px] text-[14px] transition ${
            active
              ? "bg-white font-medium text-vteal-900"
              : tone === "onDark"
                ? "font-medium text-white/85"
                : "font-medium text-gunmetal/70"
          }`}
          key={option.value}
          onClick={() => onChange(option.value)}
          type="button"
        >
          {option.label}
        </button>
      );
    })}
  </div>
);

/** Chip de filtrare capsula. */
export const FilterChip = ({
  label,
  active,
  count,
  onClick,
}: {
  label: string;
  active: boolean;
  count?: number | null;
  onClick: () => void;
}): JSX.Element => (
  <button
    className={`flex h-[32px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-[14px] text-[14px] transition ${
      active
        ? "font-medium text-white"
        : "border border-cloud bg-white font-medium text-gunmetal/80 hover:border-vteal-300"
    }`}
    onClick={onClick}
    style={active ? { backgroundImage: GRADIENT_ACCENT } : undefined}
    type="button"
  >
    {label}
    {count === undefined || count === null ? null : (
      <span className={`text-[14px] font-normal ${active ? "text-white/80" : "text-subdued"}`}>{count}</span>
    )}
  </button>
);

export const Pill = ({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "neutral" | "ok" | "warn" | "bad" | "teal";
}): JSX.Element => {
  const tones = {
    neutral: "bg-cloud/70 text-gunmetal",
    ok: "bg-[#E4F6EE] text-[#12654C]",
    warn: "bg-[#FDF1DE] text-[#8A5A12]",
    bad: "bg-[#FBE9EC] text-[#9B3B48]",
    teal: "bg-vteal-100 text-vteal-800",
  } as const;

  return (
    <span className={`shrink-0 whitespace-nowrap rounded-full px-2 py-[2px] text-[14px] font-normal ${tones[tone]}`}>
      {label}
    </span>
  );
};

/**
 * Text pe un singur rand: scade fontul cat e nevoie ca sa incapa complet, fara ellipsis.
 * MED-UI-010: fonturile sunt rotunjite la pixeli intregi - la 1x (Windows) o dimensiune
 * fractionara (13.5px) este randata sub-pixel si pare blurata, in timp ce pe telefon
 * (DPR 2-3) aceeasi valoare cade pe pixeli intregi si arata clar.
 */
export const FitText = ({
  text,
  maxSize = 15,
  minSize = 9,
  className = "",
}: {
  text: string;
  maxSize?: number;
  minSize?: number;
  className?: string;
}): JSX.Element => {
  const ref = useRef<HTMLSpanElement | null>(null);

  useLayoutEffect(() => {
    const element = ref.current;

    if (element === null) {
      return;
    }

    const fit = (): void => {
      element.style.fontSize = `${Math.round(maxSize)}px`;
      const available = element.clientWidth;
      const needed = element.scrollWidth;

      if (available > 0 && needed > available) {
        const next = Math.max(Math.round(minSize), Math.round((maxSize * available) / needed));
        element.style.fontSize = `${next}px`;
      }
    };

    fit();

    const observer = new ResizeObserver(fit);
    observer.observe(element);

    return () => observer.disconnect();
  }, [text, maxSize, minSize]);

  return (
    <span className={`block whitespace-nowrap ${className}`} ref={ref}>
      {text}
    </span>
  );
};

/** Rand de lista: avatar + doua linii + trailing. Touch target minim 44px. */
export const ListRow = ({
  leading,
  title,
  subtitle,
  trailing,
  onClick,
}: {
  leading?: ReactNode;
  title: string;
  subtitle?: string;
  trailing?: ReactNode;
  onClick?: () => void;
}): JSX.Element => {
  const content = (
    <>
      {leading ?? null}
      <span className="min-w-0 flex-1">
        <FitText className="font-medium leading-snug text-ink" maxSize={15} text={title} />
        {subtitle === undefined ? null : (
          <FitText
            className="mt-0.5 font-normal leading-snug text-gunmetal/65"
            maxSize={14}
            minSize={9}
            text={subtitle}
          />
        )}
      </span>
      {trailing ?? null}
    </>
  );

  if (onClick === undefined) {
    return <div className="flex min-h-[56px] w-full items-center gap-3 px-4 py-3 text-left">{content}</div>;
  }

  return (
    <button
      className="flex min-h-[56px] w-full items-center gap-3 px-4 py-3 text-left transition active:bg-vteal-100/60"
      onClick={onClick}
      type="button"
    >
      {content}
    </button>
  );
};

export const CardList = ({ children }: { children: ReactNode }): JSX.Element => (
  <div className="overflow-hidden rounded-[20px] border border-cloud/70 bg-white">{children}</div>
);

/** KPI compact: iconita fina, valoare 24-30, trend teal. Clickabil optional. */
export const KpiTile = ({
  label,
  value,
  trend,
  positive = true,
  trendTone,
  icon,
  onClick,
  hint,
}: {
  label: string;
  /** MED-UX-119: poate fi și conținut colorat (ex. „3/12" împărțit pe surse). */
  value: ReactNode;
  trend?: string | null;
  positive?: boolean;
  /** MED-UX-119: text de legendă (gri), fără semnificație de creștere/scădere. */
  trendTone?: "ok" | "bad" | "muted";
  icon?: ReactNode;
  /** MED-UX-039: cardul duce in zona pe care o reprezinta. */
  onClick?: () => void;
  hint?: string;
}): JSX.Element => {
  const tonTrend = trendTone ?? (positive ? "ok" : "bad");
  const clasaTrend =
    tonTrend === "muted" ? "text-gunmetal/60" : tonTrend === "ok" ? "text-[#0E8F6C]" : "text-bad";
  const continut = (
    <>
      <div className="flex items-center gap-1.5 text-gunmetal/60">
        {icon}
        <span className="min-w-0 flex-1">
          <FitText
            className="font-normal uppercase leading-none tracking-[0.04em]"
            maxSize={14}
            minSize={9}
            text={label}
          />
        </span>
      </div>
      <p className="mt-1.5 whitespace-nowrap text-[26px] font-medium leading-none tracking-[-0.035em] text-vteal-900 lg:text-[28px]">
        {value}
      </p>
      {trend === undefined || trend === null ? null : (
        <span className="mt-1 block">
          <FitText className={`font-normal leading-snug ${clasaTrend}`} maxSize={14} minSize={9} text={trend} />
        </span>
      )}
    </>
  );
  const clasa = "rounded-[18px] border border-white/60 bg-white p-3 ";

  if (onClick === undefined) {
    return <div className={clasa}>{continut}</div>;
  }

  return (
    <button
      aria-label={hint ?? label}
      className={`${clasa} w-full text-left transition active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vteal-500/40`}
      onClick={onClick}
      type="button"
    >
      {continut}
    </button>
  );
};

/** Grafic de suprafata compact: valori pe zile, fara axe (stil iOS Health). */
export const AreaChart = ({
  values,
  height = 74,
  className = "",
}: {
  values: readonly number[];
  height?: number;
  className?: string;
}): JSX.Element => {
  const gradientId = useId().replace(/:/g, "");
  const width = 300;
  const safe = values.length === 0 ? [0] : values;
  const max = Math.max(...safe, 1);
  const step = safe.length > 1 ? width / (safe.length - 1) : 0;
  const points = safe.map((value, index) => {
    const x = safe.length > 1 ? index * step : width / 2;
    const y = height - 6 - (value / max) * (height - 14);

    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const line = `M${points.join("L")}`;
  const area = `${line} L${width},${height} L0,${height} Z`;

  return (
    <svg
      className={`w-full ${className}`}
      height={height}
      preserveAspectRatio="none"
      viewBox={`0 0 ${width} ${height}`}
    >
      <defs>
        <linearGradient id={`area-${gradientId}`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="#19D6A1" stopOpacity="0.42" />
          <stop offset="100%" stopColor="#19D6A1" stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#area-${gradientId})`} />
      <path d={line} fill="none" stroke="#0E8F6C" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" />
    </svg>
  );
};

/** Bara orizontala subtire pentru distributii (0-100%). */
export const MeterBar = ({ percent, tone = "#0B3B3B" }: { percent: number; tone?: string }): JSX.Element => (
  <span className="block h-1.5 w-full overflow-hidden rounded-full bg-cloud/80">
    <span
      className="block h-full rounded-full"
      style={{ backgroundColor: tone, width: `${Math.max(0, Math.min(100, percent))}%` }}
    />
  </span>
);

/**
 * MED-UX-080: selector din antet (card cu gradient) care foloseste lista comuna din
 * `shared/ui/select.tsx` - fara meniul nativ al browserului.
 */
export const HeaderSelect = ({
  ariaLabel,
  icon,
  options,
  value,
  onChange,
  height = 32,
}: {
  ariaLabel: string;
  icon?: ReactNode;
  options: ReadonlyArray<SelectOption>;
  value: string;
  onChange: (next: string) => void;
  height?: number;
}): JSX.Element => {
  const { close, listRef, open, position, toggle, triggerRef } = useSelectPopup();
  const eticheta = options.find((option) => option.value === value)?.label ?? "";

  return (
    <>
      <button
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        className="relative flex w-full min-w-0 items-center gap-1 rounded-full border border-white/25 bg-white/12 px-2.5 text-white transition active:bg-white/20"
        onClick={toggle}
        ref={triggerRef}
        style={{ height }}
        type="button"
      >
        {icon === undefined ? null : <span className="shrink-0">{icon}</span>}
        <span className="min-w-0 flex-1 truncate text-left font-normal text-white">{eticheta}</span>
        <ChevronDown
          className={`h-3 w-3 shrink-0 text-white/70 transition ${open ? "rotate-180" : ""}`}
          strokeWidth={2.2}
        />
      </button>
      <SelectPopup
        ariaLabel={ariaLabel}
        listRef={listRef}
        onSelect={(next) => {
          onChange(next);
          close();
        }}
        options={options}
        position={open ? position : null}
        value={value}
      />
    </>
  );
};
