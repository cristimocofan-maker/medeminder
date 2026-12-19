import { Check, ChevronDown } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * MED-UX-084: un singur mecanism de lista pentru toate selectoarele aplicatiei.
 * `<select>`-ul nativ deschide meniul browserului (albastru, colturi drepte, peste card),
 * care nu are legatura cu restul interfetei; aici lista este desenata de aplicatie,
 * se aseaza sub (sau deasupra, daca nu incape) butonului si se inchide la click in afara,
 * la Escape, la derulare si la redimensionare.
 */

export interface SelectOption {
  value: string;
  label: string;
}

type ListPosition = {
  left: number;
  width: number;
  maxHeight: number;
  top?: number;
  bottom?: number;
};

export const useSelectPopup = (): {
  close: () => void;
  listRef: React.MutableRefObject<HTMLDivElement | null>;
  open: boolean;
  position: ListPosition | null;
  toggle: () => void;
  triggerRef: React.MutableRefObject<HTMLButtonElement | null>;
} => {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<ListPosition | null>(null);

  const toggle = (): void => {
    if (open) {
      setOpen(false);
      return;
    }

    const nod = triggerRef.current;

    if (nod !== null) {
      const box = nod.getBoundingClientRect();
      const spatiuJos = window.innerHeight - box.bottom - 16;
      const spatiuSus = box.top - 16;
      const deschideInSus = spatiuJos < 240 && spatiuSus > spatiuJos;
      const maxHeight = Math.max(160, Math.min(320, deschideInSus ? spatiuSus : spatiuJos));

      setPosition(
        deschideInSus
          ? { left: box.left, width: box.width, maxHeight, bottom: window.innerHeight - box.top + 6 }
          : { left: box.left, width: box.width, maxHeight, top: box.bottom + 6 },
      );
    }

    setOpen(true);
  };

  useEffect(() => {
    if (!open) {
      return;
    }

    const inchideLaClick = (event: MouseEvent): void => {
      const target = event.target as Node;

      if (triggerRef.current?.contains(target) === true || listRef.current?.contains(target) === true) {
        return;
      }

      setOpen(false);
    };

    const inchideLaTastatura = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    // Lista este pozitionata fata de fereastra, deci o mutare a paginii o lasa in aer.
    // MED-UX-108: derularea IN INTERIORUL listei nu trebuie sa inchida lista (lista are pana la
    // 289 de ore — 00:00..23:55 din 5 in 5 minute — si fara scroll nu se poate alege ora).
    const inchideLaDerulare = (event: Event): void => {
      const target = event.target;

      if (target instanceof Node && listRef.current?.contains(target) === true) {
        return;
      }

      setOpen(false);
    };

    document.addEventListener("mousedown", inchideLaClick);
    document.addEventListener("keydown", inchideLaTastatura);
    window.addEventListener("resize", inchideLaDerulare);
    window.addEventListener("scroll", inchideLaDerulare, true);

    return () => {
      document.removeEventListener("mousedown", inchideLaClick);
      document.removeEventListener("keydown", inchideLaTastatura);
      window.removeEventListener("resize", inchideLaDerulare);
      window.removeEventListener("scroll", inchideLaDerulare, true);
    };
  }, [open]);

  return { close: () => setOpen(false), listRef, open, position, toggle, triggerRef };
};

export const SelectPopup = ({
  ariaLabel,
  emptyLabel = "Nicio opțiune",
  listRef,
  onSelect,
  options,
  position,
  tone = "light",
  value,
}: {
  ariaLabel?: string;
  emptyLabel?: string;
  listRef: React.MutableRefObject<HTMLDivElement | null>;
  onSelect: (next: string) => void;
  options: ReadonlyArray<SelectOption>;
  position: ListPosition | null;
  tone?: "light" | "dark";
  value: string;
}): JSX.Element | null => {
  const [decalaj, setDecalaj] = useState(0);

  useLayoutEffect(() => {
    const nod = listRef.current;

    if (position === null || nod === null) {
      setDecalaj(0);
      return;
    }

    // Lista creste cit are nevoie ca sa arate etichetele intregi; daca iese din ecran, o impingem
    // inapoi in marginea din dreapta (sau stinga).
    const box = nod.getBoundingClientRect();
    const marja = 8;
    const preaInDreapta = box.right - (window.innerWidth - marja);
    const preaInStinga = marja - box.left;

    setDecalaj(preaInDreapta > 0 ? -preaInDreapta : preaInStinga > 0 ? preaInStinga : 0);
  }, [listRef, position, options]);

  if (position === null) {
    return null;
  }

  const fereastra =
    tone === "dark" ? "border border-white/15 bg-[#101827] text-slate-100" : "border border-cloud bg-white text-ink";
  const activ = tone === "dark" ? "bg-white/12 text-white" : "bg-mist font-medium text-vteal-900";
  const inactiv = tone === "dark" ? "text-slate-300 active:bg-white/8" : "text-gunmetal active:bg-mist/70";

  return createPortal(
    <div
      aria-label={ariaLabel}
      className={`fixed z-[80] overflow-y-auto rounded-2xl p-1 ${fereastra}`}
      ref={listRef}
      role="listbox"
      style={{
        left: position.left + decalaj,
        minWidth: position.width,
        width: "max-content",
        maxWidth: "calc(100vw - 16px)",
        maxHeight: position.maxHeight,
        ...(position.top === undefined ? {} : { top: position.top }),
        ...(position.bottom === undefined ? {} : { bottom: position.bottom }),
      }}
    >
      {options.length === 0 ? (
        <p className="px-2.5 py-2 text-[14px] opacity-70">{emptyLabel}</p>
      ) : (
        options.map((option) => {
          const selectat = option.value === value;

          return (
            <button
              aria-selected={selectat}
              className={`flex min-h-[40px] w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-[14px] transition ${
                selectat ? activ : inactiv
              }`}
              key={option.value}
              onClick={() => onSelect(option.value)}
              role="option"
              type="button"
            >
              <span className="min-w-0 truncate">{option.label}</span>
              {selectat ? <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.4} /> : null}
            </button>
          );
        })
      )}
    </div>,
    document.body,
  );
};

/** Selector de formular: pastreaza stilul butonului primit prin `className`. */
export const Select = ({
  ariaLabel,
  className = "",
  disabled = false,
  icon,
  id,
  onChange,
  options,
  tone = "light",
  value,
}: {
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
  icon?: React.ReactNode;
  id?: string;
  onChange: (next: string) => void;
  options: ReadonlyArray<SelectOption>;
  tone?: "light" | "dark";
  value: string;
}): JSX.Element => {
  const { close, listRef, open, position, toggle, triggerRef } = useSelectPopup();
  const selectat = options.find((option) => option.value === value);

  return (
    <>
      <button
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        className={`flex cursor-pointer items-center justify-between gap-2 text-left ${className}`}
        disabled={disabled}
        id={id}
        onClick={toggle}
        ref={triggerRef}
        type="button"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {icon === undefined ? null : <span className="shrink-0">{icon}</span>}
          <span className="min-w-0 truncate">{selectat?.label ?? ""}</span>
        </span>
        <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 opacity-60" strokeWidth={2} />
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
        tone={tone}
        value={value}
      />
    </>
  );
};
