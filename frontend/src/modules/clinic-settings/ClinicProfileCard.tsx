import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, LoaderCircle, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { FloatInput } from "../../shared/ui/float-field";
import { useToast } from "../../shared/ui/toast-provider";
import {
  getCurrentClinicProfile,
  updateCurrentClinicProfile,
  type ClinicProfileUpdatePayload,
} from "../clinics/clinics.api";

interface ClinicProfileFormState {
  display_name: string;
  legal_name: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  registration_number: string;
  is_vat_payer: boolean;
  vat_rate: string;
}

const EMPTY_FORM: ClinicProfileFormState = {
  display_name: "",
  legal_name: "",
  address: "",
  phone: "",
  email: "",
  website: "",
  registration_number: "",
  is_vat_payer: false,
  vat_rate: "21",
};

const toPayload = (form: ClinicProfileFormState): ClinicProfileUpdatePayload => ({
  address: form.address.trim() === "" ? null : form.address.trim(),
  display_name: form.display_name.trim(),
  email: form.email.trim() === "" ? null : form.email.trim(),
  legal_name: form.legal_name.trim() === "" ? null : form.legal_name.trim(),
  phone: form.phone.trim() === "" ? null : form.phone.trim(),
  registration_number: form.registration_number.trim() === "" ? null : form.registration_number.trim(),
  website: form.website.trim() === "" ? null : form.website.trim(),
  is_vat_payer: form.is_vat_payer,
  vat_rate: form.vat_rate.trim() === "" ? 21 : Number(form.vat_rate.replace(",", ".")),
});

/** MED-CLINIC-PROFILE-001: datele de antet afisate pe fisa de consultatie. */
export const ClinicProfileCard = (): JSX.Element => {
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const clinicProfileQuery = useQuery({
    queryKey: ["clinic-profile"],
    queryFn: getCurrentClinicProfile,
  });
  const [form, setForm] = useState<ClinicProfileFormState>(EMPTY_FORM);

  useEffect(() => {
    const profile = clinicProfileQuery.data;

    if (profile === undefined || profile === null) {
      return;
    }

    setForm({
      address: profile.address ?? "",
      display_name: profile.display_name,
      email: profile.email ?? "",
      legal_name: profile.legal_name ?? "",
      phone: profile.phone ?? "",
      registration_number: profile.registration_number ?? "",
      website: profile.website ?? "",
      is_vat_payer: profile.is_vat_payer,
      vat_rate: String(profile.vat_rate ?? 21),
    });
  }, [clinicProfileQuery.data]);

  const mutation = useMutation({
    mutationFn: updateCurrentClinicProfile,
    onSuccess: (profile) => {
      queryClient.setQueryData(["clinic-profile"], profile);
      showToast({
        variant: "success",
        title: "Datele clinicii au fost salvate",
        description: "Antetul fișei de consultație este actualizat.",
      });
    },
    onError: () => {
      showToast({
        variant: "error",
        title: "Nu am putut salva datele clinicii",
        description: "Verifică datele introduse și încearcă din nou.",
      });
    },
  });

  const updateField = (key: keyof ClinicProfileFormState, value: string): void => {
    setForm((currentValue) => ({ ...currentValue, [key]: value }));
  };
  return (
    <section className="panel p-3 md:p-4">
      <div className="flex items-start gap-3">
        <div className="rounded-2xl bg-primarySoft p-2.5 text-primary">
          <Building2 className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <span className="badge-soft">Antet fișă</span>
          <h2 className="mt-2 text-xl">Date clinică</h2>
          <p className="mt-1 text-[14px] text-[#46585F]">
            Aceste date apar în antetul fișei de consultație tipărite și trimise pacientului.
          </p>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
        <FloatInput
          id="clinic-display-name"
          label="Nume clinică"
          onChange={(event) => updateField("display_name", event.target.value)}
          value={form.display_name}
        />
        <FloatInput
          hint="SRL / PFA"
          id="clinic-legal-name"
          label="Denumire legală"
          onChange={(event) => updateField("legal_name", event.target.value)}
          value={form.legal_name}
        />
        <FloatInput
          hint="opțional"
          id="clinic-registration-number"
          label="CUI / Reg. Com."
          onChange={(event) => updateField("registration_number", event.target.value)}
          value={form.registration_number}
        />
        <FloatInput
          hint="strada, număr, oraș"
          id="clinic-address"
          label="Adresă"
          onChange={(event) => updateField("address", event.target.value)}
          value={form.address}
          wrapperClassName="md:col-span-2"
        />
        <FloatInput
          id="clinic-phone"
          label="Telefon"
          onChange={(event) => updateField("phone", event.target.value)}
          value={form.phone}
        />
        <FloatInput
          id="clinic-email"
          label="Email clinică"
          onChange={(event) => updateField("email", event.target.value)}
          type="email"
          value={form.email}
        />
        <FloatInput
          id="clinic-website"
          label="Website"
          onChange={(event) => updateField("website", event.target.value)}
          value={form.website}
        />
        <div className="block rounded-xl border border-[#E9ECE5] bg-[#F7F8F4] p-2.5 md:col-span-1">
          <p className="text-[14px] font-normal uppercase tracking-[0.12em] text-[#6E8189]">Regim TVA</p>
          <label className="mt-1.5 flex items-center gap-2 text-[14px] font-normal text-ink" htmlFor="clinic-vat-payer">
            <input
              checked={form.is_vat_payer}
              id="clinic-vat-payer"
              onChange={(event) => setForm((currentValue) => ({ ...currentValue, is_vat_payer: event.target.checked }))}
              type="checkbox"
            />
            Clinica este plătitoare de TVA
          </label>
          {form.is_vat_payer ? (
            <FloatInput
              id="clinic-vat-rate"
              inputMode="decimal"
              label="Cotă TVA (%)"
              onChange={(event) => updateField("vat_rate", event.target.value)}
              value={form.vat_rate}
              wrapperClassName="mt-2 w-[130px]"
            />
          ) : (
            <p className="mt-1.5 text-[14px] text-[#5C6A6E]">
              Bonul fiscal va afișa „neplătitor de TVA” — fără defalcare de taxă.
            </p>
          )}
        </div>
      </div>

      <div className="mt-3 flex items-center justify-end">
        <button
          className="button-primary min-h-0 gap-2 px-4 py-2 text-[14px]"
          disabled={mutation.isPending || form.display_name.trim() === ""}
          onClick={() => mutation.mutate(toPayload(form))}
          type="button"
        >
          {mutation.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Salvează datele clinicii
        </button>
      </div>
    </section>
  );
};
