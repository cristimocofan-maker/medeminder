import { forwardRef, useEffect, useState } from "react";
import type { InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from "react";

/**
 * MED-UX-055: cîmp compact cu eticheta plutitoare (float label).
 *
 * Eticheta stă în interiorul cîmpului și urcă pe primul rînd cînd cîmpul are valoare sau este
 * focusat. Astfel se salvează înălțimea unui rînd de etichetă pentru fiecare cîmp, iar
 * informația de ajutor (`hint`, ex. „ex. 1900101123456”) stă pe același rînd cu eticheta,
 * în dreapta — nu adaugă un rînd nou sub cîmp.
 *
 * Înălțimea rămîne 52px, peste ținta minimă de atingere de 44px.
 */

export interface FloatFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string, event: React.ChangeEvent<HTMLInputElement>) => void;
  /** Text scurt afișat pe rîndul etichetei, în dreapta (ex. „ex. 1900101123456”). */
  hint?: string;
  autoComplete?: string;
  disabled?: boolean;
  error?: string | null;
  inputMode?: InputHTMLAttributes<HTMLInputElement>["inputMode"];
  maxLength?: number;
  name?: string;
  onFocus?: () => void;
  onBlur?: () => void;
  type?: string;
  className?: string;
}

const baseFieldClass =
  "relative rounded-2xl border bg-white transition-colors duration-150 motion-reduce:transition-none";

const stateClass = (hasError: boolean, focused: boolean): string => {
  if (hasError) {
    return "border-amber-400";
  }

  return focused ? "border-accent" : "border-[#dfe2db] hover:border-[#c6cdc8]";
};

export const FloatField = ({
  id,
  label,
  value,
  onChange,
  hint,
  autoComplete,
  disabled = false,
  error = null,
  inputMode,
  maxLength,
  name,
  onFocus,
  onBlur,
  type = "text",
  className = "",
}: FloatFieldProps): JSX.Element => {
  const [focused, setFocused] = useState(false);
  const floated = focused || value !== "";

  return (
    <div className={`min-w-0 ${className}`}>
      <div className={`${baseFieldClass} ${stateClass(error !== null, focused)} ${disabled ? "opacity-60" : ""}`}>
        <label
          className={`pointer-events-none absolute left-3.5 max-w-[calc(100%-1.75rem)] truncate transition-all duration-150 motion-reduce:transition-none ${
            floated
              ? "top-[7px] text-[14px] font-normal uppercase tracking-[0.09em] text-[#6E8189]"
              : "top-1/2 -translate-y-1/2 text-[14px] font-medium text-[#6E8189]"
          }`}
          htmlFor={id}
        >
          {label}
        </label>

        {hint === undefined ? null : (
          <span className="pointer-events-none absolute right-3.5 top-[7px] max-w-[52%] truncate text-[14px] font-normal text-slate-400">
            {hint}
          </span>
        )}

        <input
          aria-invalid={error !== null}
          autoComplete={autoComplete}
          className="h-[52px] w-full rounded-2xl bg-transparent px-3.5 pb-1.5 pt-[20px] text-[15px] font-medium text-ink outline-none placeholder:text-transparent"
          disabled={disabled}
          id={id}
          inputMode={inputMode}
          maxLength={maxLength}
          name={name}
          onBlur={() => {
            setFocused(false);
            onBlur?.();
          }}
          onChange={(event) => onChange(event.target.value, event)}
          onFocus={() => {
            setFocused(true);
            onFocus?.();
          }}
          placeholder=" "
          type={type}
          value={value}
        />
      </div>

      {error === null ? null : <p className="mt-1 text-[14px] font-normal text-amber-700">{error}</p>}
    </div>
  );
};

/* ------------------------------------------------------------------------------------------ */

export interface FloatInputProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "className" | "placeholder"
> {
  id: string;
  label: string;
  /** Text scurt afișat pe rîndul etichetei, în dreapta (ex. „07xxxxxxxx”). */
  hint?: string;
  error?: string | null;
  /** Clasa pe wrapper (ex. `md:col-span-2`). */
  wrapperClassName?: string;
  /** Clasa pe input (ex. `pr-10` cînd există `rightSlot`). */
  inputClassName?: string;
  /** Element în dreapta cîmpului (ex. butonul „ochi” de la parolă). */
  rightSlot?: ReactNode;
}

/**
 * MED-UX-056: variantă de float label care merge cu orice `<input>` controlat sau
 * necontrolat (inclusiv `{...register("câmp")}` din react-hook-form) — înlocuiește direct
 * perechea `<label>` + `<input className="input-base">`, eliminînd rîndul de etichetă.
 */
