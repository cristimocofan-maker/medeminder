import { app, pricingRefreshService, voiceUsageService, superadminService } from "./app";
import { envConfig } from "./shared/config/env.config";
import { createDatabaseClient } from "./shared/config/database.config";
import { ReminderScheduler } from "./modules/reminders/reminder-scheduler";
import { InvoiceScheduler } from "./modules/superadmin/services/invoice-scheduler";

// MED-SEC-003: backend-ul asculta implicit DOAR pe loopback. Traficul public intra exclusiv
// prin nginx (443 -> 127.0.0.1:4102); daca procesul ar asculta pe toate interfetele, portul
// 4102 ar fi reachable direct din internet, ocolind nginx (rate limiting, antete, TLS).
const listenHost = (process.env.HOST ?? "").trim() !== "" ? (process.env.HOST as string).trim() : "127.0.0.1";

app.listen(envConfig.port, listenHost, () => {
  console.log(`Backend server listening on ${listenHost}:${envConfig.port}`);
});

// MED-REMINDERS-001: memento-uri automate (programare cu o zi inainte + control recomandat).
if (process.env.NODE_ENV !== "test" && process.env.REMINDERS_ENABLED !== "false") {
  const reminderScheduler = new ReminderScheduler(createDatabaseClient());
  reminderScheduler.start(Number(process.env.REMINDERS_INTERVAL_MINUTES ?? "15"));
  console.log("Reminder scheduler pornit");
}

// MED-PRICING-001: tarifele se recalculeaza o data pe zi din preturile furnizorilor (curs BNR).
if (process.env.NODE_ENV !== "test" && process.env.PRICING_REFRESH_ENABLED !== "false") {
  pricingRefreshService.start();
  console.log("Actualizare zilnica tarife pornita");
}

// MED-BILL-005: consumul vocal se sincronizeaza automat din ElevenLabs (toate agentii clinicilor).
if (process.env.NODE_ENV !== "test" && process.env.VOICE_USAGE_SYNC_ENABLED !== "false") {
  voiceUsageService.start(Number(process.env.VOICE_USAGE_SYNC_INTERVAL_MINUTES ?? "15"));
  console.log("Sincronizare automata a consumului vocal pornita");
}

// MED-BILL-011: facturile lunii anterioare se emit automat (idempotent, verificat la 6 ore).
if (process.env.NODE_ENV !== "test" && process.env.INVOICES_AUTO_ENABLED !== "false") {
  new InvoiceScheduler(superadminService).start(Number(process.env.INVOICES_CHECK_INTERVAL_HOURS ?? "6"));
  console.log("Emitere automata a facturilor pornita");
}