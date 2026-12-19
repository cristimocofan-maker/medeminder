import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { AlertCircle, ArrowRight, Eye, EyeOff } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { AxiosError } from "axios";
import { useAuth } from "../../auth/auth-context";
import { APP_ROUTES } from "../../shared/constants/routes";
import { LAST_CLINIC_STORAGE_KEY, getPublicClinicBranding } from "../../shared/branding/clinic-branding.api";
import type { PublicClinicBranding } from "../../shared/branding/clinic-branding.api";
import type { ApiErrorResponse } from "../../shared/types/api";
import { FloatInput } from "../../shared/ui/float-field";
import { loginSchema, type LoginFormValues } from "./login.schema";

export const LoginPage = (): JSX.Element => {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { isAuthenticated, isHydrated, isSuperAdmin, login } = useAuth();
  const authReason = searchParams.get("reason")?.trim() ?? "";
  const returnTo = searchParams.get("returnTo")?.trim() ?? "";
  const {
    formState: { errors },
    handleSubmit,
    register,
    setError,
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  const [showPassword, setShowPassword] = useState(false);
  // MED-BRAND-001: logo-ul clinicii de pe acest dispozitiv, afisat inainte de login.
  const [branding, setBranding] = useState<PublicClinicBranding | null>(null);

  useEffect(() => {
    const stored = window.localStorage.getItem(LAST_CLINIC_STORAGE_KEY);
    const clinicId = Number(stored);

    if (!Number.isInteger(clinicId) || clinicId <= 0) {
      return;
    }

    let isMounted = true;

    void getPublicClinicBranding(clinicId).then((result) => {
      if (isMounted) {
        setBranding(result);
      }
    });

    return () => {
      isMounted = false;
    };
  }, []);

  const loginMutation = useMutation({
    mutationFn: async (values: LoginFormValues) => {
      await login(values);
    },
    onSuccess: () => {
      const nextPath =
        returnTo !== ""
          ? returnTo
          : ((location.state as { from?: { pathname?: string } } | null)?.from?.pathname ?? APP_ROUTES.home);
      navigate(nextPath, { replace: true });
    },
    onError: (error: AxiosError<ApiErrorResponse>) => {
      const fieldErrors = error.response?.data.field_errors ?? [];

      if (fieldErrors.length > 0) {
        fieldErrors.forEach((fieldError) => {
          if (fieldError.field === "email" || fieldError.field === "password") {
            setError(fieldError.field, {
              type: "server",
              message: fieldError.message,
            });
          }
        });
      }
    },
  });

  /**
   * MED-INTEG-002: contul de platforma intra direct in zona de platforma.
   * Linkurile de platforma nu apar in aplicatia clinicii, deci contul `platforma@...`
   * nu trebuie sa caute drumul prin meniul clinicii.
   */
  useEffect(() => {
    if (isHydrated && isAuthenticated && isSuperAdmin && returnTo === "") {
      navigate("/platforma", { replace: true });
    }
  }, [isAuthenticated, isHydrated, isSuperAdmin, navigate, returnTo]);

  if (isHydrated && isAuthenticated) {
    return <Navigate replace to={isSuperAdmin && returnTo === "" ? "/platforma" : APP_ROUTES.home} />;
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-6 md:px-6 md:py-8">
      <section className="panel page-enter w-full max-w-xl overflow-hidden p-8 md:p-10">
        {/* MED-BRAND-001: identitatea clinicii, vizibila inainte de autentificare. */}
        {branding === null ? null : (
          <div className="mb-6 flex flex-col items-center gap-3 border-b border-cloud/60 pb-6 text-center">
            {branding.logo_url === null ? null : (
              <img
                alt={branding.display_name}
                className="max-h-16 max-w-[220px] object-contain"
                src={branding.logo_url}
              />
            )}
            <p className="text-sm font-medium uppercase tracking-[0.18em] text-vteal-700">{branding.display_name}</p>
          </div>
        )}
        <div>
          <h1>Logare clinică</h1>
        </div>

        <form className="mt-8 space-y-3" noValidate onSubmit={handleSubmit((values) => loginMutation.mutate(values))}>
          {/* MED-UX-056: float label — eticheta stă în cîmp, se cîștigă un rînd pe fiecare cîmp. */}
          <FloatInput
            error={errors.email?.message ?? null}
            hint="nume@clinica.ro"
            id="email"
            label="Email"
            type="email"
            {...register("email")}
          />

          <FloatInput
            error={errors.password?.message ?? null}
            id="password"
            inputClassName="pr-11"
            label="Parolă"
            rightSlot={
              <button
                aria-label={showPassword ? "Ascunde parola" : "Arată parola"}
                className="p-1"
                onClick={() => setShowPassword((s) => !s)}
                type="button"
              >
                {showPassword ? <EyeOff className="h-5 w-5 text-ink/70" /> : <Eye className="h-5 w-5 text-ink/70" />}
              </button>
            }
            type={showPassword ? "text" : "password"}
            {...register("password")}
          />

          <div>
            {loginMutation.isError ? (
              <div className="rounded-3xl border border-danger/20 bg-orange-50 px-4 py-4 text-danger">
                <div className="flex items-start gap-3">
                  <AlertCircle className="mt-0.5 h-5 w-5 flex-none" />
                  <div>
                    <p className="font-medium">Nu am putut deschide contul</p>
                    <p className="mt-1 text-sm text-danger/90">
                      {loginMutation.error instanceof AxiosError
                        ? (loginMutation.error.response?.data.message ??
                          "Verifică datele introduse și încearcă din nou.")
                        : "A apărut o problemă temporară. Încearcă din nou."}
                    </p>
                  </div>
                </div>
              </div>
            ) : null}

            {authReason === "session-expired" ? (
              <div className="rounded-3xl border border-amber-200 bg-amber-50 px-4 py-4 text-amber-900">
                <div className="flex items-start gap-3">
                  <AlertCircle className="mt-0.5 h-5 w-5 flex-none" />
                  <div>
                    <p className="font-medium">Sesiunea a expirat</p>
                    <p className="mt-1 text-sm text-amber-900/90">
                      Autentifică-te din nou. După login te trimitem înapoi la pagina din care ai încercat să salvezi.
                    </p>
                  </div>
                </div>
              </div>
            ) : null}

            <button className="button-primary w-full gap-2" disabled={loginMutation.isPending} type="submit">
              {loginMutation.isPending ? "Verificăm datele..." : "Intră în aplicație"}
              <ArrowRight className="h-5 w-5" />
            </button>
          </div>
        </form>

        {/* MED-INTEG-002: intrarea in platforma, vizibila si de pe ecranul de login. */}
        <p className="mt-6 text-center text-sm text-slate-500">
          Ai cont de platformă?{" "}
          <Link className="font-medium text-vteal-700 underline-offset-2 hover:underline" to="/platforma">
            Intră în platformă
          </Link>
        </p>
      </section>
    </div>
  );
};