export const FloatInput = forwardRef<HTMLInputElement, FloatInputProps>(
  (
    {
      id,
      label,
      hint,
      error = null,
      wrapperClassName = "",
      inputClassName = "",
      rightSlot,
      onChange,
      onFocus,
      onBlur,
      value,
      defaultValue,
      disabled = false,
      ...rest
    },
    ref,
  ): JSX.Element => {
    const [focused, setFocused] = useState(false);
    const [hasValue, setHasValue] = useState<boolean>(
      () => String(value ?? defaultValue ?? "") !== "",
    );

    useEffect(() => {
      if (value !== undefined) {
        setHasValue(String(value) !== "");
      }
    }, [value]);

    const floated = focused || hasValue;

    return (
      <div className={`min-w-0 ${wrapperClassName}`}>
        <div
          className={`relative rounded-2xl border bg-white transition-colors duration-150 motion-reduce:transition-none ${stateClass(error !== null, focused)} ${disabled ? "opacity-60" : ""}`}
        >
          <label
            className={`pointer-events-none absolute left-3.5 max-w-[calc(100%-1.75rem)] truncate transition-all duration-150 motion-reduce:transition-none ${
              floated
                ? "top-[7px] text-[14px] font-normal uppercase tracking-[0.09em] text-[#6E8189]"
                : "top-1/2 -translate-y-1/2 text-[14px] font-medium text-[#6E8189]"
            }`}
            htmlFor={id}
          >
            {label}
          </label>

          {hint === undefined ? null : (
            <span className="pointer-events-none absolute right-3.5 top-[7px] max-w-[52%] truncate text-[14px] font-normal text-slate-400">
              {hint}
            </span>
          )}

          <input
            {...rest}
            aria-invalid={error !== null || rest["aria-invalid"] === true}
            className={`h-[52px] w-full rounded-2xl bg-transparent px-3.5 pb-1.5 pt-[20px] text-[15px] font-medium text-ink outline-none placeholder:text-transparent ${inputClassName}`}
            defaultValue={defaultValue}
            disabled={disabled}
            id={id}
            onBlur={(event) => {
              setFocused(false);
              onBlur?.(event);
            }}
            onChange={(event) => {
              setHasValue(event.target.value !== "");
              onChange?.(event);
            }}
            onFocus={(event) => {
              setFocused(true);
              onFocus?.(event);
            }}
            placeholder=" "
            ref={ref}
            value={value}
          />

          {rightSlot === undefined ? null : (
            <span className="absolute right-1.5 top-1/2 -translate-y-1/2">{rightSlot}</span>
          )}
        </div>

        {error === null ? null : <p className="mt-1 text-[14px] font-normal text-amber-700">{error}</p>}
      </div>
    );
  },
);

FloatInput.displayName = "FloatInput";

/* ------------------------------------------------------------------------------------------ */

export interface FloatTextareaProps extends Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  "className" | "placeholder"
> {
  id: string;
  label: string;
  error?: string | null;
  wrapperClassName?: string;
  textareaClassName?: string;
}

/**
 * MED-UX-058: aceeași etichetă plutitoare pentru cîmpurile pe mai multe rînduri — se salvează
 * rîndul de etichetă de deasupra (ex. „Notițe programare”, note la închiderea cererii).
 */
export const FloatTextarea = forwardRef<HTMLTextAreaElement, FloatTextareaProps>(
  (
    {
      id,
      label,
      error = null,
      wrapperClassName = "",
      textareaClassName = "",
      onChange,
      onFocus,
      onBlur,
      value,
      defaultValue,
      disabled = false,
      ...rest
    },
    ref,
  ): JSX.Element => {
    const [focused, setFocused] = useState(false);
    const [hasValue, setHasValue] = useState<boolean>(
      () => String(value ?? defaultValue ?? "") !== "",
    );

    useEffect(() => {
      if (value !== undefined) {
        setHasValue(String(value) !== "");
      }
    }, [value]);

    const floated = focused || hasValue;

    return (
      <div className={`min-w-0 ${wrapperClassName}`}>
        <div
          className={`relative rounded-2xl border bg-white transition-colors duration-150 motion-reduce:transition-none ${stateClass(error !== null, focused)} ${disabled ? "opacity-60" : ""}`}
        >
          <label
            className={`pointer-events-none absolute left-3.5 max-w-[calc(100%-1.75rem)] truncate transition-all duration-150 motion-reduce:transition-none ${
              floated
                ? "top-[7px] text-[14px] font-normal uppercase tracking-[0.09em] text-[#6E8189]"
                : "top-[18px] text-[14px] font-medium text-[#6E8189]"
            }`}
            htmlFor={id}
          >
            {label}
          </label>

          <textarea
            {...rest}
            aria-invalid={error !== null}
            className={`min-h-[92px] w-full resize-y rounded-2xl bg-transparent px-3.5 pb-2 pt-[26px] text-[15px] font-medium text-ink outline-none placeholder:text-transparent ${textareaClassName}`}
            defaultValue={defaultValue}
            disabled={disabled}
            id={id}
            onBlur={(event) => {
              setFocused(false);
              onBlur?.(event);
            }}
            onChange={(event) => {
              setHasValue(event.target.value !== "");
              onChange?.(event);
            }}
            onFocus={(event) => {
              setFocused(true);
              onFocus?.(event);
            }}
            placeholder=" "
            ref={ref}
            value={value}
          />
        </div>

        {error === null ? null : <p className="mt-1 text-[14px] font-normal text-amber-700">{error}</p>}
      </div>
    );
  },
);

