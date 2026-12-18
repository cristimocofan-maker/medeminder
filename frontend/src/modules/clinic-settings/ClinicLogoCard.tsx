import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ImagePlus, LoaderCircle, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { useToast } from "../../shared/ui/toast-provider";
import { deleteClinicLogo, uploadClinicLogo } from "../../shared/branding/clinic-branding.api";
import { useClinicBranding } from "../../shared/branding/use-clinic-branding";

const MAX_BYTES = 400 * 1024;
const ACCEPTED = ["image/png", "image/jpeg", "image/webp", "image/svg+xml"];

const readAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Fisierul nu a putut fi citit."));
    reader.readAsDataURL(file);
  });

/**
 * MED-BRAND-001: cardul „Logo clinică" din Setări.
 *
 * Imaginea se incarca o singura data si apare automat in sidebar, pe ecranul de login,
 * in fisa pacientului si pe factura — toate citesc aceeasi sursa.
 */
export const ClinicLogoCard = (): JSX.Element => {
  const { branding } = useClinicBranding();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isReading, setIsReading] = useState(false);

  const invalidate = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: ["clinic-branding"] });
  };

  const uploadMutation = useMutation({
    mutationFn: uploadClinicLogo,
    onSuccess: async () => {
      await invalidate();
      showToast({ title: "Logo-ul a fost actualizat", variant: "success" });
    },
    onError: () => {
      showToast({
        title: "Logo-ul nu a putut fi salvat",
        description: "Verifică formatul și dimensiunea.",
        variant: "error",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteClinicLogo,
    onSuccess: async () => {
      await invalidate();
      showToast({ title: "Logo-ul a fost șters", variant: "success" });
    },
    onError: () => {
      showToast({ title: "Logo-ul nu a putut fi șters", variant: "error" });
    },
  });

  const onPickFile = async (file: File | undefined): Promise<void> => {
    if (file === undefined) {
      return;
    }

    if (!ACCEPTED.includes(file.type)) {
      showToast({ title: "Format neacceptat", description: "Folosește PNG, JPG, WEBP sau SVG.", variant: "error" });

      return;
    }

    if (file.size > MAX_BYTES) {
      showToast({
        title: "Imaginea este prea mare",
        description: `Are ${Math.round(file.size / 1024)} KB. Limita este ${Math.round(MAX_BYTES / 1024)} KB.`,
        variant: "error",
      });

      return;
    }

    setIsReading(true);

    try {
      const dataUrl = await readAsDataUrl(file);
      uploadMutation.mutate(dataUrl);
    } catch {
      showToast({ title: "Fișierul nu a putut fi citit", variant: "error" });
    } finally {
      setIsReading(false);
    }
  };

  const busy = isReading || uploadMutation.isPending || deleteMutation.isPending;

  return (
    <section className="panel p-6 md:p-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className="badge-soft">Identitate vizuală</span>
          <h2 className="mt-3">Logo clinică</h2>
          <p className="mt-2 max-w-2xl text-sm text-subdued">
            Apare în meniu, pe ecranul de autentificare, în fișa pacientului și pe factură. Recomandat: PNG sau SVG cu
            fundal transparent, minimum 256 px lățime.
          </p>
        </div>
        <span className="text-[14px] font-normal uppercase tracking-[0.12em] text-subdued">
          max. {Math.round(MAX_BYTES / 1024)} KB
        </span>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-4">
        <div className="grid h-24 w-40 place-items-center overflow-hidden rounded-2xl border border-cloud/70 bg-white">
          {branding?.logo_url === null || branding?.logo_url === undefined ? (
            <span className="text-lg font-medium tracking-[0.16em] text-subdued">{branding?.initials ?? "LOGO"}</span>
          ) : (
            <img alt="Logo clinică" className="max-h-full max-w-full object-contain" src={branding.logo_url} />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            accept={ACCEPTED.join(",")}
            className="hidden"
            onChange={(event) => {
              void onPickFile(event.target.files?.[0]);
              event.target.value = "";
            }}
            ref={inputRef}
            type="file"
          />
          <button
            className="button-primary min-h-0 gap-2 px-4 py-2 text-sm"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            type="button"
          >
            {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
            {branding?.logo_url === null || branding?.logo_url === undefined ? "Încarcă logo" : "Înlocuiește logo"}
          </button>
          {branding?.logo_url === null || branding?.logo_url === undefined ? null : (
            <button
              className="button-secondary min-h-0 gap-2 px-4 py-2 text-sm"
              disabled={busy}
              onClick={() => deleteMutation.mutate()}
              type="button"
            >
              <Trash2 className="h-4 w-4" />
              Șterge
            </button>
          )}
        </div>
      </div>
    </section>
  );
};
