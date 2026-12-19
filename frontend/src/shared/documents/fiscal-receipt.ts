/**
 * MED-DOC-FISCAL-001: bon fiscal in formatul caselor de marcat (80 mm),
 * cu datele obligatorii: vanzator, CUI, adresa, serie/numar, data/ora,
 * denumire articol, cantitate, pret, total, TVA, metoda de plata, casier.
 */

export interface FiscalReceiptClinic {
  address?: string | null;
  displayName: string;
  email?: string | null;
  legalName?: string | null;
  phone?: string | null;
  registrationNumber?: string | null;
  website?: string | null;
}

export interface FiscalReceiptLine {
  name: string;
  quantity: number;
  unitPrice: number;
}

export interface FiscalReceiptInput {
  cashier: string;
  clinic: FiscalReceiptClinic;
  isVatPayer: boolean;
  lines: FiscalReceiptLine[];
  method: string;
  paidAmount: number;
  patientName: string;
  receiptNumber: string;
  remainingAfter: number;
  serial: string;
  totalDue: number;
  totalPaid: number;
  issuedAt: string;
  vatRate: number;
}

const escapeHtml = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const money = (value: number): string =>
  new Intl.NumberFormat("ro-RO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);

const formatDate = (value: string): { date: string; time: string } => {
  const parsed = new Date(value);

  if (Number.isNaN(parsed.getTime())) {
    return { date: "-", time: "-" };
  }

  return {
    date: new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", dateStyle: "short" }).format(parsed),
    time: new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", hour: "2-digit", minute: "2-digit" }).format(parsed),
  };
};

export const buildFiscalReceiptHtml = (input: FiscalReceiptInput): string => {
  const { date, time } = formatDate(input.issuedAt);
  const clinicLegalName = input.clinic.legalName ?? input.clinic.displayName;
  const subtotal = input.lines.reduce((total, line) => total + line.quantity * line.unitPrice, 0);
  const rounding = Math.round((input.totalDue - subtotal) * 100) / 100;
  const vatBase = input.isVatPayer ? input.totalDue / (1 + input.vatRate / 100) : 0;
  const vatAmount = input.isVatPayer ? input.totalDue - vatBase : 0;
  const lines = input.lines
    .map(
      (line) => `<div class="item">
        <span class="item-name">${escapeHtml(line.name)}</span>
        <span class="item-value">${money(line.quantity * line.unitPrice)}</span>
      </div>`,
    )
    .join("");

  return `<!doctype html>
<html lang="ro">
  <head>
    <meta charset="utf-8" />
    <title>Bon fiscal ${escapeHtml(input.serial)} ${escapeHtml(input.receiptNumber)}</title>
    <style>
      @page { size: 80mm auto; margin: 4mm; }
      * { box-sizing: border-box; }
      html, body { margin: 0; padding: 0; }
      body {
        background: #edf0e8; padding: 10mm 0;
        font-family: "Consolas", "Lucida Console", "Courier New", monospace;
        font-size: 11.5px; color: #1b1b1b; -webkit-print-color-adjust: exact; print-color-adjust: exact;
      }
      .bon {
        width: 72mm; margin: 0 auto; padding: 5mm 4mm; background: #fff;
        box-shadow: 0 3px 16px rgba(80, 60, 40, 0.16);
      }
      .print-bar { width: 72mm; margin: 0 auto 6px; text-align: right; }
      .print-bar button {
        font: inherit; font-size: 11px; padding: 6px 12px; border-radius: 6px;
        border: 1px solid #0f4c5c; background: #0f4c5c; color: #fff; cursor: pointer;
      }
      .center { text-align: center; }
      .brand { font-size: 14px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; }
      .muted { font-size: 10.5px; line-height: 1.35; }
      .rule { border-top: 1px dashed #5c6a6e; margin: 5px 0; }
      .title { font-size: 12.5px; font-weight: 700; letter-spacing: 0.12em; margin: 3px 0 }
      .row { display: flex; justify-content: space-between; gap: 6px; font-size: 11px; }
      .item { display: flex; justify-content: space-between; gap: 6px; font-size: 11px; padding: 1.5px 0; }
      .item-name { flex: 1 1 auto; overflow-wrap: anywhere; }
      .item-value { flex: 0 0 auto; font-weight: 600; }
      .total-line { display: flex; justify-content: space-between; font-size: 13px; font-weight: 700; padding: 2px 0; }
      .kv { display: flex; justify-content: space-between; font-size: 11px; }
      .footer { font-size: 10.5px; line-height: 1.4; text-align: center; margin-top: 4px; }
      @media print {
        body { padding: 0; background: #fff; }
        .bon { box-shadow: none; width: auto; padding: 0; }
        .print-bar { display: none; }
      }
    </style>
  </head>
  <body>
    <div class="print-bar"><button onclick="window.print()">Printează bonul</button></div>
    <main class="bon">
      <div class="center brand">${escapeHtml(clinicLegalName)}</div>
      ${input.clinic.address === null || input.clinic.address === undefined || input.clinic.address.trim() === "" ? "" : `<div class="center muted">${escapeHtml(input.clinic.address)}</div>`}
      ${input.clinic.registrationNumber === null || input.clinic.registrationNumber === undefined ? "" : `<div class="center muted">CUI: ${escapeHtml(input.clinic.registrationNumber)}</div>`}
      ${input.clinic.phone === null || input.clinic.phone === undefined ? "" : `<div class="center muted">Tel: ${escapeHtml(input.clinic.phone)}</div>`}

      <div class="rule"></div>
      <div class="center title">BON FISCAL</div>
      <div class="row"><span>Seria ${escapeHtml(input.serial)}</span><span>Nr. ${escapeHtml(input.receiptNumber)}</span></div>
      <div class="row"><span>Data: ${escapeHtml(date)}</span><span>Ora: ${escapeHtml(time)}</span></div>
      <div class="rule"></div>

      <div class="item" style="font-weight:700; border-bottom:1px solid #5c6a6e; padding-bottom:2px; margin-bottom:2px;">
        <span>Denumire</span><span>Valoare</span>
      </div>
      ${lines}
      ${Math.abs(rounding) >= 0.01 ? `<div class="kv"><span>Diferente / rotunjire</span><span>${money(rounding)}</span></div>` : ""}

      <div class="rule"></div>
      <div class="total-line"><span>TOTAL</span><span>${money(input.totalDue)}</span></div>
      <div class="kv"><span>Plata: ${escapeHtml(input.method)}</span><span>${money(input.paidAmount)}</span></div>
      <div class="kv"><span>Total achitat</span><span>${money(input.totalPaid)}</span></div>
      <div class="kv"><span>Rest de plata</span><span>${money(input.remainingAfter)}</span></div>

      <div class="rule"></div>
      ${
        input.isVatPayer
          ? `<div class="kv"><span>Baza impozabila</span><span>${money(vatBase)}</span></div>
           <div class="kv"><span>TVA ${input.vatRate}%</span><span>${money(vatAmount)}</span></div>`
          : `<div class="kv"><span>TVA</span><span>0,00</span></div>
           <div class="muted">Neplatitor de TVA — nu se datoreaza taxa pe valoarea adaugata.</div>`
      }

      <div class="rule"></div>
      <div class="kv"><span>Pacient</span><span>${escapeHtml(input.patientName)}</span></div>
      <div class="kv"><span>Casier</span><span>${escapeHtml(input.cashier)}</span></div>

      <div class="rule"></div>
      <div class="footer">
        MULTUMIM SI VA MAI ASTEPTAM<br />
        Bon generat electronic prin MedReminder
      </div>
    </main>
  </body>
</html>`;
};
