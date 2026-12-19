/**
 * MED-DOC-TEMPLATE-001: sablon unic A4 pentru toate documentele tiparibile
 * (fisa de consultatie, chitanta, fisa de intrare pentru medic).
 * Toate documentele folosesc acelasi antet, aceleasi tipografii si acelasi footer.
 */

export interface DocumentClinicInfo {
  address?: string | null;
  displayName: string;
  email?: string | null;
  legalName?: string | null;
  phone?: string | null;
  registrationNumber?: string | null;
  website?: string | null;
}

export interface DocumentMetaItem {
  label: string;
  value: string;
}

export interface DocumentParty {
  rows: Array<{ label: string; value: string }>;
  title: string;
}

export interface DocumentTableColumn {
  align?: "left" | "right";
  label: string;
  width?: string;
}

export interface DocumentTable {
  columns: DocumentTableColumn[];
  emptyLabel?: string;
  rows: string[][];
}

export interface DocumentSection {
  body?: string;
  /** HTML deja sigur (generat intern), folosit pentru zone de completat de mână. */
  html?: string;
  table?: DocumentTable;
  title: string;
}

export interface DocumentTotalsRow {
  emphasis?: boolean;
  label: string;
  value: string;
}

export interface DocumentHighlight {
  label: string;
  note?: string;
  value: string;
}

export interface BuildDocumentOptions {
  clinic: DocumentClinicInfo;
  /** Subliniere tehnica afisata sub titlu (ex: "Consultatie din 21.10.2026"). */
  docSubtitle?: string | null;
  /** Codul/titlul documentului, afisat in coltul dreapta sus. */
  docTitle: string;
  /** Numărul documentului, ex: "Nr. 1042". */
  docNumber?: string | null;
  footerNotes?: string[];
  highlight?: DocumentHighlight | null;
  meta?: DocumentMetaItem[];
  parties?: DocumentParty[];
  printLabel: string;
  sections?: DocumentSection[];
  signatures?: Array<{ hint?: string; label: string }>;
  /** Text mare tip stampila, afisat in dreapta sus (ex: "ACHITAT INTEGRAL"). */
  stamp?: string | null;
  title: string;
  totals?: DocumentTotalsRow[] | null;
  totalsTitle?: string;
  watermark?: string | null;
}

export const escapeDocumentHtml = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const formatDocumentMoney = (value: number): string =>
  `${new Intl.NumberFormat("ro-RO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)} lei`;

const DASH = "—";

const safeText = (value: string | null | undefined): string => {
  if (value === null || value === undefined || value.trim() === "") {
    return DASH;
  }

  return escapeDocumentHtml(value.trim());
};

const multilineText = (value: string | null | undefined): string => {
  if (value === null || value === undefined || value.trim() === "") {
    return DASH;
  }

  return escapeDocumentHtml(value.trim()).replace(/\n/g, "<br />");
};

const buildHeader = (options: BuildDocumentOptions): string => {
  const { clinic } = options;
  const legalLine = [
    clinic.legalName ?? null,
    clinic.registrationNumber === null || clinic.registrationNumber === undefined
      ? null
      : `CUI ${clinic.registrationNumber}`,
  ]
    .filter((value): value is string => value !== null && value.trim() !== "")
    .map((value) => escapeDocumentHtml(value))
    .join(" · ");
  const contactLine = [
    clinic.address ?? null,
    clinic.phone === null || clinic.phone === undefined ? null : `Tel. ${clinic.phone}`,
    clinic.email ?? null,
    clinic.website ?? null,
  ]
    .filter((value): value is string => value !== null && value.trim() !== "")
    .map((value) => escapeDocumentHtml(value))
    .join(" · ");

  return `<header class="doc-head">
      <div class="brand">
        <div class="brand-mark">${escapeDocumentHtml(clinic.displayName.trim().slice(0, 1).toUpperCase() || "M")}</div>
        <div class="brand-text">
          <p class="brand-name">${escapeDocumentHtml(clinic.displayName)}</p>
          ${legalLine === "" ? "" : `<p class="brand-legal">${legalLine}</p>`}
          ${contactLine === "" ? "" : `<p class="brand-contact">${contactLine}</p>`}
        </div>
      </div>
      <div class="doc-id">
        <p class="doc-title">${escapeDocumentHtml(options.docTitle)}</p>
        ${options.docNumber === null || options.docNumber === undefined || options.docNumber === "" ? "" : `<p class="doc-number">${escapeDocumentHtml(options.docNumber)}</p>`}
        ${options.docSubtitle === null || options.docSubtitle === undefined || options.docSubtitle === "" ? "" : `<p class="doc-sub">${escapeDocumentHtml(options.docSubtitle)}</p>`}
        ${options.stamp === null || options.stamp === undefined || options.stamp === "" ? "" : `<span class="stamp">${escapeDocumentHtml(options.stamp)}</span>`}
      </div>
    </header>
    <div class="accent-bar"></div>`;
};