FloatTextarea.displayName = "FloatTextarea";

/* ------------------------------------------------------------------------------------------ */

const pad = (value: number): string => String(value).padStart(2, "0");

/** `yyyy-mm-dd` → `zz.ll.aaaa` (gol dacă valoarea nu e o dată completă). */
export const isoToRoDate = (iso: string): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);

  if (match === null) {
    return "";
  }

  return `${match[3]}.${match[2]}.${match[1]}`;
};

/** `zz.ll.aaaa` → `yyyy-mm-dd` (gol cît timp textul nu e o dată validă). */
export const roDateToIso = (text: string): string => {
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(text);

  if (match === null) {
    return "";
  }

  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const date = new Date(year, month - 1, day);

  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return "";
  }

  return `${match[3]}-${match[2]}-${match[1]}`;
};

const maskRoDate = (raw: string): string => {
  const digits = raw.replace(/\D/g, "").slice(0, 8);

  if (digits.length <= 2) {
    return digits;
  }

  if (digits.length <= 4) {
    return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  }

  return `${digits.slice(0, 2)}.${digits.slice(2, 4)}.${digits.slice(4)}`;
};

export interface RoDateFieldProps {
  id: string;
  label: string;
  /** Valoare `yyyy-mm-dd` sau "" (fără dată). */
  value: string;
  onChange: (isoValue: string) => void;
  hint?: string;
  className?: string;
}

/**
 * MED-DATE-001: cîmp de dată afișat mereu ca `zz.ll.aaaa`, indiferent de limba browserului.
 * `input type="date"` afișează data în formatul local al sistemului (ex. `11/22/2026` pe en-US),
 * deci nu poate garanta formatul cerut.
 */
export const RoDateField = ({
  id,
  label,
  value,
  onChange,
  hint = "zz.ll.aaaa",
  className = "",
}: RoDateFieldProps): JSX.Element => {
  const [text, setText] = useState(isoToRoDate(value));

  useEffect(() => {
    setText(isoToRoDate(value));
  }, [value]);

  return (
    <FloatField
      className={className}
      hint={hint}
      id={id}
      inputMode="numeric"
      label={label}
      onChange={(next) => {
        const masked = maskRoDate(next);
        setText(masked);
        onChange(roDateToIso(masked));
      }}
      value={text}
    />
  );
};

/** Cîmp de dată `zz.ll.aaaa` fără stil propriu (pentru teme care au deja clase de input). */
export const RoDateInput = ({
  id,
  value,
  onChange,
  className = "",
  placeholder = "zz.ll.aaaa",
}: {
  id?: string;
  /** `yyyy-mm-dd` sau "". */
  value: string;
  onChange: (isoValue: string) => void;
  className?: string;
  placeholder?: string;
}): JSX.Element => {
  const [text, setText] = useState(isoToRoDate(value));

  useEffect(() => {
    setText(isoToRoDate(value));
  }, [value]);

  return (
    <input
      className={className}
      id={id}
      inputMode="numeric"
      onChange={(event) => {
        const masked = maskRoDate(event.target.value);
        setText(masked);
        onChange(roDateToIso(masked));
      }}
      placeholder={placeholder}
      value={text}
    />
  );
};

/** Pentru afișări: `yyyy-mm-dd` sau ISO complet → `zz.ll.aaaa` (fără oră). */
export const formatRoDate = (value: string | null | undefined): string => {
  if (value === null || value === undefined || value.trim() === "") {
    return "";
  }

  const fromPlain = isoToRoDate(value);

  if (fromPlain !== "") {
    return fromPlain;
  }

  const parsed = new Date(value);

  if (Number.isNaN(parsed.getTime())) {
    return "";
  }

  return `${pad(parsed.getDate())}.${pad(parsed.getMonth() + 1)}.${parsed.getFullYear()}`;
};
