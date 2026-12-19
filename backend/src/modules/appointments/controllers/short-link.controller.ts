import type { Request, Response } from "express";
import { buildShortBaseUrl, PatientShortLinkService } from "../services/patient-short-link.service";

/**
 * MED-SMS-LINK-001: GET /s/:code -> redirect 302 catre pagina publica a pacientului (/p/<cod>).
 * Ruta este publica (o acceseaza pacientul din SMS) si nu expune date, doar redirectioneaza.
 */
export class ShortLinkController {
    constructor(private readonly shortLinkService: PatientShortLinkService) {}

    async redirect(request: Request, response: Response): Promise<void> {
        const code = String(request.params.code ?? "").trim();

        try {
            // validam codul (existenta + token valid); pagina primeste datele prin API
            await this.shortLinkService.resolve(code);

            response.setHeader("Cache-Control", "no-store");
            response.redirect(302, `${buildShortBaseUrl()}/p/${encodeURIComponent(code)}`);
        } catch {
            response
                .status(404)
                .type("html")
                .send("<!doctype html><meta charset=\"utf-8\"><title>Link invalid</title>"
                    + "<body style=\"font-family:system-ui;padding:32px;text-align:center;color:#334155\">"
                    + "<h1 style=\"font-size:20px\">Linkul nu mai este valabil</h1>"
                    + "<p>Va rugam sa contactati clinica pentru a va confirma programarea.</p></body>");
        }
    }
}
