import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ArrowLeft, ArrowRight, Inbox, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { listMessages } from "./messages.api";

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

const formatDate = (value: string): string => {
  return new Intl.DateTimeFormat("ro-RO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
};

export const MessagesPage = (): JSX.Element | null => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchValue, setSearchValue] = useState("");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");
  const page = parsePage(searchParams.get("page"));

  const messagesQuery = useQuery({
    queryKey: ["messages", { page }],
    queryFn: async () =>
      listMessages({
        page,
        page_size: pageSize,
        sort_by: "message_id",
        sort_direction: "asc",
      }),
  });

  const totalPages =
    messagesQuery.data === undefined
      ? 1
      : Math.max(1, Math.ceil(messagesQuery.data.total_count / messagesQuery.data.page_size));
  const messagesData = messagesQuery.data;
  const normalizedSearchValue = searchValue.trim();
  const isNumericSearch = /^\d+$/.test(normalizedSearchValue);

  const handlePageChange = (nextPage: number): void => {
    setSearchParams({ page: String(nextPage) });
  };

  if (messagesQuery.isLoading) {
    return (
      <section aria-busy="true" aria-label="Se încarcă mesajele" className="panel p-5 md:p-6">
        <div className="h-4 w-40 animate-pulse rounded-full bg-slate-100" />
        <div className="mt-4 space-y-3">
          {[0, 1, 2, 3].map((row) => (
            <div className="h-14 animate-pulse rounded-2xl bg-slate-50" key={row} />
          ))}
        </div>
      </section>
    );
  }

  if (messagesQuery.isError) {
    return (
      <section className="panel flex min-h-[46dvh] flex-col items-center justify-center px-6 py-10 text-center md:px-8">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
          <AlertCircle aria-hidden="true" className="h-7 w-7" />
        </span>
        <h2 className="mt-5 text-xl md:text-2xl">Nu am putut încărca mesajele</h2>
        <p className="mt-2 max-w-[38ch] text-sm leading-6 text-slate-500">
          Verifică conexiunea și încearcă din nou. Datele nu au fost modificate.
        </p>
        <button className="button-secondary mt-6 gap-2" onClick={() => void messagesQuery.refetch()} type="button">
          <RefreshCw aria-hidden="true" className="h-4 w-4" />
          Reîncearcă
        </button>
      </section>
    );
  }

  if (messagesData === undefined) {
    return null;
  }

  if (messagesData.items.length === 0) {
    return (
      <section className="panel flex min-h-[52dvh] flex-col items-center justify-center px-6 py-12 text-center md:px-8">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primarySoft text-primary">
          <Inbox aria-hidden="true" className="h-7 w-7" />
        </span>
        <h2 className="mt-5 text-balance text-xl md:text-2xl">Nu există încă mesaje</h2>
        <p className="mt-2 max-w-[38ch] text-sm leading-6 text-slate-500">
          Aici apar mesajele trimise pacienților, cu statusul livrării.
        </p>
        <button className="button-secondary mt-6 gap-2" onClick={() => void messagesQuery.refetch()} type="button">
          <RefreshCw aria-hidden="true" className="h-4 w-4" />
          Reîmprospătează
        </button>
      </section>
    );
  }

  const filteredItems = (() => {
    const loweredSearch = normalizedSearchValue.toLocaleLowerCase();

    const nextItems = messagesData.items.filter((message) => {
      if (normalizedSearchValue === "") {
        return true;
      }

      if (isNumericSearch) {
        return String(message.message_id) === normalizedSearchValue;
      }

      return message.message_status.toLocaleLowerCase().includes(loweredSearch);
    });

    return [...nextItems].sort((leftMessage, rightMessage) => {
      const comparison = leftMessage.message_status.localeCompare(rightMessage.message_status, "ro", {
        sensitivity: "base",
      });

      return sortDirection === "asc" ? comparison : -comparison;
    });
  })();

  const hasLocalFilters = normalizedSearchValue !== "" || sortDirection !== "asc";

  const clearLocalFilters = (): void => {
    setSearchValue("");
    setSortDirection("asc");
  };

  return (
    <section className="space-y-4">
      <div className="panel overflow-hidden">
        <div className="border-b border-slate-100 px-4 py-4 md:px-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="w-full max-w-2xl">
              <label className="mb-2 block text-sm font-medium text-slate-500" htmlFor="messages-local-search">
                Caută în pagină
              </label>
              <input
                className="input-base"
                id="messages-local-search"
                onChange={(event) => setSearchValue(event.target.value)}
                placeholder="ID mesaj sau status"
                value={searchValue}
              />
            </div>

            <div className="flex flex-col gap-3 sm:flex-row">
              <button
                className="button-secondary gap-2"
                onClick={() => setSortDirection((currentDirection) => (currentDirection === "asc" ? "desc" : "asc"))}
                type="button"
              >
                Sortează după status: {sortDirection === "asc" ? "A-Z" : "Z-A"}
              </button>
              <button
                className="button-secondary gap-2"
                disabled={!hasLocalFilters}
                onClick={clearLocalFilters}
                type="button"
              >
                Șterge filtrele
              </button>
            </div>
          </div>

          <p className="mt-3 text-sm text-slate-500">
            {filteredItems.length} din {messagesData.items.length} mesaje încărcate · {messagesData.total_count} în
            total
          </p>
        </div>

        {filteredItems.length === 0 ? (
          <div className="px-4 py-8 md:px-6">
            <h3 className="text-lg font-medium text-ink">Niciun mesaj nu corespunde căutării</h3>
            <p className="mt-2 text-sm text-slate-500">
              Șterge filtrele pentru a vedea toate mesajele din pagina curentă.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full border-collapse">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-4 py-4 text-left text-sm font-medium text-slate-500">ID mesaj</th>
                  <th className="px-4 py-4 text-left text-sm font-medium text-slate-500">Status</th>
                  <th className="px-4 py-4 text-left text-sm font-medium text-slate-500">Canal</th>
                  <th className="px-4 py-4 text-left text-sm font-medium text-slate-500">Creat la</th>
                  <th className="px-4 py-4 text-right text-sm font-medium text-slate-500">Acțiune</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((message) => (
                  <tr className="border-t border-slate-100" key={message.message_id}>
                    <td className="px-4 py-4 text-sm font-medium text-ink">{message.message_id}</td>
                    <td className="px-4 py-4 text-sm text-slate-600">{message.message_status}</td>
                    <td className="px-4 py-4 text-sm text-slate-600">{message.channel_type}</td>
                    <td className="px-4 py-4 text-sm text-slate-600">{formatDate(message.created_at)}</td>
                    <td className="px-4 py-4 text-right">
                      <Link
                        className="button-secondary inline-flex min-h-10 px-4 py-2 text-sm"
                        to={`/mesaje/${message.message_id}`}
                      >
                        Vezi detalii
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-col gap-4 border-t border-slate-100 px-4 py-4 md:flex-row md:items-center md:justify-between md:px-6">
          <p className="text-sm text-slate-500">
            Pagina {messagesData.page} din {totalPages} · {messagesData.total_count} mesaje
          </p>

          <div className="flex flex-col gap-3 sm:flex-row">
            <button
              className="button-secondary gap-2"
              disabled={page <= 1}
              onClick={() => handlePageChange(page - 1)}
              type="button"
            >
              <ArrowLeft className="h-5 w-5" />
              Anterioară
            </button>

            <button
              className="button-primary gap-2"
              disabled={page >= totalPages}
              onClick={() => handlePageChange(page + 1)}
              type="button"
            >
              Următoare
              <ArrowRight className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
