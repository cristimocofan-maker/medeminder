import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ArrowLeft, ArrowRight, Plus, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { listDoctors } from "./doctors.api";

const pageSize = 10;

const parsePage = (value: string | null): number => {
  if (value === null) {
    return 1;
  }

  const parsedValue = Number(value);

  if (!Number.isInteger(parsedValue) || parsedValue <= 0) {
    return 1;
  }

  return parsedValue;
};

export const DoctorsPage = (): JSX.Element | null => {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const page = parsePage(searchParams.get("page"));
  const successMessage = (location.state as { successMessage?: string } | null)?.successMessage;

  const doctorsQuery = useQuery({
    queryKey: ["doctors", { page }],
    queryFn: async () =>
      listDoctors({
        page,
        page_size: pageSize,
        sort_by: "doctor_id",
        sort_direction: "asc",
      }),
  });

  useEffect(() => {
    if (successMessage !== undefined) {
      navigate(`${location.pathname}${location.search}`, {
        replace: true,
        state: null,
      });
    }
  }, [location.pathname, location.search, navigate, successMessage]);

  const totalPages =
    doctorsQuery.data === undefined
      ? 1
      : Math.max(1, Math.ceil(doctorsQuery.data.total_count / doctorsQuery.data.page_size));
  const doctorsItems = doctorsQuery.data?.items ?? [];

  const handlePageChange = (nextPage: number): void => {
    setSearchParams({ page: String(nextPage) });
  };

  if (doctorsQuery.isLoading) {
    return (
      <section className="panel p-6 md:p-8">
        <span className="badge-soft">Doctori</span>
        <h2 className="mt-4">Încărcăm lista de medici</h2>
      </section>
    );
  }

  if (doctorsQuery.isError) {
    return (
      <section className="panel p-6 md:p-8">
        <div className="flex items-start gap-3 text-danger">
          <AlertCircle className="mt-0.5 h-5 w-5" />
          <div>
            <span className="badge-soft">Doctori</span>
            <h2 className="mt-4">Nu am putut încărca lista de medici</h2>
            <p className="mt-3">Verifică conexiunea la internet și încearcă din nou.</p>
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-3 md:flex-row">
          <button className="button-primary gap-2" onClick={() => void doctorsQuery.refetch()} type="button">
            <RefreshCw className="h-5 w-5" />
            Reîncearcă
          </button>
          <Link className="button-secondary gap-2" to="/doctori/nou">
            <Plus className="h-5 w-5" />
            Adaugă medic
          </Link>
        </div>
      </section>
    );
  }

  const doctorsData = doctorsQuery.data;

  if (doctorsData === undefined) {
    return null;
  }

  if (doctorsData.items.length === 0) {
    return (
      <section className="panel p-6 md:p-8">
        <span className="badge-soft">Doctori</span>
        <h2 className="mt-4">Nu există încă medici în clinică</h2>
        <p className="mt-3">Adaugă primul medic pentru a putea seta programul și a primi programări.</p>
        <Link className="button-primary mt-6 inline-flex gap-2" to="/doctori/nou">
          <Plus className="h-5 w-5" />
          Adaugă primul medic
        </Link>
      </section>
    );
  }

  return (
    <section className="space-y-4">
      {successMessage !== undefined ? (
        <div className="rounded-3xl border border-emerald-200 bg-emerald-50 px-4 py-4 text-success">
          <p className="font-medium">{successMessage}</p>
        </div>
      ) : null}

      <div className="panel overflow-hidden">
        {/* MED-UX-116: fără coloana / filtrul de specializare; rânduri compacte care intră în ecranul telefonului. */}
        {/* MED-UX-117: nume + specializare pe același rând, „Activ” și „CAS” pe un rând; pe telefon
            fiecare medic are două rânduri (nume · specializare; apoi starea + butoanele). */}
        <div className="hidden items-center gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2 text-sm font-medium text-slate-500 lg:grid lg:grid-cols-[56px_minmax(0,1fr)_148px_172px]">
          <span>ID</span>
          <span>Doctor</span>
          <span>Status</span>
          <span className="text-right">Acțiune</span>
        </div>

        <ul className="divide-y divide-slate-100">
          {doctorsItems.map((doctor) => (
            <li
              className="flex flex-col gap-1.5 px-3 py-2 lg:grid lg:grid-cols-[56px_minmax(0,1fr)_148px_172px] lg:items-center lg:gap-2 lg:px-4 lg:py-3"
              key={doctor.doctor_id}
            >
              <span className="hidden text-sm font-medium text-ink lg:inline">{doctor.doctor_id}</span>

              <p className="min-w-0 truncate text-sm text-ink">
                <span className="font-medium">{doctor.doctor_display_name}</span>
                {doctor.specialization_display_name === undefined ||
                doctor.specialization_display_name === "" ? null : (
                  <span className="text-slate-500"> · {doctor.specialization_display_name}</span>
                )}
              </p>

              <div className="flex items-center gap-1.5 lg:contents">
                <span className="flex shrink-0 items-center gap-1.5">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[14px] font-normal ${
                      doctor.is_active ? "bg-[#E4F6EE] text-[#12654C]" : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {doctor.is_active ? "Activ" : "Inactiv"}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[14px] font-normal ${
                      doctor.accepts_cas === true ? "bg-vteal-100 text-vteal-800" : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {doctor.accepts_cas === true ? "CAS" : "Fără CAS"}
                  </span>
                </span>

                <span className="ml-auto flex shrink-0 gap-1.5 lg:ml-0 lg:justify-end">
                  <Link
                    className="button-secondary inline-flex min-h-10 whitespace-nowrap px-2.5 py-1.5 text-sm"
                    to={`/doctori/${doctor.doctor_id}/program`}
                  >
                    Program
                  </Link>
                  <Link
                    className="button-secondary inline-flex min-h-10 whitespace-nowrap px-2.5 py-1.5 text-sm"
                    to={`/doctori/${doctor.doctor_id}`}
                  >
                    Editează
                  </Link>
                </span>
              </div>
            </li>
          ))}
        </ul>

        <div className="flex flex-col gap-3 border-t border-slate-100 px-3 py-3 md:flex-row md:items-center md:justify-between md:px-6 md:py-4">
          <p className="text-sm text-slate-500">
            Pagina {doctorsData.page} din {totalPages} · {doctorsData.total_count} doctori
          </p>

          <div className="flex gap-2">
            <button
              className="button-secondary min-h-10 flex-1 gap-1.5 px-3 py-1.5 text-sm sm:flex-none"
              disabled={page <= 1}
              onClick={() => handlePageChange(page - 1)}
              type="button"
            >
              <ArrowLeft className="h-4 w-4" />
              Anterioară
            </button>

            <button
              className="button-primary min-h-10 flex-1 gap-1.5 px-3 py-1.5 text-sm sm:flex-none"
              disabled={page >= totalPages}
              onClick={() => handlePageChange(page + 1)}
              type="button"
            >
              Următoare
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
