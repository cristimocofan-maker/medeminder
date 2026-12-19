export const SUPERADMIN_ROUTE_PATHS = {
  overview: "/overview",
  /** MED-CALLS-001: sumarul apelurilor vocale (agent, apelant, rezultat). */
  calls: "/calls",
  clinics: "/clinics",
  clinicById: "/clinics/:clinicId",
  clinicVoiceAgent: "/clinics/:clinicId/voice-agent",
  /** MED-SAAS-009: setarile tehnice ale clinicii (fus orar, canal implicit, memento, revenire). */
  clinicTechnicalSettings: "/clinics/:clinicId/settings",
  /** MED-SAAS-003: gateway-ul SMS al clinicii (credentiale + test de trimitere). */
  clinicSmsGateway: "/clinics/:clinicId/sms-gateway",
  clinicSmsGatewayTest: "/clinics/:clinicId/sms-gateway/test",
  /** MED-SAAS-004: setarile de mesagerie ale platformei (gateway SMS global). */
  messagingSms: "/messaging/sms",
  messagingSmsTest: "/messaging/sms/test",
  /** MED-VOICE-PICK-001: agentii disponibili in contul ElevenLabs. */
  voiceAgents: "/voice-agents",
  clinicFinancial: "/clinics/:clinicId/financial",
  /** MED-ONB-001: checklist "gata de pacienti" (calculat din baza). */
  clinicReadiness: "/clinics/:clinicId/readiness",
  clinicUsageCsv: "/clinics/:clinicId/usage.csv",
  clinicUsers: "/clinics/:clinicId/users",
  clinicUserById: "/clinics/:clinicId/users/:userId",
  clinicImpersonate: "/clinics/:clinicId/impersonate",
  pricing: "/pricing",
  pricingHistory: "/pricing/history",
  pricingRefresh: "/pricing/refresh",
  usageSync: "/usage/sync",
  usageReport: "/usage/report",
  usageReprice: "/usage/reprice",
  clinicInvoices: "/clinics/:clinicId/invoices",
  clinicInvoiceById: "/clinics/:clinicId/invoices/:invoiceId",
  clinicServices: "/clinics/:clinicId/services",
  plans: "/plans",
  planById: "/plans/:planId",
  planAddon: "/plans/:planId/addons/:serviceKey",
  invoicesMonthly: "/invoices/monthly",
  invoicesCoverage: "/invoices/coverage",
  /** MED-BILL-020: lista facturilor emise pe toate clinicile (pagina de platforma „Facturi”). */
  invoicesPlatform: "/invoices",
  invoiceLines: "/clinics/:clinicId/invoices/:invoiceId/lines",
  /** MED-BILL-019: documentul facturii (HTML pentru tiparire / salvare ca PDF). */
  invoiceDocument: "/clinics/:clinicId/invoices/:invoiceId/document",
  /** MED-BILL-024: trimiterea facturii pe email la cerere (buton, nu automat). */
  invoiceSendEmail: "/clinics/:clinicId/invoices/:invoiceId/send-email",
  /** MED-BILL-024: istoricul trimiterilor unei facturi. */
  invoiceDeliveries: "/clinics/:clinicId/invoices/:invoiceId/deliveries",
  /** MED-INTEG-005: locatiile clinicii (selectorul pentru integrarile pe locatie, doar platforma). */
  clinicLocations: "/clinics/:clinicId/locations",
  /**
   * MED-INTEG-005: conexiunile API ale clinicii, PE LOCATIE (fiecare locatie are propriile date de
   * conectare; ecranul este doar al platformei, clientul nu le vede).
   */
  clinicIntegrations: "/clinics/:clinicId/locations/:locationId/integrations",
  clinicIntegrationByProvider: "/clinics/:clinicId/locations/:locationId/integrations/:provider",
  clinicIntegrationTest: "/clinics/:clinicId/locations/:locationId/integrations/:provider/test",
  /** MED-INTEG-003: previzualizare STRICT CITIRE a datelor din sistemul clinicii. */
  clinicIntegrationPreview: "/clinics/:clinicId/locations/:locationId/integrations/:provider/preview",
} as const;
