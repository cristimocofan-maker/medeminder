import { zodResolver } from "@hookform/resolvers/zod";
import { Select } from "../../shared/ui/select";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AxiosError } from "axios";
import { AlertCircle, CheckCircle2, LoaderCircle, RefreshCw, Save, Settings2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { CHANNEL_TYPE_VALUES, type ChannelType } from "../../../../backend/src/shared/enums/channel-type.enum";
import { useAuth } from "../../auth/auth-context";
import { confirmFormSave } from "../../shared/utils/confirm-actions";
import { useToast } from "../../shared/ui/toast-provider";
import type { ApiErrorResponse } from "../../shared/types/api";
import { getClinicSettings, updateClinicSettings } from "./clinic-settings.api";
import { clinicSettingsSchema, type ClinicSettingsFormValues } from "./clinic-settings.schema";
import { ClinicProfileCard } from "./ClinicProfileCard";
import { ClinicLogoCard } from "./ClinicLogoCard";

const formatDate = (value: string): string => {
  return new Intl.DateTimeFormat("ro-RO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
};

const defaultValues: ClinicSettingsFormValues = {
  timezone: "",
  default_channel_type: "WhatsApp",
  appointment_reminder_hours_before: 24,
  follow_up_delay_days: 0,
};

const mapApiErrorToForm = (
  error: AxiosError<ApiErrorResponse>,
  setError: ReturnType<typeof useForm<ClinicSettingsFormValues>>["setError"],
): void => {
  const fieldErrors = error.response?.data.field_errors ?? [];

  fieldErrors.forEach((fieldError) => {
    if (
      fieldError.field === "timezone" ||
      fieldError.field === "default_channel_type" ||
      fieldError.field === "appointment_reminder_hours_before" ||
      fieldError.field === "follow_up_delay_days"
    ) {
      setError(fieldError.field, {
        type: "server",
        message: fieldError.message,
      });
    }
  });
};

export const ClinicSettingsPage = (): JSX.Element => {
  const { isSuperAdmin } = useAuth();
  const queryClient = useQueryClient();
  const { showToast, updateToast } = useToast();
  const {
    formState: { errors, isSubmitting },
    handleSubmit,
    control,
    register,
    reset,
    setError,
  } = useForm<ClinicSettingsFormValues>({
    resolver: zodResolver(clinicSettingsSchema),
    defaultValues,
  });

  const settingsQuery = useQuery({
    queryKey: ["clinic-settings"],
    queryFn: async () => getClinicSettings(),
  });

  useEffect(() => {
    if (settingsQuery.data !== undefined) {
      reset({
        timezone: settingsQuery.data.timezone,
        default_channel_type: settingsQuery.data.default_channel_type,
        appointment_reminder_hours_before: settingsQuery.data.appointment_reminder_hours_before,
        follow_up_delay_days: settingsQuery.data.follow_up_delay_days,
      });
    }
  }, [reset, settingsQuery.data]);

  const mutation = useMutation({
    mutationFn: async (values: ClinicSettingsFormValues) =>
      updateClinicSettings({
        ...values,
        sms_template_confirmation: settingsQuery.data?.sms_template_confirmation ?? null,
        sms_template_reminder: settingsQuery.data?.sms_template_reminder ?? null,
        sms_template_reschedule: settingsQuery.data?.sms_template_reschedule ?? null,
        sms_template_cancel: settingsQuery.data?.sms_template_cancel ?? null,
        sms_template_follow_up: settingsQuery.data?.sms_template_follow_up ?? null,
        sms_provider_name: settingsQuery.data?.sms_provider_name ?? null,
        sms_sender_name: settingsQuery.data?.sms_sender_name ?? null,
        sms_username: settingsQuery.data?.sms_username ?? null,
        sms_password: settingsQuery.data?.sms_password ?? null,
        sms_token: settingsQuery.data?.sms_token ?? null,
        sms_is_primary_gateway: settingsQuery.data?.sms_is_primary_gateway ?? true,
        sms_patient_action_base_path: settingsQuery.data?.sms_patient_action_base_path ?? null,
        sms_test_number: settingsQuery.data?.sms_test_number ?? null,
        sms_test_message: settingsQuery.data?.sms_test_message ?? null,
      }),
    onMutate: () => {
      const toastId = showToast({
        variant: "loading",
        title: "Salvăm setările clinicii",
        description: "Trimitem modificările către endpointul real al backend-ului.",
      });

      return { toastId };
    },
    onSuccess: async (_data, _variables, context) => {
      await queryClient.invalidateQueries({ queryKey: ["clinic-settings"] });
      await settingsQuery.refetch();
      if (context?.toastId !== undefined) {
        updateToast(context.toastId, {
          variant: "success",
          title: "Setările clinicii au fost salvate",
          description: "Valorile afișate au fost reîmprospătate din API-ul real.",
        });
      }
    },
    onError: (error: AxiosError<ApiErrorResponse>, _variables, context) => {
      if (context?.toastId !== undefined) {
        updateToast(context.toastId, {
          variant: "error",
          title: "Nu am putut salva setările",
          description:
            (error.response?.data as ApiErrorResponse | undefined)?.message ??
            "Verifică datele introduse și încearcă din nou.",
        });
      }
      mapApiErrorToForm(error, setError);
    },
  });

  if (settingsQuery.isLoading) {
    return (
      <section className="panel p-6 md:p-8">
        <div className="flex items-center gap-3 text-primary">
          <LoaderCircle className="h-5 w-5 animate-spin" />
          <span className="font-medium">Încărcăm setările reale ale clinicii</span>
        </div>
        <p className="mt-3">Preluăm datele direct din endpointul real `/clinic-settings`.</p>
      </section>
    );
  }

  if (settingsQuery.isError || settingsQuery.data === undefined) {
    return (
      <section className="panel p-6 md:p-8">
        <div className="flex items-start gap-3 text-danger">
          <AlertCircle className="mt-0.5 h-5 w-5" />
          <div>
            <span className="badge-soft">Setări</span>
            <h2 className="mt-4">Nu am putut încărca setările clinicii</h2>
            <p className="mt-3">Verifică conexiunea cu backend-ul și încearcă din nou.</p>
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-3 md:flex-row">
          <button className="button-primary gap-2" onClick={() => void settingsQuery.refetch()} type="button">
            <RefreshCw className="h-5 w-5" />
            Reîncearcă
          </button>
        </div>
      </section>
    );
  }

  const settings = settingsQuery.data;

  return (
    <section className="space-y-4">
      {/* MED-SAAS-004: SMS, email si WhatsApp sunt setari de platforma (Platforma > Setari platforma). */}
      <ClinicProfileCard />
      {/* MED-BRAND-001: logo-ul clinicii (meniu, login, fisa pacient, factura). */}
      <ClinicLogoCard />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,0.95fr)_minmax(300px,0.65fr)]">
        <section className="panel p-6 md:p-8">
          <div className="flex items-start gap-3">
            <div className="rounded-2xl bg-primarySoft p-3 text-primary">
              <Settings2 className="h-5 w-5" />
            </div>
            <div>
              <span className="badge-soft">Setări clinică</span>
              <h2 className="mt-4">Editezi doar câmpurile reale expuse de backend</h2>
              <p className="mt-3">
                Formularul include exclusiv `timezone`, `default_channel_type`, `appointment_reminder_hours_before` și
                `follow_up_delay_days`.
              </p>
            </div>
          </div>

          <form
            className="mt-8 space-y-6"
            noValidate
            onSubmit={handleSubmit((values) => {
              if (!confirmFormSave("setările clinicii", true)) {
                return;
              }

              mutation.mutate(values);
            })}
          >
            <div>
              <label className="mb-2 block text-base font-medium text-ink" htmlFor="timezone">
                timezone
              </label>
              <input
                aria-invalid={errors.timezone !== undefined}
                className="input-base"
                id="timezone"
                placeholder="Exemplu: Europe/Bucharest"
                {...register("timezone")}
              />
              {errors.timezone !== undefined ? (
                <p className="mt-2 text-sm font-medium text-danger">{errors.timezone.message}</p>
              ) : null}
            </div>

            <div>
              <label className="mb-2 block text-base font-medium text-ink" htmlFor="default_channel_type">
                default_channel_type
              </label>
              <Controller
                control={control}
                name="default_channel_type"
                render={({ field }) => (
                  <Select
                    ariaLabel="Canal implicit"
                    className="input-base"
                    id="default_channel_type"
                    onChange={(next) => field.onChange(next)}
                    options={CHANNEL_TYPE_VALUES.map((channelType: ChannelType) => ({
                      value: channelType,
                      label: channelType,
                    }))}
                    value={String(field.value ?? "")}
                  />
                )}
              />
              <p className="mt-2 text-sm text-slate-500">
                Valorile provin exclusiv din enumul real deja folosit în aplicație: WhatsApp, SMS, Email.
              </p>
              {errors.default_channel_type !== undefined ? (
                <p className="mt-2 text-sm font-medium text-danger">{errors.default_channel_type.message}</p>
              ) : null}
            </div>

            <div>
              <label className="mb-2 block text-base font-medium text-ink" htmlFor="appointment_reminder_hours_before">
                Cu cât timp înainte se trimite memento-ul (ore)
              </label>
              <input
                aria-invalid={errors.appointment_reminder_hours_before !== undefined}
                className="input-base"
                id="appointment_reminder_hours_before"
                min={1}
                max={168}
                step={1}
                type="number"
                {...register("appointment_reminder_hours_before")}
              />
              <p className="mt-2 text-sm text-slate-500">
                Se completează în ore (1-168). Memento-ul pleacă în jurul acestui moment, dar numai în intervalul de
                contact <span className="font-medium text-ink">10:00-19:00</span>; dacă ora calculată cade noaptea, se
                trimite dimineață, în interval. Același interval se folosește și pentru apelul automat de reconfirmare,
                dacă serviciul vocal este pornit pentru clinică.
              </p>
              <p className="mt-1 text-sm text-slate-500">
                Serviciile de outbound (SMS de confirmare și apeluri automate) se pornesc sau se opresc de către
                platformă, pe clinica ta. Aici se setează doar momentul în care pleacă.
              </p>
              {errors.appointment_reminder_hours_before !== undefined ? (
                <p className="mt-2 text-sm font-medium text-danger">
                  {errors.appointment_reminder_hours_before.message}
                </p>
              ) : null}
            </div>

            <div>
              <label className="mb-2 block text-base font-medium text-ink" htmlFor="follow_up_delay_days">
                follow_up_delay_days
              </label>
              <input
                aria-invalid={errors.follow_up_delay_days !== undefined}
                className="input-base"
                id="follow_up_delay_days"
                min={0}
                max={365}
                step={1}
                type="number"
                {...register("follow_up_delay_days")}
              />
              {errors.follow_up_delay_days !== undefined ? (
                <p className="mt-2 text-sm font-medium text-danger">{errors.follow_up_delay_days.message}</p>
              ) : null}
            </div>

            {mutation.isError ? (
              <div className="rounded-3xl border border-danger/20 bg-orange-50 px-4 py-4 text-danger">
                <div className="flex items-start gap-3">
                  <AlertCircle className="mt-0.5 h-5 w-5 flex-none" />
                  <div>
                    <p className="font-medium">Nu am putut salva setările</p>
                    <p className="mt-1 text-sm text-danger/90">
                      {mutation.error instanceof AxiosError
                        ? ((mutation.error.response?.data as ApiErrorResponse | undefined)?.message ??
                          "Verifică datele introduse și încearcă din nou.")
                        : "Verifică datele introduse și încearcă din nou."}
                    </p>
                  </div>
                </div>
              </div>
            ) : null}

            <button className="button-primary gap-2" disabled={mutation.isPending || isSubmitting} type="submit">
              <Save className="h-5 w-5" />
              {mutation.isPending ? "Salvăm..." : "Salvează setările"}
            </button>
          </form>
        </section>

        <aside className="panel-subtle p-6 md:p-8">
          <h3 className="text-xl font-medium text-ink">Detalii încărcate din API</h3>
          <dl className="mt-6 space-y-4 text-sm text-slate-600">
            <div>
              <dt className="font-medium text-slate-500">timezone</dt>
              <dd className="mt-1 text-base text-ink">{settings.timezone}</dd>
            </div>
            <div>
              <dt className="font-medium text-slate-500">default_channel_type</dt>
              <dd className="mt-1 text-base text-ink">{settings.default_channel_type}</dd>
            </div>
            <div>
              <dt className="font-medium text-slate-500">appointment_reminder_hours_before</dt>
              <dd className="mt-1 text-base text-ink">{settings.appointment_reminder_hours_before}</dd>
            </div>
            <div>
              <dt className="font-medium text-slate-500">follow_up_delay_days</dt>
              <dd className="mt-1 text-base text-ink">{settings.follow_up_delay_days}</dd>
            </div>
            {typeof settings.created_at === "string" ? (
              <div>
                <dt className="font-medium text-slate-500">created_at</dt>
                <dd className="mt-1 text-base text-ink">{formatDate(settings.created_at)}</dd>
              </div>
            ) : null}
            <div>
              <dt className="font-medium text-slate-500">updated_at</dt>
              <dd className="mt-1 text-base text-ink">{formatDate(settings.updated_at)}</dd>
            </div>
          </dl>
          <p className="mt-6 text-sm text-slate-500">
            `clinic_id` este expus de backend în răspuns, dar este exclus intenționat din frontend conform regulilor
            cerute.
          </p>
        </aside>
      </div>
    </section>
  );
};