const buildMeta = (options: BuildDocumentOptions): string => {
  const meta = options.meta ?? [];

  if (meta.length === 0) {
    return "";
  }

  return `<div class="meta-band">
      ${meta
        .map(
          (item) => `<div class="meta-item">
            <span class="meta-label">${escapeDocumentHtml(item.label)}</span>
            <span class="meta-value">${escapeDocumentHtml(item.value)}</span>
          </div>`,
        )
        .join("")}
    </div>`;
};

const buildParties = (options: BuildDocumentOptions): string => {
  const parties = options.parties ?? [];

  if (parties.length === 0) {
    return "";
  }

  return `<div class="parties">
      ${parties
        .map(
          (party) => `<div class="party">
            <p class="party-title">${escapeDocumentHtml(party.title)}</p>
            <dl>
              ${party.rows
                .map(
                  (row) => `<div class="party-row">
                    <dt>${escapeDocumentHtml(row.label)}</dt>
                    <dd>${safeText(row.value)}</dd>
                  </div>`,
                )
                .join("")}
            </dl>
          </div>`,
        )
        .join("")}
    </div>`;
};

const buildTable = (table: DocumentTable): string => {
  const head = table.columns
    .map(
      (column) =>
        `<th class="${column.align === "right" ? "right" : ""}"${column.width === undefined ? "" : ` style="width:${column.width}"`}>${escapeDocumentHtml(column.label)}</th>`,
    )
    .join("");

  const body =
    table.rows.length === 0
      ? `<tr><td class="empty" colspan="${table.columns.length}">${escapeDocumentHtml(table.emptyLabel ?? "Nu există date.")}</td></tr>`
      : table.rows
          .map(
            (row) =>
              `<tr>${row
                .map((cell, index) => {
                  const column = table.columns[index];
                  const isRight = column?.align === "right";

                  return `<td class="${isRight ? "right" : ""}">${cell}</td>`;
                })
                .join("")}</tr>`,
          )
          .join("");

  return `<table class="lines"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
};

const buildSections = (options: BuildDocumentOptions): string => {
  const sections = options.sections ?? [];

  if (sections.length === 0) {
    return "";
  }

  return sections
    .map(
      (section) => `<section class="block">
        <p class="block-title">${escapeDocumentHtml(section.title)}</p>
        ${
          section.table !== undefined
            ? buildTable(section.table)
            : section.html !== undefined
              ? section.html
              : `<p class="block-body">${multilineText(section.body ?? "")}</p>`
        }
      </section>`,
    )
    .join("");
};

const buildTotals = (options: BuildDocumentOptions): string => {
  const totals = options.totals ?? [];

  if (totals.length === 0) {
    return "";
  }

  return `<div class="totals">
      <p class="totals-title">${escapeDocumentHtml(options.totalsTitle ?? "Sinteză")}</p>
      <table>
        ${totals
          .map(
            (row) => `<tr class="${row.emphasis === true ? "grand" : ""}">
              <td>${escapeDocumentHtml(row.label)}</td>
              <td class="right">${escapeDocumentHtml(row.value)}</td>
            </tr>`,
          )
          .join("")}
      </table>
    </div>`;
};

const buildHighlight = (options: BuildDocumentOptions): string => {
  if (options.highlight === null || options.highlight === undefined) {
    return "";
  }

  return `<div class="highlight">
      <div>
        <span class="highlight-label">${escapeDocumentHtml(options.highlight.label)}</span>
        ${options.highlight.note === null || options.highlight.note === undefined || options.highlight.note === "" ? "" : `<span class="highlight-note">${escapeDocumentHtml(options.highlight.note)}</span>`}
      </div>
      <span class="highlight-value">${escapeDocumentHtml(options.highlight.value)}</span>
    </div>`;
};

const buildSignatures = (options: BuildDocumentOptions): string => {
  const signatures = options.signatures ?? [];

  if (signatures.length === 0) {
    return "";
  }

  return `<div class="signatures">
      ${signatures
        .map(
          (signature) => `<div class="signature">
            <div class="signature-line"></div>
            <p class="signature-label">${escapeDocumentHtml(signature.label)}</p>
            ${signature.hint === undefined || signature.hint === "" ? "" : `<p class="signature-hint">${escapeDocumentHtml(signature.hint)}</p>`}
          </div>`,
        )
        .join("")}
    </div>`;
};

const buildFooter = (options: BuildDocumentOptions, generatedAt: string): string => {
  const notes = options.footerNotes ?? [];

  return `<footer class="doc-foot">
      <div class="foot-main">
        ${notes.map((note) => `<p>${escapeDocumentHtml(note)}</p>`).join("")}
      </div>
      <div class="foot-side">
        <span>Generat prin MedReminder</span>
        <span>${escapeDocumentHtml(generatedAt)}</span>
      </div>
    </footer>`;
};

export const DOCUMENT_STYLES = `
  @page { size: A4; margin: 17mm 16mm 18mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body {
    font-family: "Segoe UI", "Helvetica Neue", Arial, sans-serif;
    color: #0f1a1d;
    font-size: 12.2px;
    line-height: 1.48;
    background: #f1f3ed;
    padding: 16mm;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .sheet {
    position: relative; display: flex; flex-direction: column;
    width: 100%; max-width: 178mm; min-height: calc(297mm - 33mm);
    margin: 0 auto; padding: 15mm 14mm 12mm; background: #fff;
    box-shadow: 0 3px 20px rgba(90, 70, 50, 0.14);
  }
  .print-bar { display: flex; justify-content: flex-end; gap: 8px; padding: 10px 14px; }
  .print-bar button {
    font: inherit; font-weight: 600; padding: 8px 16px; border-radius: 10px;
    border: 1px solid #0f4c5c; background: #0f4c5c; color: #fff; cursor: pointer;
  }
  .doc-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 20px; }
  .brand { display: flex; gap: 12px; align-items: flex-start; min-width: 0; flex: 1 1 auto; }
  .brand-text { min-width: 0; }
  .brand-mark {
    width: 44px; height: 44px; border-radius: 12px; flex: 0 0 auto;
    background: #0f4c5c; color: #fff; font-size: 22px; font-weight: 700;
    display: flex; align-items: center; justify-content: center;
  }
  .brand-name { margin: 0; font-size: 20px; font-weight: 700; letter-spacing: 0.01em; color: #0f1a1d; }
  .brand-legal { margin: 2px 0 0; font-size: 10px; letter-spacing: 0.12em; text-transform: uppercase; color: #6e8189; }
  .brand-contact { margin: 3px 0 0; font-size: 11px; color: #33454c; overflow-wrap: anywhere; }
  .doc-id { text-align: right; flex: 0 0 auto; max-width: 46%; }
  .doc-title { margin: 0; font-size: 14px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: #0f4c5c; white-space: nowrap; }
  .doc-number { margin: 4px 0 0; font-size: 12px; font-weight: 600; color: #2b3438; }
  .doc-sub { margin: 2px 0 0; font-size: 11px; color: #5c6a6e; }
  .accent-bar { height: 3px; margin: 12px 0 0; background: linear-gradient(90deg, #0f4c5c 0%, #2e7e8f 55%, #e3e5de 100%); border-radius: 2px; }
  .stamp {
    display: inline-block; margin-top: 7px; border: 1.5px solid #1f7a4d; color: #1f7a4d;
    border-radius: 6px; padding: 3px 9px; font-size: 9.5px; font-weight: 700;
    letter-spacing: 0.14em; text-transform: uppercase; background: rgba(31, 122, 77, 0.07);
  }
  .meta-band { display: flex; gap: 0; margin: 14px 0 0; border: 1px solid #e3e5de; border-radius: 10px; overflow: hidden; }
  .meta-item { flex: 1; padding: 8px 12px; border-left: 1px solid #e9ece5; background: #ffffff; }
  .meta-item:first-child { border-left: 0; }
  .meta-label { display: block; font-size: 9.5px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: #6e8189; }
  .meta-value { display: block; margin-top: 2px; font-size: 12px; font-weight: 600; color: #0f1a1d; }
  .parties { display: flex; gap: 12px; margin: 14px 0 0; }
  .party { flex: 1; border: 1px solid #e3e5de; border-radius: 10px; padding: 10px 12px; background: #fff; }
  .party-title { margin: 0 0 8px; padding-bottom: 6px; border-bottom: 1px solid #e9ece5; font-size: 10px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: #0f4c5c; }
  .party dl { margin: 0; }
  .party-row { display: grid; grid-template-columns: 104px 1fr; gap: 6px; font-size: 11.8px; padding: 1.5px 0; }
  .party-row dt { color: #5c6a6e; }
  .party-row dd { margin: 0; font-weight: 600; }
  .block { margin: 14px 0 0; page-break-inside: avoid; }
  .block-title {
    margin: 0 0 5px; padding-left: 8px; border-left: 3px solid #2e7e8f;
    font-size: 10px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: #6e8189;
  }
  .block-body { margin: 0; font-size: 12.2px; white-space: pre-wrap; }
  .note-line { border-bottom: 1px solid #e3e5de; height: 22px; }
  .notes-box { margin-top: 2px; }
  table.lines { width: 100%; border-collapse: collapse; font-size: 11.8px; }
  table.lines th {
    background: #f7f8f4; color: #5c6a6e; font-size: 9.5px; font-weight: 700;
    letter-spacing: 0.12em; text-transform: uppercase; text-align: left;
    padding: 7px 9px; border-bottom: 1px solid #e3e5de;
  }
  table.lines td { padding: 7px 9px; border-bottom: 1px solid #edf0e8; vertical-align: top; }
  table.lines tbody tr:nth-child(even) td { background: #ffffff; }
  table.lines td.right, table.lines th.right { text-align: right; }
  table.lines td.empty { color: #6e8189; font-style: italic; }
  .totals { margin: 14px 0 0; display: flex; flex-direction: column; align-items: flex-end; }
  .totals-title { margin: 0 0 4px; font-size: 9.5px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: #6e8189; }
  .totals table { border-collapse: collapse; min-width: 300px; font-size: 12px; }
  .totals td { padding: 4px 0; }
  .totals td.right { text-align: right; font-weight: 600; padding-left: 28px; }
  .totals tr.grand td { border-top: 1px solid #d2d7cd; padding-top: 8px; font-size: 13.5px; font-weight: 700; color: #0f1a1d; }
  .highlight {
    margin: 16px 0 0; border: 1px solid #0f4c5c; border-radius: 10px;
    padding: 10px 14px; background: #f4f6f0; display: flex; justify-content: space-between; align-items: center; gap: 16px;
  }
  .highlight-label { display: block; font-size: 9.5px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: #0f4c5c; }
  .highlight-note { display: block; margin-top: 2px; font-size: 11px; font-weight: 600; color: #33454c; }
  .highlight-value { font-size: 20px; font-weight: 700; color: #0f1a1d; white-space: nowrap; }
  .signatures { margin: 30px 0 0; display: flex; gap: 40px; justify-content: space-between; }
  .signature { flex: 1; max-width: 260px; }
  .signature-line { border-bottom: 1px solid #a9b6b6; height: 30px; }
  .signature-label { margin: 5px 0 0; text-align: center; font-size: 10.5px; font-weight: 600; color: #33454c; }
  .signature-hint { margin: 1px 0 0; text-align: center; font-size: 9.5px; color: #6e8189; }
  .doc-foot {
    margin: auto 0 0; padding-top: 9px; border-top: 1px solid #e3e5de;
    display: flex; justify-content: space-between; gap: 20px; font-size: 9.8px; color: #6e8189;
  }
  .foot-main p { margin: 0; }
  .foot-side { text-align: right; display: flex; flex-direction: column; gap: 1px; }
  @media print {
    .print-bar { display: none; }
    body { font-size: 11.8px; padding: 0; background: #fff; }
    .sheet {
      max-width: none; min-height: calc(297mm - 35mm);
      padding: 0; box-shadow: none;
    }
    .block, .party, .highlight, .totals { break-inside: avoid; }
  }
`;

export const buildDocumentHtml = (options: BuildDocumentOptions): string => {
  const generatedAt = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());

  return `<!doctype html>
<html lang="ro">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeDocumentHtml(options.title)}</title>
    <style>${DOCUMENT_STYLES}</style>
  </head>
  <body>
    <div class="print-bar"><button onclick="window.print()">${escapeDocumentHtml(options.printLabel)}</button></div>
    <main class="sheet">
      ${buildHeader(options)}
      ${buildMeta(options)}
      ${buildParties(options)}
      ${buildSections(options)}
      ${buildTotals(options)}
      ${buildHighlight(options)}
      ${buildSignatures(options)}
      ${buildFooter(options, generatedAt)}
    </main>
  </body>
</html>`;
};

export const openDocumentWindow = (html: string): void => {
  const documentWindow = window.open("", "_blank", "width=920,height=1020");

  if (documentWindow === null) {
    return;
  }

  documentWindow.document.write(html);
  documentWindow.document.close();
  documentWindow.focus();
};
