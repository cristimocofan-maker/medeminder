# SCHIMBĂRI — jurnal obligatoriu

Formatul fiecărei intrări: **data · ce · de ce · sursa valorii · fișiere · backup · verificare**.

---

## 2026-11-08

### 1. Pas de scriere a numelui pacientului (backend, nou)
- **Ce:** endpoint nou `POST /voice/patient/name-resolution` (potrivire nume rostit → scrierea din fișă).
- **De ce:** ASR-ul aude greșit nume rare („Orzunum” → „Sosonu”, „Ciucuc” → „Ciuciuc”).
- **Sursa valorilor:** pragurile de potrivire au fost calculate pe nume reale din baza clinicii
  (`Ciucuc Dragoș`, `Orzunum Maria Iasmina`, `Ciucuc Margareta`) — vezi
  `tests/voice-patient/name-matching.unit.test.ts`.
- **Fișiere:** `backend/src/modules/voice-patient/security/name-matching.ts`,
  `.../repositories/voice-patient-name.repository.ts`, `.../services/voice-patient-name.service.ts`,
  `.../controllers/voice-patient.controller.ts`, `.../voice-patient.routes.ts`,
  `backend/src/app.ts`, `backend/sql/20261115_add_patient_name_trgm_index.sql` (+ `_down.sql`),
  teste în `backend/tests/voice-patient/`.
- **Backup:** `/tmp/be-before-20261108-085548.tar.gz`
- **Verificare:** 26/26 teste trec; `nume-resolution` răspunde live:
  `ciucuc dragos` → `Ciucuc Dragoș`, potrivire 1.00, 0,23 s (prin `voce.agentok.ro`).

### 2. Rută nouă în allow-list-ul gateway-ului vocal
- **Ce:** `POST /voice/patient/name-resolution` în `ALLOWED`.
- **Backup:** `/opt/medreminder-voice/voice-gateway-multitenant.js.bak-nume-<stamp>`
- **Verificare:** înainte → 404 `ENDPOINT_NOT_ALLOWED`; după → 200.

### 3. Ziua cerută plină este spusă explicit (`MED-VOICE-DAYFIX-001`)
- **Ce:** `attachCityAvailability` nu mai șterge `note_ro` când trece pe altă zi.
- **De ce:** agentul primea orele de vineri fără explicație și spunea „marți sunt complet ocupate”.
- **Sursa:** apelul din 08.11.2026, 07:08 (`conv_7401m6wzt7csep4rn9qtrbvzhfzf`).
- **Fișiere:** `backend/src/modules/voice-booking/services/voice-booking.service.ts`
- **Backup:** `/tmp/be-before-dayfix-20261108-092028.tar.gz`
- **Verificare:** `requested_date 2026-11-10` → `date 2026-11-13`, `note_ro` =
  „Ziua ceruta (2026-11-10) nu are intervale libere in Craiova. Orele din "slots" sunt pentru
  vineri, treisprezece noiembrie…”. Pentru o zi cu locuri, `note_ro` rămâne `null`.

### 4. Agent vocal live (`agent_6501m6rsr4t4f3xtvjmbas9mzp5j` = numărul +40351060014)
- **Ce:** bloc „Cum scrii numele pacientului” + „Încheierea apelului” + „Fără repetiții”;
  keywords ASR 58 → 71; salut „cu ce **vă** pot ajuta”.
- **De ce:** toate regulile scrise anterior fuseseră puse pe agentul `agent_2101…`, care **nu are
  niciun număr de telefon** — deci nu se aplicau niciodată.
- **Sursa numelor din prompt/keywords:** tabela `patients` (clinic 2) + tabela `doctors`.
- **Backup:** `/tmp/agent-live-backup-20261108-090154.json`, `…-090349.json`, `…-090403.json`,
  `/tmp/agent-live-backup-close-20261108-091822.json`
- **Verificare:** prompt 17.355 → 19.636 caractere; `keywords` 71 cu `Ciucuc` și `Orzunum`.

### 5. Index nou (DDL)
- **Ce:** `idx_patients_display_name_trgm` (GIN pe expresie, `pg_trgm`).
- **Sursa:** fișierul `backend/sql/20261115_add_patient_name_trgm_index.sql`.
- **Verificare:** `\di idx_patients_display_name_trgm` există; planul interogării 0,27 ms.

---

## Probleme deschise (constatate, NEmodificate)

### P1. Durata programării la Dudu și Bică era 30 min, deși grila lor este 5 min — **REZOLVAT 08.11.2026**
- `doctors.slot_duration_minutes` = **5** (din MedSoft `SlotDuration`) — corect.
- `doctor_schedules.appointment_duration_minutes` era **30** pe ferestrele din Craiova — valoare
  **scrisă hardcodat de mine** în `import-program5.py`. MedSoft nu a furnizat această durată.
- **Reparat** prin `backend/sql/20261116_align_appointment_duration_with_medsoft.sql`:
  durata = `doctors.slot_duration_minutes` (sursa MedSoft), doar pentru locațiile care există în
  MedSoft (Craiova, Poiana Mare). 11 rânduri salvate în `doctor_schedules_backup_medslot013`,
  10 modificate (Ilie Daniel avea deja 30 = corect).
- **Rezultat verificat:** Dudu 5, Bică 5, Oana 15, Georgescu 20, Ilie 30 — identic cu MedSoft.
  Disponibilitatea arată acum `durata=5`, ore din 5 în 5 minute fără suprapunere
  (ex. 18:40-18:45, 18:45-18:50…).
- **Backup:** `/tmp/doctor_schedules-DUMP-20261108-094912.sql` + tabela `doctor_schedules_backup_medslot013`
  (`…_down.sql` reface starea exactă).
- **Neatins:** cele 4 ferestre de la locații care **nu** există în MedSoft (Slatina, Târgu Jiu,
  Alexandria, Roșiori) — duratele 10/30 rămân, fiindcă nu au sursă. Se decid de clinică din UI.
- **Programările deja făcute** își păstrează durata istorică (30 min); nu se rescrie istoricul.

### P5. Nume greșit din nou, într-un apel real, DUPĂ punerea regulii (08.11.2026, 09:48)
- Apel real: cerere vocală `213`, programare `131` (Dudu, 9 nov 19:40, Poiana Mare), telefon
  `+40765336227` → numele salvat: **„Ciucuc Mazunul”** (pacient nou `116`), deși pe acel telefon
  există deja `Ciucuc Dragoș` și `Ciucuc Margareta`.
- Concluzie: regula din prompt nu ajunge când ASR-ul aude complet altceva. Singura variantă care
  mai poate corecta: potrivirea pe **telefon + nume** în backend (telefonul are deja 2 pacienți
  cu numele de familie „Ciucuc”) sau unealta `name-resolution` (deja live, neconectată la agent).


### P2. Calendarul de disponibilitate se uită doar 14 zile înainte
- `VOICE_AVAILABILITY_FALLBACK_DAYS = 14` → disponibilitatea mare din 24 noiembrie nu apare în ofertă.
- **De decis:** extindere la 21–30 de zile (cu măsurarea latenței).

### P3. MedSoft ne limitează traficul, iar codul tratează greșit răspunsul (CRITIC)
- **Constatat 08.11.2026:** MedSoft răspunde cu **HTTP 200** și corpul:
  `{"Status":1,"ErrorMessage":"Too many requests","ReturnData":null}`.
- Limita **persistă cel puțin 4 minute** după o rafală (verificat la 90 s și la 210 s: tot `Status=1`).
- Codul actual (`backend/src/modules/superadmin/clients/medsoft.client.ts`):
  - `Status != 0` → aruncă eroare cu **status 502**;
  - `request()` interpretează **502 ca „adresă greșită”** și reîncearcă pe alte baze → înmulțește traficul;
  - apoi `MedsoftBusyService.load()` prinde eroarea și întoarce `null` → **fail-open**: ziua apare
    ca fiind complet liberă (risc de suprapunere cu programări reale din MedSoft).
- **Consumul nostru:** fiecare cerere vocală construiește calendarul pe
  `VOICE_AVAILABILITY_FALLBACK_DAYS + 1 = 15` zile, **în paralel** (`Promise.all` în
  `buildCalendar`), deci 15 cereri simultane per apel, plus cele pentru disponibilitatea pe grup.
- **Efect observat:** disponibilitatea „dispare” la toți medicii, apoi revine — exact simptomul
  raportat („nici la ei pe site nu e nicio disponibilitate, la niciun medic”).
- **De făcut (propunere, neaplicată încă):**
  1. recunoașterea explicită a `Status=1 / "Too many requests"` → cod propriu `MEDSOFT_RATE_LIMITED`,
     fără reîncercarea pe alte baze, cu backoff;
  2. o singură cerere pe **interval** (`date..dateEnd`) în loc de 15 cereri pe zi
     (endpoint-ul returnează deja toate intervalele dintr-un interval);
  3. limitarea paralelismului (2–3 cereri simultane) + cache mai lung;
  4. când limita e activă: ziua se marchează „necunoscut” și se spune explicit, **nu** se afișează
     nici „liber”, nici „ocupat”.

### P4. Ferestrele noastre de lucru sunt mai înguste decât disponibilitatea reală din MedSoft
- La Cătălin Dudu, MedSoft are liber **18:00–22:00** (marți și vineri, din 24 nov), iar la noi
  fereastra este **18:40–22:00** (marți) și **18:25–22:00** (vineri) → se pierd 40, respectiv 25 min.
- Valorile 18:40/18:25 au fost scrise de mine în scriptul de import (`import-program5.py`),
  fără echivalent în MedSoft.
- **De decis de către clinică:** ora reală de început a programului (18:00?).

---

## 2026-11-22

### 1. Analiză a ultimelor 20 de apeluri (document nou, nimic modificat live)
- **Ce:** document `docs/voice-agent-analiza-20-apeluri-2026-11-22.md` — cifre, citate și propuneri
  pentru repetiții (dată/oră, nume medic, întrebarea de închidere), bucle de unelte, erorile 4xx
  care ajung la model fără explicație, rolurile de call-center și secțiunea „Cum ajungi”.
- **De ce:** cererea utilizatorului din 22.11.2026 — „hai să reevaluăm ultimele 20 apeluri și doar
  să constatăm ce am putea îmbunătăți”; „fără să repetăm nume sau întrebări”; „o secțiune în
  setările locației cu informații cum ajunge la clinică”.
- **Sursa valorilor:** toate cifrele se calculează din datele ElevenLabs și din baza clinicii;
  fiecare afirmație din document are în text fie `conversation_id`, fie interogarea / tabelul sursă.
  Agentul verificat: `agent_6501m6rsr4t4f3xtvjmbas9mzp5j`, singurul legat de +40351060014
  (`GET /v1/convai/phone-numbers`).
- **Fișiere:** `docs/voice-agent-analiza-20-apeluri-2026-11-22.md` (nou), `docs/SCHIMBARI.md`
  (această intrare).
- **Backup:** `tmp/SCHIMBARI.before-20261122_140021.md` (fișierul-jurnal, înainte de adăugare);
  pentru documentul nou nu există țintă de suprascris.
- **Verificare:** promptul live citit la 19.635 caractere / 36 de secțiuni; 20 de conversații
  descărcate (4,6 MB) cu `GET /v1/convai/conversations`; interogările `SELECT` pe `doctors`,
  `clinic_locations`, `specialization_services`, `doctor_schedules`, `voice_requests`.
- **Neatins:** promptul agentului, uneltele, baza de date, frontendul.

### 2. „Cum ajung pacienții” — secțiune nouă pe locație (`MED-LOC-003`)
- **Ce:** cinci coloane noi pe `clinic_locations` (`access_landmarks`, `access_transport`,
  `access_parking`, `access_entrance`, `maps_url`), expuse în catalogul vocal ca
  `access_*`, `maps_url` și `spoken_access` (propoziție construită de server), plus două cîmpuri
  noi în pagina de locații (adăugare și editare) și un indicator „Fără informații «cum ajung»”.
- **De ce:** apelul `5501m7d6hw` (08.11.2026) este doar despre direcții; agentul avea doar adresa și a
  răspuns „Nu am alte detalii despre repere în sistem” / „Nu pot căuta pe Google” (frustrare 0,7).
- **Sursa valorilor:** textele și linkul **le scrie clinica** din UI (niciun text nu e precompletat);
  structura cîmpurilor este cea cerută de utilizator în 22.11.2026 (repere, transport, parcare, intrare,
  link Google Maps). Propoziția rostită se compune doar din cîmpurile completate.
- **Fișiere:** `backend/sql/20261122_add_location_access_info.sql` (+ `_down.sql`),
  `backend/src/shared/locations/location-access.utils.ts` (nou),
  `backend/src/modules/clinic-locations/{repositories,services}/*`,
  `backend/src/modules/voice-catalog/{repositories,services}/*`,
  `frontend/src/modules/clinic-locations/{ClinicLocationsPage.tsx,clinic-locations.api.ts}`,
  teste `backend/tests/shared/location-access.utils.unit.test.ts`.
- **Backup:** `dist` backend + frontend înainte de upload: `dist.bak-loc-20261122-142622`;
  dump bază înainte de migrare: `/root/backups/medreminder_20261122-142622.dump`.
- **Verificare:** `ALTER TABLE` aplicat, `\d clinic_locations` arată cele 5 coloane;
  `GET /voice/catalog/overview` întoarce `access_landmarks|access_transport|access_parking|`
  `access_entrance|maps_url|spoken_access` (200, 6 locații); bundle-ul live conține
  `ClinicLocationsPage-CIK8jJtH.js` cu textul „Cum ajung pacienții”; 29 teste unitare trec.

### 3. Unealtă nouă `trimite_locatie` (SMS cu linkul hărții, la cerere) (`MED-VOICE-LOC-001`)
- **Ce:** `POST /voice/booking/location-sms` (gateway: `/p/voice/booking/location-sms`), unealtă nouă
  în agentul live și reguli în prompt. Textul SMS-ului este construit de server din numele clinicii,
  locație, adresă, oraș și link; pleacă imediat, o singură dată la 10 minute per număr.
- **De ce:** cererea utilizatorului din 22.11.2026 — „eventual să trimitem la solicitare și o locație
  a clinicii”.
- **Sursa valorilor:** `clinic_locations` (nume, adresă, oraș, `maps_url`), `clinics.display_name`;
  linkul este validat `http(s)` la salvare și la citire (`parseMapsUrl`). Fără link, răspunsul este
  `no_maps_url` și agentul spune doar adresa — nu inventează repere.
- **Fișiere:** `backend/src/modules/voice-booking/{constants,controllers,routes,validators,types}/*`,
  `.../services/voice-booking.service.ts`, `.../services/voice-location-sms.ts` (nou),
  `.../repositories/{voice-booking.queries.ts,voice-booking.repository.ts}`,
  `backend/src/shared/locations/location-access.utils.ts`,
  `/opt/medreminder-voice/voice-gateway-multitenant.js` (allow-list),
  test `backend/tests/voice-booking/voice-location-sms.unit.test.ts`.
- **Backup:** gateway: `/opt/medreminder-voice/voice-gateway-multitenant.js.bak-loc-20261122-122944`.
- **Verificare:** prin gateway, `POST /p/voice/booking/location-sms` cu numărul clinicii →
  `400 PATIENT_PHONE_INVALID` (ruta e în allow-list, garda funcționează, nu s-a trimis nimic);
  direct pe aplicație, fără cheie → `400 VALIDATION_ERROR`; catalogul expune `maps_url: null` pentru
  toate locațiile, deci pînă la completarea linkului răspunsul este `no_maps_url`.

### 4. Prompt v-next pe agentul live (`agent_6501m6rsr4t4f3xtvjmbas9mzp5j` = +40351060014)
- **Ce:** prompt rescris de la 19.635 la 12.122 caractere: roluri de call-center, o singură mențiune a
  numelui medicului/datei, fără anunț înainte de unealtă, o singură întrebare de închidere, fără
  re-oferirea intervalului după răspunsuri informative, secțiune „Cum ajunge pacientul”, reguli pentru
  `trimite_locatie` și `programarea_mea` (verificare/mutare/anulare, acțiunile reale
  `verifica`/`reprogrameaza`/`anuleaza`). Cele 7 unelte existente rămîn identice; se adaugă
  `trimite_locatie`.
- **De ce:** analiza celor 20 de apeluri (documentul de la punctul 1): median 10 mențiuni de dată/oră
  pe apel (max 23), numele medicului pînă la 9 ori, „Vă mai pot ajuta cu altceva?” de 42 de ori în
  20 de apeluri (max 8), plus două reguli din prompt care se contraziceau („spune înainte de unealtă
  ce verifici” vs. „apeleaz-o fără nicio propoziție de anunț”).
- **Sursa valorilor:** fiecare regulă nouă are în documentul de analiză apelul și replica din care
  provine; datele de business rămîn exclusiv din `datele_clinicii`.
- **Fișiere:** `docs/agent-vocal-proctohelp-prompt-v-next.txt` (textul aplicat).
- **Backup:** `/root/agent-before-loc-20261122-123024.json` (JSON complet înainte de primul PATCH) și
  `/root/agent-before-loc2-20261122-123441.json` (înainte de al doilea PATCH, după adăugarea secțiunii
  „Programarea existentă”).
- **Verificare:** `PATCH` 200; `GET /agents/{id}` → prompt 12.122, unelte
  `datele_clinicii, verifica_disponibilitate, creeaza_hold, confirma_programare, programarea_mea,`
  `creeaza_solicitare, trimite_locatie, end_call`; `first_message`, `language`, `llm`, vocea,
  stability/similarity, `turn_eagerness` și uneltele vechi — identice; `GET /phone-numbers` →
  +40351060014 rămîne pe `agent_6501m6rsr4t4f3xtvjmbas9mzp5j`.

### 5. `caller_id` trimis și la `creeaza_solicitare` (validator)
- **Ce:** `validateCallbackBody` întoarce acum și `caller_id` (din `system__caller_id`).
- **De ce:** în `9001m6xjbh` (08.11.2026) pacientul a dictat de trei ori numărul clinicii, iar
  solicitarea către recepție a fost refuzată; serviciul știa să folosească numărul apelantului, dar
  validatorul îl elimina înainte să ajungă acolo.
- **Sursa:** jurnalul gateway-ului, `POST /voice/booking/callback` →
  `error_code: PATIENT_PHONE_IS_CLINIC`, apoi `VOICE_REQUEST_CONFLICT`.
- **Fișiere:** `backend/src/modules/voice-booking/validators/voice-booking.validator.ts`.
- **Verificare:** tipurile trec (`tsc --noEmit`); fluxul folosește `resolvePatientPhone`, care preferă
  numărul spus și cade pe `caller_id` doar cînd acesta este al clinicii (testat în
  `voice-phone.utils.unit.test.ts`).

### 6. Formula de închidere completă, construită de server (`MED-VOICE-CLOSE-002`)
- **Ce:** catalogul vocal expune `spoken_goodbye` = „Vă mulțumesc că ați sunat la <clinica>! O zi bună!”
  (sau „O seară bună”), iar promptul cere rostirea exactă a acestui cîmp.
- **De ce:** în toate cele 3 apeluri de după rescrierea promptului (22.11, 12:36–12:46) agentul a spus
  doar „O zi bună!” — `spoken_farewell` este un fragment, iar promptul nu mai conținea propoziția
  întreagă, deci modelul a scurtat formula.
- **Sursa valorilor:** `clinics.display_name` + ora locală (aceeași logică `part_of_day` de la salut).
- **Fișiere:** `backend/src/modules/voice-catalog/services/voice-catalog.service.ts`.
- **Backup:** `/var/www/medreminder-app/backend/dist.bak-g2-20261122-150034`.
- **Verificare:** `GET /voice/catalog/overview` → `spoken_goodbye: "Vă mulțumesc că ați sunat la
  Clinica Proctohelp! O zi bună!"`.

### 7. Promptul: răspuns întîi la întrebare + numele prin `verifica_nume`
- **Ce:** trei reguli noi în prompt și o unealtă nouă:
  1. dacă pacientul pune o întrebare în timp ce agentul urmează un pas, răspunde întîi la întrebare și
     abia apoi continuă pasul;
  2. închiderea se rostește EXACT din `spoken_goodbye`, iar `end_call` primește același text;
  3. după ce aude numele, agentul cheamă `verifica_nume` și folosește scrierea primită.
- **De ce:** în `conv_2801m81mhj50…` (12:43) clientul a spus „Da, dar nu știu cum să ajung la voi”, iar
  agentul a chemat `confirma_programare` fără să răspundă; în `conv_3001m81m4r4qes…` (12:36) și
  `conv_2801m81mhj50…` numele a fost scris greșit prima dată („Dumitru Gheorghiță” apoi corectat în
  „Dumitrașcu”), iar în `patients` au apărut două fișe pentru același număr (`129` și `130`).
- **Sursa valorilor:** endpoint-ul `POST /voice/patient/name-resolution` (existent din 08.11.2026,
  `MED-VOICE-NAME-001`, pînă acum neconectat la agent) potrivește numele rostit cu fișele clinicii.
- **Fișiere:** `docs/agent-vocal-proctohelp-prompt-v-next.txt`, unealta `verifica_nume` în agentul live.
- **Backup:** `/root/agent-before-name-20261122-130024.json`.
- **Verificare:** prin gateway, `nume_auzit: "Dumitru Gheorghiță"` → `nume: "Dumitrașcu Gheorghiță"`,
  `sigur: false`, `intrebare_ro: "„Dumitrașcu Gheorghiță”, da?"`; agentul are acum 9 unelte
  (`… trimite_locatie, verifica_nume, end_call`), prompt 13.046 caractere; +40351060014 rămîne pe
  `agent_6501m6rsr4t4f3xtvjmbas9mzp5j`.

### 8. Antet compact pe mobil + empty state (mesaje) după standarde UX (`MED-UX-050`)
- **Ce:** antetul de pagină pe mobil are acum un singur rînd (buton de meniu icon-only 44×44 +
  titlu 24 px + o linie de descriere), badge-ul care repeta titlul este ascuns sub `md`, iar cardul
  „Utilizator conectat” nu mai apare pe mobil (emailul a fost mutat în cardul „Clinica activă” din
  meniu). Pe pagina Mesaje: panoul introductiv duplicat a fost eliminat, starea goală are pictogramă,
  text pentru utilizator și buton „Reîmprospătează”, starea de încărcare este schelet, iar textele
  tehnice („fără fallback sau date simulate”, „/messages”, „message_id”) au fost înlocuite cu text
  pentru utilizator. Pagina folosește `min-h-[52dvh]` ca să nu lase o zonă moartă sub conținut.
- **De ce:** cererea utilizatorului din 22.11.2026 — „analizează distribuția spațiului pe această zonă
  și aplică ultimele standarde de usability și UX” — pe captura de la 440×956 antetul ocupa ~305 px
  (32% din ecran) pentru un titlu de trei ori repetat, iar starea goală folosea text de specificație.
- **Sursa valorilor:** textele de interfață descriu doar ce face ecranul; nu conțin date de business.
  Pragurile (44 px zonă de atingere, 24 px titlu, 8 px scară de spațiere, contrast `slate-500` pe alb)
  sînt standardele existente în `globals.css`.
- **Fișiere:** `frontend/src/layouts/MainLayout.tsx`,
  `frontend/src/modules/messages/MessagesPage.tsx`.
- **Backup:** build-ul anterior rămîne pe disc: `frontend/dist-next-20261122-151801`
  (linkul `dist` se comută înapoi cu `ln -sfn`).
- **Verificare:** `tsc --noEmit` fără erori; `vite build` OK; bundle-ul live conține
  „Reîmprospătează” (1) și `animate-pulse` (1), iar textul vechi „date simulate” nu mai apare (0);
  `https://med.agentok.ro/mesaje` → 200.

### 9. Alegere rapidă a intervalului de date la Cereri (`MED-UX-052`)
- **Ce:** la filtrele „Primită de la / Primită până la” din panoul „Cereri vocale” a apărut un
  component nou, `DateQuickPicker`: pastile `Toate / Azi / Ieri / 7 zile / 30 zile` și o bandă
  orizontală cu 14 zile (azi + 13 în urmă), în care prima atingere alege ziua, a doua o transformă în
  interval, iar ziua curentă are un punct de marcaj. Sub ea, cîmpurile native rămîn disponibile
  (deschise) la „Interval exact”, pentru date din afara benzii.
- **De ce:** cererea utilizatorului din 22.11.2026 — „aici la date vreau niște pickere rapide în
  formatul ca din poza 2”. Cîmpurile `input type="date"` se apasă greu pe telefon, iar intervalul cel
  mai frecvent (azi / ultimele 7 zile) cerea două selecții din calendar.
- **Sursa valorilor:** valorile sînt `yyyy-mm-dd`, aceeași formă folosită deja de
  `toIsoStartOfDay`/`toIsoEndOfDay`; zilele se construiesc în ora locală, ca să nu apară decalaje.
  Textele sînt etichete de interfață (fără date de business).
- **Fișiere:** `frontend/src/shared/ui/date-quick-picker.tsx` (nou),
  `frontend/src/modules/voice-requests/VoiceRequestsPanel.tsx`.
- **Backup:** build-ul anterior rămîne pe disc: `frontend/dist-next-20261122-151921`.
- **Verificare:** `tsc --noEmit` fără erori; `vite build` OK; bundle-ul live
  (`VoiceRequestsPanel-DF4bg2Qe.js`) conține „Primită în intervalul” (1), „30 zile” (1) și
  „Alege zilele intervalului” (1); `https://med.agentok.ro/cereri` → 200.

### 10. Fără umbră pe text (`MED-UX-053`)
- **Ce:** au fost eliminate cele patru clase `drop-shadow-[…]` de pe valorile KPI din Panou; singurele
  umbre de text din aplicație erau acolo (scanare pe `src/` și pe CSS: 0 `text-shadow`, 4
  `drop-shadow`).
- **De ce:** cererea utilizatorului din 22.11.2026 — „elimină și orice fel de umbră de la texte”.
- **Fișiere:** `frontend/src/app/DashboardPage.tsx`.
- **Verificare:** `grep -c drop-shadow src/app/DashboardPage.tsx` → 0; `tsc --noEmit` fără erori.

### 11. Statusul din Cereri — filtru compact, nu cîmp de formular (`MED-UX-054`)
- **Ce:** selectul de status stă pe un singur rînd cu eticheta, totalul și butonul „Resetează”;
  lățimea lui este `w-auto min-w-[9rem] max-w-[13rem]`, înălțime 44 px.
- **De ce:** cererea utilizatorului din 22.11.2026 — „zona de status ocupă prea mult din lățime pentru
  informațiile pe care le conține”.
- **Fișiere:** `frontend/src/modules/voice-requests/VoiceRequestsPanel.tsx`.
- **Verificare:** `tsc --noEmit` fără erori; `vite build` OK; deploy
  `dist-next-20261122-152911`, `https://med.agentok.ro/cereri` → 200.

### 12. Fără overflow orizontal la Programări → „Programare nouă” (`MED-UX-055`)
- **Ce:**
  1. toate containerele `grid` care aveau coloane doar pe breakpoint (`sm:/md:/lg:/xl:grid-cols-*`) au
     primit `grid-cols-1` (= `minmax(0,1fr)`), ca pistele să nu mai crească la `max-content`;
  2. în wizard, lista de medici are `overflow-x-hidden`, marcajul „Selectat” devine bifă pe mobil
     (textul rămîne de la `sm`), iar coloana `ID` din lista de pacienți este ascunsă sub `sm`;
  3. pastilele serviciilor selectate au `max-w-full truncate`, ca numele lungi să nu iasă din card.
- **De ce:** capturile utilizatorului din 22.11.2026 — cardurile ieșeau din ecran, iar după alegerea
  medicului informațiile depășeau marginea dreaptă.
- **Cauza:** un `grid` fără `grid-template-columns` are o pistă implicită `auto`, dimensionată la
  `max-content`; conținutul lat (nume de servicii, coloane fixe) împinge cardul peste viewport.
- **Fișiere:** 36 de fișiere din `frontend/src` (mechanic: `grid-cols-1`), plus
  `AppointmentsWizardPage.tsx` și `components/AppointmentServicesSelector.tsx`.
- **Backup:** `frontend/dist-next-20261122-152911`.
- **Verificare:** `tsc --noEmit` fără erori; `vite build` OK; bundle-ul live conține
  `overflow-x-hidden` (1) și `max-w-full truncate` (1); `https://med.agentok.ro/programari/nou_1`
  → 200.

### 13. „Nu am putut rezerva temporar intervalul” — contul de platformă era blocat de garda de rol (`MED-SAAS-001`)
- **Ce:** `AppointmentHoldsService.ensureUserCanHandleHolds` acceptă contul de platformă
  (`authContext.is_super_admin === true`), la fel ca `clinic-manager.middleware`; aceeași excepție a
  fost adăugată la `VoiceRequestsService.ensureUserCanHandleStatus`, care avea același defect ascuns.
  În wizard, mesajul de eroare spune acum motivul real pentru 403 și 400.
- **De ce:** în captura din 22.11.2026, 15:30, alegerea intervalului eșua cu un mesaj generic.
  Cauza: utilizatorul logat (`admin@agentok.ro`, `user_id 7`, `clinic_id 1`, rol `platforma`) impersona
  clinica 2 (Proctohelp); garda citea rolul din baza **pentru clinica impersonată**
  (`WHERE user_id = 7 AND clinic_id = 2`) → niciun rând → `403 Utilizatorul nu are drept de rezervare
  temporara`. Tokenul de impersonare are însă `user_role_label = administrator` și
  `is_super_admin = true`, iar restul rutelor de scriere îl tratau deja ca manager.
- **Dovadă:** `select user_id, clinic_id, email, user_role_label from users;` → `7|1|admin@agentok.ro|platforma`;
  niciun hold pentru `2026-11-27 19:45` în `appointment_holds` (cererea a fost refuzată înainte de scriere);
  diff-ul `dist` față de backupul de dinainte arată doar fișierele modificate de mine (fără regresii).
- **Fișiere:** `backend/src/modules/appointment-holds/services/appointment-holds.service.ts`,
  `backend/src/modules/voice-requests/services/voice-requests.service.ts`,
  `frontend/src/modules/appointments/AppointmentsWizardPage.tsx`.
- **Backup:** `/var/www/medreminder-app/backend/dist.bak-hold-20261122-153742`; frontend
  `dist-next-20261122-153340`.
- **Verificare:** `tsc --noEmit` fără erori (backend + frontend); `npm run build` OK; în `dist`-ul live
  `grep -c 'is_super_admin === true'` → 1 în ambele servicii; bundle-ul live conține mesajul
  „Contul curent nu poate rezerva intervale”; `https://med.agentok.ro/programari/nou_1` → 200.


### 14. Etichete plutitoare ?n ?Pacient nou? + date din CNP pe un r?nd (`MED-UX-055`, `MED-UX-056`)
- **Ce:** c?mpurile din cardul ?Pacient nou? (wizard Programare nou?, pasul Pacient) folosesc
  componenta nou? `FloatField` (eticheta st? ?n c?mp ?i urc? la focus/valoare, `hint` pe acela?i r?nd
  cu eticheta, ?n dreapta). Panoul cu trei casete ?Sex derivat / Data na?terii / V?rst?? a devenit un
  singur r?nd compact (`Sex | N?scut | V?rst?`).
- **De ce:** cererea utilizatorului din 22.11.2026: ?compacteaza aceaste informatii cu etichete float
  label. iar informatiia ex cpn pe acelasi rnd?.
- **Surs? valori:** etichetele s?nt cele existente ?n ecran (Nume pacient, CNP, Telefon, Ora?);
  datele derivate vin din `previewPatientDemographicsFromCnp` (parser CNP deja existent), nu s?nt
  valori noi inventate. ?n?l?imea c?mpului 52px ? ?inta de atingere 44px.
- **Fi?iere:** `frontend/src/shared/ui/float-field.tsx` (nou), `AppointmentsWizardPage.tsx`.
- **Verificare:** `tsc --noEmit` f?r? erori; `vite build` OK; bundle-ul live
  `AppointmentsWizardPage-*.js` con?ine ?13 cifre? (hint pe r?ndul etichetei CNP).

### 15. ?Status? prea aproape sub cardul de header (Cereri) (`MED-UX-057`)
- **Ce:** r?ndul de filtrare (Status + total + ?Reseteaz??) are `pt-10`/`pt-11` ?n panou ?i containerul
  con?inutului are `relative z-10 -mt-7`; butonul ?Reseteaz?? nu se mai rupe pe r?ndul al doilea.
- **De ce:** captura utilizatorului din 22.11.2026, 15:42 ? ?status este prea bagat sub cardul de
  header?; r?ndul de filtrare era t?iat de marginea cardului cu gradient.
- **Cauza:** `GradientHeader` este pozi?ionat (`relative isolate`), deci se picta peste con?inutul
  static suprapus cu `-mt-8`.
- **Fi?iere:** `frontend/src/modules/voice-requests/VoiceRequestsPage.tsx`,
  `modules/voice-requests/VoiceRequestsPanel.tsx`.
- **Verificare:** `tsc --noEmit` f?r? erori; `vite build` OK; `https://med.agentok.ro/cereri` ? 200.

### 16. Toate datele afi?ate au formatul `zz.ll.aaaa` (`MED-DATE-001`)
- **Ce:**
  1. toate format?rile `dateStyle: "medium" / "long"` (22 nov. 2026 / 22 noiembrie 2026) au devenit
     c?mpuri explicite `day: "2-digit", month: "2-digit", year: "numeric"` (+ `hour/minute` unde era
     ?i ora);
  2. etichetele de zi cu lun? scris? (`day: "numeric", month: "short"`) au devenit `zz.ll`, iar cele de
     lun?+an (`month: "long", year: "numeric"`) au devenit `ll.aaaa`;
  3. c?mpurile native `input type="date"` (Cereri ? ?Interval exact?, platform? ? ?Scadenta?) au fost
     ?nlocuite cu `RoDateField` / `RoDateInput` (masc? `zz.ll.aaaa`, valoare `yyyy-mm-dd` ?n stare),
     pentru c? `type="date"` afi?eaz? data ?n formatul local al browserului (ex. `11/22/2026` pe en-US);
  4. perioadele de facturare afi?ate brut (`2026-10-01 - 2026-10-31`) trec prin `formatRoDate`.
- **De ce:** cererea utilizatorului din 22.11.2026: ?toate datele (de tip data) din aplicatie trebuie
  sa fie zz.ll.yyyy?.
- **Fi?iere:** `shared/ui/float-field.tsx` (noi: `RoDateField`, `RoDateInput`, `formatRoDate`,
  `isoToRoDate`, `roDateToIso`), 18 fi?iere cu format?ri de dat?, plus
  `modules/invoices/FacturiPage.tsx`, `modules/superadmin/SuperAdminClinicPage.tsx`,
  `modules/superadmin/SuperAdminInvoicesPage.tsx`.
- **Verificare:** `node -e 'new Intl.DateTimeFormat("ro-RO",{day:"2-digit",month:"2-digit",year:"numeric"}).format(new Date("2026-11-22T10:00:00"))'`
  ? `22.11.2026`; `grep -r 'dateStyle: "medium"\|dateStyle: "long"' frontend/src` ? 0 rezultate;
  `tsc --noEmit` f?r? erori; `vite build` OK.

### 17. Facturile primite: card colapsat cu seria, data ?i valoarea (`MED-BILL-031`)
- **Ce:** ?n `/facturi`, fiecare factur? este un card colapsat cu **seria** (`FA-2026-00003`),
  **data emiterii** (`zz.ll.aaaa`) ?i **valoarea de plat?** (`gross_total` + moneda); la deschidere apar
  perioada facturat? ?i tabelul de servicii. Endpointul `/clinic-invoices` returneaz? acum
  `gross_total` ?i `currency` (erau deja ?n `clinic_invoices`, nu erau expuse).
- **De ce:** cererea utilizatorului din 22.11.2026, 15:48 + captura din pagina ?Facturi?.
- **Surs? valori:** `clinic_invoices.gross_total` / `currency`, verificate pe produc?ie:
  `select invoice_number, issue_date, gross_total, currency, status from clinic_invoices where clinic_id = 2`
  ? `FA-2026-00003 | 2026-11-01 | 248.12 | RON | issued`, `FA-2026-00001 | 2026-10-29 | 41.68 | RON | cancelled`.
- **Fi?iere:** `backend/src/modules/clinic-invoices/clinic-invoices.queries.ts`,
  `clinic-invoices.service.ts`, `frontend/src/modules/invoices/invoices.api.ts`,
  `modules/invoices/FacturiPage.tsx`.
- **Backup:** `/var/www/medreminder-app/backend/dist.bak-fe-20261122-155015`; frontend anterior
  `dist-next-20261122-153836` (symlink-ul se ?ntoarce cu `ln -sfn`).
- **Verificare:** `GET /clinic-invoices` pe aplica?ia live (token semnat cu `SESSION_SECRET` local):
  `200`, `invoices 2` ? `FA-2026-00003 2026-11-01 248.12 RON issued linii: 3`; bundle-ul live
  `FacturiPage-*.js` con?ine ?emis? la? ?i ?Perioada facturat??; `https://med.agentok.ro/` ? 200.

### 18. Consumul lunar: 3 casete pe r?nd, etichete ?Minute primite / Minute apelate? (`MED-BILL-032`)
- **Ce:** casetele din ?Consum luna aceasta? (pagina `/facturi`) stau c?te 3 pe r?nd
  (`grid-cols-3`), au l??ime/padding reduse, eticheta poate ocupa dou? r?nduri, iar unitatea se
  afi?eaz? pe r?ndul valorii doar c?nd nu se repet? ?n etichet?. Etichetele canalelor de voce din
  `CHANNEL_LABELS` devin ?Minute primite? ?i ?Minute apelate?.
- **De ce:** cererea utilizatorului din 22.11.2026, 15:56 + captura cu cele trei casete pe dou? r?nduri.
- **Surs? valori:** `clinic_usage_events.channel` / `quantity` / `unit` (acelea?i date ca ?nainte);
  etichetele s?nt doar text de afi?are, cantit??ile nu se schimb?.
- **Fi?iere:** `frontend/src/modules/invoices/FacturiPage.tsx`,
  `backend/src/modules/clinic-invoices/clinic-invoices.service.ts`.
- **Backup:** `/var/www/medreminder-app/backend/dist.bak-fe-20261122-155729`; frontend anterior
  `dist-next-20261122-155015`.
- **Verificare:** `GET /clinic-invoices` live ? `Minute primite | 145 minute`, `SMS | 83 segment`,
  `Minute apelate | 9.8 minute`; ?n `dist`-ul backend `grep -o 'Minute primite'` ? 1; bundle-ul live
  `FacturiPage-*.js` con?ine `grid-cols-3`; `https://med.agentok.ro/facturi` ? 200.

### 19. Fi?a pacientului ?i Zona medicului ? un singur punct de editare, filtre unice (`MED-UX-058/059/060`)
- **Ce:**
  1. fi?a pacientului: butonul mare ?Editeaz? fi?a? + cele dou? linkuri ?Editeaz? contextul medical /
     observa?iile? au devenit **un creion de 44?44** ?n col?ul cardului; r?ndurile de context medical nu
     mai stau ?n casete separate, ci ?n acela?i tip de r?nd ?etichet? ? valoare?; valorile lips? apar ca
     ??? discret;
  2. antetul pacientului nu mai repet? email/CNP (s?nt ?n fi??); ?Trimite SMS? ?i ?Reprogrameaz?? s?nt
     butoane-cu-iconi?? de 44?44 cu etichet? pentru cititoarele de ecran;
  3. Zona medicului: casetele A?teapt? / La cabinet / ?n consult / Finalizate **s?nt filtrul** (atingi
     caseta, lista se filtreaz?; a doua atingere revine la ?to?i?), iar controlul segmentat duplicat din
     antet a fost scos.
- **De ce:** captura utilizatorului din 22.11.2026, 16:00 (?editeaza fisa este exagerat?) + analiza
  paginilor managerului.
- **Fi?iere:** `frontend/src/modules/patients/components/PatientInfoCard.tsx`,
  `PatientHeader.tsx`, `PatientsFormPage.tsx`,
  `frontend/src/modules/doctor-workspace/DoctorWorkspacePage.tsx`.
- **Verificare:** `tsc --noEmit` f?r? erori; `vite build` OK; `https://med.agentok.ro/pacienti/127` ? 200.

### 20. Navigare grupat?, pagini duplicate scoase, ?inte corectate (`MED-UX-061/062`)
- **Ce:**
  1. meniul lateral nu mai afi?eaz? 16 intr?ri la acela?i nivel: r?m?n zilnicele (Acas?, Program?ri,
     Pacien?i), plus trei grupuri pliabile ? **Comunicare** (Cereri, Apeluri, Mesaje, Reveniri,
     R?spunsuri), **Bani** (Finan?e, Rapoarte, Facturi primite, Activitate loca?ii), **Configurare**
     (Echip?, Loca?ii, Template-uri, Specializ?ri, Set?ri). Grupul care con?ine pagina curent? se
     deschide singur; badge-ul de cereri noi apare ?i pe grupul pliat;
  2. ?Loca?ii? duce la administrare (`/setari/locatii`); analiza de 7 zile a devenit ?Activitate
     loca?ii? ?n grupul Bani; ?Specializ?ri? are intrare ?n meniu (?nainte doar din hub-ul Set?ri);
  3. ruta legacy `/programari/lista` + `modules/appointments/AppointmentsPage.tsx` (717 linii, f?r?
     niciun link c?tre ea, cu a doua copie a ecranului ?Cereri?) au fost **?terse**;
  4. linkul ?Programare nou?? din profilul medicului ducea la `/programari/nou` (rut? inexistent?) ?
     corectat la `/programari/nou_1`;
  5. Pacien?i: caseta ?Rat? reten?ie? a fost scoas? (nu ducea la nicio ac?iune), r?m?n 3 casete;
  6. Acas?: r?ndul ?0 documente de semnat? era **text fix**, nu date reale ? scos; fi?ierul mort
     `app/DashboardPage.tsx` (1.123 linii, neimportat) a fost ?ters.
- **De ce:** analiza flow-urilor de manager din 22.11.2026 (duplic?ri, informa?ii ?n loc gre?it).
- **Surs?:** rutele din `frontend/src/router/router.tsx`, meniul din `layouts/MainLayout.tsx`,
  linkul gre?it `modules/team/DoctorProfilePage.tsx`.
- **Fi?iere:** `frontend/src/layouts/MainLayout.tsx`, `router/router.tsx`,
  `modules/patients/PatientsMobilePage.tsx`, `app/AcasaPage.tsx`, `modules/team/DoctorProfilePage.tsx`;
  ?terse: `modules/appointments/AppointmentsPage.tsx`, `app/DashboardPage.tsx`.
- **Backup:** frontend anterior `dist-next-20261122-155729`; acum `dist-next-20261122-161451`.
- **Verificare:** `tsc --noEmit` f?r? erori; `vite build` OK; bundle-ul live con?ine ?Comunicare?,
  ?Configurare?, ?Activitate loca?ii?, ?Specializ?ri?; nu mai exist? bundle `AppointmentsPage-*`;
  17 rute de manager r?spund `200` (`/`, `/programari`, `/pacienti`, `/finante`, `/rapoarte`, `/cereri`,
  `/apeluri`, `/mesaje`, `/reveniri`, `/raspunsuri`, `/setari`, `/setari/locatii`, `/specializari`,
  `/locatii`, `/echipa`, `/facturi`, `/consultatii`).

### 21. Acas?: ?De f?cut acum? complet + ?Medicii cei mai ocupa?i? readuse (`MED-UX-063`)
- **Ce:** banda de ac?iuni se nume?te ?De f?cut acum? ?i are acum ?i **mesajele ?n coad?** (contorul
  apare ?i ca badge pe clopo?el); sub ?Alerte & activit??i? a revenit sec?iunea **?Medicii cei mai
  ocupa?i?**, cu num?rul de program?ri active de azi per medic ?i bar? de propor?ie, fiecare r?nd
  duc?nd la profilul medicului.
- **De ce:** cererea utilizatorului din 22.11.2026, 16:16 ? ?readuci 2 sec?iuni ?n Acas? (De f?cut
  acum, Medicii cei mai ocupa?i)?, dup? ce sec?iunile fuseser? scoase odat? cu pagina ?Panou? (D8).
- **Surs? valori:** program?rile de azi deja ?nc?rcate de Acas? (`/appointments` ?n fereastra zilei) ?
  ?cei mai ocupa?i? se calculeaz? local, f?r? nicio cerere nou?; mesajele ?n coad? vin din
  `/messages?message_status=?n coad?` (`total_count`), filtru care exista ?n API dar lipsea din tipul
  din frontend.
- **Fi?iere:** `frontend/src/app/AcasaPage.tsx`, `frontend/src/modules/messages/messages.types.ts`.
- **Verificare:** `tsc --noEmit` f?r? erori; `vite build` OK; bundle-ul live `AcasaPage-*.js` con?ine
  ?De f?cut acum?, ?mesaje ?n coad??, ?Medicii cei mai ocupa?i?; `https://med.agentok.ro/` ? 200.

### 22. Finan?e ?i Rapoarte ? o singur? zon?, dou? file (`MED-UX-064`)
- **Ce:** ?Rapoarte? nu mai are intrare separat? ?n meniu; este fila **?Activitate?** a zonei de bani,
  iar cele dou? ecrane au o bar? comun? de file (?Bani? / ?Activitate?).
- **De ce:** D4 din analiza din 22.11.2026 ? ambele ecrane ar?tau acelea?i cifre (?ncas?ri) ?n dou?
  locuri din meniu. Numele ?i structura datelor r?m?n neschimbate; se unific? doar punctul de intrare.
- **Fi?iere:** `frontend/src/modules/reports/finance-tab-bar.tsx` (nou),
  `modules/reports/FinantePage.tsx`, `modules/reports/RapoarteAnalizaPage.tsx`, `layouts/MainLayout.tsx`.
- **Verificare:** `tsc --noEmit` f?r? erori; `vite build` OK; ?n `dist` exist?
  `finance-tab-bar-*.js`; `/finante` ? 200, `/rapoarte` ? 200.

### 23. O singur? list? de ac?iuni pe fi?a pacientului (desktop) (`MED-UX-059`)
- **Ce:** pe fila ?Date pacient?, ac?iunile din antet (Programare rapid? / SMS / Reprogrameaz?) se ascund
  pe desktop (`lg:hidden`), unde exist? deja cardul ?Ac?iuni rapide?; pe mobil antetul r?m?ne singura
  surs?. Pe celelalte file antetul ??i p?streaz? ac?iunile.
- **De ce:** M5 din analiz? ? pe desktop acelea?i trei ac?iuni ap?reau de dou? ori pe ecran.
- **Fi?iere:** `modules/patients/components/PatientHeader.tsx`, `modules/patients/PatientsFormPage.tsx`.
- **Verificare:** `tsc --noEmit` f?r? erori; `https://med.agentok.ro/pacienti/127` ? 200.

### 24. ?Ultima vizit?? ar?ta 1911 ?n loc de 19.11 (`MED-DATE-001`)
- **Ce:** ?n lista de pacien?i, eticheta relativ? a ultimei vizite p?streaz? punctul: ?19.11?, ?18.11?,
  ?13.11? (azi/ieri r?m?n cuvinte).
- **De ce:** captura utilizatorului din 22.11.2026, 16:25 (?sub ultima vizita scrie 1911?).
- **Cauza:** regresie introdus? la trecerea pe luni numerice (intrarea 16): `relativeDayLabel` apela
  `dayMonth.format(date).replace(".", "")`, scris c?nd luna era text (?21 oct.? ? ?21 oct?). Cu luna
  numeric? (?19.11?) acela?i `replace` elimina primul punct ? ?1911?.
- **Fi?iere:** `frontend/src/modules/patients/PatientsMobilePage.tsx` (functia `relativeDayLabel`).
- **Verificare:** `tsc --noEmit` f?r? erori; `vite build` OK; ?n bundle-ul live `PatientsPage-*.js`
  num?rul de apari?ii `replace(".", "")` este **0**; `node -e 'Intl.DateTimeFormat("ro-RO",{day:"2-digit",month:"2-digit"}).format(new Date("2026-11-19T10:00:00"))'`
  ? `19.11`; `https://med.agentok.ro/pacienti` ? 200.

### 25. Set?ri: carduri f?r? descriere ?i f?r? r?ndul de ajutor (`MED-UX-065`)
- **Ce:** ?n hub-ul Set?ri (`/setari`) a fost scos cardul introductiv (?Configurare / Set?rile clinicii /
  Aici se configureaz??? + caseta ?Sfat?), care repeta titlul paginii, iar fiecare sec?iune de sub el are
  acum **doar iconi??, titlu ?i s?geat?** ? descrierea ?i r?ndul de ajutor (ex. ?Disponibilitatea real?
  folosit? ?n agend??) au fost eliminate. Acela?i tratament la cardul ?Platforma: toate clinicile?.
- **De ce:** cererea utilizatorului din 22.11.2026, 16:29 ?i captura la 768px ? lista de set?ri ocupa
  dou? ecrane din cauza textelor repetate.
- **Fi?iere:** `frontend/src/modules/settings/SettingsHubPage.tsx`.
- **Verificare:** `tsc --noEmit` f?r? erori; `vite build` OK; ?n `SettingsHubPage-*.js` din `dist`
  num?rul de apari?ii pentru textele de descriere/hint este **0**, titlul ?Medici si program? este
  prezent; `https://med.agentok.ro/setari` ? 200.

### 26. F?r? umbre pe text, ?n toat? aplica?ia (`MED-UX-067`)
- **Ce:** au fost scoase toate utilitarele de umbr? care ?nso?eau textul ?i suprafe?ele lui:
  `shadow-sm/md/lg/xl/2xl`, `shadow-[...]`, `shadow-panel`, `shadow-glass` ? din componente (99 de
  apari?ii, 48 de fi?iere) ?i din `globals.css` (`.panel`, `.panel-subtle`, `.button-primary`). Au r?mas
  doar umbrele **interioare** (`shadow-[inset_...]`), care s?nt de fapt contururi de selec?ie.
- **De ce:** cererea utilizatorului din 22.11.2026, 16:31 (?elimin? umbrele la toate textele de pe
  toate paginile?), dup? ce fuseser? scoase doar cele de pe valorile KPI.
- **Fi?iere:** 48 de fi?iere din `frontend/src` (mecanic, aceea?i regul?) + `frontend/src/app/globals.css`.
  Dup? editarea ?n bloc, cele 39 de fi?iere afectate au fost reformatate cu
  `npx prettier@3.3.3 --write --print-width 120` ca s? r?m?n? lizibile.
- **Verificare:** `tsc --noEmit` f?r? erori; `vite build` OK; ?n CSS-ul live `grep -c "shadow-panel"`
  ? **0**; ?n bundle-uri r?m?n doar `shadow-[inset_...]`.

### 27. Taburile fi?ei pacientului pe 2 r?nduri, f?r? derulare orizontal? (`MED-UX-066`)
- **Ce:** bara de taburi a fi?ei pacientului nu mai deruleaz? lateral: pe mobil st? c?te **3 pe r?nd**
  (2 r?nduri pentru cele 6 sec?iuni), fiecare tab cu iconi?a deasupra ?i eticheta pe maximum 2 r?nduri;
  de la `lg` revine pe un singur r?nd.
- **De ce:** cererea utilizatorului din 22.11.2026, 16:33 ?i captura cu ?Servicii &? t?iat la margine.
- **Fi?iere:** `frontend/src/modules/patients/PatientsFormPage.tsx`.
- **Verificare:** `tsc --noEmit` f?r? erori; ?n bundle-ul live `PatientsFormPage-*.js` exist?
  `grid-cols-3 gap-1.5 lg:flex` ?i `line-clamp-2 lg:line-clamp-none`; `/pacienti/127` ? 200.

### 28. Telefonul st? pe r?ndul numelui ?n antetul fi?ei (`MED-UX-066`)
- **Ce:** telefonul a trecut pe acela?i r?nd cu numele ?i badge-ul de status, iar al doilea r?nd a
  disp?rut; pastila de v?rst?/ora? se afi?eaz? doar c?nd are valoare (?nainte ap?rea o pastil? goal?).
- **De ce:** cererea utilizatorului din 22.11.2026, 16:35 (?aici mu?i telefonul ?n dreptul numelui?).
- **Fi?iere:** `frontend/src/modules/patients/components/PatientHeader.tsx`.
- **Verificare:** `tsc --noEmit` f?r? erori; `vite build` OK; `https://med.agentok.ro/pacienti/127` ? 200.

### 29. Greut??i de font 400/500 ?i f?r? nici un efect de blur (`MED-UA-068`)
- **Ce:**
  1. toate greut??ile de font peste 500 au fost reduse: `font-semibold` (1044 apari?ii), `font-bold` (31),
     `font-extrabold` (19) ? `font-medium` (500); ?n CSS, `font-weight: 600/650/700` ? `500` (36 de
     declara?ii, inclusiv tema de platform? ?i pagina public? de link), iar ?n `@layer base` titlurile,
     `b`, `strong` ?i `th` primesc 500 (implicitul browserului era 700);
  2. blurul a fost scos complet: 35 de utilitare `backdrop-blur*` din componente (19 fi?iere) plus cele 7
     declara?ii `backdrop-filter: blur(...)` din CSS; suprafe?ele translucide care aveau blur
     (`bg-white/72`, `/95` etc.) au devenit albe, ca textul s? stea pe fundal solid;
  3. dimensiunile de font frac?ionare (`text-[12.5px]` ? 75 de apari?ii) ?i cele dependente de `vw`
     (`text-[clamp(10px,3.2vw,12px)]` ? 50 de apari?ii) au fost rotunjite la pixeli ?ntregi: la DPR 1
     un font de 12,5px se randeaz? sub-pixel ?i arat? ??necat".
- **De ce:** cererile utilizatorului din 22.11.2026, 16:31 ?i 16:39 (?nu ai eliminat efectul de blur de
  la texte? / ?font weight trebuie s? fie maxim 400 ?i bold 500?).
- **Fi?iere:** 90 de fi?iere `.tsx/.ts` din `frontend/src`, `app/globals.css`,
  `modules/superadmin/superadmin-theme.css`, `modules/patient-link/patient-link*.css`.
- **Verificare:** `tsc --noEmit` f?r? erori; `vite build` OK; ?n CSS-ul live `backdrop-filter:` ? **0**,
  `font-weight: 600+` ? **0**, iar ?n bundle-uri `text-[N.5px]` ?i `clamp(` ? **0**;
  `https://med.agentok.ro/pacienti/123` ? 200.

### 30. Bara de jos: num?rul de cereri ?n col?ul icoanei (`MED-UX-069`)
- **Ce:** ?n navigarea de jos, pastila ro?ie cu num?rul de cereri st? acum ?n **col?ul dreapta-sus al
  icoanei** (ca o notificare), nu sub eticheta ?Cereri?; tabul nu mai e ?mpins pe un al treilea r?nd.
- **De ce:** cererea utilizatorului din 22.11.2026, 16:45 ?i captura cu ?6? sub textul ?Cereri?.
- **Fi?iere:** `frontend/src/layouts/MainLayout.tsx` (`CereriBadgeDot`).
- **Verificare:** `tsc --noEmit` f?r? erori; ?n bundle-ul live exist? `absolute -right-2.5 -top-1.5`;
  `https://med.agentok.ro/` ? 200, `/cereri` ? 200.

### 31. Cardurile nu mai stau ascunse sub antetul cu gradient (`MED-UX-070`)
- **Ce:** toate containerele care se suprapun peste antet cu margine negativ? (`-mt-6 ? -mt-12`) au primit
  `relative z-10`, deci se deseneaz? **peste** cardul cu gradient, nu sub el. Corectate 9 containere din:
  Acas?, Pacien?i, Program?ri (recep?ie), Documente, Finan?e, Loca?ii, Echip? (list? + profil medic),
  Programul medicului. Pagina ?Cereri? era deja corectat?.
- **De ce:** captura utilizatorului din 22.11.2026, 16:54 ? primele dou? casete KPI de pe Acas? erau
  t?iate pe jum?tate sub antet.
- **Cauza:** `GradientHeader` are `relative isolate` (este pozi?ionat), deci se picteaz? peste fra?ii
  statici, chiar dac? ace?tia au margine negativ?. `z-10` pe containerul de con?inut ?l ridic? deasupra.
- **Fi?iere:** `app/AcasaPage.tsx`, `modules/patients/PatientsMobilePage.tsx`,
  `modules/reception/ProgramariMobilePage.tsx`, `modules/consents/DocumentePage.tsx`,
  `modules/reports/FinantePage.tsx`, `modules/reports/LocatiiPage.tsx`, `modules/team/MediciPage.tsx`,
  `modules/team/DoctorProfilePage.tsx`, `modules/team/DoctorWeekProgramPage.tsx`.
- **Verificare:** `tsc --noEmit` f?r? erori; `vite build` OK; ?n `dist` cele 10 bundle-uri de pagin? con?in
  `relative z-10 -mt-` (`AcasaPage`, `PatientsPage`, `ProgramariPage`, `DocumentePage`, `FinantePage`,
  `LocatiiPage`, `MediciPage`, `DoctorProfilePage`, `DoctorWeekProgramPage`, `VoiceRequestsPage`);
  rutele `/`, `/pacienti`, `/echipa`, `/documente`, `/finante`, `/locatii`, `/programari`, `/cereri`,
  `/rapoarte` ? 200.

### 32. Meniul managerului, ordonat dupa cit de des are nevoie de el (`MED-UX-071/072`)
- **Ce:**
  1. „Locatii”, „Echipa” si „Specializari” au fost scoase din meniul principal - sint configurare si se
     deschid din Setari (hub-ul le are deja: Medici si program, Locatii, Specializari);
  2. zilnicul sta fara titlu, sus: **Acasa - Programari - Pacienti - Cereri - Finante**;
  3. grupurile pliabile s-au reordonat pe frecventa: **Comunicare** (Apeluri, Mesaje, Reveniri,
     Raspunsuri) - **Analiza** (Rapoarte, Activitate locatii) - **Administrare** (Facturi primite,
     Template-uri, Setari); administrarea este ultima si inchisa implicit;
  4. pe Acasa, banda „De facut acum” include si **cererile din apeluri**, cu acelasi contor ca badge-ul.
- **De ce:** cererile utilizatorului din 22.11.2026, 16:57 si 17:00.
- **Fisiere:** `frontend/src/layouts/MainLayout.tsx`, `frontend/src/app/AcasaPage.tsx`.
- **Verificare:** `tsc --noEmit` fara erori; bundle-ul live contine grupurile „Comunicare”, „Analiza”,
  „Administrare” si chip-ul „cereri din apeluri”; rutele `/`, `/cereri`, `/finante`, `/setari`,
  `/echipa`, `/specializari`, `/setari/locatii` -> 200.

### 33. Acasa: aceleasi patru cifre, pe Zi / Saptamina / Luna (`MED-UX-073`)
- **Ce:** antetul paginii Acasa are acum selectorul din agenda („Zi | Saptamina | Luna”, implicit **Zi**),
  iar casetele Programari / Pacienti / Incasari / Rata prezenta se recalculeaza pentru perioada aleasa,
  cu variatia fata de perioada anterioara. Rindul separat de cifre lunare a fost scos (repitea ce arata
  fila „Luna”).
- **De ce:** cererea utilizatorului din 22.11.2026, 17:02, cu exemplul de stil din pagina Programari.
- **Sursa valorilor:** `GET /reports/overview` pentru intervalul ales (Zi = azi, Saptamina = ultimele 7
  zile, Luna = luna curenta) - acelasi agregat SQL folosit de rapoarte; `totals.programari`,
  `totals.pacienti`, `totals.incasari` si `occupancy.onorate/total`.
- **Fisiere:** `frontend/src/app/AcasaPage.tsx`.
- **Backup:** frontend anterior `dist-next-20261122-165941`; acum `dist-next-20261122-170302`.
- **Verificare:** `tsc --noEmit` fara erori; `vite build` OK; bundle-ul live `AcasaPage-*.js` contine
  „Saptamina”, `useState("zi")` si cheia `acasa-perioada`; „Programari luna” (rindul vechi) -> 0;
  `https://med.agentok.ro/` -> 200.

### 34. Continutul incepe sub antet, fara suprapunere (Acasa + agenda) (`MED-UX-074`)
- **Ce:** `GradientHeader` are acum modul `tight` (fara spatiul de 56px pentru cardul suprapus), iar pe
  **Acasa** si pe **Programari (agenda)** continutul nu mai este tras in sus cu margine negativa: porneste
  la 12px sub antet. Ribbonul cu zile (LU 16 ... DU 22) si selectorul Zi/Saptamina/Luna se vad complet.
- **De ce:** cererea utilizatorului din 22.11.2026, 17:04 („muta sectiunea cu programarile mai jos, sa pot
  vedea si zilele de ales”).
- **Cauza:** containerele aveau `-mt-8` / `-mt-9`, ca sa se suprapuna peste cardul cu gradient; primul rind
  de continut statea peste banda verde.
- **Fisiere:** `frontend/src/shared/ui/mobile-kit.tsx` (proprietatea `tight`),
  `frontend/src/app/AcasaPage.tsx`, `frontend/src/modules/reception/ProgramariMobilePage.tsx`.
- **Verificare:** `tsc --noEmit` fara erori; `vite build` OK; in bundle-urile live nu mai exista
  `relative z-10 -mt-` pe Acasa si agenda, iar `AcasaPage-*.js` contine `relative z-10 mt-3`;
  `/` si `/programari` -> 200.

### 35. Acasa: navigare pe zi / saptamina / luna, ca in agenda (`MED-UX-076`)
- **Ce:** antetul paginii Acasa are acum exact controlul din agenda: pastilele **Zi | Saptamina | Luna**,
  **sageti** pentru perioada anterioara/urmatoare, rindul cu data de referinta si numarul de programari,
  plus **banda de 7 zile** (luni - duminica) cind este selectata ziua. Casetele KPI se calculeaza pentru
  intervalul ales: zi = ziua selectata, saptamina = luni-duminica din saptamina ei, luna = luna calendaristica.
- **De ce:** cererea utilizatorului din 22.11.2026, 17:12 („aici inca nu pot muta ziua, saptamina sau luna
  exact cum ti-am trimis poza”).
- **Sursa valorilor:** `GET /reports/overview` pe intervalul calculat din ziua de referinta.
- **Fisiere:** `frontend/src/app/AcasaPage.tsx`.
- **Backup:** frontend anterior `dist-next-20261122-170559`; acum `dist-next-20261122-171525`.
- **Verificare:** `tsc --noEmit` fara erori; `vite build` OK; bundle-ul live `AcasaPage-*.js` contine
  „Perioada anterioara” (sageti) si `grid-cols-7 gap-1` (banda de zile); `https://med.agentok.ro/` -> 200.

### 36. Locatii: actiunile pe un singur rind (`MED-UX-075`)
- **Ce:** butoanele Editeaza / Dezactiveaza / Sterge stau pe un singur rind (butoane compacte de 36px,
  fara `flex-wrap`); „Specializari si servicii” a devenit buton-cu-iconita (36x36, cu eticheta pentru
  cititoarele de ecran) ca sa incapa totul intr-un rind. Textele au primit diacritice.
- **De ce:** captura utilizatorului din 22.11.2026, 17:12 - „Sterge” cadea pe al doilea rind.
- **Fisiere:** `frontend/src/modules/clinic-locations/ClinicLocationsPage.tsx`.
- **Verificare:** `tsc --noEmit` fara erori; in bundle-ul live `ClinicLocationsPage-*.js` exista
  `flex flex-nowrap items-center gap-1.5`; `https://med.agentok.ro/setari/locatii` -> 200.

### 37. Spatii corecte in antetul de pe Acasa (`MED-UX-077`)
- **Ce:** antetul cu navigare pe perioade primeste ritm vertical consecvent: 16px intre pastile+sageti si
  rindul cu data, 12px pana la banda de zile si 28px pana la marginea de jos a cardului cu gradient (inainte
  24px, banda statea lipita de curba). Zilele din banda au acum 52px inaltime (tinta de atingere) si
  gap de 6px intre ele; numarul zilei a crescut la 15px.
- **De ce:** captura utilizatorului din 22.11.2026, 17:18 („nu respecta usability ca si spatiere”).
- **Fisiere:** `frontend/src/shared/ui/mobile-kit.tsx` (modul `tight`: `pb-7`),
  `frontend/src/app/AcasaPage.tsx`.
- **Verificare:** `tsc --noEmit` fara erori; `vite build` OK; in `dist` exista `pb-7` in `mobile-kit-*.js`
  si clasa `.pb-7` in CSS; `AcasaPage-*.js` contine `min-h-[52px] flex-col items-center` si
  `mt-3 grid grid-cols-7 gap-1.5`; `https://med.agentok.ro/` -> 200.

### 38. Medici fara coloanele Status/Actualizat; programul medicului cu salvare jos si back mic (`MED-UX-078`)
- **Ce:**
  1. in tabelul din **Medici** (`/doctori`) au fost scoase coloanele **Status** si **Actualizat**; rindul are
     acum doar medicul, specializarea si cele doua actiuni - **Program** si **Editeaza**;
  2. in **Programul medicului** (`/doctori/:id/program`) butonul mare „Salveaza toate modificarile” a fost
     mutat din antet intr-o **bara lipita jos** (sticky `bottom-20`, deasupra navigarii de mobil; `bottom-3`
     pe desktop), cu buton pe toata latimea si inaltime de 48px; textul „N zile modificate local” a trecut
     linga el;
  3. „Inapoi la doctori” a devenit un **buton mic cu sageata** in stinga sus a antetului (36x36, cu eticheta
     pentru cititoarele de ecran).
- **De ce:** cererile utilizatorului din 22.11.2026, 17:25 (capturile cu tabelul de medici si cu pagina
  de program).
- **Fisiere:** `frontend/src/modules/doctors/DoctorsPage.tsx`,
  `frontend/src/modules/doctor-schedules/DoctorSchedulePage.tsx`.
- **Backup:** frontend anterior `dist-next-20261122-171926`; acum `dist-next-20261122-172704`.
- **Verificare:** `tsc --noEmit` fara erori; `vite build` OK; in bundle-urile live nu mai exista `>Status<`
  si `>Actualizat<` in tabelul de medici, iar `DoctorSchedulePage-*.js` contine `sticky bottom-20 z-20`;
  `/doctori` si `/doctori/1/program` -> 200.

### 39. Filtrul Zi / Saptamina / Luna ajunge si in Finante (`MED-UX-079`)
- **Ce:** antetul paginii **Finante** primeste aceeasi navigare pe perioade ca Acasa: controlul segmentat
  **Zi / Saptamina / Luna** (implicit **Luna**) plus doua butoane-sageata de 32px („Perioada anterioara” /
  „Perioada urmatoare”) linga el. Pastila de locatie ramane pe rindul de sus, pe toata latimea. Selectorul
  vechi de perioada (Azi / Ultimele 7 zile / Luna aceasta / Luna trecuta) a fost eliminat.
- **Cum functioneaza:** `periodWindow(mode, ancora)` calculeaza intervalul curent si eticheta afisata in
  antet, `shiftAncora(mode, ancora, ±1)` muta ziua de referinta (o zi, o saptamina sau o luna);
  „perioada anterioara” pentru comparatie devine automat intervalul de aceeasi lungime dinaintea celui
  afisat, deci variatiile din KPI si din tablouri rămîn corecte pentru orice perioada aleasa.
- **De ce:** cererea utilizatorului din 22.11.2026, 17:30 - „vreau si aici aceasta filtrare exact asa”.
- **Fisiere:** `frontend/src/modules/reports/FinantePage.tsx`.
- **Backup:** frontend anterior `dist-next-20261122-172704`; acum `dist-next-20261122-173612`.
- **Verificare:** `tsc --noEmit` fara erori; `vite build` OK; bundle-ul live `FinantePage-D-H8Sgef.js`
  contine „Saptamina” (segmentat), „Perioada anterioara” (sageata) si `useState("luna")`;
  `https://med.agentok.ro/finante` -> 200.
### 40. Selector de locatie/perioada cu lista aplicatiei, nu meniul browserului (`MED-UX-080`)
- **Ce:** pastilele din antetul cardului cu gradient care ascundeau un `<select>` nativ au fost
  inlocuite cu `HeaderSelect` (in `mobile-kit`): buton-pastila cu iconita, eticheta si sageata, iar
  lista de optiuni este desenata de aplicatie - card alb rotunjit (16px), fara umbre, rinduri de
  40px, bifa pe valoarea activa, pozitionat sub pastila. Se inchide la click in afara, la Escape, la
  derulare si la redimensionare.
- **De ce:** captura utilizatorului din 22.11.2026, 17:44 - meniul nativ (albastru, cu colturi
  drepte) aparea peste card si nu avea legatura grafica cu restul paginii.
- **Unde:** **Finante** (locația) si **Rapoarte & Analiza** (perioada + locația).
- **Fisiere:** `frontend/src/shared/ui/mobile-kit.tsx`, `frontend/src/modules/reports/FinantePage.tsx`,
  `frontend/src/modules/reports/RapoarteAnalizaPage.tsx`.
- **Verificare:** `tsc --noEmit` fara erori; `vite build` OK; in bundle-ul live `mobile-kit-*.js`
  exista `aria-haspopup` si lista de 40px, iar `FinantePage-*.js` nu mai contine `opacity-0`
  (selectul ascuns); `https://med.agentok.ro/finante` si `/rapoarte` -> 200.

### 41. Navigarea pe perioade, intr-o singura componenta: Acasa, Finante si Cereri (`MED-UX-081`)
- **Ce:**
  1. componenta comuna `PeriodNav` (`shared/ui/period-nav.tsx`) cu segmentat **Zi / Saptamina / Luna**,
     doua sageti de 36px care muta ziua de referinta, rindul cu perioada afisata (si numarul din
     dreapta) si banda celor 7 zile, afisata doar pe „Zi”; aceeasi componenta este folosita acum de
     **Acasa**, **Finante** si **Cereri**, deci arata si se comporta identic;
  2. **Cereri** primeste filtrarea pe perioada in antet (implicit **Zi**), care stabileste
     `created_from` / `created_to` pentru lista de cereri; in locul vechilor campuri de data din panou
     a ramas o pastila **„Toate zilele”** care scoate filtrul de data fara sa piarda statusul, iar
     rindul arata „Primite: <perioada>”;
  3. antetul paginii Cereri primeste numele clinicii (ca pe Acasa / Finante).
- **De ce:** cererea utilizatorului din 22.11.2026, 17:37 - „vreau asta sa arata asa si pe cereri”.
- **Fisiere:** `frontend/src/shared/ui/period-nav.tsx` (nou),
  `frontend/src/modules/voice-requests/VoiceRequestsPage.tsx`,
  `frontend/src/modules/voice-requests/VoiceRequestsPanel.tsx`,
  `frontend/src/modules/reports/FinantePage.tsx`, `frontend/src/app/AcasaPage.tsx`.
- **Backup:** frontend anterior `dist-next-20261122-173612`; acum `dist-next-20261122-174656`.
- **Verificare:** `tsc --noEmit` fara erori; `vite build` OK; chunk-ul comun `period-nav-CCWMs_kn.js`
  este incarcat de `AcasaPage-*.js`, `FinantePage-*.js` si `VoiceRequestsPage-*.js` si contine
  `grid-cols-7` + „Saptamina”; in `VoiceRequestsPage-*.js` exista „Toate zilele”;
  `/`, `/finante`, `/cereri`, `/rapoarte` -> 200.
### 42. Lista selectorului din antet iese deasupra sectiunilor de sub ea (`MED-UX-083`)
- **Ce:** lista deschisa de `HeaderSelect` este randata acum printr-un portal in `document.body`
  (`z-[80]`), nu in interiorul cardului cu gradient. Cardul antetului are `isolate`, deci forma un
  context de stivuire propriu: oricat de mare ar fi `z-index`-ul listei inauntru, prima sectiune de
  sub antet (`relative z-10`) se desena peste ea.
- **De ce:** captura utilizatorului din 22.11.2026, 17:48 - lista „Toate locațiile” aparea sub
  „ÎNCASĂRI TOTALE”.
- **Fisiere:** `frontend/src/shared/ui/mobile-kit.tsx`.
- **Backup:** frontend anterior `dist-next-20261122-174656`; acum `dist-next-20261122-174936`.
- **Verificare:** `tsc --noEmit` fara erori; `vite build` OK; `mobile-kit-C4BQgO6s.js` contine
  `createPortal` si `z-[80]`, iar in CSS exista regula `.z-\[80\]`; `/`, `/finante`, `/cereri`,
  `/rapoarte` -> 200.
### 43. Toate selectoarele din aplicatie folosesc lista desenata de aplicatie (`MED-UX-084`)
- **Ce:** componenta `Select` (`shared/ui/select.tsx`) a inlocuit toate cele 33 de `<select>` native
  din aplicatie (23 de fisiere). Pastreaza stilul butonului primit prin `className` (`input-base`,
  `sa-select`, pastile din filtre), afiseaza eticheta aleasa si o sageata, iar lista se deschide sub
  buton (sau deasupra, daca nu incape), cu rinduri de 40px, bifa pe valoarea activa si fara umbre.
  Pentru tema inchisa de superadmin exista `tone="dark"`. Logica de pozitionare/portal/inchidere este
  comuna cu `HeaderSelect`, ca sa nu existe doua implementari.
- **Unde:** cereri (status), programul medicului (4), pacienti (sortare, grupa sanguina), receptie (3),
  control/urmatoarea programare, wizard programare, program saptaminal medic, profil medic (perioada),
  SMS (3), setari clinica (canal), template-uri mesaje, formular medic (specializare, activ, CAS),
  superadmin (6 ecrane).
- **Formulare react-hook-form:** cele legate prin `{...register(...)}` au trecut pe `Controller`, ca
  validarea si trimiterea formularului sa ramana identice.
- **De ce:** cererea utilizatorului din 22.11.2026, 17:52 - „cauta si celelalte dropdown din aplicatie
  si aplica aceeasi grafica”.
- **Fisiere:** `frontend/src/shared/ui/select.tsx` (nou), `frontend/src/shared/ui/mobile-kit.tsx` si
  23 de ecrane din `frontend/src/modules/**`.
- **Verificare:** `tsc --noEmit` fara erori; `vite build` OK; in bundle-urile live nu mai exista niciun
  `<select`; chunk-ul comun `select-HQQh3S3I.js` este incarcat de toate paginile atinse; toate rutele
  verificate (/, /finante, /cereri, /programari, /pacienti, /doctori, /setari, /rapoarte) -> 200.

### 44. Anteturile cu gradient se termina la limita continutului (`MED-UX-085`)
- **Ce:** `GradientHeader` primeste varianta `overlap` (`pb-11`), iar varianta implicita scade de la
  `pb-14 lg:pb-16` la `pb-9 lg:pb-10`. Ecranele cu card suprapus (Finante, Rapoarte, Cereri, profil
  medic, program saptaminal, Documente, Locatii) folosesc `overlap` si trag continutul cu `-mt-6` in
  loc de `-mt-7…-mt-10`, deci ramin ~20px de curba sub ultimul rind, nu un gol de 40-50px.
- **De ce:** captura utilizatorului din 22.11.2026, 17:50 - „redu inaltimea acestor carduri la limita
  continutului cu spatierea necesara”.
- **Fisiere:** `frontend/src/shared/ui/mobile-kit.tsx`, `frontend/src/modules/reports/FinantePage.tsx`,
  `frontend/src/modules/reports/RapoarteAnalizaPage.tsx`, `frontend/src/modules/reports/LocatiiPage.tsx`,
  `frontend/src/modules/voice-requests/VoiceRequestsPage.tsx`,
  `frontend/src/modules/team/DoctorProfilePage.tsx`,
  `frontend/src/modules/team/DoctorWeekProgramPage.tsx`,
  `frontend/src/modules/consents/DocumentePage.tsx`.
- **Backup:** frontend anterior `dist-next-20261122-174936`; acum `dist-next-20261122-175859`.
- **Verificare:** `tsc --noEmit` fara erori; `vite build` OK; in CSS exista `pb-11`; rutele atinse -> 200.
### 45. Filele „Bani / Activitate” nu mai stau ascunse sub primul card (`MED-UX-086`)
- **Ce:** pe **Finante** si **Rapoarte**, `FinanceTabBar` statea intre antet si primul card, iar cardul
  era tras in sus cu `-mt-6` peste gradient — asa ca fila activa (pastila inchisa) raminea pe jumatate
  ascunsa sub card. Acum cele doua ecrane nu mai folosesc varianta `overlap` a antetului, iar continutul
  incepe normal (`mt-3`) dupa file: antetul se termina la limita continutului, filele sint vizibile
  intregi, iar cardul „Incasari totale” vine imediat sub ele.
- **De ce:** captura utilizatorului din 22.11.2026, 18:04 - „sub incasari totale se ascunde ceva”.
- **Fisiere:** `frontend/src/modules/reports/FinantePage.tsx`,
  `frontend/src/modules/reports/RapoarteAnalizaPage.tsx`.
- **Backup:** frontend anterior `dist-next-20261122-175859`; acum `dist-next-20261122-180601`.
- **Verificare:** `tsc --noEmit` fara erori; `vite build` OK; in bundle-urile live `FinantePage-*.js`
  si `ReportsPage-*.js` nu mai exista `-mt-6` si nici varianta `pb-11`; `/finante` si `/rapoarte` -> 200.
### 46. Rapoarte: cele trei cifre stau pe un singur rind (`MED-UX-087`)
- **Ce:** cardurile **Programări / Pacienți unici / Încasări** din tabul „General” stau acum pe un
  singur rind si pe telefon (`grid grid-cols-3`), nu doar pe desktop. Cardul devine vertical pe ecran
  mic (iconita deasupra, valoarea la 20px, 26px pe desktop), iar variatia fata de perioada anterioara
  se rezuma la „+12%” pe telefon si se scrie intreaga doar pe desktop - altfel nu incapea in 100px.
  Scheletul de incarcare a fost aliniat la aceeasi grila (3 pastile).
- **De ce:** captura utilizatorului din 22.11.2026, 18:07 - „fa 3 carduri pe acelasi rand”.
- **Fisiere:** `frontend/src/modules/reports/RapoarteAnalizaPage.tsx`.
- **Verificare:** `tsc --noEmit` fara erori; `vite build` OK; in `ReportsPage-*.js` exista
  `grid grid-cols-3 gap-2`; `/rapoarte` -> 200.

### 47. Chip-urile din Finante deschid lista de valori pe care filtrezi (`MED-UX-088`)
- **Ce:** chip-urile **Pe medic / Pe specialitate / Pe locatie / Metoda plata** nu mai sînt doar file:
  fiecare deschide lista valorilor lui (medicii, specialitatile, locatiile sau metodele de plata care
  apar in perioada afisata), cu primul element „Toti/Toate”. Alegerea unei valori schimba gruparea si
  filtreaza tabelul la acea valoare; chip-ul afiseaza atunci valoarea aleasa (ex. „Dr. Popescu”), iar
  tabelul, graficul de bare si exportul CSV folosesc lista filtrata. Lista este cea comuna
  (`SelectPopup`), deci arata ca toate celelalte selectoare.
- **De ce:** cererea utilizatorului din 22.11.2026, 18:11 - „aceste chip-uri din partea de jos ar
  trebui sa deschida cate un dropdown specific”; varianta aleasa: fiecare chip isi deschide lista, iar
  implicit se vad toate rindurile.
- **Fisiere:** `frontend/src/modules/reports/FinantePage.tsx`.
- **Backup:** frontend anterior `dist-next-20261122-180601`; acum `dist-next-20261122-181448`.
- **Verificare:** `tsc --noEmit` fara erori; `vite build` OK; in `FinantePage-*.js` exista „Toate
  metodele”, „Toate specialitatile” si cheia `filtre`; `/finante` -> 200.
### 48. Fontul minim afisat urca la 14px, cu greutate 400 (`MED-UX-089`)
- **Ce:** toate dimensiunile de text sub 14px din aplicatie au fost ridicate la **14px**, iar textul
  care era ingrosat (`font-medium`) in aceleasi locuri a trecut la **400** (`font-normal`): 633 de
  linii in 63 de fisiere (`text-[8px]…text-[13px]`, `text-xs`), plus componentele din CSS
  (`.eyebrow`, `.field-compact label`) si dimensiunile de siguranta din `FitText` (`maxSize` /
  `minSize` urca la 14). Titlurile si cifrele mari ramin neatinse (27-30px, greutate 500).
- **De ce:** cererea utilizatorului din 22.11.2026, 18:15 - „cel mai mic font afisat pe mobil as vrea
  sa fie 14px si font weight 400”.
- **Exceptie:** tema de **superadmin** (`src/modules/superadmin/**`, `superadmin-theme.css`) ramine
  neschimbata - este un ecran de birou, cu tabele dense.
- **Fisiere:** 63 de fisiere din `frontend/src/**`, `frontend/src/app/globals.css`,
  `frontend/src/modules/patient-link/*.css`.
- **Verificare:** `tsc --noEmit` fara erori; `vite build` OK; in surse nu mai exista niciun
  `text-[<14px]` si nici `text-xs` in afara de superadmin; `.field-compact label` si `.eyebrow` au in
  CSS `font-size:14px; font-weight:400`; rutele principale -> 200.

### 49. Lista deschisa arata etichetele intregi, chiar daca e mai lata decit butonul (`MED-UX-090`)
- **Ce:** `SelectPopup` nu mai mosteneste latimea butonului: primeste `min-width` cit butonul, dar
  creste cit are nevoie (`width: max-content`, plafonat la latimea ecranului minus 16px). Dupa montare
  isi masoara latimea si, daca iese din ecran, se impinge inapoi in margine. Asa „Toți medicii” sau
  „Dr. Bică …” nu mai apar trunchiate in lista scurta a chip-urilor.
- **De ce:** captura utilizatorului din 22.11.2026, 18:15 - lista deschisa de chip era taiata.
- **Fisiere:** `frontend/src/shared/ui/select.tsx`.
- **Backup:** frontend anterior `dist-next-20261122-181448`; acum `dist-next-20261122-181915`.
- **Verificare:** `tsc --noEmit` fara erori; `vite build` OK; in `select-*.js` exista `max-content`;
  `/finante`, `/rapoarte`, `/cereri`, `/programari` -> 200.
### 50. Etichetele se adapteaza la marimea cardului (`MED-UX-091`)
- **Ce:** unde eticheta este prea lunga pentru cardul ei (ex. „Consultații încasate” / „De încasat”
  sub grafic, etichetele din cardurile KPI, randurile de lista), textul scade acum cit e nevoie ca sa
  incapa: `FitText` porneste de la **14px** si coboara pina la **9px**, dupa latimea reala a cardului.
  Aceste etichete au trecut si pe greutatea **400**.
- **De ce:** cererea utilizatorului din 22.11.2026, 18:25 - „adapteaza fontul la dimensiunea cardului”
  (dupa regula de 14px minim, etichetele lungi ieseau din cardurile mici).
- **Fisiere:** 9 fisiere din `frontend/src/**` (30 de componente `FitText`), plus
  `frontend/src/shared/ui/mobile-kit.tsx` (KpiTile).
- **Backup:** frontend anterior `dist-next-20261122-181915`; acum `dist-next-20261122-182647`.
- **Verificare:** `tsc --noEmit` fara erori; `vite build` OK; in `mobile-kit-*.js` exista 5 praguri
  `minSize:9`, iar in `FinantePage-*.js` cel putin unul; `/`, `/finante`, `/rapoarte`, `/cereri` -> 200.
### 51. Zona medicului primeste navigarea pe perioade (`MED-UX-092`)
- **Ce:** in ecranul medicului (`/doctor-workspace`) antetul are acum aceeasi sectiune ca Acasa /
  Finante / Cereri: segmentat **Zi / Saptamina / Luna**, doua sageti, rindul cu perioada afisata si
  numarul de programari, plus banda celor 7 zile pe „Zi”. Programarile se incarca pe intervalul ales
  (inainte ecranul era legat fix de ziua curenta), deci medicul isi poate privi si ziua de miine sau
  saptamina. Casetele Asteapta / La cabinet / In consult / Finalizate ramin filtrul pe stadiu, iar
  textele fixe „azi” au fost inlocuite cu formulari valabile pentru orice perioada.
- **De ce:** cererea utilizatorului din 22.11.2026, 18:27 - „as vrea si pe mod medic sectiunea asta”.
- **Fisiere:** `frontend/src/modules/doctor-workspace/DoctorWorkspacePage.tsx`.
- **Backup:** frontend anterior `dist-next-20261122-182647`; acum `dist-next-20261122-182827`.
- **Verificare:** `tsc --noEmit` fara erori; `vite build` OK; `DoctorWorkspacePage-*.js` importa
  chunk-ul `period-nav`; `/doctor-workspace` -> 200.
### 52. Consultatii primeste antetul cu perioade (`MED-UX-093`)
- **Ce:** pagina `/consultatii` trece de la vechiul antet de tip tabel (titlu + chips „Azi / Ultimele 7
  zile / Ultimele 30 zile”) la acelasi tipar ca restul aplicatiei: card cu gradient (numele clinicii,
  titlul „Consultatii”, subtitlul si butonul de reincarcare) plus `PeriodNav` - Zi / Saptamina / Luna,
  sageti, perioada afisata, numarul de consultatii si banda de 7 zile. Intervalul cerut se opreste la
  momentul curent, deci ramin doar consultatiile care s-au intimplat deja. Tabelul a fost pastrat
  (aceleasi coloane si link-uri catre Servicii / Incasare / Rezultate), dar are acum cardul rotunjit
  folosit in restul aplicatiei.
- **De ce:** cererea utilizatorului din 22.11.2026, 18:29 - „actualizeaza si asta
  https://med.agentok.ro/consultatii”.
- **Fisiere:** `frontend/src/modules/consultations/ConsultationsPage.tsx`.
- **Backup:** frontend anterior `dist-next-20261122-182827`; acum `dist-next-20261122-183106`.
- **Verificare:** `tsc --noEmit` fara erori; `vite build` OK; `ConsultationsPage-*.js` importa chunk-ul
  `period-nav`; `/consultatii` -> 200.
### 53. Butonul de meniu intra in antetul cu gradient, pe rindul clinicii (`MED-UX-094`)
- **Ce:** pe ecranele care isi deseneaza singure antetul (Consultatii, Finante, Rapoarte, Cereri,
  Locatii, Documente, Pacienti, Echipa, profilul si programul medicului) butonul de meniu nu mai sta
  pe un rind alb separat, cu mult spatiu gol deasupra cardului: `GradientHeader` primeste `onMenu` si
  aseaza butonul rotund (36px, translucid) pe **acelasi rind cu numele clinicii**, in stinga
  titlului. Layout-ul nu mai randeaza rindul gol pentru aceste rute (lista `meniuInAntet`), deci se
  recupereaza ~56px de spatiu util pe fiecare ecran. Pe desktop butonul rămine ascuns (`lg:hidden`).
- **De ce:** captura utilizatorului din 22.11.2026, 18:39 - „hai sa recuperam spatiu gol, si pune pe
  acelasi rand cu meniul Clinica”.
- **Fisiere:** `frontend/src/shared/ui/mobile-kit.tsx`, `frontend/src/layouts/MainLayout.tsx` si 10
  ecrane (`ConsultationsPage`, `RapoarteAnalizaPage`, `FinantePage`, `VoiceRequestsPage`,
  `LocatiiPage`, `DocumentePage`, `MediciPage`, `DoctorProfilePage`, `DoctorWeekProgramPage`,
  `PatientsMobilePage`).
- **Backup:** frontend anterior `dist-next-20261122-183106`; acum `dist-next-20261122-184205`.
- **Verificare:** `tsc --noEmit` fara erori; `vite build` OK; chunk-ul `mobile-kit-*.js` contine
  „Deschide meniul”; `/consultatii`, `/finante`, `/rapoarte`, `/pacienti`, `/echipa` -> 200.
### 54. Agent vocal: oferta de a trimite locatia, cind pacientul vine cu masina (`MED-VOICE-158`)
- **Ce:** in promptul agentului vocal Proctohelp (`agent_6501m6rsr4t4f3xtvjmbas9mzp5j`, cel legat de
  numarul +40351060014) s-a adaugat regula: cind pacientul spune ca vine cu masina („vin cu masina”,
  „unde parchez”, „cum ajung cu masina”), agentul spune pe scurt reperul de acces si il intreaba o
  singura data „Vă trimit locația exactă pe telefon, ca să o aveți pentru navigație?”; la „da” cheama
  `trimite_locatie` si rostește doar `spoken_ro`. Oferta se face o singura data pe apel (daca a fost
  refuzata nu se repeta, daca linkul a fost trimis nu se mai trimite), iar adresa nu se mai rosteste de
  doua ori la rind. Rolul „consilier de orientare” a fost reformulat in consecinta.
- **De ce:** analiza apelului din 22.11.2026 18:36 (4 min, 39 de replici): pacientul a intrebat „Și daca
  vin cu masina?” si a primit din nou strada, fara sa i se ofere linkul; apoi a cerut de doua ori „mai
  multe detalii despre locatie” si a primit aceleasi repere.
- **Cum:** `PATCH /v1/convai/agents/{agent_id}` doar cu `conversation_config.agent.prompt.prompt`
  (payload-ul complet este respins cu `both_tools_and_tool_ids_provided`). Backup inainte de modificare:
  `/root/agent-inainte-de-v30-20261122-1647.json`.
- **Fisiere:** `docs/agent-vocal-proctohelp-prompt-live-2026-11-22.txt` (copia promptului live dupa
  modificare).
- **Verificare:** prompt live 13.767 caractere (inainte 13.046), regula prezenta, uneltele pastrate (9).
### 55. Acasa: fara rindul „Iată situația clinicii.” (`MED-UX-095`)
- **Ce:** subtitlul din antetul paginii Acasa a fost scos; rămîn numele clinicii, salutul si navigarea pe perioade.
- **De ce:** cererea utilizatorului din 22.11.2026, 19:05.
- **Fisiere:** `frontend/src/app/AcasaPage.tsx`.
- **Verificare:** `tsc --noEmit` fara erori; `vite build` OK; frontend live `dist-next-20261122-191143`.

### 56. Link de navigatie in SMS: Waze daca exista, altfel Google Maps (`MED-VOICE-NAV-001`)
- **Ce:** linkul trimis prin `trimite_locatie` nu mai duce la o harta oarecare, ci la o pagina a clinicii:
  `GET /nav/<location_id>` (public, HTML minimal, fara bundle JS). Pagina arata numele clinicii si adresa
  si porneste **navigatia de la locatia pacientului pina la clinica**: incearca `waze://` (daca aplicatia
  exista pe telefon) si, daca Waze nu se deschide, trece automat pe Google Maps
  (`maps/dir/?api=1&destination=...&travelmode=driving`). Ambele butoane rămîn vizibile pentru alegere
  manuala. Locatia inexistenta -> 404.
- **De ce:** cererea utilizatorului din 22.11.2026, 19:07 - „in linkul trimis as vrea direct pentru
  navigatie de la locatia mea catre clinica, fie prin waze daca are clientul, fie prin google maps”.
  Bonus: pina acum linkul depindea de `maps_url`, care lipseste la 30 din 32 de locatii (de aceea
  `trimite_locatie` răspundea `no_maps_url` in apelul din 12:36).
- **Fisiere:** `backend/src/modules/clinic-locations/services/location-navigation.service.ts` (nou),
  `backend/src/app.ts` (ruta `/nav/:locationId`), `backend/src/modules/voice-booking/services/voice-booking.service.ts`
  (linkul din SMS), `backend/src/modules/voice-booking/services/voice-location-sms.ts` (eticheta
  „Navigheaza:”), nginx `location ^~ /nav/` -> 127.0.0.1:4102.
- **Verificare:** `tsc --noEmit` fara erori; backend live (dist swap + restart); `nginx -t` OK si reload;
  `https://med.agentok.ro/nav/2` -> 200 cu `waze://`, `waze.com/ul` si `maps/dir` in HTML;
  `https://med.agentok.ro/nav/999999` -> 404; aplicatia -> 200.

### 57. Cereri fantoma din apelurile vocale - cauza si reparare (`MED-VOICE-REQ-001`)
- **Ce:** fiecare corectare a numelui in timpul apelului genera o **cerere noua** (`creeaza_solicitare`
  trimite un `request_key` nou, iar intake-ul deduplica doar pe `(clinic_id, request_key)`). Doar ultima
  cerere se lega de programare la confirmare; celelalte rămîneau vesnic pe `nou`. Acum:
  1. la fiecare cerere noua, cererile `nou` ale aceluiasi numar din ultima ora se inchid cu
     `anulat` / „inlocuita de o cerere ulterioara din acelasi apel”;
  2. la confirmarea programarii se inchid toate cererile `nou` ale aceluiasi numar din ultima zi, cu
     `status='confirmat'` si `appointment_id`-ul programarii.
  Datele existente au fost curatate: 7 cereri fantoma (210, 211, 224, 225, 236, 237, 238) legate de
  programarile lor (130, 139, 147), iar duplicatul 219 marcat `anulat`. Din 9 cereri `nou` a rămas 1
  (cererea reala 220, Olteanu Mihaela, 08.11).
- **De ce:** intrebarea utilizatorului din 22.11.2026, 19:12 - „de ce am aceste cereri, intrucat eu am
  deja sms de programare, clientul a schimbat numele programarii in timpul apelului”.
- **Fisiere:** `backend/src/modules/voice/repositories/voice.queries.ts` (2 instructiuni noi),
  `backend/src/modules/voice/repositories/voice.repository.ts`, `backend/src/modules/voice/services/voice.service.ts`,
  `backend/src/modules/voice-booking/repositories/voice-booking.repository.ts`,
  `backend/src/modules/voice-booking/services/voice-booking.service.ts`.
- **Verificare:** `tsc --noEmit` fara erori; backend live; `select status, count(*) from voice_requests`
  -> confirmat 28, anulat 1, nou 1.
### 58. Reperele nu mai sînt citite ca o lista (`MED-VOICE-ACCESS-001`)
- **Ce:** agentul rostea `spoken_access` cu etichetele la vedere: „Repere: vis-a-vis de mol Promenada ...
  Transport: tramvai, statia Mol Promenada, suntem la numai 100m de la staţie de tramvai înspre Centru.”
  Acum:
  1. `buildSpokenAccess` nu mai pune etichete („Repere:”, „Transport:”, „Parcare:”, „Intrarea:”) - insira
     propozitiile, cu majuscula la inceput si punct la final, si normalizeaza textul inainte de a fi
     rostit (ş/ţ -> ș/ț, „100m” -> „100 metri”, „nr.” -> „numărul”, „bl.” -> „blocul”, „str.” -> „strada”);
  2. reperele locatiei **Proctohelp Craiova** au fost rescrise ca propozitii naturale: „Sîntem vis-a-vis
     de Mall Promenada, pe sensul de mers spre Filiași, imediat după spitalul Anastasia. Cu tramvaiul,
     coborîți la stația Mall Promenada; clinica este la o sută de metri de stație, spre Centru. Intrarea
     este la parter, lîngă farmacie.” (inainte: „mol Promenada”, „100m”, „statia”, cu diacritice vechi);
  3. la **Policlinica Elixir** textul despre Școala Theodor Costescu statea la „transport” - mutat la repere.
- **De ce:** apelul din 22.11.2026, 19:18: „Da, e corect, dar nu știu cum să ajung la voi” -> agentul a
  citit textul brut, cu etichete cu tot.
- **Fisiere:** `backend/src/shared/locations/location-access.utils.ts`, date in `clinic_locations`
  (location_id 2 si 36).
- **Verificare:** `tsc --noEmit` fara erori; backend live; rularea builder-ului pe datele noi produce
  propozitiile de mai sus, fara etichete; aplicatia -> 200.
### 59. Pagina de navigatie: pacientul alege aplicatia (`MED-VOICE-NAV-002`)
- **Ce:** pagina `/nav/<location_id>` nu mai redirectioneaza automat: afiseaza adresa si ii da
  pacientului lista de aplicatii - **Waze**, **Google Maps**, **Bolt** si butonul **Copiaza adresa**
  (pentru Bolt sau orice alta aplicatie care nu primeste destinatia din link). Waze rămîne cu rezerva
  pe versiunea web daca aplicatia nu se deschide. Bolt nu are link public care sa preia destinatia,
  de aceea butonul deschide aplicatia, iar adresa se copiaza cu un singur clic.
- **De ce:** intrebarea utilizatorului din 22.11.2026, 19:24 - „se poate trimite locatia direct si in
  aplicatia bolt?” si lamurirea „adica utilizatorul sa aleaga in ce sa deschida locatia?”.
- **Fisiere:** `backend/src/modules/clinic-locations/services/location-navigation.service.ts`.
- **Verificare:** `tsc --noEmit` fara erori; backend live; `/nav/2` -> 200 si contine `waze://`,
  `maps/dir`, `bolt://`, „Copiaza adresa” si textul „Alege aplicația cu care vrei să navighezi”.
### 60. Butonul Bolt copiaza adresa inainte de a deschide aplicatia (`MED-VOICE-NAV-003`)
- **Ce:** la atingerea butonului **Bolt** din pagina `/nav/<location_id>`, adresa clinicii este copiata
  automat in clipboard, apoi se deschide aplicatia Bolt; pacientul are doar de lipit adresa in cimpul de
  destinatie, iar Bolt calculeaza cursa de la locatia lui (GPS) pina la clinica, cu pret si timp.
- **De ce:** cererea utilizatorului din 22.11.2026, 19:30 - „era bine daca se calcula direct in bolt
  cursa de la locatia clientului la clinica”. Bolt nu are link public care sa preia destinarul (spre
  deosebire de Waze / Google Maps), deci nu se poate deschide cu cursa deja calculata; acest pas reduce
  gesturile la un clic + un lipire.
- **Fisiere:** `backend/src/modules/clinic-locations/services/location-navigation.service.ts`.
- **Verificare:** `tsc --noEmit` fara erori; backend live; `/nav/2` -> 200 si contine `deschide-bolt`.
### 61. Pagina de navigatie, fara pasi dublati (`MED-VOICE-NAV-004`)
- **Ce:** butonul „Copiaza adresa” si mesajul „Adresa a fost copiata…” au fost scoase: adresa se copiaza
  oricum automat cind pacientul apasa **Bolt**, deci cele doua erau un pas in plus si o confirmare
  inutila. Au rămas trei butoane - **Waze**, **Google Maps**, **Bolt (lipește la destinație)** - iar
  adresa rămîne text selectabil, pentru cine vrea sa o copieze manual in alta aplicatie.
- **De ce:** observatia utilizatorului din 22.11.2026, 19:37 - „avem de 2 ori odata copiaza adresa si
  apoi adresa este copiata? ce rost au ambele daca adresa e deja copiata?”.
- **Fisiere:** `backend/src/modules/clinic-locations/services/location-navigation.service.ts`.
- **Verificare:** `tsc --noEmit` fara erori; backend live; `/nav/2` -> 200, fara `id="copiaza"` si fara
  textul „a fost copiata”, cu `waze://`, `maps/dir` si eticheta Bolt.
### 62. Cereri = doar apelurile care au nevoie de om (`MED-VOICE-REQ-002`)
- **Ce:** lista din **Cereri** nu mai arata cererile care s-au terminat cu programare. Implicit (fara filtru
  de status) apar doar cererile **de rezolvat**: `status` in (`nou`, `preluat`) si fara programare
  legata - adica exact apelurile in care pacientul nu a fost programat sau agentul nu a inteles exact
  ce vrea. Cererile finalizate rămîn in baza (audit, legate de programare), iar cine vrea sa le vada
  alege explicit statusul din filtru. Eticheta primei optiuni a filtrului devine „Cereri de rezolvat”.
- **De ce:** intrebarea utilizatorului din 22.11.2026, 19:43 - „in cereri nu trebuiau sa fie doar
  apelurile care nu s-au finalizat cu programare? sau cind agentul nu a inteles exact ce vrea clientul?”.
- **Fisiere:** `backend/src/modules/voice-requests/repositories/voice-requests.queries.ts`,
  `frontend/src/modules/voice-requests/VoiceRequestsPanel.tsx`.
- **Verificare:** `tsc --noEmit` fara erori (backend + frontend); `vite build` OK; backend live; pentru
  clinica 2 lista implicita contine o singura cerere (220), iar 28 de cereri finalizate cu programare
  nu mai apar; `/cereri` -> 200.
### 63. Rezumat pe fiecare cerere: ce a cerut si de ce nu s-a rezolvat (`MED-VOICE-REQ-003`)
- **Ce:**
  1. lista din **Cereri** arata acum, sub rezumatul cererii („orice serviciu · Dr. X · fără oră”), si
     motivul scris de agent: „Nerezolvat: …”, respectiv „Agentul nu a notat motivul” cind lipseste;
  2. backend-ul expune `notes` in lista de cereri (era doar in detaliu);
  3. promptul agentului cere OBLIGATORIU, la `creeaza_solicitare`, un `reason` de una-doua propozitii:
     ce a cerut pacientul si de ce nu s-a putut rezolva in apel.
- **De ce:** cererea utilizatorului din 22.11.2026, 19:51 - „am putea face un rezumat a ceea ce a
  solicitat si nu a putut face agentul?”.
- **Fisiere:** `backend/src/modules/voice-requests/dto/voice-requests-list.response.dto.ts`,
  `backend/src/modules/voice-requests/mappers/voice-requests.mapper.ts`,
  `frontend/src/modules/voice-requests/VoiceRequestsPanel.tsx`,
  `frontend/src/modules/voice-requests/voice-requests.types.ts`, promptul agentului (14.391 caractere).
- **Verificare:** `tsc --noEmit` fara erori (backend + frontend); `vite build` OK; backend live;
  promptul live contine regula; `/cereri` -> 200.
### 64. Sunet distorsionat in apel: format audio de telefonie (`MED-VOICE-AUDIO-001`)
- **Ce:** agentul vocal Proctohelp avea `agent_output_audio_format` si `user_input_audio_format` pe
  **pcm_16000**, dar linia telefonica lucreaza cu **ulaw_8000** (8 kHz, μ-law). Re-esantionarea in lanț
  producea exact efectul auzit in apel (voce distorsionata). Am setat `ulaw_8000` pe ambele sensuri.
- **De ce:** apelul de test al utilizatorului din 22.11.2026, 20:19 - „am sunat se aude distorsionat rau”.
- **Marimea promptului la acest moment:** 14.391 caractere, plus 9 unelte cu 22.106 caractere de schema
  JSON -> ~36.500 caractere de context fix pe fiecare tura.
- **Backup:** `/root/agent-inainte-de-audio-20261122-…json` (setarile complete inainte de modificare).
- **Verificare:** API-ul intoarce acum `ulaw_8000` pentru ambele formate; TTS neschimbat
  (eleven_v3_conversational, speed 1.0, stability 0.5).
### 65. Agentul spune „azi” / „mîine” / „poimîine” in loc de numele zilei (`MED-VOICE-TEXT-004`)
- **Ce:** etichetele de disponibilitate (`spoken_date`, `spoken_label`) primesc prefix relativ, calculat de
  server in fusul clinicii: `azi, douăzeci și trei noiembrie, ora optsprezece`, `mîine, douăzeci și patru
  noiembrie`, `poimîine, …`; pentru zilele mai departe rămîne numele zilei („luni, douăzeci și trei
  noiembrie”). Promptul agentului a primit regula: cînd `spoken_date` începe cu azi/mîine/poimîine, se
  rosteste exact asa, fara sa adauge numele zilei.
- **De ce:** observatia utilizatorului din 23.11.2026, 07:28 - „imi ofera luni 23 noiembrie sau marti 24
  noiembrie, dar nu zice azi 23.11 sau miine 24”.
- **Fisiere:** `backend/src/shared/text/ro-numbers.ts` (`relativeDayRo`, `daysBetweenLocalDates`),
  `backend/src/modules/appointment-availability/services/appointment-availability.service.ts`,
  promptul agentului (14.580 caractere).
- **Verificare:** `tsc --noEmit` fara erori; backend live; helper-ul da `azi / mîine / poimîine` pentru
  0/1/2 zile si diferenta corecta intre date locale; exemplu generat: „mîine, douăzeci și patru
  noiembrie, ora optsprezece și treizeci”.
### 66. Cereri: operatorul nu putea actiona cererile + lista nu se incadra in ecran (`MED-RBAC-001`, `MED-UX-094`)
- **Ce:**
  1. Gardurile de rol din backend (`voice-requests`, `appointment-holds`) rezolva acum eticheta
     `user_role_label` tolerant, cu aceeasi regula ca frontend-ul (`resolveClinicRole`): se ignora
     diacriticele si se potriveste pe radical, deci „Recepție”, „Operator”, „recepționer”, „Asistent”
     sunt tratate ca receptie; „administrator”/„manager”/„proprietar” ramin manager, iar „medic”/
     „doctor” este in continuare refuzat. Inainte potrivirea era **exact** `administrator`/`receptie`,
     deci orice alta eticheta primea 403 la preluare/refuz/anulare si la rezervarea temporara din
     „Programeaza”.
  2. Ecranul **Cereri** se incadreaza in ecran: tabelul are coloane proportionale (`table-fixed`,
     Cerere 22% / Ce doreste 36% / Primita 10% / Status 10% / Actiune 22%) si actiuni compacte
     (`min-h-0`), iar sub `lg` (1024px) lista devine carduri, cu aceleasi informatii;
  3. butonul **Preia** (status `preluat`) apare direct pe rand/card pentru cererile noi, iar randul de
     filtre se poate rupe (`flex-wrap`) in loc sa iasa din panou.
- **De ce:** observatia utilizatorului din 18.12.2026 - „suntem pe ecranul acesta
  https://med.agentok.ro/cereri iar operatorul nu poate face nimic cererilor” + „in plus nu se
  incadreaza in ecran”.
- **Sursa valorilor:** fara valori noi de business. Regula de rol este cea deja folosita in
  `frontend/src/auth/permissions.ts` (`administ`/`manager`/`proprietar` -> administrator,
  `medic`/`doctor` -> medic, restul -> receptie); pragul 1024px este breakpoint-ul `lg` existent;
  procentele coloanelor sunt de layout.
- **Fisiere:** `backend/src/shared/auth/clinic-role.ts` (nou),
  `backend/src/modules/voice-requests/services/voice-requests.service.ts`,
  `backend/src/modules/appointment-holds/services/appointment-holds.service.ts`,
  `backend/src/modules/voice-requests/constants/voice-requests.constants.ts`,
  `backend/src/modules/appointment-holds/constants/appointment-holds.constants.ts`,
  `frontend/src/modules/voice-requests/VoiceRequestsPanel.tsx`.
- **Verificare:** `npm run build` in `backend` OK; `npm run build` in `frontend` OK (`tsc --noEmit`
  fara erori); rezolvarea de rol pe build-ul compilat: `"Recepție" -> receptie | cereri: true`,
  `"Operator" -> receptie | cereri: true`, `"Medic" -> medic | cereri: false`;
  masuratoare de layout cu CSS-ul construit: la viewport 1024px `wrapClient 974 = wrapScroll 974`
  (fara depasire), la 1093px `1043 = 1043`, celule fara text taiat; la 390px `docScroll 300 < 312`;
  bundle-ul construit contine `voice-request-action-preluare`, `voice-request-card`, `table-fixed`.
- **Deploy in productie (18.12.2026, 17:25 EET / 15:25 UTC):** aplicatia e la `/var/www/medreminder-app`
  pe `89.33.237.149` (SSH port 2112, nu are surse in git — se urca `dist`).
  - Backup: baza `pg_dump -Fc` → `/root/backups/medreminder-20261218-172539.dump` (300 KB);
    dist backend vechi → `/root/backups/backend-dist-20261218-172539` (si `/var/www/medreminder-app/backend/dist-prev-20261218-172539`).
  - Frontend: `dist -> dist-next-20261218-172539` (build nou urcat din `frontend/dist`); build-ul vechi
    `dist-next-20261122-195346` ramine pe disc pentru rollback.
  - Backend: `backend/dist` inlocuit cu build-ul nou din `backend/dist`, apoi
    `systemctl restart medreminder-app medreminder-sms-worker` → ambele `active`.
  - Migrari: coloanele `patients.blood_type/allergies/chronic_conditions/current_medication` si
    `clinic_settings.sms_template_*` existau deja in baza de productie (verificat cu
    `information_schema.columns`) — nu a mai fost nevoie de SQL.
  - Verificare: `https://med.agentok.ro/` → 200 cu `index-2-ZyR3Gz.js` si
    `VoiceRequestsPage-BTNCBDgk.js` (contine `Preia`, `voice-request-action-preluare`,
    `voice-request-card`, `table-fixed`); `POST https://med.agentok.ro/api/auth/login` cu `{}` → 400
    (backend viu); `dist/shared/auth/clinic-role.js` prezent si referit in
    `dist/modules/voice-requests/services/voice-requests.service.js`.
### 67. Curatare date Proctohelp: programari si cereri sterse (`MED-CLEANUP-001`)
- **Ce:** s-au sters toate programarile si cererile clinicii Proctohelp (`clinic_id = 2`):
  78 linkuri scurte de confirmare legate de programari, 26 programari (cu copiii in cascada —
  22 `appointment_reminders`) si 40 cereri din apeluri (`voice_requests`).
- **De ce:** cererea utilizatorului din 18.12.2026 — „Vreau sa cureti toate programarile si
  cererile facute pentru proctohelp”.
- **Sursa clinic_id:** `select clinic_id, display_name from clinics` → `2 | Clinica Proctohelp`.
- **Backup:** `/root/backups/medreminder-20261218-173642-pre-cleanup-proctohelp.dump` (baza completa)
  + `/root/backups/proctohelp-cleanup-20261218-173642/*.csv` (`appointments.csv` 26,
  `voice_requests.csv` 40, `patient_short_links.csv` 78, `appointment_reminders.csv` 22).
- **Fisiere:** `backend/sql/20261218_cleanup_proctohelp_appointments_requests.sql`
  (+ `..._down.sql` cu instructiunile de revenire din backup).
- **Verificare (output):** inainte: appointments 26, voice_requests 40, short_links 78;
  `DELETE 78` / `DELETE 26` / `DELETE 40`; dupa: clinic 2 → appointments 0, voice_requests 0,
  patient_short_links 0, appointment_reminders 0; alte clinici neatinse: clinic 4 → 1 programare,
  1 cerere. Raman pe Proctohelp: `sms_history` 57 (jurnal SMS, fara FK) si `appointment_holds` 32
  (rezervari temporare, fara legatura cu appointments).

### 68. Hardening de securitate (`MED-SEC-003`): 4102 inchis, SSH doar cu cheie, rate limiting, fail2ban
- **Ce / de ce:** cererea utilizatorului din 18.12.2026 — „Implica rolurile ideale cu experienta maxima,
  in securizarea ca si cand ai in echipa experti in exploatare vulnerabilitatii [...] si sa protejam
  astfel incat sa nu poate fi accesat medsoft si nici medreminder sub nici o forma”.
  Audit read-only inainte de modificari (AGENTS.md §1), apoi inchise punctele gasite.
- **Constatari (inainte, pe `89.33.237.149`):**
  1. backend-ul asculta pe `*:4102` (toate interfetele) → portul era accesibil direct din internet,
     ocolind nginx (TLS, antete, limitari); `backend/src/server.ts` nu avea host la `app.listen`;
  2. `/var/www/medreminder-app/backend/.env*` (10 fisiere) erau `644` (citibile de orice utilizator local);
  3. `loginRateLimitGuard` accepta `X-Real-IP` de la orice peer (ocolirea limitarii la acces direct);
  4. nginx: `server_tokens` pornit (versiunea expusa), `ssl_protocols` includea TLSv1/1.1 in `nginx.conf`,
     fara HSTS, fara nicio limita de rata (login-ul se putea forta nelimitat la nivel de retea);
  5. SSH: `PermitRootLogin yes`, `PasswordAuthentication yes`, `MaxAuthTries 6`, `LoginGraceTime 120`,
     `X11Forwarding yes`, `AllowAgentForwarding yes`; in `/var/log/auth.log*`: **0** logari reusite cu
     parola, dar **427** de incercari esuate de parola (brute-force activ); fail2ban neinstalat;
  6. Express trimitea `X-Powered-By: Express`.
- **Ce am facut:**
  - **iptables persistent (ca la 4000):** `/usr/local/sbin/medinfra-4102-guard.sh` +
    `/etc/systemd/system/medinfra-4102-guard.service` (`Type=oneshot`, `RemainAfterExit=yes`, `enabled`),
    regula `-A INPUT ! -i lo -p tcp -m tcp --dport 4102 -m conntrack --ctstate NEW -j DROP`
    (+ echivalentul ip6tables) — conexiunile din exterior catre 4102 sunt respinse, loopback-ul ramane liber.
  - **permisiuni:** `chmod 600` pe toate `.env*` din `/var/www/medreminder-app/backend/` → `-rw-------`.
  - **nginx** (`/etc/nginx/nginx.conf` + `sites-available/med.agentok.ro`): `server_tokens off;`,
    `ssl_protocols TLSv1.2 TLSv1.3;`, zone `api_rl` 30 r/s + `login_rl` 10 r/m + `conn_rl`,
    `limit_req_status 429`, `limit_conn_status 429`; HSTS `max-age=31536000; includeSubDomains` in
    server block si in `location = /index.html`; `location = /api/auth/login` cu
    `limit_req zone=login_rl burst=5 nodelay` (proxy tot pe `127.0.0.1:4102/auth/login`),
    `limit_req zone=api_rl burst=60 nodelay` + `limit_conn conn_rl 30` pe `/api/`,
    `burst=30` pe `/s/` si `/nav/`.
  - **SSH:** `/etc/ssh/sshd_config.d/01-medreminder-hardening.conf` (citit primul, `Include` e in capul
    `sshd_config`): `PermitRootLogin prohibit-password`, `PasswordAuthentication no`,
    `KbdInteractiveAuthentication no`, `PubkeyAuthentication yes`, `MaxAuthTries 3`, `LoginGraceTime 30`,
    `X11Forwarding no`, `AllowAgentForwarding no`, `PermitEmptyPasswords no`.
  - **fail2ban 0.11.2** (`apt-get install -y fail2ban`), `/etc/fail2ban/jail.d/medreminder.local`:
    `[sshd]` `port = 2112`, `maxretry = 3`, `findtime = 10m`, `bantime = 1h`, `backend = systemd`;
    `[nginx-limit-req]` pe `/var/log/nginx/error.log`, `maxretry = 10`, `bantime = 30m`.
  - **cod:** `backend/src/server.ts` → `app.listen(port, HOST ?? "127.0.0.1")` (implicit loopback, se poate
    suprascrie cu `HOST`); `backend/src/app.ts` → `app.disable("x-powered-by")`;
    `backend/src/shared/middleware/login-rate-limit.middleware.ts` → `X-Real-IP` / `X-Forwarded-For` se cred
    doar cand `request.socket.remoteAddress` e loopback (nginx).
  - **local (accesul utilizatorului):** sesiunea FileZilla `med` (root@89.33.237.149:2112) comutata din
    parola salvata in cheie (`Logontype 5`, `Keyfile C:\Users\statu\.ssh\id_ed25519`, parola stearsa);
    cele 2 intrari cu parola de root din `recentservers.xml` au fost sterse.
- **Backup-uri:** `/root/backups/hardening-20261218-154428/` (`iptables.rules`, `nginx.conf`,
  `med.agentok.ro.sites-available`, `sshd_config`), `/root/backups/hardening-20261218-154706/`
  (`sshd_config.d/`), `/root/backups/backend-dist-20261218-154836/` (dist-ul backend de dinainte);
  local `sitemanager.xml.bak-hardening-20261218`, `recentservers.xml.bak-hardening-20261218`.
- **Fisiere:** `backend/src/server.ts`, `backend/src/app.ts`,
  `backend/src/shared/middleware/login-rate-limit.middleware.ts`, `docs/SCHIMBARI.md`.
- **Verificare (comanda → output):**
  - `iptables -S INPUT` → `-A INPUT ! -i lo -p tcp -m tcp --dport 4102 -m conntrack --ctstate NEW -j DROP`;
    din exterior `TcpClient` catre 4102 → timeout („4102: blocat (timeout)”); `systemctl is-active
    medinfra-4102-guard` → `active`, `is-enabled` → `enabled`.
  - `ls -la .../backend/.env*` → `-rw------- 1 root root ... .env`.
  - `nginx -t` → `syntax is ok / test is successful`; `curl -D - https://med.agentok.ro/` →
    `Server: nginx` (fara versiune), `Strict-Transport-Security: max-age=31536000; includeSubDomains`,
    `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy`.
  - rate limit login: 12 cereri `POST /api/auth/login` din acelasi IP → `1..6 -> 500/401`, `7..12 -> 429`;
    cerere valida cu JSON corect → `401 INVALID_CREDENTIALS` (proxy-ul catre backend functioneaza).
  - `sshd -T` → `passwordauthentication no`, `permitrootlogin without-password`,
    `kbdinteractiveauthentication no`, `pubkeyauthentication yes`, `maxauthtries 3`, `logingracetime 30`,
    `x11forwarding no`, `allowagentforwarding no`; reconectare cu cheia → OK; cu
    `-o PreferredAuthentications=password -o PubkeyAuthentication=no` → `Permission denied (publickey)`.
  - `fail2ban-client status` → 2 jail-uri `nginx-limit-req, sshd`; `status sshd` → `Currently banned: 0`.
  - deploy backend: `systemctl is-active medreminder-app medreminder-sms-worker` → `active/active`;
    `ss -lntp | grep 4102` → `127.0.0.1:4102`; jurnal: `Backend server listening on 127.0.0.1:4102`;
    `curl https://med.agentok.ro/api/` → fara `X-Powered-By`; `/` → 200; `/nav/1` → 200; `/s/TEST` → 404 (normal).
  - scan extern final: `80 DESCHIS`, `443 DESCHIS`, `4000/4102/4202/5432/6379` → inchis/timeout
    (singurul port administrativ ramas: `2112` SSH, doar cheie + fail2ban).
- **Ce NU s-a atins / ramane de decis de utilizator:**
  - MedSoft: nemodificat; scrierile rămân dezactivate (`clinic_api_integrations` clinic 2 → `medsoft |
    write_enabled=false`, `writesAllowed` default `false`, `assertWritesAllowed` doar 409 read-only);
    sincronizarea DB (`/admin/sync`) rămâne dezactivata (`dbSyncEnabled` default false).
  - in `/root/.ssh/authorized_keys` exista o a doua cheie (`SHA256:DpXq9QOmOif11NTJeW8OdnMlA1oepiCwihTnOi1UsYY`,
    comentariu `H`) — nu a fost stearsa (nu stim a cui este); de confirmat/sters la nevoie.
  - parola de root a serverului a circulat in configul FileZilla local (base64) — recomand schimbarea ei
    (nu mai este utila pentru SSH, dar poate fi folosita la consola VPS).
  - gazda cPanel `89.33.236.250` (alt server, fara acces root de la noi) expune public **3306 MySQL**
    si **2082/2086 (cPanel/WHM in HTTP simplu)** — de raportat la hosting.

### 69. Agent vocal Proctohelp: doar primele 5 intervale libere pe zi (`MED-VOICE-AVAIL-003`)
- **Ce / de ce:** cererea utilizatorului din 18.12.2026: „sa restrictionam agentul sa ofere doar
  primele intervale libere, astfel incat sa nu se programeze unul in ultima ora” + precizarile:
  „trebuie sa poate alege doar din primele 5 intervale disponibile, chiar daca e toata ziua goala”,
  „Mereu: primele 5 intervale”, „Limitat tot la primele 5 din zi” (si la `from_time`),
  „nu maxim 3, ci primele 3” → regula finala: **agentul vede/poate alege doar primele 5 intervale
  libere ale zilei, indiferent daca ziua e goala sau are programari; o ora ceruta explicit care nu e
  printre primele 5 nu se ofera**. Motivul: cu 24 de ore, intr-o zi goala pacientul putea alege
  ultima ora din program (ex. 19:45).
- **Ce am schimbat (cod):**
  - `backend/src/modules/voice-booking/constants/voice-booking.constants.ts`: `VOICE_AVAILABILITY_MAX_SLOTS`
    `24 → 5` (comentariu cu sursa cererii; `VOICE_AVAILABILITY_SCAN_SLOTS` rămâne 48, ca sa stim exact
    daca lista e partiala).
  - `backend/src/modules/voice-booking/services/voice-booking.service.ts`:
    - calea pe medic unic: primele 5 se taie INAINTE de filtrarea pe `from_time`
      (`primeleIntervale = result.slots.slice(0, 5)`, apoi `primeleIntervale.filter(from_time)`);
      `has_more_slots = result.slots.length > primeleIntervale.length` (fata de toata ziua);
    - calea fara medic ales: `primeleZilei` = primele 5 dupa filtrul de oras, apoi `dupaOra(...)`;
    - `note_ro` nou: „Lista este PARTIALA: sunt afisate doar primele 5 intervale libere ale zilei …”
      / „Ora ceruta (HH:MM) nu este printre primele 5 intervale libere ale zilei …”;
    - **paza la hold**: `assertSlotInFirstOffered(...)` in `createHold` — ora cerută trebuie sa fie
      printre primele 5 intervale libere ale zilei (se incearca locatia cererii si apoi toate locatiile);
      altfel `409 SLOT_NOT_OFFERED`. Fail-safe: daca lista nu se poate calcula (`calendar_status:
      unavailable` / eroare), nu blocheaza (disponibilitatea a fost verificata de `checkInterval`).
- **Prompt agent (ElevenLabs, `agent_6501m6rsr4t4f3xtvjmbas9mzp5j`, numar `+40351060014` — verificat cu
  `GET /v1/convai/phone-numbers`):** secțiunea `# LISTA DE ORE` rescrisa: „intoarce DOAR primele 5
  intervale libere ale zilei”, „Oferi și accepți DOAR orele care apar în `slots`”, iar pentru
  `from_time` fara rezultat: „spui ca la ora aceea nu se poate si propui alta zi, alt medic sau una
  din orele din `slots`”. Lungime prompt 14.580 → 15.055 caractere, restul configuratiei neschimbat
  (llm `gemini-3.5-flash`, voice `h5AClyASXGmV1A5rTfEh`, `first_message` prezent).
- **Backup-uri:** agent JSON inainte de PATCH: `/root/backups/agent-live-backup-20261218-164535.json`
  (+ `/tmp/agent-live-backup-20261218-164535.json`); dist backend vechi:
  `/root/backups/backend-dist-20261218-164514/` si `/root/backups/backend-dist-20261218-164718/`.
- **Fisiere:** `backend/src/modules/voice-booking/constants/voice-booking.constants.ts`,
  `backend/src/modules/voice-booking/services/voice-booking.service.ts`,
  `docs/agent-vocal-proctohelp-prompt-live-2026-12-18.txt` (snapshot prompt live dupa PATCH),
  `docs/SCHIMBARI.md`.
- **Verificare (comanda → output):**
  - `npx tsc -p tsconfig.json` (backend) → fara erori; in dist:
    `VOICE_AVAILABILITY_MAX_SLOTS = 5`, `assertSlotInFirstOffered` prezent;
    deploy: `systemctl is-active medreminder-app medreminder-sms-worker` → active/active.
  - `GET http://127.0.0.1:4102/voice/booking/availability?doctor_id=5&date=2026-12-18`
    (header `X-AgentOK-Key`, cheia tenantului `proctohelp` din `/opt/medreminder-voice/tenants.json`) →
    **5** intervale (`20:50, 21:20, 21:25, 21:30, 21:35`), `has_more_slots: True`, `note_ro` = „Lista este
    PARTIALA: sunt afisate doar primele 5 intervale libere ale zilei …”.
  - acelasi apel cu `from_time=22:00` → **0** intervale, `note_ro` = „Ora ceruta (22:00) nu este printre
    primele 5 intervale libere ale zilei …”; cu `from_time=20:50` → 5 intervale.
  - prompt live dupa PATCH: `GET /v1/convai/agents/agent_6501m6rsr4t4f3xtvjmbas9mzp5j` → lungime 15.055,
    identic cu textul trimis, regulile noi prezente, regula veche absenta; diff in 20 de linii (doar
    secțiunea `# LISTA DE ORE`).
- **Neacoperit:** paza `409 SLOT_NOT_OFFERED` nu a fost testata cu un hold real (ar fi scris date in
  productie — `voice_requests` / `appointment_holds`); verificata doar prin build + citirea codului.

### 70. Conexiuni API pe LOCATIE (`MED-INTEG-005`) — MedSoft doar unde e configurat (Craiova)
- **Ce / de ce:** sesizarea utilizatorului din 19.12.2026 („cred ca s-a intamplat ceva cu programul
  medicilor, ca desi ex dr dudu avea program pe fiecare locatie, acum nu mai are”) + decizia:
  „in programari trebuie aplicat calendarul din aplicatie, si sincronizarea cu medsoft care este
  doar pentru craiova” si „ar trebui ca fiecare locatie sa aiba datele de conectare api (in
  administrare nu trebuie sa vada clientul) si cand vom sti ce soft folosesc celelalte locatii sa
  le conectam”.
- **Cauza gasita (read-only):**
  1. `doctor_schedules` era intact: dr. Cătălin Dudu (doctor_id 5) are 8 programe pe 7 locatii
     (21.12 Drobeta 17-20 + Poiana Mare 19:30-23; 22.12 Craiova 18:40-22; 23.12 Slatina; 24.12
     Târgu Jiu; 26.12 Alexandria + Roșiori) — ultima modificare 22.11.2026;
  2. `AppointmentAvailabilityService.medsoftBusyIntervals` apela `medsoftBusyService.freeIntervals`
     O SINGURA DATA pe zi si aplica „ocupat = fereastra - libere MedSoft” pe TOATE ferestrele
     (toate locatiile). MedSoft intoarce `doctorSchedule` cu `location_id` (punctul lor de lucru:
     1=Craiova, 2=Poiana Mare; `last_test_message`: „Conexiune OK. 2 punct(e) de lucru: Craiova (#1),
     Poiana Mare (#2)”) si, in zilele fara program MedSoft (21.12, 23.12, 26.12), lista libera era
     goala → toata fereastra devenea „ocupata” → 0 intervale pe locatiile respective;
  3. `clinic_api_integrations` avea O conexiune pe clinica (clinic 2, medsoft, client_path `ktlmed`),
     nu pe locatie — nu se putea spune „MedSoft doar la Craiova”.
- **Ce am schimbat:**
  - **BD (migrare `backend/sql/20261219_api_integrations_per_location.sql` + `_down.sql`):**
    `clinic_api_integrations.location_id` (NOT NULL, FK `clinic_locations` ON DELETE CASCADE),
    unic pe `(clinic_id, location_id, provider)`, index pe `location_id`; backfill: singurul rand
    existent (clinic 2, medsoft) → locatia cu orasul Craiova = `location_id 2` „Proctohelp”;
    migrarea se opreste daca rămâne vreun rand fara locatie (nu se ghiceste).
  - **Backend superadmin:** queries/repository/service/controller/rute per locatie
    (`/superadmin/clinics/:clinicId/locations/:locationId/integrations[/:provider[/test|/preview]]`),
    plus `GET /superadmin/clinics/:clinicId/locations` (selectorul de locatii); validare ca locatia
    apartine clinicii (`404 LOCATION_NOT_FOUND`); rutele rămân sub `authMiddleware` +
    `superAdminMiddleware` (clientul nu vede datele de conectare).
  - **MedSoft per locatie:** `MedsoftBusyService.freeIntervals(clinicId, medsoftDoctorId, date,
    locationId)` caută conexiunea locatiei (cache pe `clinic:location:medsoftDoctor:data`);
    `AppointmentAvailabilityService.medsoftBusyIntervals` aplica MedSoft DOAR ferestrelor cu
    `location_id` care are integrare MedSoft activa; o locatie fara integrare rămâne pe calendarul
    din aplicatie (programari + holds + Google Calendar). `MedsoftBusyQueryService` (blocurile
    „Ocupat (MedSoft)” din agenda) la fel: fiecare fereastra isi ia liberele locatiei ei.
  - **Frontend superadmin:** cardul „Conectare API” are selector de locatie si toate apelurile pe
    locatia aleasa; nota „Datele de conectare se vad doar in platforma (superadmin). Clientul nu le
    vede.”
- **Backup-uri:** baza: `/root/backups/medreminder-20261219-075049-pre-integ-locatii.dump`;
  dist backend vechi: `/root/backups/backend-dist-20261219-075503/`; frontend vechi rămâne pe disc
  (`frontend/dist-next-20261218-172539`), symlink `dist -> dist-next-20261219-075503`.
- **Fisiere:** `backend/sql/20261219_api_integrations_per_location.sql`, `..._down.sql`,
  `backend/src/modules/superadmin/constants/superadmin.constants.ts`,
  `.../repositories/clinic-integrations.queries.ts`, `.../repositories/clinic-integrations.repository.ts`,
  `.../services/clinic-integrations.service.ts`, `.../controllers/clinic-integrations.controller.ts`,
  `.../superadmin.routes.ts`, `.../types/clinic-integrations.types.ts`,
  `backend/src/modules/superadmin/services/medsoft-busy.service.ts`,
  `backend/src/modules/appointment-availability/services/appointment-availability.service.ts`,
  `backend/src/modules/medsoft-busy/medsoft-busy.service.ts`,
  `frontend/src/modules/superadmin/superadmin.api.ts`, `clinic-integrations.types.ts`,
  `ClinicIntegrationsCard.tsx`, `docs/SCHIMBARI.md`.
- **Verificare (comanda → output):**
  - migrare: `UPDATE 1`; `select ... from clinic_api_integrations` → `4 | 2 | 2 | medsoft | t | ktlmed`;
    constrângeri: `UNIQUE (clinic_id, location_id, provider)` + `FOREIGN KEY (location_id)`.
  - `tsc --noEmit` backend → `exit=0`; `npm run build` frontend → `built in 16.90s`.
  - deploy: `systemctl is-active medreminder-app medreminder-sms-worker` → active/active;
    `https://med.agentok.ro/` → 200 cu `assets/index-tAUoCtiK.js` (si pe disc si public).
  - `GET /voice/booking/availability?doctor_id=5&date=` (cheie tenant `proctohelp`, read-only):
    21.12 → 5 intervale `17:00..17:20` loc. 36 (Drobeta); 22.12 → 5 intervale `20:35..20:55` loc. 2
    (Craiova — MedSoft se aplica: liber 18:35-20:00 UTC = 20:35-22:00 RO); 23.12 → 5 intervale
    `17:00..17:20` loc. 4 (Slatina); 26.12 → 5 intervale `10:00..10:20` loc. 5 (Alexandria);
    toate `calendar_status: ok`, `has_more_slots: true`.
  - serviciu integrari (Node, read-only): `locatii clinic 2: 2=Proctohelp (Craiova) | 35=Poiana
    Mare | 3=Medical One | 4=Policlinica Lisimed | 5=Smart Medical Clinic (Alexandria) | 6=Smart
    Medical Clinic Roșiori | 36=Policlinica Elixir`; loc. 2 → `configured=true active=true
    path=ktlmed key=••••75b5`; loc. 3 si 35 → `configured=false`; loc. `999999` →
    `Locatia nu apartine clinicii selectate.`; `app.use("/superadmin", ... authMiddleware,
    superAdminMiddleware)` → ecranul e doar al platformei.
- **Limita cunoscuta / de urmat:** legatura medicului cu softul extern rămâne o singura coloana
  (`doctors.medsoft_doctor_id`); cand o a doua locatie foloseste un alt soft sau alt MedSoft, va
  trebui o mapare medic <-> id extern PE LOCATIE (tabela noua). Deocamdata doar Craiova are
  integrare, restul locatiilor merg pe calendarul din aplicatie.

### 71. Program medic: orele se aleg din 5 in 5 minute (`MED-UX-106`)
- **Ce / de ce:** sesizarea utilizatorului din 19.12.2026 — „aici https://med.agentok.ro/doctori/5/program
  pare o probleme de selectarea orelor sau afisarea lor”.
- **Cauza:** `DoctorSchedulePage.tsx` construia lista de ore din 30 in 30 de minute
  (`buildTimeOptions`, `totalMinutes += 30`), iar `Select` afiseaza eticheta doar daca `value`
  exista intre optiuni (`selectat?.label ?? ""`). In `doctor_schedules` (clinic 2) exista ore care
  nu sunt multiple de 30 — **18:40** (marti, loc. 2) si **18:25** (vineri, loc. 2) la dr. Dudu
  (doctor 5, pasul grilei 5 min) — asa ca selectoarele apareau goale si ora nu se putea alege.
  Verificat in baza: toate orele din `doctor_schedules` (toate clinicile) sunt multiple de 5
  (`18:25` si `18:40` sunt singurele care nu sunt multiple de 30); pasul grilei medicilor clinic 2:
  5, 5, 15, 30, 20 minute.
- **Ce am schimbat:** `frontend/src/modules/doctor-schedules/DoctorSchedulePage.tsx`:
  `TIME_OPTIONS_STEP_MINUTES = 5` (lista 00:00..23:55) + `withCurrentTime(...)` care pastreaza in
  lista si o valoare salvata care nu s-ar incadra in pas (date vechi), sortata cronologic.
- **Fisiere:** `frontend/src/modules/doctor-schedules/DoctorSchedulePage.tsx`, `docs/SCHIMBARI.md`.
- **Verificare (comanda → output):** `npm run build` (frontend) → `built in 5.40s`;
  dupa deploy: `https://med.agentok.ro/` → `assets/index-BFw1Bf9L.js`;
  bundle publicat `assets/DoctorSchedulePage-wCioUtyI.js` → `de=5` si
  `for(let n=0;n<1440;n+=de)` (inainte: `+=30`, zero ocurente `+=30` acum);
  `curl` pe chunk → `200`. Frontend: `dist -> dist-next-20261219-080047`
  (anteriorul `dist-next-20261219-075503` rămâne pe disc pentru rollback); backend neschimbat.

---

## 2026-12-19

### 72. Program recurent (din N în N săptămâni / lunar) + zile nelucrătoare + zile libere medic (`MED-SCHED-REC-001`, `MED-SCHED-NWD-001`, `MED-SCHED-OFF-001`) — ÎN CURS

- **Ce / de ce:** cererile utilizatorului din 19.12.2026:
  1. „trebuie sa gasim o solutie usor de gestionat. ex la dr tr severin, are program luni pe 21 din
     2 in 2 saptamani. cum putem afisa asta la program, ca este posibil sa apara aceasta situatie
     si la alte locatii sau alti medici”
  2. „la poiana mare 1 zi /luna”
  3. „trebuie sa mai tinem cont cumva si de zilele lucratoare, atat aplicatia cat si agentul”
  4. „medicul trebuie sa selecteze zilele libere, sau de concediu cand nu se fac programari”
- **Ce urmează să se schimbe (aplicat în această intrare):**
  - **BD (migrare `backend/sql/20261219_schedule_recurrence_and_non_working_days.sql` + `_down.sql`):**
    - `doctor_schedules`: `recurrence_weeks` (1 = săptămânal, 2..12 = din N în N săptămâni),
      `recurrence_anchor_date` (data primei apariții, aceeași zi a săptămânii ca `weekday`),
      `recurrence_month_week` (1..4 = a N-a `<zi>` din lună, 5 = ultima), cu constrângeri CHECK;
    - tabel nou `clinic_non_working_days` (zile închise pe clinică sau pe locație + excepții
      `is_working_day = TRUE`);
    - tabel nou `doctor_days_off` (zile libere / concediu pe medic, unică pe `(clinic_id, doctor_id, day_date)`).
  - **Sursa listei de sărbători legale:** Codul Muncii (Legea 53/2003) art. 139 alin. (1);
    zilele din 2026/2027 verificate pe zileliberelegale.ro (2026: 16 zile distincte, 2027: 17;
    Paștele ortodox 2026 = 12 aprilie, 2027 = 2 mai). Sărbătorile se calculează în cod
    (`ro-legal-holidays.ts`), nu se copiază în baza de date.
  - **Backend:** recurența și zilele închise se aplică în `AppointmentAvailabilityService`
    (listSlots / checkInterval / resolveLocationForSlot), `MedsoftBusyQueryService` (blocurile
    „Ocupat (MedSoft)”) și răspunsurile `voice-booking` (programul recurent are acum
    `recurrence_ro` + `next_occurrence_date`, iar disponibilitatea agentului sare zilele închise
    și zilele libere). Validare nouă la salvare: același medic nu poate avea program, în aceeași
    zi a săptămânii, în două locații dacă apar zile comune (`409 SCHEDULE_CONFLICT`, cu data primei
    suprapuneri).
  - **Frontend:** `DoctorSchedulePage` are selector de recurență pe fiecare zi (săptămânal / la 2,
    3, 4 săptămâni / o dată pe lună, cu „a câta zi din lună”), panoul „Zile libere / concediu” și
    panoul „Zile nelucrătoare”; `DoctorWorkspacePage` are secțiunea „Zile libere / concediu”
    pentru medicul logat; grilele de disponibilitate (`AppointmentsWizardPage`,
    `AppointmentsFormPage`, `PatientsFormPage`, `PatientReferralCard`, `FollowUpDateField`) și
    afișările de program (`DoctorWeekProgramPage`, `DoctorProfilePage`) țin cont de recurență,
    zilele nelucrătoare și zilele libere. `DoctorWeekProgramPage` nu mai scrie
    `appointment_duration_minutes: 30` (păstrează durata reală a programului/medicului).
- **Backup:**
  - bază (înainte de migrare): `/root/backups/medreminder-20261219-085714-pre-recurrence.dump`
    (293.057 octeți, pg_dump -Fc, luat înainte de `ALTER TABLE`).
  - backend dist vechi: `/root/backups/backend-dist-20261219-085755` și
    `/root/backups/backend-dist-20261219-090033` (al doilea, pentru redeploy-ul cu
    `next_occurrence_date` scos din răspunsul vocal).
  - frontend vechi: rămâne pe disc (`frontend/dist-next-20261219-080047`); symlink `dist`
    a trecut la `dist-next-20261219-085755`, apoi la `dist-next-20261219-090033` (același conținut).
- **Fișiere:**
  - SQL: `backend/sql/20261219_schedule_recurrence_and_non_working_days.sql` (+ `_down.sql`).
  - Backend nou: `backend/src/modules/doctor-schedules/doctor-schedules.recurrence.ts`,
    `backend/src/modules/non-working-days/{ro-legal-holidays.ts,non-working-days.repository.ts,`
    `non-working-days.service.ts,non-working-days.controller.ts,non-working-days.routes.ts,`
    `types/non-working-days.types.ts}`, `backend/src/modules/doctor-days-off/{doctor-days-off.repository.ts,`
    `doctor-days-off.service.ts,doctor-days-off.controller.ts,doctor-days-off.routes.ts,`
    `types/doctor-days-off.types.ts}`.
  - Backend modificat: `backend/src/app.ts`, `backend/src/modules/doctor-schedules/{doctor-schedules.controller.ts,`
    `doctor-schedules.repository.ts,doctor-schedules.service.ts,dto/create-or-update-doctor-schedule.dto.ts,`
    `dto/doctor-schedule-response.dto.ts}`, `backend/src/modules/appointment-availability/services/`
    `appointment-availability.service.ts`, `.../types/appointment-availability.types.ts`,
    `backend/src/modules/medsoft-busy/{medsoft-busy.queries.ts,medsoft-busy.service.ts}`,
    `backend/src/modules/voice-booking/{repositories/voice-booking.queries.ts,`
    `repositories/voice-booking.repository.ts,types/voice-booking.types.ts,`
    `services/voice-booking.service.ts}`, `backend/src/modules/voice-catalog/`
    `{repositories/voice-catalog.repository.ts,services/voice-catalog.service.ts}`.
  - Teste noi: `backend/tests/doctor-schedules/schedule-recurrence.unit.test.ts`,
    `backend/tests/non-working-days/ro-legal-holidays.unit.test.ts`.
  - Frontend nou: `frontend/src/modules/doctor-schedules/{schedule-occurrence.ts,`
    `non-working-days.api.ts,doctor-days-off.api.ts}`.
  - Frontend modificat: `frontend/src/modules/doctor-schedules/{doctor-schedules.types.ts,`
    `DoctorSchedulePage.tsx}`, `frontend/src/modules/appointments/{AppointmentsWizardPage.tsx,`
    `AppointmentsFormPage.tsx,components/FollowUpDateField.tsx}`, `frontend/src/modules/patients/`
    `{PatientsFormPage.tsx,components/PatientReferralCard.tsx}`, `frontend/src/modules/team/`
    `{DoctorWeekProgramPage.tsx,DoctorProfilePage.tsx}`, `frontend/src/modules/doctor-workspace/`
    `DoctorWorkspacePage.tsx`, `docs/SCHIMBARI.md`.
- **Verificare (comandă → output):**
  - `tsc --noEmit -p tsconfig.json` (backend) → fără erori; testele noi:
    `jest --config tmp/jest.unit.config.js` → `Test Suites: 2 passed, Tests: 27 passed`
    (inclusiv „din 2 în 2 luni vs a doua luni din lună: prima suprapunere 12.04.2027”).
  - `npm run build` (frontend) → `built in 5.48s`; chunk-uri publicate: `index-CLewhFh_.js`
    (200), `DoctorSchedulePage-D_Ow2KPF.js` (200, conține „Zile libere”, „La fiecare 2”,
    „Zile nelucr…”, „O dată pe lună”), `DoctorWorkspacePage-B6tjStt3.js` (200, conține „Zile libere”).
  - migrare aplicată pe `medreminder` (psql `ON_ERROR_STOP=1`): `CREATE TABLE` x2,
    `ALTER TABLE` ok; coloane noi: `recurrence_anchor_date date`, `recurrence_month_week smallint`,
    `recurrence_weeks smallint NOT NULL DEFAULT 1`; 5 constrângeri `doctor_schedules_recurrence_*`
    prezente; `clinic_non_working_days` și `doctor_days_off` cu indexurile unice/documentate;
    `doctor_schedules`: 511 rânduri, toate cu `recurrence_weeks = 1` (comportamentul de dinainte).
  - după deploy (`systemctl is-active medreminder-app medreminder-sms-worker` → active/active):
    - `GET /non-working-days?from=2026-12-19&to=2027-06-17` → 200; sărbători legale:
      `2026-12-25 Crăciunul | 2026-12-26 Crăciunul | 2027-01-01 Anul Nou | 2027-01-02 Anul Nou |
      2027-01-06 Boboteaza | 2027-01-07 Sfântul Ioan Botezătorul | 2027-01-24 Ziua Unirii
      Principatelor Române | 2027-04-30 Vinerea Mare | 2027-05-01 Ziua Muncii | 2027-05-02 Paștele
      ortodox | 2027-05-03 A doua zi de Paște | 2027-06-01 Ziua Copilului`; `entries: 0`.
    - `GET /doctor-days-off/5` → 200 `days: []`; `GET /doctor-schedules/5` → 200, 8 rânduri cu
      `recurrence_weeks=1, recurrence_anchor_date=null, recurrence_month_week=null`.
    - `POST /non-working-days` și `POST /doctor-days-off` cu dată invalidă → 400 `VALIDATION_ERROR`
      (nu s-a scris nimic).
    - agent vocal (`/voice/booking/availability`, cheie tenant `proctohelp`):
      - `doctor_id=5&date=2026-12-21` → 5 intervale `17:00..17:20` loc. 36 (Drobeta Elixir) — neschimbat;
      - `doctor_id=5&date=2026-12-26` → **0 intervale** (înainte de deploy: 5 intervale `10:00..10:20`
        Alexandria — acum blocat ca sărbătoare legală), `note_ro` = „Ziua ceruta nu are intervale
        libere. Zile cu locuri: 28.12.2026; 29.12.2026.”;
      - `doctor_id=5&date=2027-01-01` → 0 intervale (vineri, altfel 18:25–22:00 la Craiova);
      - `specialization=Proctologie&date=2026-12-21` → `schedules[].recurrence_ro` =
        „în fiecare săptămână” pentru toate cele 6 programe ale dr. Dudu.
- **Neatins / de decis de clinică:** rândurile existente rămân săptămânale (nu s-a ghicit nicio
  recurență). Dr. Dudu are încă două suprapuneri în `doctor_schedules` (luni: Poiana Mare 19:30–23:00
  + Drobeta 17:00–20:00; sâmbătă: Alexandria 10:00–16:00 + Roșiori 11:00–14:00); la salvare, o
  configurație care ar cădea în aceeași zi într-o altă locație este refuzată cu `409 SCHEDULE_CONFLICT`
  (cu data primei suprapuneri). Recurența se setează din `DoctorSchedulePage`.
- **Neacoperit (verificare):** `POST`/`DELETE` cu date valide pe `/non-working-days` și
  `/doctor-days-off` nu au fost rulate pe producție (ar fi scris în tabelele noi); verificate doar
  validările (400 la dată invalidă) + compilarea + testele unitare. De confirmat prima salvare din UI.

### 73. Program medic: pagină compactată, recurența pe același rând cu orarul + fix selectarea orelor (`MED-UX-108`)

- **Ce / de ce:** cererea utilizatorului din 19.12.2026 — „https://med.agentok.ro/doctori/5/program
  COMPACTEAZA INFORMATIILE PE ACEASTA PAGINA, RECURENTA PE ACELASI RAND CU ORARUL, SI VERIFICA DE CE
  NU POT ALEGE ORELE SI DISPARE SELECTORUL”.
- **Cauza selectorului care dispărea:** `frontend/src/shared/ui/select.tsx` — listener-ul de scroll
  (`window.addEventListener("scroll", ..., true)`) închidea lista la ORICE scroll, inclusiv la
  scroll-ul **din interiorul listei**. Lista de ore are acum 289 de intrări (00:00..23:55, pas 5 min,
  după `MED-UX-106`) și nu se poate ajunge la oră fără scroll în listă → lista se închidea imediat
  ce era derulată. Fix: scroll-ul care pornește din interiorul listei (`listRef`) nu mai închide
  lista; rămân închise doar scroll-ul paginii, resize, Escape și click-ul în afară.
- **Ce am schimbat (UI `DoctorSchedulePage`):**
  - antet compact: titlu + selector locație pe același rând, fără badge-ul „Program” și fără text
    explicativ; avertismentul de specializare e o singură linie;
  - „Program pe zile”: un singur card, „Durată consultație” pe rândul titlului, cap de tabel
    „Zi | Orar | Recurență”; fiecare zi = un singur rând: `Luni` · `start – end` · selector recurență
    (Săptămânal / La 2 / 3 / 4 săptămâni / Lunar) + („a câta zi din lună” sau data primei apariții)
    inline; textul „Se repetă: …” a fost scos (selectul spune deja recurența);
  - „Zile libere / concediu” și „Zile nelucrătoare”: titlu + formular pe același rând, liste compacte
    (chip-uri), fără paragrafe explicative; butoanele scurtate („Adaugă”, „Deschide”, „Anulează”);
  - bara de salvare compactată („Salvează”, „Fără modificări.” / „N zile modificate.”).
- **Fișiere:** `frontend/src/modules/doctor-schedules/DoctorSchedulePage.tsx`,
  `frontend/src/shared/ui/select.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** frontend vechi rămâne pe disc: `frontend/dist-next-20261219-090033`;
  `dist` a trecut la `dist-next-20261219-091311`.
- **Verificare (comandă → output):**
  - `tsc --noEmit` (frontend) → fără erori; `npm run build` → `built in 5.76s`;
  - după deploy: `https://med.agentok.ro/` → `assets/index-DnCMctUQ.js`;
    `assets/DoctorSchedulePage-BhhedJ-M.js` → 200; chunk-ul conține „Program pe zile”, „Orar”,
    „Recurență”, „Săptămânal”, „La 2 săptămâni”, „Lunar”, „Zile libere / concediu”, „Zile nelucrătoare”.
- **Neacoperit:** comportamentul de scroll în listă nu a fost testat automat în browser (necesită
  sesiune); verificat prin citirea codului: `inchideLaDerulare` ignoră evenimentele al căror target
  este în `listRef`.

### 74. Zile libere / concediu: picker cu bifare multiplă, în stilul grilei de reprogramare (`MED-SCHED-OFF-002`)

- **Ce / de ce:** cererile utilizatorului din 19.12.2026 — „LA SELECTORUL DE CONCEDIU NU TREBUIE SA
  ALEG CATE O ZI VREAU UN PICKER UNDE SA POT BIFA MAI MULTE ZILE O DATA”, „SA ARATA CA CEL DE LA
  REPROGRAMARE PACIENT”.
- **Ce am schimbat:**
  - component nou `frontend/src/modules/doctor-schedules/DoctorDaysOffPicker.tsx` — grilă de 7
    coloane ca `patients/components/ScheduleGrid.tsx` (aceleași stiluri: `border-[#E3E5DE]`, ziua
    selectată `border-primary bg-primary text-white`), navigare pe perioadă (‹ ›), comutator
    Săptămână / Lună; celulele arată `liber` / `concediu` / `se scoate` / `închisă` (sărbătoare
    legală sau zi închisă de clinică, din `/non-working-days`); se pot bifa mai multe zile (set
    local), iar „Salvează” trimite diferența: `POST /doctor-days-off` pentru zilele adăugate +
    `DELETE /doctor-days-off/:doctorId/:day_date` pentru cele scoase; „Renunță” revine la selecția
    salvată; câmp „Motiv” (implicit „Concediu”).
  - folosit în două locuri: `DoctorSchedulePage` (`/doctori/:id/program`) și `DoctorWorkspacePage`
    (`/zona-medicului`); vechiul câmp de dată unică + lista de chip-uri au fost scoase.
- **Fișiere:** `frontend/src/modules/doctor-schedules/DoctorDaysOffPicker.tsx` (nou),
  `frontend/src/modules/doctor-schedules/DoctorSchedulePage.tsx`,
  `frontend/src/modules/doctor-workspace/DoctorWorkspacePage.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** frontend vechi pe disc: `frontend/dist-next-20261219-091311`;
  `dist` → `dist-next-20261219-092111`.
- **Verificare (comandă → output):** `tsc --noEmit` fără erori; `npm run build` → `built in 5.49s`;
  public `https://med.agentok.ro/` → `assets/index-BYiVIGLr.js`; chunk nou
  `DoctorDaysOffPicker-BuNOqLGq.js` → 200, conține „Bifează zilele”, „concediu”, „se scoate”,
  „închisă”, „Săptămână”, „Lună”, „Renunță”, „Salvează”.
- **Neacoperit:** salvarea efectivă din picker nu a fost apăsată pe producție (ar scrie în
  `doctor_days_off`); fluxul folosește aceleași endpoint-uri deja verificate pentru validare.

### 75. Picker zile libere: carduri mai mici + zilele nelucrătoare cu contrast mare (`MED-UX-109`)

- **Ce / de ce:** cererea utilizatorului din 19.12.2026: „POTI FACE CARDURILE MAI MICI, si sa fie mai
  vizibile cele nelucratoare ( contrast mai mare)”.
- **Ce am schimbat:** doar stilurile celulelor din `DoctorDaysOffPicker.tsx` (fără logică/API):
  - carduri mai mici: padding `px-1 py-1.5` → `px-0.5 py-1`; etichetele (zi săptămână, lună, stare)
    `text-[14px]` → `text-[11px] leading-3`; numărul zilei `leading-5` → `leading-4`;
  - zilele nelucrătoare (sărbătoare legală / zi închisă de clinică): înainte `border-[#E9ECE5]
    bg-[#F7F8F4] text-[#A9B6B6]` (aproape invizibile) → acum `border-[#C2410C]/60 bg-[#FFE8D2]
    text-[#7A3410]`, numărul zilei tăiat (`line-through decoration-[#7A3410]/70`), textul „închisă”
    `font-medium`; etichetele din celulă trec pe `#7A3410` (nu pe gri deschis).
- **Fișiere:** `frontend/src/modules/doctor-schedules/DoctorDaysOffPicker.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** frontend anterior păstrat pe disc: `frontend/dist-next-20261219-092111`;
  `dist` → `dist-next-20261219-092512`.
- **Verificare (comandă → output):** `tsc --noEmit` fără erori; `npm run build` → `built in 5.42s`;
  public `https://med.agentok.ro/` → `assets/index-C29Bfr16.js`; chunk
  `DoctorDaysOffPicker-JvEwpfAe.js` → 200, conține `FFE8D2` (1), `7A3410` (5), `C2410C` (1),
  `line-through` (1), `leading-3` (3), „Bifează zilele”, „se scoate”, „închisă”;
  CSS `index-Dp9q4V8e.css` → 200, conține `FFE8D2`, `7A3410`, `C2410C`, `leading-3`, `px-0.5`.
- **Neacoperit:** aspectul nu a fost privit într-o sesiune reală (fără login în browser);
  verificat prin clasele prezente în bundle-ul public și în CSS.

### 76. Picker zile libere: „lucrătoare” în loc de „liber”, weekend evidențiat separat + calendarul 2027 verificat (`MED-UX-110`)

- **Ce / de ce:** cererile utilizatorului din 19.12.2026: „in cele lucratoare scrie lucratoare nu
  liber” și „si verifica si calendarul pt 2027 sa aiba corect zilele lucraotare”.
- **Ce am schimbat (doar UI, în `DoctorDaysOffPicker.tsx`):**
  - textul stării pentru o zi normală: „liber” → „lucrătoare” (cu `truncate`, ca să nu iasă din
    cardul mic);
  - sâmbăta și duminica nu mai sunt etichetate „lucrătoare”, ci „weekend” (fundal `#F1F3ED`, text
    `#54666B`, hover `#E9ECE5`) — weekendul nu e zi lucrătoare de drept; o zi de weekend rămâne
    totuși bifabilă ca zi liberă/concediu;
  - ordinea stărilor: `concediu` (bifată) → `se scoate` (salvată, debifată) → `închisă` (sărbătoare
    legală / zi închisă de clinică) → `weekend` → `lucrătoare`.
- **Verificare calendar 2027 (modulul de pe producție, `backend/dist/.../ro-legal-holidays.js`):**
  17 sărbători legale — `2027-01-01 vin Anul Nou | 2027-01-02 sâm Anul Nou | 2027-01-06 mie
  Boboteaza | 2027-01-07 joi Sfântul Ioan Botezătorul | 2027-01-24 dum Ziua Unirii Principatelor
  Române | 2027-04-30 vin Vinerea Mare | 2027-05-01 sâm Ziua Muncii | 2027-05-02 dum Paștele ortodox |
  2027-05-03 lun A doua zi de Paște | 2027-06-01 mar Ziua Copilului | 2027-06-20 dum Rusaliile |
  2027-06-21 lun A doua zi de Rusalii | 2027-08-15 dum Adormirea Maicii Domnului | 2027-11-30 mar
  Sfântul Andrei | 2027-12-01 mie Ziua Națională a României | 2027-12-25 sâm Crăciunul |
  2027-12-26 dum Crăciunul`. Comparat cu lista națională 2027 de pe timeanddate.com
  (`/holidays/romania/2027`) — **identică** (17/17; Paște ortodox 2 mai, Vinerea Mare 30 aprilie,
  Rusaliile 20–21 iunie). Zile lucrătoare 2027: L–V = 261, din care 9 cad în sărbători legale
  (1 ian, 6 ian, 7 ian, 30 apr, 3 mai, 1 iun, 21 iun, 30 nov, 1 dec) → **252 zile lucrătoare**,
  104 zile de weekend.
- **Fișiere:** `frontend/src/modules/doctor-schedules/DoctorDaysOffPicker.tsx`, `docs/SCHIMBARI.md`.
- **Backup / deploy:** `dist` → `dist-next-20261219-092903` (anterior: `dist-next-20261219-092750`,
  `dist-next-20261219-092512`).
- **Verificare build/public:** `tsc --noEmit` fără erori; `npm run build` → `built in 5.73s`;
  `https://med.agentok.ro/` → `assets/index-BeLcCXEY.js`; chunk `DoctorDaysOffPicker-C6KrvJEx.js`
  → 200, conține `"weekend"`, „lucrătoare”, `F1F3ED`, `54666B`, `FFE8D2`, `7A3410`, „se scoate”,
  „închisă”; CSS `index-C81i6cLv.css` → 200, conține `F1F3ED`, `54666B`, `E9ECE5`, `FFE8D2`.
- **Neacoperit:** aspectul nu a fost privit într-o sesiune reală (fără login în browser);
  intervalele din picker se opresc la azi + 365 zile (19.12.2027), deci 25–26.12.2027 nu sunt
  vizibile în picker (sunt însă corecte în calculul de mai sus).

### 77. Fix: salvare program medic → „invalid input syntax for type bigint: 2026-12-21” (`MED-SCHED-REC-002`)

- **Simptom (raportat de utilizator, 19.12.2026):** „Nu am putut salva programul doctorului /
  `invalid input syntax for type bigint: "2026-12-21"`”.
- **Cauza:** `backend/src/modules/doctor-schedules/doctor-schedules.repository.ts`,
  `upsertByDoctorIdAndWeekday` — parametrii erau trimisi în ordinea
  `[clinicId, doctorId, recurrence_weeks, recurrence_anchor_date, recurrence_month_week, weekday,
  location_id, start_time, end_time, duration, is_active]`, dar `upsertQuery` îi așteaptă în ordinea
  `$1 clinic_id, $2 doctor_id, $3 weekday, $4 location_id, $5 start_time, $6 end_time,
  $7 appointment_duration_minutes, $8 is_active, $9 recurrence_weeks, $10 recurrence_anchor_date,
  $11 recurrence_month_week`. Astfel `recurrence_anchor_date` („2026-12-21”) ajungea în
  `location_id` (`bigint`). Bug introdus în 4bbc54d (MED-SCHED-REC-001); până acum salvarea nu fusese
  testată pe producție (doar validările 400).
- **Fix:** parametrii sunt trimiși în ordinea cerută de query (recurența la pozițiile 9–11).
  Test de regresie nou:
  `backend/tests/doctor-schedules/doctor-schedules.repository.unit.test.ts` (verifică exact vectorul
  de parametri pentru „din 2 în 2 săptămâni” cu anchor „2026-12-21” și pentru programul săptămânal).
- **Fișiere:** `backend/src/modules/doctor-schedules/doctor-schedules.repository.ts`,
  `backend/tests/doctor-schedules/doctor-schedules.repository.unit.test.ts` (nou), `docs/SCHIMBARI.md`.
- **Backup / deploy:** backend anterior: `/root/backups/backend-dist-20261219-093428`; restart
  `medreminder-app` + `medreminder-sms-worker` → `active / active`.
- **Verificare (comandă → output):**
  - `jest --config tmp/jest.unit.config.js --runInBand` → `Test Suites: 3 passed, Tests: 29 passed`.
  - `tsc -p tsconfig.json` (backend) → fără erori; în `dist/.../doctor-schedules.repository.js`:
    parametrii în ordinea `clinicId, doctorId, weekday, requestDto.location_id, start_time, end_time,
    appointment_duration_minutes, is_active, recurrence_weeks ?? 1, recurrence_anchor_date ?? null,
    recurrence_month_week ?? null`.
  - pe producție: `GET /doctor-schedules/5` → 200, 7 rânduri (luni loc 36, mar/mie/joi/vineri loc 2,
    sâmbătă loc 5 + loc 6); **`PUT /doctor-schedules/5/1` cu exact valorile existente** (loc 36,
    17:00–20:00, dur 5, is_active true, weeks 1, anchor null) → **200**, `doctor_schedule_id: 609`;
    re-citire: toate valorile identice (s-a modificat doar `updated_at`: `2026-12-19 11:34:54`).
- **Rând atins:** `doctor_schedules.doctor_schedule_id = 609` — doar `updated_at` (no-op; nicio
  valoare de business schimbată); nu s-a activat nicio recurență și nu s-a șters nimic.
- **Neacoperit / de făcut de clinică:** recurența reală a dr. Dudu (ex. luni „din 2 în 2 săptămâni”
  cu data de start 21.12.2026 la loc. 36 / Tr. Severin) nu a fost setată de mine — se salvează din
  `/doctori/5/program`; rămân și cele două suprapuneri existente (luni Poiana Mare/Drobeta,
  sâmbătă Alexandria/Roșiori) care vor da `409 SCHEDULE_CONFLICT` până se alege altă recurență.

### 78. Program medic: aceeași zi în 2 locații permisă cu ≥ 30 min între programe (`MED-SCHED-REC-003`)

- **Ce / de ce:** cererea utilizatorului din 19.12.2026: „medicul trebuie sa poate avea programari in
  aceeasi zi in 2 locatii daca este un interval de 30 min intre ele”.
- **Ce am schimbat (fără migrare de schemă):**
  - `backend/src/modules/doctor-schedules/doctor-schedules.recurrence.ts`: `ScheduleRecurrenceFields`
    capătă `start_time` / `end_time`; constantă nouă `MIXED_LOCATION_MIN_GAP_MINUTES = 30` (cu sursa
    citată); funcții noi `dailyGapMinutes(left, right)` (minute libere între două intervale din
    aceeași zi; negativ = suprapuse; `null` = lipsesc orele) și
    `locationsSeparatedEnough(left, right, minGap = 30)`. În `firstConflictDateIso`, după verificarea
    de zi a săptămânii și de activ, dacă `locationsSeparatedEnough` → **null** (nu e conflict). Fără
    ore în date, rămâne comportamentul vechi (aceeași zi = conflict).
  - `backend/src/modules/doctor-schedules/doctor-schedules.service.ts`: mesajul de `409
    SCHEDULE_CONFLICT` spune acum „…doar cu cel puțin 30 de minute între programe; modifică orele sau
    recurența, ori șterge mai întâi acea zi.” (folosește constanta).
  - Teste noi în `backend/tests/doctor-schedules/schedule-recurrence.unit.test.ts` (6 cazuri: exact
    30 min libere → OK; 29 min → conflict; ordine inversă; suprapunere; fără ore → comportament
    vechi; lunar vs săptămânal cu 30 min libere → OK).
- **Fișiere:** `backend/src/modules/doctor-schedules/doctor-schedules.recurrence.ts`,
  `backend/src/modules/doctor-schedules/doctor-schedules.service.ts`,
  `backend/tests/doctor-schedules/schedule-recurrence.unit.test.ts`, `docs/SCHIMBARI.md`.
- **Backup / deploy:** `/root/backups/backend-dist-20261219-100814`; restart `medreminder-app` +
  `medreminder-sms-worker` → `active / active`.
- **Verificare (comandă → output):**
  - `jest --config tmp/jest.unit.config.js --runInBand` → `Test Suites: 3 passed, Tests: 35 passed`;
    `tsc -p tsconfig.json` → fără erori.
  - pe producție (fără modificări de business): `PUT /doctor-schedules/5/4` cu exact valorile
    existente (joi, loc 3, 17:00–20:00) → **200** (rândul 594, doar `updated_at`); `PUT
    /doctor-schedules/5/6` cu valorile existente (sâmbătă, loc 6, 11:00–14:00) → **409
    SCHEDULE_CONFLICT** cu mesajul nou: „Medicul are deja program sâmbătă la locația „Smart Medical
    Clinic” (10:00–16:00, în fiecare săptămână) care se suprapune pe aceeași zi (prima suprapunere:
    19.12.2026). Un medic poate lucra în două locații în aceeași zi doar cu cel puțin 30 de minute
    între programe…”.
  - în DB, dr. 5 (clinic 2) are acum 8 rânduri — **modificate de clinică din UI după fixul #77**
    (nu de mine): luni loc 36 `weeks=2, anchor=2026-12-21` (id 609) + luni loc 35 `weeks=4,
    anchor=2026-12-28` (id 612) — parități diferite, deci fără conflict; marți și vineri loc 2
    `15:00–20:00` (id 599/600). Sâmbăta rămân cele două rânduri suprapuse (loc 5 10:00–16:00 + loc 6
    11:00–14:00).
- **Neacoperit:** nu am creat date de test pe producție pentru cazul „30 min libere” (ar fi însemnat
  scriere în `doctor_schedules`); regula e acoperită de testele unitare și de mesajul 409 verificat
  live. Verificarea live completă = salvarea din UI a două programe în aceeași zi, în locații
  diferite, cu ≥ 30 min între ele.

### 79. Agent vocal: apeluri prin numărul clinicii deviat (0351 430 076) — rezervarea nu mai e blocată de `PATIENT_PHONE_IS_CLINIC` (`MED-VOICE-PHONE-007`)

- **Context:** apelul `conv_4001ma6syfk0fbtrysbx933g53n4` din 19.12.2026, 11:25:53 (3:24) de pe
  0351430076 a eșuat la `creeaza_hold` cu HTTP 409 `PATIENT_PHONE_IS_CLINIC` (de 3 ori) și la
  `creeaza_solicitare` (`/voice/booking/callback`) cu același 409 (de 3 ori) — nimic salvat
  (`voice_requests` = 0 rânduri pentru acest număr). Agentul a spus „eroare tehnică”.
- **De ce:** 0351 430 076 = 0351430076 este numărul clinicii (`clinic_locations.location_id = 2,
  Proctohelp, phone "0351 430 076"`), iar apelurile primite pe el sunt deviate către +40351060014
  (numărul agentului). Numărul apelantului nu poate fi identificat din telefonie:
  - Telnyx CDR `sip-trunking` (`id 2fd25d61-fb8e-11f1-9145-42f4fc750857`, `sip_call_id
    a1cf5993-fa24-41c8-98a6-1dac97a16c6b`): `cli +40351430076`, `caller_number 0351430076`,
    `sip_from_url 0351430076@sip.telnyx.com` — doar numărul deviat;
  - ElevenLabs: `external_number 0351430076`, `agent_number 40351060014`,
    `sip_header_dynamic_variables: {}`; `GET .../conversations/{id}/sip-messages` → 0 mesaje;
  - 0351430076 **nu** este în contul Telnyx (`GET /v2/phone_numbers?filter[phone_number]=+40351430076`
    → 0 rezultate) — devierea se face la operatorul/PBX-ul clinicii, înainte de Telnyx.
  Nr. apelantului ar apărea doar dacă operatorul care deviază îl trimite într-un header SIP
  (`Diversion` / `History-Info` / `P-Asserted-Identity`) — de confirmat cu operatorul și, dacă
  există, de mapat în ElevenLabs (`sip_header_dynamic_variables`, acum gol).
- **Ce am schimbat (backend):**
  - `backend/src/modules/voice-booking/utils/voice-phone.utils.ts`: funcție nouă
    `patientPhoneOrEmpty(clinicPhones, spokenPhone, callerId)` = `pickPatientPhone(...) ?? ""`.
  - `backend/src/modules/voice-booking/services/voice-booking.service.ts`: `resolvePatientPhone`
    întoarce `patientPhoneOrEmpty(...)`, deci când și numărul spus și `caller_id` sunt ale clinicii
    (apel deviat) rămâne `""` în loc să trimită numărul clinicii mai departe → nu mai apare
    `409 PATIENT_PHONE_IS_CLINIC`; fluxul cere numărul personal al pacientului
    (`400 CALLER_IDENTITY_REQUIRED`, mesaj actualizat: „…cere-i un numar de telefon personal
    (10 cifre; numarul clinicii nu se foloseste, inclusiv cand apelul vine prin numarul clinicii)”).
  - Teste noi în `backend/tests/voice-booking/voice-phone.utils.unit.test.ts` (3 cazuri
    `patientPhoneOrEmpty`).
- **Ce am schimbat (agentul live `agent_6501m6rsr4t4f3xtvjmbas9mzp5j`, verificat că are
  +40351060014):** secțiunea `# NUMĂRUL DE TELEFON AL PACIENTULUI` — regula nouă: dacă
  `{{system__caller_id}}` este 0351430076 sau orice număr din `datele_clinicii` (`clinic_phone`,
  `locations[].phone`), agentul nu întreabă „Vă pot contacta pe numărul de pe care sunați?” și nu
  trimite acel număr în `caller_phone`, ci spune „Nu îmi apare numărul dumneavoastră. Pe ce număr
  personal vă putem contacta?” și cere numărul cifră cu cifră; regula veche (`{{system__caller_id}}`
  pentru „numărul de pe care sun”) rămâne valabilă doar când apelantul NU e număr al clinicii.
  Prompt 15.055 → **15.684** caractere. Snapshot: `docs/agent-vocal-proctohelp-prompt-live-2026-12-19.txt`.
- **Backup-uri:** agent JSON înainte de PATCH: `/root/backups/agent-live-backup-20261219102802.json`
  (+ `/tmp/agent-live-backup-20261219102802.json`); backend anterior:
  `/root/backups/backend-dist-20261219-102715`.
- **Fișiere:** `backend/src/modules/voice-booking/utils/voice-phone.utils.ts`,
  `backend/src/modules/voice-booking/services/voice-booking.service.ts`,
  `backend/tests/voice-booking/voice-phone.utils.unit.test.ts`,
  `docs/agent-vocal-proctohelp-prompt-live-2026-12-19.txt`, `docs/SCHIMBARI.md`.
- **Verificare (comandă → output):**
  - `jest --config tmp/jest.unit.config.js --runInBand` → `Test Suites: 4 passed, Tests: 55 passed`;
    `tsc -p tsconfig.json` → fără erori; servicii după deploy → `active / active`.
  - live, fără scriere: `POST http://127.0.0.1:4102/voice/booking/holds` cu `caller_phone` =
    `caller_id` = `0351430076` → **400 `CALLER_IDENTITY_REQUIRED`** (nu mai e 409
    `PATIENT_PHONE_IS_CLINIC`); `voice_requests` total 3 → 3, `appointment_holds` total 35 → 35
    (nimic scris).
  - agent după PATCH: `prompt_identic_cu_nou: true` (15.684), `tool_ids_neschimbate: true`,
    `llm_neschimbat: true`, `first_message_neschimbat: true`, `language_neschimbata: true`,
    `voice_neschimbat: true`, `asr_neschimbat: true`, `dynamic_variables_neschimbate: true`.
- **Neacoperit / de decis:**
  - nu am testat un apel real nou prin 0351 430 076 (de verificat cu un apel din fixul clinicii:
    agentul trebuie să ceară numărul personal, iar rezervarea să treacă);
  - numărul real al apelantului rămâne necunoscut până când operatorul care deviază 0351 430 076
    trimite apelantul original într-un header SIP (sau se schimbă modul de deviere);
  - uneltele agentului au `tool_error_handling_mode = "auto"` (mesajele JSON de eroare ajung la
    model doar ca „Error code: 4xx. Details: HTTP 4xx”); de analizat separat `passthrough`.

### 80. Agent vocal: întrebarea despre telefon, fără explicația „nu îmi apare numărul” (`MED-VOICE-PHONE-007b`)

- **Ce / de ce:** cererea utilizatorului din 19.12.2026: „eu zic sa intrebi direct **Pe ce număr de
  telefon vă putem contacta?** fara precizarea ca nu iti apare nr”.
- **Ce am schimbat:**
  - promptul agentului live `agent_6501m6rsr4t4f3xtvjmbas9mzp5j` (verificat că are +40351060014):
    în `# NUMĂRUL DE TELEFON AL PACIENTULUI`, textul „spui «Nu îmi apare numărul dumneavoastră. Pe ce
    număr personal vă putem contacta?» și ceri numărul cifră cu cifră.” → „spui «Pe ce număr de
    telefon vă putem contacta?» și ceri numărul cifră cu cifră.” Prompt 15.684 → **15.648**
    caractere; restul neschimbat.
  - descrierea uneltei `creeaza_hold` (`tool_6001m6b5aj5cem0820gyyagsmm75`): exemplul
    „Vă pot contacta pe numărul de pe care sunați?” → „Pe ce număr de telefon vă putem contacta?”;
    `api_schema`, nume și `tool_error_handling_mode` neschimbate (descriere 435 caractere).
- **Backup-uri:** agent: `/root/backups/agent-live-backup-20261219103354.json`;
  unealtă: `/root/backups/tool-creeaza_hold-backup-20261219103411.json`
  (plus `/root/backups/tool-creeaza_hold-backup-20261219103354.json` din rularea care s-a oprit
  înainte de PATCH, fără modificări).
- **Fișiere:** `docs/agent-vocal-proctohelp-prompt-live-2026-12-19.txt` (snapshot actualizat),
  `docs/SCHIMBARI.md`.
- **Verificare (comandă → output):** `PATCH` agent HTTP 200 → `prompt_identic: true`, lungime 15.648,
  `are_intrebare_noua: true`, `fara_text_vechi: true`, `tool_ids_neschimbate: true`,
  `llm_neschimbat: true`, `first_message_neschimbat: true`, `language_neschimbata: true`;
  `PATCH` unealtă HTTP 200 → `descriere_noua: true`, `fara_intrebarea_veche: true`,
  `api_schema_neschimbat: true`, `name_neschimbat: true`, `error_mode_neschimbat: true`.
- **Neacoperit:** nu am făcut un apel real nou; de confirmat cu un apel din fixul clinicii că agentul
  pune întrebarea exact în forma cerută și că rezervarea trece cu numărul spus.

### 81. Agent vocal: „Vă mai pot ajuta cu ceva?” o singură dată pe apel (`MED-VOICE-UX-111`)

- **Ce / de ce:** observația utilizatorului din 19.12.2026: „agentul insista de prea multe ori va mai
  pot ajuta cu ceva? in ultimul apel.” În apelul `conv_1301ma6y3884ee5amwt2c9zr7axe` (19.12.2026
  10:38 UTC, 227 s, de pe 0351430076 — apel în care **programarea s-a confirmat** după fixul #79/#80)
  întrebarea a apărut de **5 ori** (129 s, 139 s, 153 s, 167 s, 205 s), de fiecare dată după câte un
  răspuns informativ; și în apelul `conv_4001ma6syfk0fbtrysbx933g53n4` tot de 5 ori.
- **Ce am schimbat (promptul agentului live `agent_6501m6rsr4t4f3xtvjmbas9mzp5j`, verificat că are
  +40351060014):** 3 înlocuiri (15.648 → **16.383** caractere):
  - pasul 8 din flux: „Întrebarea se pune O SINGURĂ DATĂ în tot apelul: NU o adaugi după răspunsurile
    informative și NU o repeți după ce pacientul pune altă întrebare.”
  - `# DACĂ PACIENTUL REFUZĂ`: după o întrebare informativă (preț, asigurare, program, adresă, orașe,
    medici) răspunzi și te oprești — fără „Vă mai pot ajuta cu ceva?” / „…cu altceva?”;
  - `# ÎNCHEIEREA APELULUI`: „Vă mai pot ajuta cu ceva?” se spune O SINGURĂ DATĂ în tot apelul —
    după confirmarea programării (sau după notarea solicitării); dacă apelul e doar informativ, o
    dată la final; dacă pacientul pune altă întrebare, răspunzi și NU o mai repeți.
- **Ce am schimbat (backend):** `voice-booking.service.ts`, `note_ro` din `finalize` (răspunsul după
  `confirma_programare`): „Intreaba «Va mai pot ajuta cu ceva?» O SINGURA DATA in tot apelul, dupa
  aceasta confirmare, si ASTEPTA raspunsul; daca ai intrebat deja in acest apel, nu mai repeta
  intrebarea. … si nu adauga intrebarea dupa raspunsurile informative (pret, asigurare, program,
  adresa).”
- **Backup-uri:** agent: `/root/backups/agent-live-backup-20261219104627.json`; backend anterior:
  `/root/backups/backend-dist-20261219-104649`.
- **Fișiere:** `backend/src/modules/voice-booking/services/voice-booking.service.ts`,
  `docs/agent-vocal-proctohelp-prompt-live-2026-12-19.txt` (snapshot actualizat), `docs/SCHIMBARI.md`.
- **Verificare (comandă → output):** PATCH agent HTTP 200 → `prompt_identic: true` (16.383),
  `regula_odata: true`, `fara_vechiul_text: true`, `tool_ids_neschimbate: true`,
  `llm_neschimbat: true`, `first_message_neschimbat: true`, `language_neschimbata: true`;
  `tsc -p tsconfig.json` fără erori; `jest` → `Test Suites: 4 passed, Tests: 55 passed`; după deploy
  `medreminder-app` + `medreminder-sms-worker` → `active / active`; în
  `dist/.../voice-booking.service.js`: „Intreaba «Va mai pot ajuta cu ceva?» O SINGURA DATA in tot
  apelul…”.
- **Neacoperit:** nu am un apel real nou după acest PATCH; de confirmat la următorul apel (întrebarea
  trebuie să apară o singură dată, după confirmare).

### 82. Agent vocal: a 2-a / a 3-a verificare „mai aveți nevoie de ceva?” cu ALTE formulări (`MED-VOICE-UX-111b`)

- **Ce / de ce:** cererea utilizatorului din 19.12.2026: „as incerca totusi si alte formulari, pentru
  a doua sau a 3a intrebare, dar nu tot «va mai pot ajuta cu altceva»”.
- **Ce am schimbat (promptul agentului live `agent_6501m6rsr4t4f3xtvjmbas9mzp5j`, verificat că are
  +40351060014):** 16.383 → **16.894** caractere:
  - pasul 8 din flux: „NU o adaugi după răspunsurile informative și NU o repeți cu aceleași cuvinte;
    dacă mai verifici o dată (după o nouă întrebare a pacientului), folosești ALTĂ formulare”;
  - `# ÎNCHEIEREA APELULUI` — bullet nou: „Dacă pacientul pune și alte întrebări și vrei să verifici
    încă o dată dacă mai are nevoie de ceva, folosești ALTĂ formulare, scurtă și diferită: «Mai aveți
    nevoie de ceva?», «Doriți să vă mai ajut cu ceva?», «Vă mai pot fi de folos cu ceva?», «Aveți și
    alte întrebări?». Nu repeți «Vă mai pot ajuta cu ceva?» / «Vă mai pot ajuta cu altceva?» și nu
    folosești aceeași formulare de două ori în același apel; cel mult una-două verificări în tot
    apelul.”
- **Ce am schimbat (backend):** `voice-booking.service.ts`, `note_ro` din `finalize`: „Intreaba «Va
  mai pot ajuta cu ceva?» O SINGURA DATA in tot apelul … nu repeta aceeasi formulare — daca mai
  verifici o data (dupa o noua intrebare a pacientului), foloseste alta formulare, scurta (ex. «Mai
  aveti nevoie de ceva?», «Doriti sa va mai ajut cu ceva?») … nu adauga nicio intrebare dupa
  raspunsurile informative (pret, asigurare, program, adresa).”
- **Backup-uri:** agent: `/root/backups/agent-live-backup-20261219104837.json`; backend anterior:
  `/root/backups/backend-dist-20261219-104858`.
- **Fișiere:** `backend/src/modules/voice-booking/services/voice-booking.service.ts`,
  `docs/agent-vocal-proctohelp-prompt-live-2026-12-19.txt`, `docs/SCHIMBARI.md`.
- **Verificare (comandă → output):** PATCH agent HTTP 200 → `prompt_identic: true` (16.894),
  `formulare_alternative_prezente: true`, `fara_regula_veche_stricta: true`,
  `tool_ids_neschimbate: true`, `llm_neschimbat: true`, `first_message_neschimbat: true`,
  `language_neschimbata: true`; `tsc` fără erori; `jest` → `4 passed, 55 passed`; după deploy
  `active / active`; în `dist/.../voice-booking.service.js`: „nu repeta aceeasi formulare — daca mai
  verifici o data …”.
- **Neacoperit:** de confirmat la următorul apel (formulările alternative să apară natural, fără
  reluarea lui „Vă mai pot ajuta cu altceva?”).

### 83. „Zile libere / concediu” scos din `/zona-medicului` — rămâne doar pe `/doctori/:id/program` (`MED-UX-112`)

- **Ce / de ce:** cererea utilizatorului din 19.12.2026: „`https://med.agentok.ro/zona-medicului` aici
  nu are ce căuta secțiunea Zile libere / concediu, ci doar aici `https://med.agentok.ro/doctori/5/program`”.
- **Ce am schimbat:** în `DoctorWorkspacePage.tsx` am scos randarea
  `<DoctorDaysOffPicker doctorId={doctorId} />` (blocul `{doctorId === null ? null : …}`) și importul
  `DoctorDaysOffPicker`. `DoctorSchedulePage.tsx` (ruta `/doctori/:id/program`) rămâne neschimbat.
- **Fișiere:** `frontend/src/modules/doctor-workspace/DoctorWorkspacePage.tsx`, `docs/SCHIMBARI.md`.
- **Backup / deploy:** frontend anterior păstrat: `frontend/dist-next-20261219-092903`;
  `dist` → `dist-next-20261219-105319`.
- **Verificare (comandă → output):** `tsc --noEmit` fără erori; `npm run build` → `built in 17.57s`;
  public `https://med.agentok.ro/` → `assets/index-BNNioZqs.js`;
  `DoctorWorkspacePage-h53fv5ju.js` (200): „Zile libere / concediu” = 0, „Bifează zilele” = 0,
  referințe `DoctorDaysOffPicker` = 0; `DoctorSchedulePage-CjdYNGcG.js` (200): „Zile libere / concediu”
  = 1, „Bifează zilele” = 1 (componenta e acum inclusă în chunk-ul paginii de program, nu mai există
  chunk separat `DoctorDaysOffPicker-*`).
- **Neacoperit:** nu am deschis paginile într-o sesiune logată; verificat prin chunk-urile publice.

### 84. Zona medicului: medicul își poate anula programarea din card (`MED-DOCTOR-CANCEL-001`)

- **Ce / de ce:** cererea utilizatorului din 19.12.2026: „Un medic ar trebui sa poate si el sa-si
  anuleze o programare.” Pe `/programari/:id` butonul „Anulează programarea” exista deja pentru orice
  utilizator logat, dar în `/zona-medicului` meniul „···” al cardului nu avea decât „Anulează sosirea”.
- **Ce am schimbat (doar frontend):** în `DoctorWorkspacePage.tsx`, în meniul „···” al programării
  apare **„Anulează programarea”** (buton roșu-deschis) când programarea nu e anulată, nu e încasată
  (`paid_at === null`) și nu are rezultatul emis (`results_finalized_at === null`) — exact condițiile
  în care backendul acceptă anularea. Cere confirmare (`window.confirm`), apoi cheamă
  `cancelAppointment(appointment_id)` (`POST /appointments/:id/cancel` — aceeași rută ca recepția):
  ora devine liberă, evenimentul se șterge din calendarul medicului, pacientul primește SMS-ul de
  anulare. Toast: „Programare anulată” / „Programarea nu a putut fi anulată” (+ mesajul serverului).
- **Backend:** neschimbat — `appointmentsCancel` nu are restricție de rol (doar `authMiddleware` de
  clinică); verificat că un token cu `user_role_label = "Medic"` poate apela ruta.
- **Fișiere:** `frontend/src/modules/doctor-workspace/DoctorWorkspacePage.tsx`, `docs/SCHIMBARI.md`.
- **Backup / deploy:** frontend anterior: `frontend/dist-next-20261219-105319`;
  `dist` → `dist-next-20261219-105711`.
- **Verificare (comandă → output):** `tsc --noEmit` fără erori; `npm run build` → `built in 5.67s`;
  public `https://med.agentok.ro/` → `assets/index-D8ic8P06.js`;
  `DoctorWorkspacePage-Bg4EfzPK.js` (200): „Anulează programarea” = 2, „Anulează sosirea” = 1;
  live, fără modificări de date: `POST /appointments/154/cancel` cu token rol „Medic” (programarea 154
  era deja „Anulată”) → **200**, `appointment_status: Anulată`, `updated_at` neschimbat
  (`2026-12-19 10:49:28`) — ruta răspunde idempotent, fără SMS nou.
- **Neacoperit:** nu am anulat o programare activă din UI (ar fi trimis SMS real pacientului); de
  confirmat cu o programare de test. Anularea unei vizite deja încasate/finalizate rămâne refuzată de
  backend (`409 APPOINTMENT_ALREADY_FINALIZED`), iar butonul nu apare în acest caz.

### 85. Fără informații tehnice în aplicația clinicii: `/setari/clinica` doar cu date de clinică; setările tehnice se fac din Platformă (`MED-SAAS-009`)

- **Ce / de ce:** cererile utilizatorului din 19.12.2026: „nici pe mod medic nici pe mod manager nu
  trebuie sa aiba acces la nici o informatie tehnica orice informatie tehnica este afisata doar in
  https://med.agentok.ro/platforma/ daca e cazul pt clinica respectiva”, „exemplu aici nu trebuie sa
  aiba decat date clinica https://med.agentok.ro/setari/clinica”, „orice setare tehnica se face din
  Platforma pe clinica respectiva”.
- **Ce am scos din aplicația clinicii (frontend):**
  - `ClinicSettingsPage.tsx` (`/setari/clinica`): rămân doar `ClinicProfileCard` (Date clinică: nume,
    denumire legală, CUI, adresă, telefon, email, website, regim TVA) și `ClinicLogoCard`. Au fost
    scoase formularul tehnic (`timezone`, `default_channel_type`, `appointment_reminder_hours_before`,
    `follow_up_delay_days`), panoul „Detalii încărcate din API” (created_at/updated_at, nota `clinic_id`)
    și textele despre „endpointul real / câmpurile expuse de backend”.
  - `MessageDetailsPage.tsx`, `MessagesPage.tsx`: scos panoul „Detalii tehnice”, coloana „Mesaj tehnic”
    (`error_details` al furnizorului) și coloana `appointment_id`; rămân conținutul mesajului și
    statusul.
  - `FollowUpDetailsPage.tsx`: scos panoul „Detalii tehnice” (ID-uri, `created_at/updated_at`,
    `follow_up_notes` duplicat), eticheta `follow_up_status` → „Statusul revenirii”, scos textul
    despre „enumul real al backend-ului”.
  - `ResponseDetailsPage.tsx`: scos panoul „Detalii tehnice” și textul despre `response_id`/`message_id`;
    titlul devine „Răspunsul pacientului”.
  - `AppointmentsFormPage.tsx`, `PatientsFormPage.tsx`: toasturile SMS nu mai afișează
    `provider_response` (răspunsul brut al furnizorului) — mesaje în limbaj simplu (trimis / eșuat /
    în așteptare).
- **Ce am adăugat pe Platformă (backend + frontend), pe clinica respectivă:**
  - backend: `GET /superadmin/clinics/:clinicId/settings` și `PATCH .../settings` (superadmin) —
    citesc/salvează cele patru coloane din `clinic_settings`; validare ca în
    `clinic-settings.validator.ts` (timezone 1..100 caractere, canal WhatsApp/SMS/Email, memento 1..168
    ore, revenire 0..365 zile); `UPSERT` pe `clinic_id`; normalizare canal pentru valorile vechi
    (`sms` → `SMS`, văzut la clinica 4).
  - frontend platformă: `ClinicTechnicalSettingsCard.tsx` („8. Setări tehnice ale clinicii”) în tabul
    *Setări clinica* din `/platforma/clinici/:id`, cu `sa-panel` / `sa-input` / `Select`.
- **Fișiere:** `frontend/src/modules/clinic-settings/ClinicSettingsPage.tsx`,
  `frontend/src/modules/messages/{MessageDetailsPage.tsx,MessagesPage.tsx}`,
  `frontend/src/modules/follow-ups/FollowUpDetailsPage.tsx`,
  `frontend/src/modules/responses/ResponseDetailsPage.tsx`,
  `frontend/src/modules/appointments/AppointmentsFormPage.tsx`,
  `frontend/src/modules/patients/PatientsFormPage.tsx`,
  `frontend/src/modules/superadmin/{ClinicTechnicalSettingsCard.tsx (nou),SuperAdminClinicPage.tsx,superadmin.api.ts,superadmin.types.ts}`,
  `backend/src/modules/superadmin/{constants/superadmin.constants.ts,repositories/superadmin.queries.ts,repositories/superadmin.repository.ts,services/superadmin.service.ts,controllers/superadmin.controller.ts,superadmin.routes.ts,types/superadmin.types.ts}`,
  `docs/SCHIMBARI.md`.
- **Backup / deploy:** backend: `/root/backups/backend-dist-20261219-110920`; frontend anterior:
  `frontend/dist-next-20261219-105711`; `dist` → `dist-next-20261219-110920`; servicii `active/active`.
- **Verificare (comandă → output):** `tsc --noEmit` (frontend) fără erori; `tsc -p tsconfig.json`
  (backend) fără erori; `npm run build` → `built in 5.54s`; public `index-BcbmY1gE.js`;
  `ClinicSettingsPage-D25TY94n.js` (200): „Detalii tehnice” 0, `timezone` 0, „Date clinică” 1;
  `MessageDetailsPage-CoCKeeL0.js`, `MessagesPage-CIImkXi2.js`, `FollowUpDetailsPage-BauRiA9N.js`,
  `ResponseDetailsPage-CBSHhmDP.js` (200): „Detalii tehnice” 0, „Mesaj tehnic” 0;
  `SuperAdminClinicPage-tWG_WsVB.js` (200): „Setări tehnice” 1, `timezone` 1.
  Live (token superadmin, clinic 2): `GET /superadmin/clinics/2/settings` → 200 `{timezone:
  "Europe/Bucharest", default_channel_type: "SMS", appointment_reminder_hours_before: 24,
  follow_up_delay_days: 7}`; `PATCH` cu exact aceleași valori → 200 (se schimbă doar `updated_at`:
  `2026-12-19T11:09:37.629Z`); `PATCH` cu `default_channel_type: "Telegram"` → 400 `VALIDATION_ERROR`.
- **Rând atins:** `clinic_settings.clinic_id = 2` — doar `updated_at` (PATCH no-op, valori identice).
- **Neacoperit:** nu am verificat vizual paginile într-o sesiune logată; mai rămân texte tehnice în
  alte ecrane vechi (ex. „Verifică conexiunea cu backend-ul”, mesaje despre `/endpointuri` în listele
  vechi) — de curățat într-o trecere separată dacă se dorește.

### 86. Programul medicului pe telefon: ziua, orele și recurența pe același rând; medicul are butoanele de editare (`MED-UX-113`, `MED-RBAC-004`)

- **Ce / de ce:** cererile utilizatorului din 19.12.2026: „asigura-te ca informatiile sunt afisate pe
  un singur rand ex pt luni pe mobile web https://med.agentok.ro/doctori/5/program”, „si ca un medic
  vede butoanele sa iis poate modifica programuil de pe mobil”, „pe mobil la setarea programului
  campurile de ore mai mici potrivite la continuti, astfel incat ziua, orele si sapt sa fie pe
  acelasi rand”.
- **Ce se schimbă (frontend, `DoctorSchedulePage.tsx`):**
  - sub `lg` (1024px) rândul zilei este `flex flex-wrap`, nu grilă pe 3 rânduri: „Luni” (64px) +
    orele (`w-[76px]`, `!gap-1`, `px-1.5 py-1`) + recurența (`min-w-[72px]`) stau pe ACELAȘI rând;
    pe desktop rămâne grila de dinainte (`w-[104px]`, `min-w-[150px]`).
  - pe telefon etichetele recurenței sunt scurte („Săpt.”, „La 2 săpt.”, „La 3 săpt.”, „La 4 săpt.”,
    „Lunar”); pe desktop rămân cele lungi („Săptămânal”, „La 2 săptămâni”, ...). Regula lunară: pe
    telefon „prima luni”, „a doua luni”, ...; pe desktop „prima luni din lună”, ... —
    `matchMedia("(max-width: 1023px)")` cu listener.
  - header-ul lipicios: pe telefon „Locație” + selectorul trec pe rândul lor (`w-full lg:w-auto`),
    ca titlul „Program pentru Dr. ...” să nu mai fie strivit (măsurat înainte de modificare, la
    390px: `h2` = 1,26px lățime).
  - texte fără jargon: „Încărcăm programul doctorului” (scos `/doctor-schedules/:doctor_id`),
    „Verifică conexiunea la internet...”, iar butonul „Înapoi” duce la „Zona medicului” pentru medic.
- **Ce se schimbă (acces medic):**
  - `frontend/src/auth/permissions.ts`: `canAccessPath(role, pathname, doctorId)` — rolul `medic`
    are voie pe `/doctori/<doctor_id>/program` doar pentru medicul din cont (`users.doctor_id`).
  - `frontend/src/layouts/MainLayout.tsx`: trece `doctorId` la toate apelurile `canAccessPath` și
    adaugă intrarea „Programul meu” în meniul modului medic.
  - `frontend/src/modules/doctor-workspace/DoctorWorkspacePage.tsx`: butonul „Programul meu” în
    antetul zonei medicului (mobil).
  - backend: `auth.middleware.ts` pune `doctor_id` din token în `authContext`; `clinic-role.ts` →
    `canEditDoctorSchedule`; `doctor-schedules.controller.ts` (PUT/DELETE) și
    `doctor-days-off.controller.ts` (POST/DELETE) răspund `403 FORBIDDEN` dacă un cont de medic
    încearcă să modifice programul / zilele libere ale altui medic (managerul și platforma pot edita
    pe oricine, ca înainte).
- **Fișiere:** `frontend/src/modules/doctor-schedules/DoctorSchedulePage.tsx`,
  `frontend/src/auth/permissions.ts`, `frontend/src/layouts/MainLayout.tsx`,
  `frontend/src/modules/doctor-workspace/DoctorWorkspacePage.tsx`,
  `backend/src/shared/middleware/auth.middleware.ts`, `backend/src/shared/auth/clinic-role.ts`,
  `backend/src/modules/doctor-schedules/doctor-schedules.controller.ts`,
  `backend/src/modules/doctor-days-off/doctor-days-off.controller.ts`, `docs/SCHIMBARI.md`.
- **Backup:** local `tmp/src-backup-med-ux-113-20261219-132608.tar.gz` (toate fișierele atinse, inclusiv
  acest document); pe server: backend `/root/backups/backend-dist-20261219-113306`, frontend anterior
  `dist-next-20261219-110920`; `dist` → `dist-next-20261219-113306`; servicii `active/active`.
- **Verificare (comandă → output):** `tsc --noEmit -p tsconfig.json` (frontend) → exit 0;
  `tsc -p tsconfig.json` (backend) → exit 0; `npm run build` → `built in 5.69s`;
  `jest --config ..\tmp\jest.unit.config.js --runInBand` → `Test Suites: 5 passed, 5 total`,
  `Tests: 59 passed, 59 total` (55 + 4 teste noi în `clinic-role.unit.test.ts`);
  public: `index-DrHzn44L.js` (200), `DoctorSchedulePage-g8dFBvqw.js` (200): „Săpt.” 3, „La 2 săpt.” 2,
  `w-[76px]` 1, `max-width: 1023px` 2; `DoctorWorkspacePage-L5EEAA56.js` (200); `index-DrHzn44L.js`:
  „Programul meu” 1; `index-DD1t8bYI.css` (200); backend `dist`: `canEditDoctorSchedule` 1 în
  `doctor-schedules.controller.js`, `doctor_id` 1 în `auth.middleware.js`;
  `GET /api/doctor-schedules/5` fără token → 401; servicii `active` / `active`.
  Mobil pe prod (sesiune mockuită în browser, iframe 390px / 360px, ruta reală `/doctori/5/program`, cont
  `Medic` cu `doctor_id = 5`): la 390px rândul `Luni` are `h = 39px` și copiii `Luni` x=21 w=64,
  `09:00–17:00` x=89 w=168, `Săpt.` x=261 w=72 — pe același rând; la 360px `h = 39px`, marginea dreaptă
  a ultimului copil 333 < 339, `scrollWidth 360 = clientWidth 360` (fără overflow); titlul `h2` are
  301px (înainte de modificare, la 390px: 1,26px — era strivit de „Locație”); pe `/zona-medicului`
  apar două linkuri „Programul meu” → `/doctori/5/program` (meniu + butonul din antet).
- **Neacoperit / de știut:** în producție nu există cont cu eticheta `Medic` (users: administrator /
  recepție / platforma), deci accesul de medic a fost verificat cu sesiune mockuită în browser și cu
  testul unitar (nu cu login real de medic); `PUT /doctor-schedules/...` dintr-un cont de medic nu a
  fost rulat pe programul real (ar fi modificat datele) — regula e acoperită de testul unitar.
  Pe ecranele foarte înguste (320px) rândul se poate rupe în două (necesar ~312px); la 360px+ stă pe un
  singur rând.



### 87. Programul medicului pe telefon: carduri mai înalte și pe toată lățimea, carousel la zilele libere, bara de salvare lipită de bara de navigare, antet până în marginea de sus (`MED-UX-114`, `MED-UX-115`)

- **Ce / de ce:** cererile utilizatorului din 19.12.2026: „Apeland cele mai bune practici de usabiliti,
  fa cardurile de program putin mai mari, mai inalte, astfel incat sa ocupe toata latimea ecranului
  telefonului, acum avem spatiu liber in dreapta si ele sunt mici si greu de atuins cu un deget mai
  mare”; „aplica practica si la zilele libere, eventual un carousel,. bara de salvare este in aer.
  deasupra bottom bar”; „iar sectiunea de program pr dr catalin dudu ...ramane fixa la scrol, nu se
  duce sticky sus”; „langa noch. si fundal pana sus sa nu se mai vada ce se deruleaz”.
- **Ce s-a schimbat (`DoctorSchedulePage.tsx`):**
  - rândurile din „Program pe zile” sunt carduri pe telefon (`rounded-xl border bg-white px-2 py-2`,
    ~62px înălțime); câmpurile (ora start, ora sfârșit, recurența) au `min-h-[44px]` (țintă de atingere)
    și se întind pe toată lățimea rândului: `Luni` 62px + orele `flex-1` (~86px fiecare la 390px, ~70px
    la 360px) + recurența 82px → nu mai rămâne spațiu liber în dreapta (ultimul câmp se termină la 361
    din 362 la 390px). Pe desktop grila rămâne neschimbată (88px / auto / 1fr; 104, 104, min 150).
  - recurența „extinsă” (lunar / din N în N săptămâni) trece pe al doilea rând (`basis-full`), ca să
    nu strângă orele.
  - antetul „Program pentru Dr. …”: pe telefon stă lipit de marginea de sus (`sticky top-0`,
    `-mx-2 -mt-2`, `pt-[calc(0.625rem+env(safe-area-inset-top))]`), cu fundal alb pe toată lățimea, până
    la notch — nu mai apar dungi cu conținutul care se derulează pe deasupra; pe desktop rămâne cardul
    `sticky top-3`.
  - bara de salvare: pe telefon e `fixed` pe toată lățimea, lipită direct deasupra barei de navigare
    (înălțimea barei de navigare se citește din DOM cu `ResizeObserver`, pentru că etichetele se pot
    rupe pe două rânduri); text + buton pe un singur rând, butonul „Salvează” `min-h-11`; secțiunea
    are `pb-24` ca ultimul card să nu stea sub bară. Pe desktop rămâne cardul `sticky bottom-3`.
  - back-link 44×44 (`h-11 w-11`), selectorul de locație și cel de durată `min-h-[44px]` pe telefon.
- **Ce s-a schimbat (`DoctorDaysOffPicker.tsx`):**
  - pe telefon zilele libere sunt un carousel orizontal cu snap (`flex snap-x snap-mandatory
    overflow-x-auto`, scrollbar ascunsă): carduri `w-[30%]` (~105px la 390px) × `min-h-[104px]` —
    3 vizibile + o parte din al 4-lea, ca indiciu de derulare; textul „lucrătoare”/„weekend” nu se mai
    taie; pe desktop rămâne grila de 7 (130px × 82px, neschimbată).
  - butoanele de perioadă și comutatorul Săptămână/Lună: 44×44 (`h-11 w-11` / `min-h-11`); inputul
    „Motiv”, „Renunță” și „Salvează” din selector `min-h-11`.
- **Fișiere:** `frontend/src/modules/doctor-schedules/DoctorSchedulePage.tsx`,
  `frontend/src/modules/doctor-schedules/DoctorDaysOffPicker.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** local `tmp/src-backup-med-ux-114-20261219-133901.tar.gz` (DoctorSchedulePage + SCHIMBARI);
  versiunea de dinainte a `DoctorDaysOffPicker.tsx` este în git HEAD `8093582`; pe server frontend
  anterior `dist-next-20261219-113306` (și `dist-next-20261219-110920`); `dist` → `dist-next-20261219-114345`.
- **Verificare (comandă → output):** `tsc --noEmit` → exit 0; `npm run build` → `built in 5.73s`;
  public `index-CEP6C5pp.js`, `DoctorSchedulePage-Dk76q7uh.js`. Mobil pe prod (sesiune mockuită,
  iframe 390×844, scrollbar ascunsă, ruta `/doctori/5/program`): rând `Luni` h=62, butoane `09:00`
  86×44, `17:00` 86×44, `Săpt.` 82×44, ultima margine 361 (rând 21..370, `px-2` → 362) — umple rândul;
  la 360px: 70×44 / 70×44 / 82×44, margine 330 < 339; antet `x=0, y=0, w=390, sticky, bg alb`; bara de
  salvare `fixed` 694–759, bara de navigare 759–836 → lipite (gol 0); carousel: `scrollWidth 780 >
  clientWidth 349`, carduri 105×104 cu `scroll-snap-align: start`; `scrollWidth 390 = clientWidth 390`
  (fără overflow orizontal). Desktop (iframe 1280): rând `display: grid`, coloane `88px 223.85px
  610.55px`, butoane 104/104/150 ×31; zile libere `display: grid`, 7 coloane 130px, card 131×82; bara
  de salvare `sticky, bottom 12px`; antet `sticky, top 12px`.
- **Neacoperit:** `env(safe-area-inset-top)` nu se poate măsura în browserul de test (desktop, env=0);
  pe telefonul cu notch spațiul de sus rămâne `0.625rem + safe-area`.



### 88. Pagina `/doctori`: fără specializare, rânduri compacte care încap în ecranul telefonului (`MED-UX-116`)

- **Ce / de ce:** cererea utilizatorului din 19.12.2026: „hai sa optimizam si aceasta pagina
  https://med.agentok.ro/doctori elimina specializarea si compacteaza randurile sa se incadreze in
  ecran”.
- **Ce s-a schimbat (`DoctorsPage.tsx`):**
  - scos blocul de filtrare „Specializare” (chips „Toate” + specializările) și starea aferentă
    (`selectedSpecializationId`, `specializationOptions`, efectul de validare, `useMemo`);
  - scos coloana „Specializare” din tabel și mesajul „Nu există medici pentru specializarea selectată”;
  - tabelul nu mai stă în `overflow-x-auto` (regula globală `.overflow-x-auto table { min-width: 720px }`
    forța 720px → scroll orizontal pe telefon), ci `w-full table-fixed`: pe telefon coloanele sunt
    „Doctor” (flexibilă, trunchiată cu `truncate`) + „Acțiune” 190px; coloana „ID” e ascunsă sub 1024px
    (`hidden lg:table-cell`) și rămâne pe desktop (80px / auto / 220px);
  - rânduri compacte: celulele `px-3 py-2` pe telefon, butoanele „Program” / „Editează”
    `min-h-10 px-2.5 py-1.5 text-sm`; înălțimea rândului 57px (era 73px);
  - footer paginare compact: „Pagina 1 din 1 · 5 doctori” + „Anterioară” / „Următoare” (`min-h-10`);
  - texte fără jargon: „Încărcăm lista de medici” (scos `/doctors`), „Verifică conexiunea la internet și
    încearcă din nou.”, empty state „Nu există încă medici în clinică” + „Adaugă primul medic pentru a
    putea seta programul și a primi programări.”.
- **Fișiere:** `frontend/src/modules/doctors/DoctorsPage.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** local `tmp/src-backup-med-ux-116-20261219-134707.tar.gz`; frontend anterior pe server
  `dist-next-20261219-114345`; `dist` → `dist-next-20261219-114800`.
- **Verificare (comandă → output):** `tsc --noEmit` → exit 0; `npm run build` → `built in 5.83s`;
  public `index-91GkAsPC.js` (200), `DoctorsPage-Y-8-JyRp.js` (200) — „Specializare” 0, `table-fixed` 1,
  `w-[190px]` 1, „Anterioară” 1; serviciu `medreminder-app` `active`. Mobil pe prod (sesiune mockuită,
  iframe 390×844, 5 doctori): tabel 373px (era 720px), `scrollWidth 390 = clientWidth 390` (fără scroll
  orizontal); coloane „Doctor” 183px + „Acțiune” 190px; coloana ID `display: none`; rând 57px (era 73px);
  textul „Proctologie” nu mai apare în pagină; antet tabel „ID · Doctor · Acțiune”. La 1280px: 80px /
  662px / 220px, ID vizibil.



### 89. `/doctori` + serviciile medicului: nume cu specializarea pe același rând, „Activ”/„CAS” pe un rând, serviciu cu preț pe același rând (`MED-UX-117`)

- **Ce / de ce:** cererile utilizatorului din 19.12.2026: „hai si pe pagina doctori compacteaza nume
  medic,. si specializare pe acelasi rand activi si cas pe unr rand”, „paoi compacteaza si lista pre
  serviicii pret / 1 ramd”.
- **Ce s-a schimbat (`DoctorsPage.tsx`):**
  - tabelul de pe `/doctori` a fost înlocuit cu o listă responsive; pe telefon fiecare medic are
    2 rânduri: rândul 1 = **nume · specializare** (o singură linie, trunchiată cu `…`), rândul 2 =
    pastilele **Activ/Inactiv** și **CAS/Fără CAS** + butoanele „Program”/„Editează” (aceeași linie);
  - pe desktop rămâne grilă cu 4 coloane: `[56px minmax(0,1fr) 148px 172px]` = ID / Doctor (nume ·
    specializare) / Status (cele două pastile) / Acțiune; antetul are aceleași lățimi, deci coloanele
    sunt aliniate;
  - rând 82px pe telefon (era 57px cu o singură linie), 64px pe desktop; fără scroll orizontal
    (`scrollWidth 390 = innerWidth 390`).
- **Ce s-a schimbat (`components/DoctorServicesOverrides.tsx`, pagina `/doctori/:id`):**
  - fiecare serviciu moștenit: pe telefon **numele serviciului și prețul stau pe același rând** (prețul
    în pastilă, în dreapta), iar pe rândul 2 stau durata (`30 min`), comutatorul `Da/Nu` și butonul de
    personalizare; descrierea se vede doar pe desktop (`xl`);
  - butonul are etichetă scurtă pe telefon („Personalizează” / „Revino la implicit”) și eticheta
    completă pe desktop („Setează pentru medic”);
  - cardul de serviciu: 93px pe telefon (era 131px — butonul cădea pe un al 3-lea rând);
  - serviciile exclusive: nume + preț pe același rând pe telefon, durata și butoanele pe rândul 2;
  - pe desktop (`xl`) grilele rămân exact cele de dinainte
    (`minmax(0,1fr) 160px 124px 112px auto`).
- **Fișiere:** `frontend/src/modules/doctors/DoctorsPage.tsx`,
  `frontend/src/modules/doctors/components/DoctorServicesOverrides.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/src-backup-med-ux-117-20261219-135758.tar.gz` — versiunile de dinainte, luate din
  git HEAD `d8c17dc`; pe server frontend anterior `dist-next-20261219-115438`; `dist` →
  `dist-next-20261219-115752`.
- **Verificare (comandă → output):** `tsc --noEmit` → exit 0; `npm run build` → `built in 5.80s`;
  public `index-BM0aPCTb.js`, `DoctorSchedulePage-hkMH9JuZ.js`. Mobil pe prod (sesiune mockuită, iframe
  390×844): `/doctori` — 5 rânduri de 82px, text „Dr. Andrei Popescu 1 · Proctologie” apoi
  „Activ | CAS | Program | Editează”; `scrollWidth 390 = innerWidth 390`. `/doctori/5` — card serviciu
  93px: rândul 1 „Consultație proctologică … 150 lei”, rândul 2 „30 min · Da · Personalizează”
  (buton 125px, marginea dreaptă 349 = marginea rândului). Desktop (iframe 1280): `/doctori` — antet
  ID x=321 / Doctor x=389 / Status x=907 / Acțiune x=1067, rând ID x=321 / nume x=385 / „Activ CAS”
  x=911 / butoane x=1067, rând 64px; `/doctori/5` — grid `minmax(0,1fr) 160px 124px 112px auto`, rând
  60px.
- **Neacoperit:** verificarea s-a făcut cu date mock în browser (nu pe datele reale ale clinicii);
  salvarea personalizărilor de servicii nu a fost apăsată (nu era nevoie — doar layout schimbat).



### 90. Acasă: casetele KPI și cardurile urmează perioada selectată (`MED-UX-118`)

- **Ce / de ce:** cererea utilizatorului din 19.12.2026: „cardurile de pe home pe selectia (saptamana )
  posibil si pe altele nu afiseaza corect informatiile”.
- **Cauza (bug real):** `AcasaPage` chema `GET /reports/overview` cu
  `from=YYYY-MM-DDT00:00:00` și `to=YYYY-MM-DDT23:59:59`, dar serverul acceptă doar `YYYY-MM-DD`
  (`normalizeDate` din `reports.controller.ts`, `/^\d{4}-\d{2}-\d{2}$/`) → `400 VALIDATION_ERROR` la
  fiecare selecție (Zi / Săptămână / Lună) → toate cele 4 casete KPI (Programări, Pacienți, Încasări,
  Rată prezență) și numărul din antet rămâneau pe 0 („0 programări”).
- **Fix:** se trimit `from` / `to` ca date simple (`toIsoDay(...)`), la fel ca pagina Rapoarte
  (`RapoarteAnalizaPage`); serverul adaugă singur orele (`00:00:00` … `23:59:59.999`).
- **Al doilea fix (aceeași zonă):** secțiunile de sub KPI foloseau mereu ziua de AZI (`todayQuery`),
  indiferent de perioada / ziua aleasă din săgeți: „Programări de azi”, „Medicii cei mai ocupați”,
  „De făcut acum”, „Alerte & activități”. Acum folosesc `perioadaProgramariQuery` pe intervalul ales
  (Zi = ziua de referință, Săptămână = luni–duminică, Lună = luna calendaristică):
  - titlul listei: „Programări de azi” când ziua aleasă e azi, altfel „Programări în ziua aleasă” /
    „în săptămâna aleasă” / „în luna aleasă”; empty: „Nicio programare în perioada aleasă.”;
  - mesajul fără sarcini: „Totul e la zi. 👌”;
  - `page_size` 200 → 300 la încărcarea intervalului (ca pe `/programari`).
- **Fișiere:** `frontend/src/app/AcasaPage.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/src-backup-med-ux-118-20261219-140557.tar.gz` (copie fidelă a fișierului înainte de
  editare; `AcasaPage.tsx` nu era în git HEAD); frontend anterior `dist-next-20261219-120635`; `dist` →
  `dist-next-20261219-120804`.
- **Verificare (comandă → output):** `tsc --noEmit` → exit 0; `npm run build` → `built in 5.86s`;
  public `index-1UgaK8So.js`, `DoctorSchedulePage-DOf5yS-L.js`. În browser (sesiune mockuită, iframe
  390×844, ruta `/`): cereri `GET /api/reports/overview?from=2026-12-19&to=2026-12-19` (Zi) → casetele
  arată 27 / 22 / 5.400 lei / 37% (10/27 onorate) din răspunsul perioadei; click „Săptămână” →
  `from=2026-12-14&to=2026-12-20`; click „Lună” → `from=2026-12-01&to=2026-12-31` → 81 / 55 /
  12.000 lei / 37% (30/81). Programări: Zi → `start_date_time_from=2026-12-18T22:00:00.000Z` /
  `to=2026-12-19T22:00:00.000Z`; Săptămână → `2026-12-13T22:00:00.000Z` / `2026-12-20T22:00:00.000Z`,
  lista „Programări în săptămâna aleasă” cu 3 rânduri (Ana Marin, Vlad Dinu, Ion Popescu) și „Medicii
  cei mai ocupați: Maria Ionescu 2 programări, Cătălin Dudu 1”.
- **Neacoperit:** verificarea e făcută cu răspunsuri mock în browser (nu cu token real de manager);
  `/reports/overview` e același endpoint pe care pagina `/rapoarte` îl cheamă deja cu date simple.


### 91. Acasă: numără și blocurile ocupate din MedSoft, împărțit pe surse (`MED-UX-119`)

- **Ce / de ce:** cererile utilizatorului din 19.12.2026: „ar trebui sa numere tot si sa apara 3/12 3
  din agent ok cu verde 12 alta culoare si sa scrii toate" + „este o aplicatie destinata tuturor
  programarilor, nu doar cele prin agentok". Acasă număra doar programările din `appointments`
  (aplicația), deci programările făcute de clinică în MedSoft nu apăreau în cifre.
- **Sursa cifrei MedSoft (singura disponibilă):** `GET /medsoft-busy?from=…&to=…` → blocurile
  ocupate = fereastra noastră de lucru minus intervalele libere din MedSoft (`doctorSchedule`).
  MedSoft **nu** expune lista programărilor (verificat read-only pe producție, 19.12.2026:
  `doctorSchedule` pentru cei 5 medici legați, 21–27.12.2026 → 7 rânduri de intervale libere;
  niciun endpoint de listare, iar `appointmentStatus` cere un id de programare pe care nu-l avem).
  Deci „MedSoft" = blocuri ocupate, fără nume de pacient — exact ce arată deja agenda (`MED-SLOT-011`).
  Cifre măsurate atunci pe producție (clinică 2): blocuri MedSoft decembrie 2026 = 10, 21–27.12 = 5,
  19.12 = 0; programări în `appointments` (clinică 2) = 3 (2 active pe 29.12 + 1 anulată pe 24.12).
- **Ce s-a schimbat (`frontend/src/app/AcasaPage.tsx`):**
  - cardul KPI „Programări" arată `aplicație / MedSoft` — numărul din aplicație verde `#0E8F6C`,
    separator gri, blocurile MedSoft albastru `#3A4B8F`; sub el legenda „N aplicație · M MedSoft"
    (trendul procentual de dinainte nu includea MedSoft);
  - antetul (`PeriodNav`) numără totalul: „N programări" = aplicație + MedSoft;
  - lista „Programări de azi / în ziua / săptămâna / luna aleasă" conține și rândurile MedSoft
    („Ocupat (MedSoft)", „Dr. <medic> · fără nume de pacient", bară albastră, contur punctat,
    etichetă „MedSoft" pe desktop) — împreună cu programările noastre, în ordine cronologică, **toate**
    din perioadă (înainte se tăiau la 8 și lipseau cele din MedSoft); pentru perioade mai mari de o zi
    apare și data (zz.ll) în coloana orei;
  - „Medicii cei mai ocupați" numără și blocurile MedSoft ale perioadei.
  - `frontend/src/shared/ui/mobile-kit.tsx`: `KpiTile` acceptă `value` de tip `ReactNode` (pentru
    cifrele colorate) și `trendTone?: "ok" | "bad" | "muted"` (legenda gri, fără sens de creștere).
- **Ce NU s-a schimbat:** „De făcut acum" și „Alerte & activități" (programări de confirmat, pacienți
  în cabinet, plăți în așteptare) — blocurile MedSoft nu au confirmare/plată; `reports/overview`
  (Pacienți, Încasări, Rată prezență) rămâne pe datele din aplicație.
- **Fișiere:** `frontend/src/app/AcasaPage.tsx`, `frontend/src/shared/ui/mobile-kit.tsx`,
  `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-ux-119.tar.gz` (AcasaPage.tsx + mobile-kit.tsx + SCHIMBARI.md, făcut
  înainte de modificare); build-ul vechi rămâne în producție ca `frontend/dist-next-20261219-120804`.
- **Verificare:**
  - `frontend: tsc --noEmit` → fără erori; `npm run build` → „built in 5.72s”,
    `assets/AcasaPage-Bfboz0FB.js`.
  - deploy: `frontend/dist -> dist-next-20261219-122102`; pe producție
    `grep -rl 'nume de pacient' assets/` → `assets/AcasaPage-Bfboz0FB.js`.
  - browser (producție, sesiune mockuită, iframe 390px, 19.12.2026):
    - „Zi": antet „5 programări", KPI `3/2` cu culorile `rgb(14,143,108)` / `rgba(44,54,58,0.3)` /
      `rgb(58,75,143)`, legenda „3 aplicație · 2 MedSoft", lista: „Ion Popescu" + 2 rânduri
      „Ocupat (MedSoft)" (Dr. Bică Marius 18:00–18:30, Dr. Cătălin Dudu 19:00–20:00), „Medicii cei
      mai ocupați": Cătălin Dudu 2, Bică Marius 1;
    - „Săptămână": antet „8 programări", KPI `3/5`, legenda „3 aplicație · 5 MedSoft", 8 rânduri
      cronologice cu data (14.12 … 19.12), Bică Marius 5 / Cătălin Dudu 3;
    - fără scroll orizontal: `documentElement.scrollWidth = 378` la `innerWidth = 390`; rândurile
      au `scrollWidth 345 ≤ clientWidth 345`.
  - screenshot-uri: `tmp/acasa-medsoft-full-390.png`, `tmp/acasa-medsoft-list-390.png`,
    `tmp/acasa-medsoft-390-zi.png`, `tmp/acasa-medsoft-390-sapt.png`.
- **Neacoperit / de decis:** blocurile MedSoft sunt intervale ocupate (pot conține 1+ programări sau
  blocări; ex. 22.12 15:00–20:00 e un singur bloc) — pentru numărul real de programări MedSoft e
  nevoie de un endpoint/export de la MedSoft. Testul din browser a folosit API mockuit (pe producție
  nu există cont cu parolă cunoscută); serviciul `/medsoft-busy` a fost verificat direct pe
  producție, read-only (cifrele de mai sus).


### 92. Managerul clinicii își alege singur dacă este și medic (`MED-RBAC-005`)

- **Ce / de ce:** cererea utilizatorului din 19.12.2026: „ca manager de clinica as sa pot selecta si
  functia medic. (exista deja, dar vreau nu credca ca este alocat corect unui cont. Doar managerul
  poate alege daca este si medic, nu este obligatoriu)". Comutatorul „Manager / Medic" exista deja în
  meniu (`MainLayout.tsx`), dar pornea doar dacă `users.doctor_id` era completat — iar valoarea se
  putea pune doar din baza de date.
- **Stare producție (citit 19.12.2026, read-only):** `users.doctor_id` există (integer, NULL, FK
  `users_doctor_fk` → `doctors(doctor_id)` ON DELETE SET NULL); contul `admin@proctohelp.ro`
  (administrator) are `doctor_id = 5` (Cătălin Dudu); `receptie@proctohelp.ro` are `doctor_id` NULL;
  medicii clinicii 2: 5, 7, 8, 10, 110.
- **Ce s-a schimbat (backend):**
  - endpoint nou `PATCH /auth/me/doctor`, corp `{ "doctor_id": 5 | null }` (cheia e obligatorie,
    valoarea poate fi `null` = managerul nu este medic);
  - `AuthService.authMeDoctor` (`backend/src/modules/auth/services/auth.service.ts`): doar contul cu
    rol manager (`resolveClinicRole(...) === "administrator"`) și care nu e cont de platformă;
    medicul ales trebuie să existe și să fie activ în clinica contului (`getDoctorInClinic`), altfel
    `VALIDATION_ERROR`; se actualizează doar rândul contului propriu
    (`UPDATE users SET doctor_id=… WHERE user_id=$1 AND clinic_id=$2`);
  - 403 `FORBIDDEN` „Doar managerul clinicii poate alege dacă este și medic." pentru medic, recepție,
    platformă.
- **Ce s-a schimbat (frontend):**
  - `frontend/src/auth/auth-context.tsx`: `refreshSession()` expus (recitește `/auth/me`), ca sesiunea
    să capete noul `doctor_id` fără relogare;
  - card nou `ManagerDoctorLinkCard` în Setări → Date clinică (`ClinicSettingsPage.tsx`): bifă
    „Sunt și medic în clinică" + select „Medicul din spatele contului" (doar medicii activi), buton
    „Salvează" activ doar dacă s-a schimbat ceva; apare doar pentru rolul manager (ceilalți nu văd
    cardul); scrie „Contul nu este legat de niciun medic." / „Legat acum de: Dr. …".
- **Ce NU s-a schimbat:** eticheta contului (`users.user_role_label`) rămâne „administrator"; nu se
  pot lega alte conturi (fiecare manager își alege doar contul lui).
- **Fișiere:** `backend/src/modules/auth/{auth.routes.ts,constants/auth.constants.ts,dto/auth-me-doctor.request.dto.ts,validators/auth.validator.ts,repositories/auth.queries.ts,repositories/auth.repository.ts,services/auth.service.ts,controllers/auth.controller.ts}`,
  `backend/tests/auth/manager-doctor.unit.test.ts`,
  `frontend/src/auth/auth-context.tsx`,
  `frontend/src/modules/clinic-settings/{ManagerDoctorLinkCard.tsx,ClinicSettingsPage.tsx}`,
  `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-rbac-005.tar.gz` (fișierele de mai sus, înainte de modificare);
  backend-ul vechi în producție: `/root/backups/backend-dist-20261219-123606`; frontend-ul vechi:
  `frontend/dist-next-20261219-122102`.
- **Verificare:**
  - `backend: tsc -p tsconfig.json` → fără erori; `jest --config ..\tmp\jest.unit.config.js
    --testMatch "**/tests/auth/manager-doctor.unit.test.ts"` → „Tests: 4 passed, 4 total”;
    suita unitară existentă → „Test Suites: 5 passed, Test Suites: 59 passed”.
  - deploy: backend `TS=20261219-123606` (`systemctl is-active` → active/active; `grep meDoctor`
    în `dist/modules/auth/auth.routes.js` → linia 15), frontend `dist-next-20261219-123616`.
  - producție HTTP: `PATCH /api/auth/me/doctor` fără token → `HTTP 401 UNAUTHORIZED`; cu token
    invalid → `HTTP 401 „Sesiunea a expirat…”` (ruta există și e protejată de auth);
    bundle public: `assets/ClinicSettingsPage-BoxMl7zc.js` conține `manager-is-doctor` și
    `/auth/me/doctor`.
  - browser (producție, sesiune mockuită de manager fără `doctor_id`, iframe 390px):
    cardul apare cu bifa nebifată și butonul „Salvează" dezactivat → după bifare apare selectul cu
    medicii („Alege medicul…", Cătălin Dudu, Bică Marius, Oana Dudu) → după „Salvează" toast „Contul
    este legat de medicul ales” + „În meniu apare comutatorul „Manager / Medic”.”, cardul scrie
    „Legat acum de: Dr. Cătălin Dudu.”, în meniu apar butoanele „Manager” și „Medic” → click pe
    „Medic” duce pe `/zona-medicului` („ZONA MEDICULUI · Pacienții mei …”), „Manager” revine pe `/`.
  - screenshot-uri: `tmp/manager-medic-390.png`, `tmp/manager-medic-dupa-390.png`,
    `tmp/manager-mod-medic-390.png`.
- **Neacoperit:** fluxul nu a fost rulat cu contul real de producție (nu avem parola contului de
  manager); API-ul a fost mockuit în browser, iar ruta reală a fost verificată doar pe partea de auth
  (401). Niciun rând din producție nu a fost modificat pentru test.


### 93. `/apeluri`: fiecare apel cu data, ora, numărul, durata și iconițele de acțiune (`MED-CALLS-LOG-003`)

- **Ce / de ce:** cererea utilizatorului din 19.12.2026: „iar in zona asta
  https://med.agentok.ro/apeluri vreau sa se vada la fiecare apel, daca [captura de pe
  /platforma/apeluri] data ora nr... si iconitele de actiune programare. cerinta, abandon (x_)”.
  Răspunsurile lui la întrebări: „Abandon = apel fără programare: nici programare, nici cerință
  către recepție — X roșu”; pe fiecare rând: „Data + ora + numărul apelantului”, „Rezultat cu
  iconiță: Programare ✓ / Cerință / Abandon ✗”, „Iconițele de acțiune ca la platformă: calendar,
  cască, mesaj, clopoțel”, „Durata apelului”.
- **Stare producție (citit 19.12.2026, read-only):** jurnalul vechi (`/call-log`) vine doar din baza
  clinicii (`voice_requests`: 5 rânduri, `appointment_calls`: 0 rânduri) — nu are durata și nu
  conține apelurile fără cerere (abandon). Durata și apelurile abandonate există doar în ElevenLabs.
  `clinic_voice_agents` pentru clinica 2 are `agent_id = agent_2101m6b2cv71e4as8hgpwch7yp31`
  („WORKFLOW”), dar numărul clinicii `+40351060014` are în ElevenLabs (verificat:
  `GET /v1/convai/phone-numbers`) asignat `agent_6501m6rsr4t4f3xtvjmbas9mzp5j` („FARA WORKFLOW”) —
  deci agenții clinicii se iau din ambele surse: `clinic_voice_agents.agent_id` + agentul asignat
  numărului clinicii în ElevenLabs.
- **Ce s-a schimbat (backend):**
  - `call-summary.service.ts`: `listCallSummary` primește un filtru opțional de agenți
    (`agentIds`), iar `summary` are în plus `requests` (fără programare, dar cu cerință pentru
    recepție) și `abandoned` (nici programare, nici cerință);
  - `voice-agents.service.ts`: `listElevenLabsPhoneNumbers()` (număr → agent asignat, cache 5 min);
  - `CallLogService.calls(clinicId, from, to, page, pageSize)`: agenții clinicii
    (`clinic_voice_agents` + agentul numărului clinicii) → conversațiile ElevenLabs ale clinicii
    (data, ora, apelant, durată, rezultat) + urmărirea din baza clinicii (programare, SMS, reminder,
    cerință) pe `appointment_id`;
  - endpoint nou `GET /call-log/calls?from=&to=&page=&page_size=` (auth + `clinicManagerMiddleware`
    — doar managerul clinicii); `/call-log` vechi rămâne neatins.
- **Ce s-a schimbat (frontend, `ApeluriPage.tsx` + `calls.api.ts`):**
  - tabelul are acum coloanele **Data** (ora + ziua, cu iconița de apel primit/ieșit), **Apelant**
    (numărul), **Durata** (m:ss), **Rezultat** (pastilă: „Programare” ✓ verde, „Cerință” cască
    galben, „Abandon” ✗ roșu; tooltip cu eticheta completă) și **Acțiuni** — 4 iconițe în stilul de
    pe `/platforma/apeluri`: calendar (programare), cască (cerință), mesaj (SMS), clopoțel
    (reminder), colorate verde/galben/roșu/gri;
  - antetul arată „N apeluri · N programări · N cerințe · N abandon”; fereastră: ultimele 30 de
    zile, 25 pe pagină, butoane „Anterioare” / „Următoarele”; mesajul sursei (ex. „Se analizeaza cele
    mai recente 100 apeluri din cont.”) apare sub titlu.
- **Fișiere:** `backend/src/modules/call-log/{call-log.service.ts,call-log.controller.ts,call-log.queries.ts}`,
  `backend/src/modules/superadmin/services/{call-summary.service.ts,voice-agents.service.ts}`,
  `backend/src/app.ts`, `frontend/src/modules/calls/{ApeluriPage.tsx,calls.api.ts}`,
  `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-calls-003.tar.gz`; backend vechi în producție:
  `/root/backups/backend-dist-20261219-124452`; frontend vechi: `frontend/dist-next-20261219-124502`.
- **Verificare:**
  - `backend: tsc -p tsconfig.json` → fără erori; `frontend: tsc --noEmit` → fără erori;
    `npm run build` → „built in 5.75s”.
  - deploy: backend `TS=20261219-124452` (`systemctl is-active` → active/active; în
    `dist/modules/call-log/call-log.controller.js` linia 51 `router.get("/calls", …)`), frontend
    `dist-next-20261219-124621`.
  - serviciul real pe producție (script read-only, `CallLogService.calls(2, "2026-11-20",
    "2026-12-19", 1, 25)`): 40 apeluri în 2002 ms, `summary = {"total":40,"converted":15,
    "failed":25,"informational":0,"conversion_rate":37.5,"requests":4,"abandoned":21}`, primul rând
    19.12 12:17 `0351430076`, 82 s, „Fara programare”, `callback: true` → „Cerință”; rândul 2:
    10:38, 227 s, „Programare confirmata”, `appointment_id: 156`, SMS `sent` → „Programare”.
  - HTTP: `GET /api/call-log/calls` fără token → `HTTP 401 UNAUTHORIZED`; bundle public:
    `assets/ApeluriPage-CoHmsiE1.js` conține „Abandon”.
  - browser (producție, sesiune mockuită de manager, iframe 390px, 3 apeluri mock): antet
    „3 apeluri · 1 programare · 1 cerință · 1 abandon”; cap de tabel „DATA | APELANT | DURATA |
    REZULTAT | ACȚIUNI”; rândurile: `14:17 19.12 · 0351430076 · 1:22 · Cerință` (iconițe: fără
    programare, cerință înregistrată, fără SMS, fără reminder), `12:38 · 3:47 · Programare`
    (programare în agendă ID 156, SMS trimis, reminder programat), `10:31 · 0:41 · Abandon`.
  - screenshot: `tmp/apeluri-390.png`.
- **Neacoperit:** pagina depinde de cheia ElevenLabs de pe server (fără ea apare mesajul „Cheia
  ElevenLabs nu este configurata pe server.”); ElevenLabs întoarce doar cele mai recente 100 de
  conversații ale contului (mesajul apare sub titlu) — pentru mai multe ar trebui paginat la sursă.
  Contul real de manager nu a fost folosit în browser (sesiune mockuită); serviciul a fost rulat
  direct pe producție, read-only.


### 94. Disponibilitate vocală: zi fără program ≠ „nu sunt locuri libere” + filtrare precisă + citiri pe orizont (`MED-VOICE-AVAIL-004` / `-005`)

- **ÎN LUCRU (19.12.2026, pornit după apelul de la 15:20):** urmează să se schimbe
  `appointment-availability.service.ts` (citiri pe orizont + `day_state`), `voice-booking.service.ts`
  (starea zilei în răspuns + filtrare oraș/medic/specialitate), `medsoft-busy.service.ts` (o citire
  MedSoft pe tot orizontul), un utilitar nou de filtrare + un modul pur pentru starea zilei, un
  fișier SQL versionat cu indexuri, `docs/viteza-disponibilitate-scara.md`.


### 95. Apeluri pe mobil: acțiunea agentului la vedere — „Programare reușită” / „Cerere reușită” / „Abandon” (`MED-CALLS-LOG-004`)

- **Ce / de ce:** cererea utilizatorului din 19.12.2026: „https://med.agentok.ro/apeluri pe mobil
  vrea sa vad actiunea facuta de agent, cu iconita programare reusite, cerere reusita, abandon”.
  Pe telefon tabelul avea lățimea minimă 560px (`min-w-[560px]`), deci coloanele „Rezultat” și
  „Acțiuni” ieșeau în afara ecranului de 390px și trebuiau căutate cu derulare orizontală.
- **Ce s-a schimbat (`frontend/src/modules/calls/ApeluriPage.tsx`):**
  - sub `lg` (mobil) fiecare apel este un **card** (`CardList`): rândul 1 = ora + ziua (cu iconița
    de apel primit/ieșit) și durata; rândul 2 = numărul apelantului; rândul 3 = **pastila acțiunii
    agentului** — `Programare reușită` (bifă verde `#12654C` pe `#E4F6EE`), `Cerere reușită`
    (cască galbenă `#8A5A12` pe `#FDF1DE`), `Abandon` (X roșu `#9B3B48` pe `#FBE9EC`) — plus cele
    4 iconițe de urmărire (programare în agendă, cerință, SMS, reminder);
  - de la `lg` în sus rămâne tabelul de dinainte, neschimbat (etichetele scurte „Programare” /
    „Cerință” / „Abandon”).
  - Eticheta mobilă vine din același `rezultatOf(...)` ca pastila din tabel: `outcome === "programat"`
    → „Programare reușită”; altfel `tracking.callback` → „Cerere reușită”; altfel „Abandon”.
- **Fișiere:** `frontend/src/modules/calls/ApeluriPage.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-calls-004.tar.gz` (conține `tmp/ApeluriPage.pre-004.tsx` — versiunea
  din git HEAD `fa2c04e`, fișierul fiind deja comis la MED-CALLS-LOG-003); frontend anterior pe
  server: `frontend/dist-next-20261219-124621`.
- **Verificare (comandă → output):**
  - `frontend: tsc --noEmit -p tsconfig.json` → `TSC OK` (exit 0);
  - `npm run build` → „built in 6.08s” (bundle `assets/ApeluriPage-rcabR1Tk.js`);
  - deploy: `/var/www/medreminder-app/frontend/dist -> dist-next-20261219-135932`; pe producție
    `grep -rl 'Programare reușită' frontend/dist/assets/` → `assets/ApeluriPage-rcabR1Tk.js`.
- **Neacoperit:** verificarea în browser (iframe 390px) nu s-a putut face acum — conexiunea la
  browserul integrat a expirat (`browserType.connectOverCDP: Timeout 30000ms exceeded`, de două
  ori); de verificat manual pe telefon: `/apeluri` → cardurile cu pastila acțiunii, fără derulare
  orizontală.


### 96. Apeluri: numărul apelantului este link `tel:` — se apelează dintr-o atingere pe mobil (`MED-CALLS-LOG-005`)

- **Ce / de ce:** cererea utilizatorului din 19.12.2026: „Numarul de telefon al pacientului ar
  trebui sa fie clickabil sa poate fi apelat usor de pe mobil.”
- **Ce s-a schimbat (`frontend/src/modules/calls/ApeluriPage.tsx`):**
  - `telHref(numar)`: păstrează doar cifrele (și `+` dacă numărul începe cu `+`); sub 7 cifre nu
    face link (un „—” sau un număr incomplet rămâne text simplu);
  - pe mobil (cardul din `lg:hidden`): numărul apelantului este `<a href="tel:…">` cu iconița de
    telefon, subliniat punctat, înălțime minimă 40px (`min-h-10`) ca să fie ușor de atins;
  - pe desktop (tabelul din `lg:block`): aceeași legătură `tel:` în coloana „Apelant” (iconiță
    telefon + subliniere punctată, `hover` teal).
- **Fișiere:** `frontend/src/modules/calls/ApeluriPage.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-calls-005.tar.gz` (conține `tmp/ApeluriPage.pre-005.tsx` — versiunea
  din git HEAD `7d2db0b`); frontend anterior pe server: `frontend/dist-next-20261219-135932`.
- **Verificare (comandă → output):**
  - `frontend: tsc --noEmit -p tsconfig.json` → `TSC OK`;
  - `npm run build` → „built in 5.92s” (bundle `assets/ApeluriPage-DOnSsXDB.js`);
  - deploy: `frontend/dist -> dist-next-20261219-140303`; pe producție
    `grep -rl 'tel:' frontend/dist/assets/ApeluriPage-*.js` → `assets/ApeluriPage-DOnSsXDB.js`.
- **Neacoperit:** click-ul efectiv pe link în browser nu s-a putut verifica (browserul integrat a
  răspuns din nou `browserType.connectOverCDP: Timeout 30000ms exceeded`); `href`-ul generat de
  `telHref` a fost verificat doar în bundle-ul publicat și prin tipurile TypeScript.


### 97. Apeluri: telefonul PACIENTULUI (nu al apelantului) + explicație la click pe iconițe (`MED-CALLS-LOG-006` / `-007`)

- **Ce / de ce:** cererile utilizatorului din 19.12.2026: „in aceasta lista de apeluri apare doar
  tel apelant (care nu prea ne intereseaza) ar fi mai ok telefon pacient. daca l-am luat” + „si o
  explicatie cand dai click pe iconita cu ce reprezinta”.
- **Sursa telefonului pacientului (verificată pe producție, 19.12.2026, `CallLogService.calls(2,
  "2026-11-20", "2026-12-19", 1, 25)`):** apelurile au `caller_number = 0351430076` (numărul de pe
  care se sună), dar în bază avem:
  - programarea din apel → `appointments.patient_id` → `patients.phone_number` (apel 10:38,
    programare 156 → `+40765336227`; apel 10:21, programare 155 → `+40727332908`);
  - cererea vocală creată în apel (`voice_requests.caller_phone`), identificată prin
    `voice_request_id` din rezultatul uneltei `creeaza_solicitare` (apel 12:17 → cerere 254 →
    `+40765336227`; 13:20 → cerere 255 → `+40744750998`; 13:40 → cerere 256 → `+40771567803`).
- **Backend:**
  - `call-summary.service.ts`: `CallSummaryItem` are în plus `voice_request_id` (din evenimentele
    uneltei `creeaza_solicitare`) și `patient_phone?`;
  - `call-log.service.ts` + `call-log.queries.ts`: `withPatientPhone` completează `patient_phone`
    pentru toată pagina cu două interogări (`appointments`+`patients` după `appointment_id`;
    `voice_requests.caller_phone` după `voice_request_id`); ordinea: programare → cerere → `null`;
  - **efect secundar asumat:** pe `/platforma/apeluri` câmpurile noi apar doar ca `null` (platforma
    nu apelează `withPatientPhone`); restul răspunsului e neschimbat.
- **Frontend (`ApeluriPage.tsx`, `calls.api.ts`):**
  - `ClinicCallItem` are `patient_phone?` și `voice_request_id?`;
  - componenta `TelefonApel`: afișează **telefonul pacientului** ca link `tel:` (iconiță telefon);
    dedesubt, doar dacă diferă, `apelant: 0351430076` (tot link `tel:`); dacă pacientul nu are
    telefon în bază (apel abandonat), rămâne `apelant: …`; coloana din tabel se numește acum
    „Pacient”;
  - `Iconita` este buton: la click/atingere deschide sub rând explicația iconiței
    (ex. „Programare în agendă (ID 156)”, „Cerință înregistrată pentru recepție”, „SMS de confirmare
    trimis”, „Reminder programat (se trimite înainte de programare)”, iar pentru iconițele gri
    „Apelul nu s-a finalizat cu o programare în agendă” / „Fără cerință pentru recepție” / „Nu s-a
    trimis SMS” / „Fără reminder”); pastila de rezultat (Programare reușită / Cerere reușită /
    Abandon) se deschide la fel, cu `outcome_label`;
  - o a doua atingere pe aceeași iconiță închide explicația; `aria-expanded` + `aria-label` pe buton.
- **Fișiere:** `backend/src/modules/superadmin/services/call-summary.service.ts`,
  `backend/src/modules/call-log/{call-log.service.ts,call-log.queries.ts}`,
  `frontend/src/modules/calls/{ApeluriPage.tsx,calls.api.ts}`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-calls-006.tar.gz` (conține `tmp/ApeluriPage.pre-006.tsx` — versiunea
  din git HEAD `f27079a`); backend vechi pe server: `/root/backups/backend-dist-20261219-140944`;
  frontend vechi: `frontend/dist-next-20261219-140303`.
- **Verificare (comandă → output):**
  - `backend: tsc -p tsconfig.json --noEmit` → `BACKEND TSC OK`; build → în
    `dist/modules/call-log/call-log.service.js` apare `callPatientPhoneByAppointmentQuery`;
  - `frontend: tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` → „built in 5.47s”;
  - deploy: backend `TS=20261219-140944` (`systemctl is-active` → `active/active`), frontend
    `dist-next-20261219-141023`, bundle `assets/ApeluriPage-DjtQ5Miq.js` conține „apelant:”;
  - serviciul real pe producție (script read-only `tmp/diag-call-log-phone.js`): 45 apeluri,
    primele 8 rânduri: 13:40 `caller_number 0351430076` / `patient_phone +40771567803`
    (cerere 256); 13:20 `+40744750998` (cerere 255); 12:17 `+40765336227` (cerere 254); 10:38
    `+40765336227` (programare 156); 10:21 `+40727332908` (programare 155); apelurile fără cerere
    și fără programare au `patient_phone: null` (rămâne numărul apelantului).
- **Neacoperit:** (1) browserul integrat a răspuns de trei ori
  `browserType.connectOverCDP: Timeout 30000ms exceeded`, deci nu am putut vedea cardul și
  explicația în DOM; de confirmat pe telefon: `/apeluri` → telefonul pacientului sus, „apelant:”
  dedesubt, click pe o iconiță → textul explicației sub rând. (2) Backendul publicat include și
  starea intermediară a lucrului început la #94 (`day_state`/`schedule_windows` în răspunsul de
  disponibilitate + `day_status` pe calea „fără dată”) — compilează și e aditivă, dar restul
  (calea cu dată, grupul, prefetch-ul, testele, promptul) rămâne de terminat și de publicat.


### 98. Cereri: buton „Apelează” pe telefonul pacientului, în cardul de pe mobil (`MED-CALLS-LOG-008`)

- **Ce / de ce:** cererea utilizatorului din 19.12.2026: „la cereri, am nevoie de buton apeleeeaza
  pe nr de telefon al pacientului, (pentru mobil)”.
- **Ce s-a schimbat (`frontend/src/modules/voice-requests/VoiceRequestsPanel.tsx`):**
  - `telHref(phone)`: numărul devine link `tel:` (doar cifre + `+` dacă începe cu `+`; sub 7 cifre
    nu face link — deci un număr mascat nu devine buton);
  - `RequestCard` (varianta de sub `lg`, adică pe telefon): primul buton din rândul de acțiuni
    este **„Apelează”** — `<a href="tel:…">` cu iconița de telefon, verde-deschis
    (`#E4F6EE` / `#12654C`), înălțime minimă 40px, plasat înaintea butonului „Programează”;
    numărul afișat este cel al pacientului din cerere (`caller_phone`, iar dacă lipsește,
    `caller_phone_masked` — fără buton);
  - dialogul „Detalii” are acum numărul ca link `tel:` (același `telHref`).
  - Tabelul de pe desktop rămâne neschimbat (cererea a fost pentru mobil).
- **Fișiere:** `frontend/src/modules/voice-requests/VoiceRequestsPanel.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-calls-008.tar.gz` (conține `tmp/VoiceRequestsPanel.pre-008.tsx` —
  versiunea din git HEAD `185186a`); frontend anterior pe server: `frontend/dist-next-20261219-141023`.
- **Verificare (comandă → output):**
  - `frontend: tsc --noEmit -p tsconfig.json` → `TSC OK`;
  - `npm run build` → „built in 5.53s”; deploy: `frontend/dist -> dist-next-20261219-141226`;
  - pe producție: `grep -rl 'Apelează' frontend/dist/assets/*.js` →
    `assets/VoiceRequestsPage-BKIwrH-B.js`.
- **Neacoperit:** browserul integrat a răspuns din nou
  `browserType.connectOverCDP: Timeout 30000ms exceeded`, deci butonul nu a fost apăsat într-un
  DOM real; de confirmat pe telefon: `/cereri` → cardul cererii → butonul verde „Apelează”.


### 99. Programare nouă pe mobil: timeline cu ce s-a ales, ordine corectă, pre-completare din cereri + reparația `location_id` (`MED-UX-WIZ-001`)

- **Ce / de ce:** cererea utilizatorului din 19.12.2026: „Fluxul de programare noua
  `/programari/nou_1` pe mobil nu are cea mai buna logica … minimizarea actiunilor … minim de pasi
  … sa nu necesite scris, operatorul sa stie exact unde e si ce mai are de facut (un fel de
  timeline) … sa programeze rapid de pe telefon un pacient din cereri”.
- **Audit (read-only, doi specialiști pe cod):** pașii erau „Specializare și medic” → „Interval” →
  „Pacient”; `getStepMeta` calcula descrierile pasului dar **nu erau afișate**; pe mobil panoul
  „Pacient nou” era deasupra listei de pacienți existenți (`order-1` vs `order-2`); din `/cereri`
  „Programează” trimitea doar `start`/`end`, iar slotul precompletat **nu putea fi trimis**
  (`canSubmit` cere `activeHold`, prefill-ul nu crea hold) și afișa ora din string-ul UTC
  (`prefillStart.slice(11,16)`); serviciile bifate nu ajungeau în programare.
- **Bug real găsit și reparat (backend):** wizardul trimitea `location_id` (locatia slotului ales),
  dar `allowedKeys` din `appointments.validator.ts` nu-l conținea → `FIELD_NOT_ALLOWED`, iar
  `appointments.service.ts` nu-l transmitea la `createBooking` (deși DTO-ul și insertul îl suportau).
  Acum: `location_id` e acceptat (validat `integer > 0`) și salvat pe programare.
- **Ce s-a schimbat pe frontend (`AppointmentsWizardPage.tsx`):**
  - **timeline** (`getStepMeta`): pașii se numesc „Medic / Ora / Pacient” și fiecare are sub titlu
    ce s-a ales sau ce urmează: „1. Alege medicul”, „✓ Dr. Cătălin Dudu”, „✓ 22.12 15:00”,
    „3. Alege sau creează pacientul”, „Alege întâi medicul” etc.;
  - **ordine pe mobil**: „Pacient existent” (cu căutarea) este primul, „Pacient nou” al doilea
    (`order-1 lg:order-2` / `order-2 lg:order-1`), ca în fluxul obișnuit;
  - **pre-completare din cereri**: parametrii noi `phone` și `name` umplu căutarea și formularul de
    pacient nou; dacă telefonul corespunde **exact** unui pacient din clinică, acesta e preselectat
    și pasul rămâne pe „Pacient existent”; dacă nu corespunde niciunuia, pasul pornește pe
    „Pacient nou” cu nume + telefon completate (rămân doar CNP și orașul);
  - **intervalul din cerere se rezervă automat**: `start`/`end` din URL declanșează
    `handleSelectSlot` (HOLD real) și sar direct la pasul „Pacient”; ora afișată este cea locală
    (`toDateValue`, `getHours/getMinutes`), nu textul UTC tăiat din URL;
  - `VoiceRequestsPanel.scheduleRequest` trimite acum și `doctor_id` (dacă cererea are medic),
    `phone`, `name` alături de `start`/`end`;
  - `voice-requests` (backend + frontend): lista și detaliile expun `requested_doctor_id`,
    `requested_service_id`, `location_id` (înainte doar numele).
- **Ce NU s-a schimbat (rămâne pentru următorul pas):** panoul „Servicii medicale” din pasul 1 nu
  trimite serviciile alese (serviciile se salvează separat, `PUT /appointment-services/:id`);
  modalul de confirmare finală a rămas; starea wizardului nu e în URL (`step`).
- **Fișiere:** `frontend/src/modules/appointments/AppointmentsWizardPage.tsx`,
  `frontend/src/modules/voice-requests/{VoiceRequestsPanel.tsx,voice-requests.types.ts}`,
  `backend/src/modules/appointments/{validators/appointments.validator.ts,services/appointments.service.ts}`,
  `backend/src/modules/voice-requests/{repositories/voice-requests.queries.ts,repositories/voice-requests.repository.ts,mappers/voice-requests.mapper.ts,dto/voice-requests-list.response.dto.ts,types/voice-requests.types.ts}`,
  `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-ux-wiz-001-20261219.tar.gz` — **atenție:** arhiva a fost făcută după
  editare (fișierele `appointments.validator.ts` și `appointments.service.ts` aveau deja modificări
  necomise din sesiuni anterioare, iar copia lor de dinainte de această editare nu a fost salvată
  separat; referința cea mai apropiată rămâne git HEAD `6a118c4` + arhiva). Backend vechi pe server:
  `/root/backups/backend-dist-20261219-142218`; frontend vechi: `frontend/dist-next-20261219-141226`.
- **Verificare (comandă → output):**
  - `backend: tsc -p tsconfig.json --noEmit` → `BACKEND TSC OK`; build → în
    `dist/modules/appointments/validators/appointments.validator.js` apar 6 apariții
    `location_id`, iar `appointments.service.js:256` are `location_id: requestDto.location_id ?? null`;
  - `frontend: tsc --noEmit -p tsconfig.json` → `FRONTEND TSC OK`; `npm run build` → „built in 5.67s”;
  - deploy: backend `TS=20261219-142218` (`systemctl is-active` → `active/active`), frontend
    `dist-next-20261219-142222` (`assets/AppointmentsWizardPage-MTxo6wFj.js`);
  - în bundle-ul backend: `requested_doctor_id` apare în `voice-requests.mapper.js` (1).
- **Neacoperit:** (1) fluxul nu a fost apăsat în browser (browserul integrat răspunde
  `connectOverCDP: Timeout 30000ms exceeded`); de verificat pe telefon: `/cereri` → „Programează” →
  ajunge la pasul „Pacient” cu intervalul rezervat și pacientul preselectat, apoi confirmă.
  (2) Nu am putut verifica pe o programare reală salvarea `location_id` (nu am creat programări în
  producție — regulă: diagnosticul e read-only); de testat într-o clinică de test.


### 100. Programare nouă pe mobil: o singură zonă activă pe ecran, zonele terminate se strâng, „Înapoi” în zonă (`MED-UX-WIZ-002`)

- **Ce / de ce:** cererea utilizatorului din 19.12.2026: „intreaga actiune sa se petreaca pe ecranul
  principal, sa fie decolapsata zona 1, dupa ce am ales se colapseaza automat si se deschide zona 2
  in acelasi loc (evident cu un buton de back) sa putem reveni, si informatiile de ales sa fie cat
  mai la indemana, campurile cat mai potrivite cu informatia afisata; cat se poate de compact dar in
  acelasi timp nu inghesuite”.
- **Ce s-a schimbat (`frontend/src/modules/appointments/AppointmentsWizardPage.tsx`):**
  - componenta `CollapsedStep` (o linie verde: titlu mic + valoarea aleasă + „Schimbă”) —
    zona terminata se strânge și rămâne vizibila deasupra;
  - **medicul ales** se strânge automat (`Medic ales — Dr. X · Specialitate`) și se deschide zona
    „Ora” în același loc (selectarea medicului intra acum direct în pasul „Ora”; înainte cerea
    apăsarea butonului „Alege data programării”);
  - **ora aleasă** se strânge la fel (`Ora aleasă — 22.12 · 15:00 · Locația`) când se deschide zona
    „Pacient”;
  - componenta `BackButton` — „← Înapoi la medic” în capul zonei „Ora” și „← Înapoi la oră” în capul
    zonei „Pacient”; butonul „Înapoi” din footer a fost scos (era duplicat);
  - schimbarea medicului eliberează hold-ul și golește intervalul (alt medic = alt interval);
  - în footer, intervalul apare ca `zz.ll · HH:MM` (înainte `YYYY-MM-DD · HH:MM`).
  - Pașii din bara de sus rămân clicabili (sari direct la o zonă terminata).
- **Fișiere:** `frontend/src/modules/appointments/AppointmentsWizardPage.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-ux-wiz-002.tar.gz` (conține `tmp/AppointmentsWizardPage.pre-002.tsx` —
  versiunea din git HEAD `4b66cda`); frontend anterior pe server:
  `frontend/dist-next-20261219-142222`.
- **Verificare (comandă → output):**
  - `frontend: tsc --noEmit -p tsconfig.json` → fără erori; `npm run build` → „built in 5.51s”;
  - deploy: `frontend/dist -> dist-next-20261219-142658`; pe producție
    `grep -rl 'Medic ales' frontend/dist/assets/AppointmentsWizardPage-*.js` →
    `assets/AppointmentsWizardPage-CVmvfjNo.js`.
- **Neacoperit:** browserul integrat răspunde `connectOverCDP: Timeout 30000ms exceeded`, deci
  comportamentul de strângere/deschidere nu a fost văzut în DOM; de confirmat pe telefon:
  `/programari/nou_1` → alegi medicul → zona 1 se strânge, se deschide „Ora” → alegi ora → se
  strânge și se deschide „Pacient” → „Înapoi la oră” / „Înapoi la medic” revin.


### 101. Locații: carduri clickabile (Craiova cel mai mare) + cererea pre-filtrează locația în wizard (`MED-UX-LOC-001`)

- **Ce / de ce:** cererea utilizatorului din 19.12.2026: „la locatii as vrea sa fie carduri
  clickabile, Craiova sa fie cel mai mare restul mai mici. daca in cerere s-a identificat orasul,
  medicul, ar trebuie informatia in etapa de programeaza sa fie deja filtrata cu ele preselectate”.
- **Ce s-a schimbat (`frontend/src/modules/reports/LocatiiPage.tsx`):**
  - lista `CardList`/`ListRow` a fost înlocuită cu **carduri**:
    - **cardul principal** (Craiova — găsit fără diacritice după `city`/`name`; dacă nu există
      Craiova, locația cu cele mai multe programări din perioadă) este mare, cu gradient,
      nume, oraș · adresă și cifrele perioadei (programări · pacienți · lei);
    - **restul locațiilor** sunt carduri mici, în grilă de 2 coloane pe mobil (3 pe desktop), cu
      „N programări · X lei”;
  - toate cardurile sunt butoane și duc la programările locației: `/programari?loc=<location_id>`
    (filtrul `loc` exista deja în `ProgramariMobilePage`; înainte ducea la `/programari` fără filtru);
  - `data-testid`: `locatie-card-principala` / `locatie-card`.
- **Ce s-a schimbat la pre-completarea din cerere:**
  - `VoiceRequestsPanel.scheduleRequest` trimite acum și `location_id` (lângă `doctor_id`,
    `start`, `end`, `phone`, `name`);
  - `AppointmentsWizardPage` citește `location_id` din URL și setează `scheduleLocationId`
    (grila de ore pornește filtrată pe locația din cerere); când cererea are și medic
    (`doctor_id`), wizardul pornește direct în zona „Ora” (medicul deja ales, zona „Medic” strânsă).
- **Fișiere:** `frontend/src/modules/reports/LocatiiPage.tsx`,
  `frontend/src/modules/voice-requests/VoiceRequestsPanel.tsx`,
  `frontend/src/modules/appointments/AppointmentsWizardPage.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-ux-loc-001.tar.gz` — **atenție:** `LocatiiPage.tsx` nu era în git
  (`exists on disk, but not in HEAD`), iar copia de dinainte de editare nu a fost salvată separat
  (arhiva conține un fișier gol pentru el); revenirea se poate face din bundle-ul anterior de pe
  server (`frontend/dist-next-20261219-142658` → `assets/LocatiiPage-*.js`). Frontend anterior:
  `frontend/dist-next-20261219-142658`.
- **Verificare (comandă → output):**
  - `frontend: tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` → „built in 5.56s”;
  - deploy: `frontend/dist -> dist-next-20261219-143053`; pe producție
    `grep -rl 'locatie-card-principala' frontend/dist/assets/*.js` →
    `assets/LocatiiPage-B-G1Ci8M.js`.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`, deci cardurile
  nu au fost văzute/atinse în DOM; de confirmat pe telefon: `/locatii` → cardul mare Craiova +
  cardurile mici → click duce la `/programari?loc=…`; `/cereri` → „Programează” la o cerere cu
  medic și oră → wizardul deschide direct „Ora”, filtrat pe locația cererii.


### 102. Wizard programare: locațiile ca carduri clickabile (nu listă derulantă) + taburi pe un singur rând (`MED-UX-WIZ-003` / `-004`)

- **Ce / de ce:** cererile utilizatorului din 19.12.2026 (cu capturi din wizard): „nu vad locatiile
  ca si carduri” (în zona „Ora” era un `<Select>` cu „Toate locațiile” sub textul „Medicul lucrează
  în 7 locații…”) și „taburile astea le vreau orizontale” (bara de pași se stăpătea pe 3 rânduri
  pe mobil: `grid-cols-1 md:grid-cols-3`).
- **Ce s-a schimbat (`frontend/src/modules/appointments/AppointmentsWizardPage.tsx`):**
  - **locațiile din zona „Ora”** sunt acum **carduri** (`data-testid="wizard-locatie-card"`, plus
    cardul „Toate locațiile” cu `wizard-locatie-toate`): nume + orașul dedesubt (dacă diferă),
    cardul activ e albastru-primary, restul albe cu contur; rândul se derulează orizontal pe mobil
    (`overflow-x-auto snap-x`) și se așază pe mai multe rânduri de la `sm` în sus;
    `<Select>` din wizard a fost scos (importul nefolosit, eliminat);
  - **taburile de pași sunt orizontale la orice lățime** (`grid-cols-3` în loc de
    `grid-cols-1 md:grid-cols-3`), cu dimensiuni reduse pe mobil (cerc 24px, titlu 13px, descriere
    11px, padding 6px) și mărite de la `sm`; butonul „Renunță” rămâne în dreapta, mai mic pe mobil.
- **Fișiere:** `frontend/src/modules/appointments/AppointmentsWizardPage.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-ux-wiz-004.tar.gz` (conține `tmp/AppointmentsWizardPage.pre-004.tsx`
  — versiunea din git HEAD `4a334be`); frontend anterior pe server:
  `frontend/dist-next-20261219-143053`.
- **Verificare (comandă → output):**
  - `frontend: tsc --noEmit -p tsconfig.json` → fără erori; `npm run build` → „built in 5.55s”;
  - deploy: `frontend/dist -> dist-next-20261219-143400`; pe producție
    `grep -rl 'wizard-locatie-card' frontend/dist/assets/AppointmentsWizardPage-*.js` →
    `assets/AppointmentsWizardPage-BkUKN1PP.js`.
- **Neacoperit:** browserul integrat răspunde `connectOverCDP: Timeout 30000ms exceeded`, deci
  cardurile și taburile nu au fost văzute în DOM; de confirmat pe telefon: `/programari/nou_1` →
  bara celor 3 pași pe un singur rând; în zona „Ora”, locațiile apar ca un rând derulabil de
  carduri, iar cardul ales devine albastru.


### 103. Zona „Ora”: fără legendă, fără „Toate locațiile”, doar intervalele libere pe zile (`MED-UX-WIZ-005` / `-006`)

- **Ce / de ce:** cererile utilizatorului din 19.12.2026 (cu captură din wizard): „nu are ce cauta
  toate locatiile … si nici informatiile de deasupra. avem nevoie doar de intervalele libere” +
  „indiferent de cine le ocupa”.
- **Ce s-a schimbat (`frontend/src/modules/appointments/AppointmentsWizardPage.tsx`):**
  - **scoase din zona „Ora”:** legenda „disponibil / indisponibil (ocupat în MedSoft sau în afara
    programului)”, textul „Medicul lucrează în N locații. Alege locația ca să vezi disponibilitatea
    ei.” și cardul „Toate locațiile”;
  - **locație unică, mereu aleasă:** dacă selecția curentă nu este o locație a medicului (ex.
    „all” rămas în `localStorage`), se alege automat locația principală — Craiova dacă medicul
    lucrează acolo, altfel prima din listă; cardurile locațiilor rămân (nume + oraș, cel activ
    albastru);
  - **grila cu zile × ore a fost înlocuită cu lista intervalelor LIBERE:** pentru fiecare zi cu
    locuri se afișează ziua (ex. „Marți 22.12”) și butoanele orelor libere; celulele ocupate
    (MedSoft, Google, programări, hold-uri) nu se mai afișează deloc; zilele fără niciun loc liber
    nu apar; dacă nu e niciun loc în perioadă → „Nu sunt intervale libere în perioada selectată.”;
  - `availabilityTimeLabels` / `availabilitySlotsByDay` (memorii pentru vechea grilă) au fost
    scoase.
- **Ce NU s-a schimbat:** calculul intervalelor libere — rămâne cel de dinainte (program, recurență,
    zile nelucrătoare, zile libere, programări, hold-uri, Google busy, MedSoft busy); „indiferent de
    cine le ocupă” se referă la **afișare** (nu se mai explică cine ocupă), nu la calcul.
- **Fișiere:** `frontend/src/modules/appointments/AppointmentsWizardPage.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-ux-wiz-006.tar.gz` (conține `tmp/AppointmentsWizardPage.pre-006.tsx`
  — versiunea din git HEAD `1d0b4ce`); frontend anterior pe server:
  `frontend/dist-next-20261219-143400`.
- **Verificare (comandă → output):**
  - `frontend: tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` → „built in 5.50s”;
  - deploy: `frontend/dist -> dist-next-20261219-143733`; pe producție
    `grep -rl 'Nu sunt intervale libere' frontend/dist/assets/AppointmentsWizardPage-*.js` →
    `assets/AppointmentsWizardPage-q22LcK5j.js`.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: `/programari/nou_1` → zona „Ora” → doar cardurile locațiilor (fără „Toate locațiile” și
  fără legendă) → lista zilelor cu orele libere.


### 104. Wizard: „Renunță” deasupra taburilor + specializările pe 4 pe rând (`MED-UX-WIZ-007`)

- **Ce / de ce:** cererea utilizatorului din 19.12.2026: „muta renunta deasupra taburilor si
  incearca sa pui specializarile 4/rand”.
- **Ce s-a schimbat (`frontend/src/modules/appointments/AppointmentsWizardPage.tsx`):**
  - „Renunță” a fost scos din rândul taburilor și pus **deasupra** lor (rând propriu, aliniat
    dreapta, mai mic pe mobil); taburile folosesc acum toată lățimea cardului;
  - specializările nu mai sunt chips-uri în `flex-wrap`, ci **grilă**: 4 pe rând pe mobil
    (`grid-cols-4`), 6 de la `sm`, 8 de la `lg`; text 12px pe mobil, trunchiat cu `truncate`,
    `title` cu numele complet.
- **Fișiere:** `frontend/src/modules/appointments/AppointmentsWizardPage.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-ux-wiz-007.tar.gz` (conține `tmp/AppointmentsWizardPage.pre-007.tsx`
  — versiunea din git HEAD `a580635`); frontend anterior pe server:
  `frontend/dist-next-20261219-143733`.
- **Verificare (comandă → output):**
  - `frontend: tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` → „built in 5.52s”;
  - deploy: `frontend/dist -> dist-next-20261219-144203`; pe producție
    `grep -rl 'grid-cols-4 gap-1.5' frontend/dist/assets/AppointmentsWizardPage-*.js` →
    `assets/AppointmentsWizardPage-Dvj1-8NB.js`.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: `/programari/nou_1` → „Renunță” deasupra celor 3 taburi; specializările câte 4 pe rând.


### 105. Wizard, lista de medici: buton „Alege” pe fiecare rând + text care spune ce se apasă (`MED-UX-WIZ-008`)

- **Ce / de ce:** cererea utilizatorului din 19.12.2026: „la medici ai putea sa pui niste butoane sa
  fie mai sugestiv pe ce sa apese”. Rândul de medic era clickabil, dar singurul indiciu vizual era
  o bifă discretă după selectare — nu se vedea ce trebuie apăsat.
- **Ce s-a schimbat (`frontend/src/modules/appointments/AppointmentsWizardPage.tsx`):**
  - fiecare rând de medic are acum în dreapta un **buton-pastilă vizibil**: „Alege ›” (contur
    primary, alb) pentru neselectat și „✓ Ales” (primary plin, alb) pentru cel selectat; coloana
    din dreapta a crescut de la 68px la 92px;
  - deasupra listei, o linie de ajutor: „Apasă «Alege» pe medicul dorit — se deschide programul
    lui.”;
  - comportamentul rămâne cel de la #99: apăsarea rândului alege medicul și deschide zona „Ora”.
- **Fișiere:** `frontend/src/modules/appointments/AppointmentsWizardPage.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-ux-wiz-008.tar.gz` (conține `tmp/AppointmentsWizardPage.pre-008.tsx`
  — versiunea din git HEAD `7f40749`); frontend anterior pe server:
  `frontend/dist-next-20261219-144203`.
- **Verificare (comandă → output):**
  - `frontend: tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` → „built in 5.60s”;
  - deploy: `frontend/dist -> dist-next-20261219-144408`; pe producție
    `grep -rl 'se deschide programul lui' frontend/dist/assets/AppointmentsWizardPage-*.js` →
    `assets/AppointmentsWizardPage-DagIu-e_.js`.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: `/programari/nou_1` → lista de medici → butonul „Alege ›” pe fiecare rând.


### 106. Zona „Ora” din wizard folosește exact date picker-ul de la reprogramare (`ScheduleGrid`, carduri pe zile) (`MED-UX-WIZ-009`)

- **Ce / de ce:** cererea utilizatorului din 19.12.2026: „date pickerul vreau sa fie exact ala care
  apare la reprogramare. cu carduri”.
- **Sursa componentei:** `frontend/src/modules/patients/components/ScheduleGrid.tsx` — folosită de
  fila „Reprogramări” din fișa pacientului (`TabsSection.tsx:149`, `PatientReferralCard.tsx`): carduri
  pe 7 coloane (zi scurtă, număr, lună, „N libere”/„ocupat”), navigare perioadă (‹ ›, Lună/Săptămână),
  orele zilei alese (cele ocupate tăiate) și butonul „Alege primul slot liber”.
- **Ce s-a schimbat (`frontend/src/modules/appointments/AppointmentsWizardPage.tsx`):**
  - `<ScheduleGrid>` este randat acum în zona „Ora” cu datele wizardului
    (`scheduleGridDays`: fiecare zi din `visibleAvailabilityDays` → `{dateValue, dateLabel, slots[]}`
    cu `state: available | unavailable`);
  - au fost scoase butoanele proprii „Săptămână/Lună”, „Anterior/Următor” și lista de zile cu
    orele libere din #103 (componenta are propriile controale);
  - „Alege primul slot liber” = prima zi cu locuri → `handleSelectSlot` (creează HOLD și trece la
    pasul „Pacient”, ca orice alegere de oră);
  - `selectedSlot` se dă la `ScheduleGrid` ca `{ start, end }` din `start_date_time`/`end_date_time`;
  - `zileCuIntervale` (memoria din #103) a fost scoasă — nu mai era folosită.
- **Fișiere:** `frontend/src/modules/appointments/AppointmentsWizardPage.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-ux-wiz-009.tar.gz` (conține `tmp/AppointmentsWizardPage.pre-009.tsx`
  — versiunea din git HEAD `609abd9`); frontend anterior pe server:
  `frontend/dist-next-20261219-144408`.
- **Verificare (comandă → output):**
  - `frontend: tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` → „built in 5.48s”;
  - deploy: `frontend/dist -> dist-next-20261219-144732`;
  - pe producție: componenta e în chunk-ul partajat `assets/ScheduleGrid-U7G8rNsF.js`
    (`grep -rl 'Alege primul slot liber' assets/*.js`), iar
    `grep -l 'ScheduleGrid' assets/AppointmentsWizardPage-*.js` → `AppointmentsWizardPage-QMyVKLY1.js`.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`, deci nu am văzut
  cardurile în DOM; de confirmat pe telefon: `/programari/nou_1` → zona „Ora” → aceleași carduri de
  zile ca la Reprogramări (7 pe rând, „N libere”, orele zilei alese, „Alege primul slot liber”).


### 107. Zona „Ora” arată doar următoarele 4 zile cu program și locuri libere în locația aleasă (`MED-UX-WIZ-010`)

- **Ce / de ce:** cererea utilizatorului din 19.12.2026: „arata zilele disponibile cu program pe
  clinica selectata urmatoarele 4”.
- **Ce s-a schimbat:**
  - `frontend/src/modules/patients/components/ScheduleGrid.tsx`: prop nou opțional `columns`
    (implicit **7** — reprogramarea rămâne neschimbată); grila zilelor folosește
    `gridTemplateColumns: repeat(columns, minmax(0, 1fr))` în loc de `grid-cols-7`;
  - `frontend/src/modules/appointments/AppointmentsWizardPage.tsx`: `scheduleGridDays` ia acum
    **doar zilele cu locuri libere** (`availableSlots.length > 0`) din locația aleasă și le
    **taie la primele 4**; `ScheduleGrid` e randat cu `columns={4}` → 4 carduri de zi pe rând.
  - Navigarea pe perioadă (‹ › / Lună–Săptămână) rămâne: duce la următoarele 4 zile din perioada
    următoare.
- **Fișiere:** `frontend/src/modules/patients/components/ScheduleGrid.tsx`,
  `frontend/src/modules/appointments/AppointmentsWizardPage.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-ux-wiz-010.tar.gz` (conține `tmp/AppointmentsWizardPage.pre-010.tsx`
  din git HEAD `19fcd2b` și `tmp/ScheduleGrid.pre-010.tsx` din git HEAD); frontend anterior pe
  server: `frontend/dist-next-20261219-144732`.
- **Verificare (comandă → output):**
  - `frontend: tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` → „built in 5.65s”;
  - deploy: `frontend/dist -> dist-next-20261219-145049`; pe producție
    `grep -c 'repeat' assets/ScheduleGrid-*.js` → 1.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: `/programari/nou_1` → zona „Ora” → 4 carduri de zi (următoarele cu locuri libere pentru
  locația aleasă).


### 108. Zona „Ora”: 5 carduri de zi (în loc de 4) + buton „Alege primul slot liber” vizibil (`MED-UX-WIZ-010` ext.)

- **Ce / de ce:** cererea utilizatorului din 19.12.2026: „sau 5 daca incap in cardui si un buton
  alege primul liber”.
- **Ce s-a schimbat:**
  - `AppointmentsWizardPage.tsx`: `scheduleGridDays` taie la **5** zile cu locuri libere, iar
    `<ScheduleGrid>` e randat cu `columns={5}` (5 carduri pe rând pe mobil);
  - `ScheduleGrid.tsx`: butonul **„Alege primul slot liber”** este acum buton principal (fundal
    primary, text alb, `min-h-10`, pe toată lățimea pe mobil, aliniat dreapta de la `sm`), în loc de
    buton mic cu contur. Schimbarea se aplică și la reprogramare (aceeași componentă).
- **Fișiere:** `frontend/src/modules/appointments/AppointmentsWizardPage.tsx`,
  `frontend/src/modules/patients/components/ScheduleGrid.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-ux-wiz-011.tar.gz` (conține `tmp/AppointmentsWizardPage.pre-011.tsx` și
  `tmp/ScheduleGrid.pre-011.tsx` din git HEAD `7ab42dd`); frontend anterior pe server:
  `frontend/dist-next-20261219-145049`.
- **Verificare (comandă → output):**
  - `frontend: tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` → „built in 5.60s”;
  - deploy: `frontend/dist -> dist-next-20261219-145204`; pe producție
    `grep -c 'Alege primul slot liber' assets/ScheduleGrid-*.js` → 1.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: `/programari/nou_1` → zona „Ora” → 5 carduri de zi + butonul „Alege primul slot liber”.


### 109. Carduri de zi: „zi liberă” ≠ „fără program” ≠ „ocupat” + fără card în card în card în wizard (`MED-UX-WIZ-011`)

- **Ce / de ce:** cererile utilizatorului din 19.12.2026 (cu capturi): „pe aceste carduri as vrea sa
  faci diferenta intre zi libere, fara program, si ocupat” și „avem 3-4 paddinguri … respecta
  regulile simple … peste tot nu mai inventa card in card in card”.
- **Cardurile de zi (`frontend/src/modules/patients/components/ScheduleGrid.tsx`):**
  - `ScheduleGridDay` are acum `state?: "free" | "booked" | "no_schedule" | "day_off" | "closed"`;
    eticheta cardului: **„N libere”** / **„ocupat”** (program, dar plin — gri-albăstrui) /
    **„fără program”** (medicul nu are program — gri) / **„zi liberă”** (concediu — bej) /
    **„închis”** (sărbătoare / închidere clinică — bej); fără `state` rămâne comportamentul vechi;
  - starea vine din apelanți:
    - `AppointmentsWizardPage.tsx`: `AvailabilityDay.dayState` calculat în `availabilityDays`
      (`doctorDaysOffSet` → `day_off`, `nonWorkingCalendar.isClosed` → `closed`, fără program →
      `no_schedule`, are locuri → `free`, altfel `booked`); `scheduleGridDays` ia primele 5 zile din
      perioadă cu starea lor (înainte se filtra doar pe zile cu locuri libere);
    - `PatientsFormPage.tsx` (reprogramare): `availabilityDays` are acum `state` cu aceeași regulă.
- **Fără card în card (`AppointmentsWizardPage.tsx`, `ScheduleGrid.tsx`):**
  - în zona „Ora” au fost scoase două cadre cu bordură (cardul zonei `rounded-2xl border … p-3` și
    cadrul din jurul cardurilor de locație) — cardurile de locație stau direct pe cardul zonei;
  - `ScheduleGrid` nu mai are propriul card cu bordură (rădăcina e `min-w-0`) — se așază direct în
    cardul zonei (la reprogramare rămâne în containerul tab-ului);
  - în zona „Medic”: panoul „Specializare” are doar fundal (`bg-[#F7F8F4]`, fără bordură), lista de
    medici nu mai are cadru suplimentar;
  - în zona „Pacient”: cele două panouri (existent / nou) nu mai au bordură/card, ci fundal
    `#F2F7F6` pe cel activ.
- **Fișiere:** `frontend/src/modules/patients/components/ScheduleGrid.tsx`,
  `frontend/src/modules/appointments/AppointmentsWizardPage.tsx`,
  `frontend/src/modules/patients/PatientsFormPage.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-ux-wiz-012.tar.gz` (`tmp/AppointmentsWizardPage.pre-012.tsx`,
  `tmp/ScheduleGrid.pre-012.tsx` — din git HEAD `6423416`); frontend anterior pe server:
  `frontend/dist-next-20261219-145204`.
- **Verificare (comandă → output):**
  - `frontend: tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` → „built in 5.45s”;
  - deploy: `frontend/dist -> dist-next-20261219-145502`; pe producție
    `grep -rl 'fără program' assets/ScheduleGrid-*.js` → `assets/ScheduleGrid-Ctb8-ubf.js`.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: `/programari/nou_1` → zona „Ora”: carduri „ocupat” / „fără program” / „zi liberă” /
  „N libere” și fără cadre suprapuse.


### 110. Zona „Ora”: se afișează doar zilele cu locuri libere (fără „ocupat”/„fără program”) (`MED-UX-WIZ-012`)

- **Ce / de ce:** cererea utilizatorului din 19.12.2026: „pai afiseaza-mi ziele cand e liber, nu sa
  vad ca sunt ocupate, trebuie sa programez rapid..... nu sa stau sa caut zile”.
- **Ce s-a schimbat (`frontend/src/modules/appointments/AppointmentsWizardPage.tsx`):**
  - `scheduleGridDays` filtrează din nou pe `dayState === "free"` și taie la primele 5 zile —
    cardurile „ocupat”, „fără program”, „zi liberă”, „închis” nu mai ajung în wizard;
  - în ziua afișată se trimit doar orele **libere** (`day.availableSlots`), nu și cele ocupate
    (tăiate) — operatorul vede direct ce poate alege;
  - `ScheduleGrid` păstrează suportul pentru celelalte stări (folosit de reprogramare, unde
    cardurile arată „ocupat”/„zi liberă”/„fără program”).
- **Fișiere:** `frontend/src/modules/appointments/AppointmentsWizardPage.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-ux-wiz-013.tar.gz` (conține `tmp/AppointmentsWizardPage.pre-013.tsx`
  — versiunea din git HEAD `5ca806f`); frontend anterior pe server:
  `frontend/dist-next-20261219-145502`.
- **Verificare (comandă → output):**
  - `frontend: tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` → „built in 5.64s”;
  - deploy: `frontend/dist -> dist-next-20261219-145646`, bundle
    `assets/AppointmentsWizardPage-DW1HLxqf.js`.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: `/programari/nou_1` → zona „Ora” → doar zile cu locuri libere și, în ziua aleasă, doar
  orele libere.


### 111. Zona „Ora”: primele 4-5 zile libere, căutate pe 60 de zile (nu doar în săptămâna curentă) (`MED-UX-WIZ-013`)

- **Ce / de ce:** după #110 utilizatorul a raportat „nu imi arati nici un card” (în fereastra curentă
  de 7 zile nu era nicio zi cu locuri libere pentru locația aleasă, deci lista ieșea goală), apoi a
  precizat: „vreau 4-5 carduri cu primele zile libere”.
- **Ce s-a schimbat (`frontend/src/modules/appointments/AppointmentsWizardPage.tsx`):**
  - `availabilityRange` se construiește pe **60 de zile** de la `availabilityAnchorDate` (în loc de
    7 sau 30 după comutator) — în limita ferestrei Google de 62 de zile
    (`GOOGLE_CALENDAR_BUSY_WINDOW_DAYS`); comutatorul „Lună/Săptămână” și ‹ › mută doar punctul de
    pornire;
  - `scheduleGridDays` = primele **5 zile cu `dayState === "free"`** din acest orizont, cu doar
    orele libere — deci cardurile apar și când săptămâna curentă e plină;
  - interogările implicate (concedii, zile nelucrătoare, holds, Google busy, MedSoft busy) sunt pe
    interval, deci rămân câte un singur apel.
- **Fișiere:** `frontend/src/modules/appointments/AppointmentsWizardPage.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-ux-wiz-014.tar.gz` (conține `tmp/AppointmentsWizardPage.pre-014.tsx`
  — versiunea din git HEAD `a5899af`); frontend anterior pe server:
  `frontend/dist-next-20261219-145646`.
- **Verificare (comandă → output):**
  - `frontend: tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` → „built in 5.52s”;
  - deploy: `frontend/dist -> dist-next-20261219-145945`, bundle
    `assets/AppointmentsWizardPage-Ds7J3Li3.js`.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: `/programari/nou_1` → zona „Ora” → 4-5 carduri cu primele zile cu locuri libere pentru
  locația aleasă, chiar dacă săptămâna curentă e plină.


### 112. Wizard, pasul „Pacient”: buton „Adaugă pacient” vizibil în dreapta sus + pre-completare nume/telefon/oraș din cerere (`MED-UX-WIZ-014` / `-015`)

- **Ce / de ce:** cererile utilizatorului din 19.12.2026: „butonul de adauga pacient trebuie sa fie
  vizibil in partea dreapta deasupra listei de pacient”, „tinand cont ca venim de pe cerere, aproape
  sigur este un pacient nou”, „deci ar trebui e sa avem completat numele si nr de telefon”.
- **Ce s-a schimbat (`frontend/src/modules/appointments/AppointmentsWizardPage.tsx`):**
  - în capul listei „Pacient existent”, în dreapta lângă contor, un **buton vizibil „+ Adaugă
    pacient”** (`data-testid="wizard-adauga-pacient"`): trece pe „Pacient nou” și derulează la
    formularul lui;
  - când wizardul vine din `/cereri` (`phone`/`name` în URL — trimise de `scheduleRequest`),
    formularul „Pacient nou” este **primul pe mobil** (`order-1`) când `patientMode === "new"`;
  - **numele și telefonul** din cerere sunt completate în formularul de pacient nou (și în căutare);
    dacă telefonul corespunde exact unui pacient din clinică, acesta e preselectat în schimb
    (mod „existent”);
  - **orașul** se completează din locația cererii (`location_id` → `clinic_locations.city`), ca
    operatorul să scrie doar CNP-ul.
- **Fișiere:** `frontend/src/modules/appointments/AppointmentsWizardPage.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-ux-wiz-015.tar.gz` (conține `tmp/AppointmentsWizardPage.pre-015.tsx`
  — versiunea din git HEAD `750a874`); frontend anterior pe server:
  `frontend/dist-next-20261219-145945`.
- **Verificare (comandă → output):**
  - `frontend: tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` → „built in 5.81s”;
  - deploy: `frontend/dist -> dist-next-20261219-150420`, bundle
    `assets/AppointmentsWizardPage-BgfHK2Y0.js`.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: `/cereri` → „Programează” → pasul „Pacient” → formularul „Pacient nou” primul, cu nume,
  telefon și oraș completate; butonul „+ Adaugă pacient” în dreapta sus a listei.


### 113. Wizardul ajungea la pasul „Pacient” fără datele cererii (`MED-UX-WIZ-016`)

- **Ce s-a constatat (19.12.2026, 15:05–15:06):** utilizatorul (iPhone Safari) a ajuns pe
  `/programari/nou_1` cu formularul „Pacient nou” **gol** (captură: „Nume pacient”, „Telefon”,
  „Oraș” goale).
- **Sursa constatării (read-only):**
  - `voice_requests` (PostgreSQL, `SELECT voice_request_id, caller_name, caller_phone … ORDER BY
    voice_request_id DESC LIMIT 8`) → cererile recente **au** datele: `256 | Militaru Mihai |
    +40771567803`, `255 | Militaru Mihai | +40744750998`, `254 | Marius Ciuciu | +40765336227`;
  - `/var/log/nginx/access.log` (format implicit, `$request` include query-ul): toate cererile de
    document pentru wizard sunt `"GET /programari/nou_1 HTTP/1.1"` — **fără parametri**
    (ex. `15:05:47` și `15:06:41`, referer `/zona-medicului`), iar refererul apelurilor API din
    pagină este `https://med.agentok.ro/programari/nou_1` (tot fără query). Deci pre-completarea
    nu ajungea în URL, nu era o problemă de citire a parametrilor (bundle-ul live
    `AppointmentsWizardPage-BgfHK2Y0.js` conținea `get("phone")`/`get("name")` și efectul de
    completare).
- **Ce s-a schimbat:**
  - fișier nou `frontend/src/modules/appointments/wizard-prefill.ts`:
    `saveWizardPrefill` / `readWizardPrefill` / `clearWizardPrefill` pe
    `sessionStorage["medreminder.wizard-prefill"]`, cu valabilitate 30 min;
  - `frontend/src/modules/voice-requests/VoiceRequestsPanel.tsx` — `scheduleRequest` salvează
    aceleași date (medic, locație, interval, telefon, nume) în sesiune **înainte** de navigare;
  - `frontend/src/modules/appointments/AppointmentsWizardPage.tsx` — wizardul citește parametrii
    din URL (comportamentul de dinainte); **dacă URL-ul nu are niciun parametru de pre-completare**,
    folosește datele din sesiune, apoi șterge cheia (o singură folosire — „Programare nouă” pornită
    ulterior nu moștenește o cerere veche);
  - corectată ordinea pe mobil: când se vine din cerere și modul este „Pacient nou”, panoul
    „Pacient existent” are `order-2` (era `order-1` în ambele cazuri, deci lista de pacienți
    apărea prima pe telefon).
- **Fișiere:** `frontend/src/modules/appointments/wizard-prefill.ts` (nou),
  `frontend/src/modules/appointments/AppointmentsWizardPage.tsx`,
  `frontend/src/modules/voice-requests/VoiceRequestsPanel.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-ux-wiz-016.tar.gz` (`tmp/AppointmentsWizardPage.pre-016.tsx` și
  `tmp/VoiceRequestsPanel.pre-016.tsx` din git HEAD `eff62f6`); frontend anterior pe server:
  `frontend/dist-next-20261219-150420`.
- **Verificare (comandă → output):**
  - `frontend: tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` → „built in 5.66s”;
  - deploy: `frontend/dist -> dist-next-20261219-151410`;
  - pe server: `ls | grep -E 'wizard-prefill|AppointmentsWizardPage|VoiceRequestsPage'` →
    `AppointmentsWizardPage-CQ5OhKYl.js`, `VoiceRequestsPage-B1PVO5dk.js`,
    `wizard-prefill-KyvZkM-Q.js` (cheia `medreminder.wizard-prefill` prezentă în toate trei).
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: `/cereri` → „Programează” → pasul „Pacient” → nume, telefon și oraș completate, chiar
  și după o reîncărcare a paginii (sau după ce wizardul se deschide fără parametri în URL).


### 114. Wizard, pasul „Pacient”: finalizarea programării vizibilă + se spune ce lipsește (`MED-UX-WIZ-017`)

- **Ce / de ce:** cererea utilizatorului din 19.12.2026: „am ajuns cu datele, dar parcă lipsește
  finalizarea programării din proces”. Cauza: butonul „Adaugă programarea” stă doar în bara lipită
  jos, iar pe mobil aceasta avea 4 rânduri de sumar deasupra lui; în plus, butonul rămâne **inactiv**
  până când `canSubmit` e adevărat — iar după pre-completarea din cerere lipsește CNP-ul
  (`canSubmit` cere `cnp !== ""` — regula existentă din `AppointmentsWizardPage.tsx`), fără niciun
  text care să spună asta.
- **Ce s-a schimbat (`frontend/src/modules/appointments/AppointmentsWizardPage.tsx`):**
  - calcul nou `missingForSubmit` (derivat din exact aceleași condiții ca `canSubmit`): spune primul
    câmp lipsă („Scrie CNP-ul (13 cifre)…”, „Rezervă din nou ora — temporizarea a expirat.” etc.);
  - hint-ul apare în bara lipită jos (`data-testid="wizard-missing-hint-sus"`) și lângă butonul de
    finalizare (`data-testid="wizard-missing-hint"`);
  - la capătul formularului pașului „Pacient” (după „Notițe programare”) e un panou cu butonul
    principal **„Finalizează programarea”** (`data-testid="wizard-finalizeaza"`), lat cât ecranul pe
    mobil;
  - bara lipită jos: sumarul (Specializare/Medic/Interval/Pacient) se vede doar pe `lg+` (pe mobil
    e deja în pașii colapsați), butoanele sunt late cât ecranul pe mobil.
- **Fișiere:** `frontend/src/modules/appointments/AppointmentsWizardPage.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-ux-wiz-017.tar.gz` (`tmp/AppointmentsWizardPage.pre-017.tsx` din git
  HEAD `650597a`); frontend anterior pe server: `frontend/dist-next-20261219-151410`.
- **Verificare (comandă → output):**
  - `frontend: tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` → „built in 5.84s”;
  - deploy: `frontend/dist -> dist-next-20261219-151703`;
  - pe server: `AppointmentsWizardPage-DtyoTuts.js` conține `wizard-finalizeaza` și
    `wizard-missing-hint`.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: `/cereri` → „Programează” → pasul „Pacient” → sub „Notițe programare” apare
  „Scrie CNP-ul (13 cifre)…” și butonul „Finalizează programarea”; după completarea CNP-ului
  butonul devine activ și deschide confirmarea.


### 115. CNP-ul nu mai e obligatoriu la programare — doar la recepție (`MED-UX-WIZ-018`)

- **Cererea utilizatorului (19.12.2026):** „cnp nu trebuie sa fii obligatoriu la programare, ci doar
  cand ajunge la receptie”.
- **Ce s-a schimbat — frontend (`frontend/src/modules/appointments/AppointmentsWizardPage.tsx`):**
  - `canSubmit` nu mai cere `cnp !== ""` și datele derivate din CNP; cere doar ca CNP-ul **să fie
    valid dacă e completat** (`cnpDraftValid`: gol → acceptat; completat → 13 cifre, dată și sex
    valide); rămân obligatorii numele, telefonul și orașul;
  - `missingForSubmit` nu mai cere CNP-ul; mesajul de duplicat spune motivul real (CNP sau număr de
    telefon);
  - câmpul CNP are acum indiciul „opțional · 13 cifre”.
- **Ce s-a schimbat — backend:**
  - `appointments/dto/appointments-create.request.dto.ts`: `AppointmentsNewPatientDto.cnp` devine
    opțional (`cnp?: string | null`);
  - `appointments/validators/appointments.validator.ts` (`validateNewPatientDraft`): CNP-ul gol sau
    lipsă e acceptat; dacă e trimis și nu e gol, trebuie să aibă exact 13 cifre (aceeași regulă,
    doar condiționată);
  - `appointments/services/appointments.service.ts`: normalizează `new_patient.cnp ?? ""` la
    payload-ul de booking;
  - `appointments/services/appointment-booking.service.ts`: CNP gol → fără demografie derivată
    (`sex`, `birth_date`, `cnp` = `null`), dar păstrează `city` și telefonul; CNP completat dar
    invalid → aceeași eroare `new_patient.cnp`;
  - `patients/repositories/patients.repository.ts`: `PersistedPatientDemographics` acceptă valori
    `null` (aceeași cale ca pacientul creat din fluxul vocal, care oricum nu are CNP).
- **Fișiere:** cele 5 fișiere de mai sus + `frontend/src/modules/appointments/AppointmentsWizardPage.tsx`,
  `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-ux-wiz-018.tar.gz` (versiunile din git HEAD `fb806af`:
  `tmp/AppointmentsWizardPage.pre-018.tsx`, `tmp/appointments.validator.pre-018.ts`,
  `tmp/appointment-booking.service.pre-018.ts`); pe server, deploy-urile fac backup automat
  (`/root/backups/backend-dist-*`).
- **Verificare (comandă → output):**
  - frontend: `tsc --noEmit -p tsconfig.json` → `FE TSC OK`; `npm run build` → „built in 5.43s”;
  - backend: `tsc --noEmit -p tsconfig.json` → `BE TSC OK`; `tsc -p tsconfig.json` → `BE BUILD OK`;
  - deploy: `frontend/dist -> dist-next-20261219-152131` (`index-joqNa5Da.js`),
    `backend/dist -> TS=20261219-152132`;
  - pe server: `modules/appointments/validators/appointments.validator.js` linia 128
    `if (cnpTrim !== "" && !/^\d{13}$/.test(cnpTrim))`; `appointment-booking.service.js` linia 160
    `const demographics = cnpTrim === "" ? null : derivePatientDemographicsFromCnp(cnpTrim)`;
    `systemctl is-active medreminder-app` → `active`.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: `/cereri` → „Programează” → pasul „Pacient” → fără CNP butonul „Finalizează programarea”
  este activ → confirmare → programarea se creează cu pacient fără CNP (CNP-ul se poate completa
  ulterior din fișa pacientului); cu CNP greșit (ex. 5 cifre) butonul rămâne inactiv cu mesajul
  „CNP-ul nu este valid (13 cifre, prima cifră 1-9).”


### 116. Etichete plutitoare (float label) pe câmpurile de text — lotul 1 (`MED-UX-056`)

- **Cererea utilizatorului (19.12.2026):** „toate campurile de input text sa aiba float label astfel
  incat sa economisim spatiu pe ecran si sa compactam informatiile”.
- **Ce s-a schimbat:**
  - `frontend/src/shared/ui/float-field.tsx`: component nou **`FloatInput`** — același desen ca
    `FloatField` (eticheta stă în câmp, urcă la focus/valoare, 52px înălțime, `hint` în dreapta,
    `error` sub câmp), dar acceptă orice `<input>` controlat sau necontrolat (inclusiv
    `{...register("câmp")}` din react-hook-form), `rightSlot` (butonul „ochi”) și
    `wrapperClassName`/`inputClassName`;
  - înlocuite etichetă-deasupra + `<input>` cu `FloatInput` în: `LoginPage` (email + parolă cu
    „ochi”), `SpecializationsFormPage` (nume), `MessageTemplatesFormPage` (nume template, subiect),
    `DoctorsFormPage` (nume medic), `ClinicProfileCard` (8 câmpuri, inclusiv cota TVA),
    `SmsGatewayConnectionCard` (7 câmpuri, token + parolă cu „ochi”), `EmailStatusCard` (email test),
    `SmsTestCard` (număr telefon), `DoctorGoogleCalendarPanel` (email medic),
    `PatientEditDrawer` (nume, CNP, telefon, email, oraș), `ClinicLocationsPage` (4 câmpuri la
    adăugare, 4 la editare, 5 la „Cum ajung pacienții”).
- **Neconvertit (rămas pentru lotul următor):** `AppointmentsFormPage`, `SuperAdmin*`,
  `DoctorSchedulePage`/`DoctorWeekProgramPage`, `DoctorServicesOverrides`,
  `SpecializationServicesEditor`/`LocationServicesEditor`, `PatientVisitResultCard`,
  `PatientVisitServicesCard`, `VisitResultsWorkspace`, câmpurile de căutare din listări
  (`FollowUpsPage`, `MessagesPage`, `ResponsesPage`, `MessageTemplatesPage`,
  `SpecializationsPage`, `MediciPage`), `ClinicIntegrationsCard`, `ClinicTechnicalSettingsCard`,
  `ClinicLogoCard`, `ManagerDoctorLinkCard`, `WhatsAppStatusCard`, `SmsPatientCard`,
  `AppointmentPaymentCard`, `DoctorDaysOffPicker`, textarea-urile (rămân cu eticheta deasupra).
- **Fișiere:** `frontend/src/shared/ui/float-field.tsx`, `.../auth/LoginPage.tsx`,
  `.../specializations/SpecializationsFormPage.tsx`, `.../message-templates/MessageTemplatesFormPage.tsx`,
  `.../doctors/DoctorsFormPage.tsx`, `.../clinic-settings/ClinicProfileCard.tsx`,
  `.../settings/components/SmsGatewayConnectionCard.tsx`, `.../clinic-settings/EmailStatusCard.tsx`,
  `.../settings/components/SmsTestCard.tsx`, `.../doctors/components/DoctorGoogleCalendarPanel.tsx`,
  `.../patients/components/PatientEditDrawer.tsx`, `.../clinic-locations/ClinicLocationsPage.tsx`.
- **Backup:** `tmp/backup-med-ux-019.tar.gz` (wizardul din git HEAD `961d1a8`); restul fișierelor
  sînt în git (diff față de `961d1a8`).
- **Verificare (comandă → output):** `tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` →
  „built in 16.48s”; deploy `frontend/dist -> dist-next-20261219-152722` (`index-Biay1Zqf.js`).


### 117. Wizard: fără barele „Medic ales”/„Ora aleasă” și fără indiciul de la medici; „Adaugă pacient” ascunde lista (`MED-UX-WIZ-019`)

- **Cererile utilizatorului (19.12.2026):** „elimina campul de medic ales, se vede pe cardul cu 1,
  la fel și ziua selectată. fă cele 3 carduri. dacă venim de pe câmpul cu adaugă nu-mi mai afișa
  lista de pacienți, doar atenționare dacă mai există, și asta ar trebui să caute după telefon” +
  „elimina «apasa pe alege pe medicul dorit»”.
- **Ce s-a schimbat (`frontend/src/modules/appointments/AppointmentsWizardPage.tsx`):**
  - eliminate cele două bare verzi de sub taburi (`CollapsedStep` „Medic ales” / „Ora aleasă”) —
    valorile alese se văd deja pe cele 3 carduri (Medic / Ora / Pacient, cu `✓ …`); componenta
    `CollapsedStep` a fost ștearsă;
  - eliminat textul „Apasă «Alege» pe medicul dorit — se deschide programul lui.” de la pasul Medic;
  - butonul „+ Adaugă pacient” setează `patientListHidden` → panoul „Pacient existent” (listă +
    căutare) **nu mai este afișat**, rămîne doar formularul „Pacient nou” pe toată lățimea; sub
    titlu apare butonul „Caută în pacienții existenți” pentru întoarcere; 
  - atenționarea de duplicat pentru pacient nou compară acum **după telefon pe ultimele 9 cifre**
    (`phoneMatchKey`, ca în backend — „+40722111222” = „0722111222”), plus CNP cînd e completat;
    butonul „Folosește pacientul existent” readuce lista.
- **Backup:** `tmp/backup-med-ux-wiz-019.tar.gz` (`tmp/AppointmentsWizardPage.pre-019.tsx`).
- **Verificare:** `tsc --noEmit -p tsconfig.json` → `TSC OK`; build → „built in 16.48s”; deploy
  `dist-next-20261219-152722`.


### 118. Fonturile nu mai sînt umflate de browser — conținutul nu depășește ecranul (`MED-UX-020`)

- **Cererea utilizatorului (19.12.2026):** „dacă miști de ecran nu trebuia conținutul să fie mai
  mare decît display-ul, indiferent dacă este fontul dat mai mare, forțează fonturile”.
- **Ce s-a schimbat (`frontend/src/app/globals.css`):** pe `html` → `-webkit-text-size-adjust: 100%`
  + `text-size-adjust: 100%` (iOS Safari nu mai mărește singur textul la rotirea ecranului sau cînd
  sistemul are text mărit) și `max-width: 100%` pe `html`/`body`; pe `#root` →
  `max-width: 100%; overflow-x: clip;` (taie doar depășirea pe orizontală, fără să strice `sticky`).
- **Fișiere:** `frontend/src/app/globals.css`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-ux-020.tar.gz` (`tmp/globals.pre-020.css`).
- **Verificare:** `npm run build` → „built in 5.74s”; deploy `frontend/dist -> dist-next-20261219-152754`
  (`index-QSGqlDrH.js`).
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: rotirea ecranului (portret ↔ peisaj) nu mai mărește textul și nu mai apare derulare
  orizontală.


### 119. Cereri: după „Preia” se deschide meniul cu pașii următori — Programează / Apelează / Închide cererea (cu notă) (`MED-UX-057`)

- **Cererile utilizatorului (19.12.2026):** „pe cerere când apeși Preia … trebuie să-ți deschidă
  meniul mai departe cu butoanele de programare, apelare sau închide cererea” + „la Închide cererea
  trebuie să aibă câmp de note”.
- **Ce s-a schimbat (`frontend/src/modules/voice-requests/VoiceRequestsPanel.tsx`):**
  - după ce mutația „preluat” reușește, se deschide dialogul **„Cerere preluată — Ce faci mai
    departe?”** (`AfterTakeDialog`) cu: **Programează** (`voice-request-after-take-schedule` → același
    `scheduleRequest`, wizardul pre-completat din cerere), **Apelează** (`tel:` cu numărul
    apelantului, doar dacă numărul are minim 7 cifre), **Închide cererea**
    (`voice-request-after-take-close`) și **Mai tîrziu**;
  - „Închide cererea” deschide dialogul cu **cîmp de notă** (textarea, minim 3 caractere, maxim 255
    — limitele din backend `VOICE_REJECTION_REASON_MIN_LENGTH/MAX_LENGTH`, `voice_requests.validator.ts`)
    și salvează `status = refuzat` + `rejection_reason = nota` prin același `PATCH
    /voice-requests/:id/status` (singurul câmp de text acceptat de backend la schimbarea statusului:
    `VOICE_REQUESTS_STATUS_UPDATE_ALLOWED_KEYS = ["status", "rejection_reason"]`);
  - `RejectReasonDialog` e parametrizat (titlu, descriere, placeholder, eticheta butonului), ca
    același dialog să servească și refuzul clasic, și închiderea din meniul de după „Preia”.
- **Fișiere:** `frontend/src/modules/voice-requests/VoiceRequestsPanel.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-ux-057.tar.gz` (`tmp/VoiceRequestsPanel.pre-057.tsx` din git HEAD
  `4040858`); frontend anterior pe server: `frontend/dist-next-20261219-152754`.
- **Verificare (comandă → output):** `tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` →
  „built in 5.52s”; deploy `frontend/dist -> dist-next-20261219-153016`.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: `/cereri` → „Preia” → apare meniul cu Programează / Apelează / Închide cererea; la
  „Închide cererea” apare cîmpul de notă și cererea iese din listă.


### 120. Wizard, pasul „Pacient”: antet lizibil + zona „Pacient existent” ascunsă cînd se vine din cerere (`MED-UX-WIZ-021`)

- **Cererile utilizatorului (19.12.2026, două capturi):** „asta arată semi dezastru” (antetul
  „PACIENT EXISTENT / 0 pacienți / CAUTĂ” se rupea în 3 rînduri, pilula pe 2 rînduri, butonul
  „Adaugă pacient” tăiat la marginea ecranului) și „de fapt toată zona asta nu își are rost”
  (căutarea pre-completată cu telefonul din cerere nu găsea pe nimeni + lista inutilă cînd pacientul
  vine din cerere).
- **Ce s-a schimbat (`frontend/src/modules/appointments/AppointmentsWizardPage.tsx`):**
  - antetul panoului: titlu pe un rînd, fără uppercase/tracking, pilula și butonul
    `whitespace-nowrap`, `flex-wrap` — nu se mai rup și nu mai iese nimic din ecran;
  - eticheta „Caută” și iconița au fost înlocuite cu un `FloatField` „Caută pacient”
    (`hint="nume, telefon sau CNP"`);
  - căutarea după telefon compară **cifrele** (ultimele 9) — „+40744750998” găsește „0744750998”
    (înainte `includes` pe text nu găsea nimic);
  - venind din cerere (`phone`/`name` în URL / prefill din sesiune) → `patientListHidden` devine
    `true`: zona „Pacient existent” (listă + căutare) **nu se mai afișează**; rămîne doar formularul
    „Pacient nou” pe toată lățimea, cu butonul „Caută în pacienții existenți” pentru cine vrea lista;
  - dacă telefonul din cerere corespunde unui pacient din clinică, acesta e preselectat și apare
    cardul verde **„Pacient găsit după telefon: Nume · telefon”** (`data-testid="wizard-pacient-gasit"`)
    cu buton „Schimbă pacientul” (readuce lista); formularul de pacient nou nu se mai afișează în
    acest caz.
- **Fișiere:** `frontend/src/modules/appointments/AppointmentsWizardPage.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-ux-wiz-022.tar.gz` (`tmp/AppointmentsWizardPage.pre-022.tsx` din git
  HEAD `9af61a6`); frontend anterior pe server: `frontend/dist-next-20261219-153209`.
- **Verificare (comandă → output):** `tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` →
  „built in 5.53s”; deploy `frontend/dist -> dist-next-20261219-153314`.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: `/cereri` → „Programează” → pasul „Pacient” fără zona „Pacient existent”; dacă telefonul
  există în clinică apare cardul verde cu pacientul găsit; „Schimbă pacientul” readuce lista și
  căutarea găsește după telefon scris cu sau fără `+40`.


### 121. Float labels — lotul 2 + cîmpuri pe mai multe rînduri (`MED-UX-058`)

- **Cererea utilizatorului (19.12.2026):** „aici nu văd float labels, nu văd unde le-ai făcut”
  (pe ecranul wizardului cîmpurile goale — CNP, Oraș — arată eticheta centrată, ca un placeholder,
  iar „Notițe programare” avea eticheta deasupra).
- **Ce s-a schimbat:**
  - `frontend/src/shared/ui/float-field.tsx`: component nou **`FloatTextarea`** — aceeași etichetă
    plutitoare pentru cîmpurile pe mai multe rînduri (eticheta urcă sus la focus/valoare, 26px
    padding sus, `error` sub cîmp);
  - cîmpuri pe mai multe rînduri convertite: „Notițe programare” (wizard), „Notă” din dialogurile
    de refuz/închidere cerere (`VoiceRequestsPanel`), „Mesaj test” (Setări SMS), „Conținut
    template” (`MessageTemplatesFormPage`);
  - cîmpuri de căutare convertite la `FloatInput`: `FollowUpsPage`, `MessagesPage`, `ResponsesPage`,
    `MessageTemplatesPage`, `SpecializationsPage` (eticheta „Căutare locală”/„Caută în pagină” stă
    acum în cîmp, cu indiciul în dreapta).
- **Reamintire de folosire:** `FloatField`/`FloatInput` arată eticheta **centrată** cît cîmpul e gol
  (arată ca un placeholder) și o **ridică** la primul rînd cînd cîmpul e focusat sau are valoare —
  ex. în wizard: „NUME PACIENT”/„TELEFON” urcate cînd au text, „CNP”/„Oraș” centrate cît sînt goale.
- **Rămas neconvertit (lotul 3):** `AppointmentsFormPage` (cîmpurile pacientului + notițe),
  `SuperAdminClinicPage`, `SuperAdminDashboardPage`, `SuperAdminInvoicesPage`,
  `SuperAdminMessagingPage`, `SuperAdminPricingPage`, `SmsTemplatesEditor`,
  `DoctorSchedulePage`/`DoctorWeekProgramPage`/`DoctorDaysOffPicker`, `DoctorServicesOverrides`,
  `SpecializationServicesEditor`, `LocationServicesEditor`, `PatientVisitResultCard`,
  `PatientVisitServicesCard`, `VisitResultsWorkspace`, `TabsSection`, `ClinicIntegrationsCard`,
  `ClinicTechnicalSettingsCard`, `ClinicLogoCard`, `ManagerDoctorLinkCard`, `WhatsAppStatusCard`,
  `SmsPatientCard`, `AppointmentPaymentCard`, `PatientEditDrawer` (textareele medicale),
  `PatientsMobilePage`/`ProgramariMobilePage`/`MediciPage` (căutări locale).
- **Fișiere:** `frontend/src/shared/ui/float-field.tsx`, `.../follow-ups/FollowUpsPage.tsx`,
  `.../messages/MessagesPage.tsx`, `.../responses/ResponsesPage.tsx`,
  `.../message-templates/MessageTemplatesPage.tsx`, `.../message-templates/MessageTemplatesFormPage.tsx`,
  `.../specializations/SpecializationsPage.tsx`, `.../appointments/AppointmentsWizardPage.tsx`,
  `.../voice-requests/VoiceRequestsPanel.tsx`, `.../settings/components/SmsGatewayConnectionCard.tsx`.
- **Backup:** `tmp/backup-med-ux-058.tar.gz` (fișierele listate, dinainte de editare); restul sînt
  în git (diff față de `c04952a`).
- **Verificare (comandă → output):** `tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` →
  „built in 5.65s”; deploy `frontend/dist -> dist-next-20261219-153720`.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: wizard pasul „Pacient” — „Notițe programare” cu eticheta în cîmp; `/cereri` → „Închide
  cererea” → cîmp „Notă” cu etichetă plutitoare; căutările din listări cu etichetă în cîmp.


### 122. Eticheta pe bordura de sus („pe top border”), prima literă mare, același font peste tot (`MED-UX-059`)

- **Cererea utilizatorului (19.12.2026):** „Vreau ca peste tot să fie aranjate profesional, pe top
  border, nu ca acum font mare, fără spațiere corectă; verifică absolut toate câmpurile să aibă
  labels scris doar prima literă mare, același font peste tot, să fie poziționate pe top border
  peste tot unde este câmp cu date.”
- **Ce s-a schimbat (`frontend/src/shared/ui/float-field.tsx` — se aplică simultan tuturor
  ecranelor care folosesc componentele comune):**
  - `FloatField`, `FloatInput`, `FloatTextarea`: eticheta stă **pe linia de sus a chenarului**
    (`top-0 -translate-y-1/2`, fundal alb, `px-1` ca să întrerupă bordura), `text-[13px]
    font-normal leading-none`, fără uppercase și fără `tracking` — același font ca textul curent
    (moștenit din body / din ecran), indiferent de stare (gol / focus / cu valoare);
  - indiciul (`hint`) stă pe aceeași linie de sus, în dreapta (`text-[12px] text-slate-400`,
    fundal alb);
  - textul din cîmp: `text-[15px] font-medium`, padding `pt-2 pb-2` (nu mai e nevoie de loc pentru
    eticheta interioară); textarea: `pt-4`, `min-h-[92px]`;
  - eliminată logica de „float” interioară (`floated`), eticheta nu se mai mișcă.
- **Ecrane acoperite automat:** wizardul de programare (toate câmpurile + „Notițe programare”),
  Login, Specializări, Template-uri mesaje, Medici, Date clinică, Setări SMS, Test SMS, Email
  test, Google Calendar medic, Fișa pacient (drawer), Locații, căutările din listări
  (Urmăriri, Mesaje, Răspunsuri, Template-uri, Specializări), „Notă” la închiderea cererii.
  În plus, căutarea „Caută medic” din wizard (era `input-base` cu etichetă deasupra) a trecut pe
  `FloatField`, cu numărul de medici afișat ca indiciu în dreapta.
- **Rămas neconvertit (lotul 3, cîmpuri care încă nu folosesc componentele comune):**
  `AppointmentsFormPage`, `SuperAdmin*` (Clinic/Dashboard/Invoices/Messaging/Pricing,
  `SmsTemplatesEditor`), `DoctorSchedulePage`/`DoctorWeekProgramPage`/`DoctorDaysOffPicker`,
  `DoctorServicesOverrides`, `SpecializationServicesEditor`, `LocationServicesEditor`,
  `PatientVisitResultCard`, `PatientVisitServicesCard`, `VisitResultsWorkspace`, `TabsSection`,
  `ClinicIntegrationsCard`, `ClinicTechnicalSettingsCard`, `ClinicLogoCard`, `ManagerDoctorLinkCard`,
  `WhatsAppStatusCard`, `SmsPatientCard`, `AppointmentPaymentCard`, textareele medicale din
  `PatientEditDrawer`, căutările locale din `PatientsMobilePage`/`ProgramariMobilePage`/`MediciPage`.
- **Fișiere:** `frontend/src/shared/ui/float-field.tsx`,
  `frontend/src/modules/appointments/AppointmentsWizardPage.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-059.tar.gz` → `tmp/float-field.pre-059.tsx` (git HEAD `780b7c1`);
  frontend anterior pe server: `frontend/dist-next-20261219-153720`.
- **Verificare (comandă → output):** `tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` →
  „built in 6.19s” și „built in 5.89s”; deploy `frontend/dist -> dist-next-20261219-154104` și
  `dist-next-20261219-154145`.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: wizardul pasul „Pacient” — „Nume pacient”, „CNP”, „Telefon”, „Oraș” cu eticheta pe
  bordura de sus, „Notițe programare” la fel; pasul „Medic” — „Caută medic” cu contorul în dreapta.


### 123. Wizard: carduri de locație mai mici, fără bară de scroll; scos mesajul de la „Continuă la pacient” (`MED-UX-WIZ-023` / `-024`)

- **Cererile utilizatorului (19.12.2026):** „alea le poți face mai mici și să cobori din denumire pe
  rîndul 2 cu orașul; nu vreau să mai văd bara de scroll pe sub ele” + „de asta ți-am scris de 3 ori
  să o elimini că nu are rost” (mesajul „Alege o oră liberă din orar…” din bara de jos).
- **Ce s-a schimbat (`frontend/src/modules/appointments/AppointmentsWizardPage.tsx`):**
  - cardurile de locație: `min-w-[92px]`, `rounded-lg px-2 py-1`, numele `text-[13px] font-medium
    leading-tight`, orașul pe rîndul 2 `text-[11px] leading-tight`; rîndul are
    `[scrollbar-width:none] [&::-webkit-scrollbar]:hidden` — bara de scroll nu se mai vede;
  - **eliminat** mesajul „Alege o oră liberă din orar …” (`wizard-schedule-hint`) din bara lipită jos;
  - „Continuă la pacient” nu mai e dezactivat: dacă există deja oră aleasă trece la pasul „Pacient”,
    dacă nu, alege automat primul interval liber (`handleSelectSlot` → rezervare temporară → pasul
    „Pacient”).
- **Fișiere:** `frontend/src/modules/appointments/AppointmentsWizardPage.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-ux-wiz-023b.tar.gz` (`tmp/AppointmentsWizardPage.pre-023b.tsx` din git
  HEAD `8c427ad`).
- **Verificare (comandă → output):** `tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` →
  „built in 5.63s” și „built in 5.87s”; deploy `frontend/dist -> dist-next-20261219-154324` și
  `dist-next-20261219-154406` (`index-HjzgJ077.js`).
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: pasul „Ora” — cardurile de locație mici, fără bară de scroll, orașul sub denumire; bara
  de jos fără mesajul galben, „Continuă la pacient” activ și duce mai departe.


### 124. Wizard: un singur buton de finalizare, fără mesaje explicative (`MED-UX-WIZ-025`)

- **Cererile utilizatorului (19.12.2026):** „aici care nu își are rostul; elimină și explicații, să
  rămână 1 care merge” (captură cu „Finalizează programarea” în panou + „Adaugă programarea” în bara
  lipită jos, plus mesajele „Scrie CNP-ul…/Scrie orașul.”).
- **Ce s-a schimbat (`frontend/src/modules/appointments/AppointmentsWizardPage.tsx`):**
  - eliminat panoul cu butonul „Finalizează programarea” (`wizard-finalizeaza`) de la capătul
    pasului „Pacient” — rămîne un singur buton de finalizare: **„Adaugă programarea”** din bara
    lipită jos (deschide confirmarea, apoi salvează);
  - eliminate mesajele explicative `wizard-missing-hint` și `wizard-missing-hint-sus` și memo-ul
    `missingForSubmit` care le alimenta;
  - butonul rămîne activ doar cînd datele sînt complete (`canSubmit`), fără text suplimentar.
- **Backup:** `tmp/backup-med-ux-wiz-025.tar.gz` (`tmp/AppointmentsWizardPage.pre-025.tsx` din git
  HEAD `fa476d2`).
- **Verificare (comandă → output):** `tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` →
  „built in 5.65s”; deploy `frontend/dist -> dist-next-20261219-154517`.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: pasul „Pacient” are un singur buton de finalizare („Adaugă programarea”, în bara de jos),
  fără mesaje galbene.


### 125. Wizard, pasul „Ora”: scos butonul „Continuă la pacient” și textul explicativ (`MED-UX-WIZ-026`)

- **Cererea utilizatorului (19.12.2026):** „aici la fel, «Continuă la pacient» nu are rost”.
- **Ce s-a schimbat:**
  - `frontend/src/modules/appointments/AppointmentsWizardPage.tsx`: eliminat butonul „Continuă la
    pacient” din bara lipită jos pentru pasul „Ora” — alegerea unei ore sau „Alege primul slot liber”
    face deja rezervarea temporară și trece automat la pasul „Pacient”;
  - `frontend/src/modules/patients/components/ScheduleGrid.tsx`: eliminat textul „Selectează un
    interval sau alege automat primul liber.” de lîngă butonul „Alege primul slot liber”.
- **Backup:** `tmp/backup-med-ux-wiz-025.tar.gz` (wizardul din git HEAD `fa476d2`).
- **Verificare (comandă → output):** `tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` →
  „built in 5.58s”; deploy `frontend/dist -> dist-next-20261219-154559` (`index-CXhHsC8h.js`).
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: pasul „Ora” — fără butonul „Continuă la pacient” și fără textul explicativ; un clic pe
  o oră sau pe „Alege primul slot liber” duce direct la „Pacient”.


### 126. Telefonul din cerere ajunge în wizard în format local `07xxxxxxxx` (`MED-UX-WIZ-027`)

- **Cererea utilizatorului (19.12.2026):** „la crearea programării după cerere, nu căuta în listă
  după telefon cu +4, caută direct 07xxxxxxxx”.
- **Ce s-a schimbat (`frontend/src/modules/appointments/AppointmentsWizardPage.tsx`):**
  - funcție nouă `toLocalRoPhone`: `+40744750998` → `0744750998` (și `0040744750998` →
    `0744750998`); alte formate rămîn neschimbate;
  - pre-completarea din cerere folosește numărul local atît în căutarea pacienților, cît și în
    formularul „Pacient nou” (deci pacientul creat se salvează cu `07xxxxxxxx`);
  - potrivirea după telefon rămîne pe ultimele 9 cifre (`phoneMatchKey`), deci găsește pacientul
    indiferent dacă în clinică e scris cu `+40` sau cu `0`.
- **Backup:** `tmp/backup-med-ux-wiz-027.tar.gz` (`tmp/AppointmentsWizardPage.pre-027.tsx` din git
  HEAD `a0790e7`).
- **Verificare (comandă → output):** `tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` →
  „built in 5.66s”; deploy `frontend/dist -> dist-next-20261219-154921`.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: `/cereri` → „Programează” pe o cerere cu `+40…` → pasul „Pacient” arată telefonul
  `07xxxxxxxx` în formular și caută pacienții după numărul local.


### 127. Cîmpurile obligatorii au asterisc roșu în etichetă (`MED-UX-060`)

- **Cererea utilizatorului (19.12.2026):** „în ecranul ăsta nu știi că orașul e obligatoriu”.
- **Ce s-a schimbat:**
  - `frontend/src/shared/ui/float-field.tsx`: prop nou **`required`** pe `FloatField`, `FloatInput`,
    `FloatTextarea` — după eticheta de pe bordura de sus apare un `*` roșu (`text-rose-600`);
  - `AppointmentsWizardPage.tsx`: „Nume pacient *”, „Telefon *”, „Oraș *” marcate obligatorii;
    „CNP” rămîne fără asterisc (are indiciul „opțional · 13 cifre”);
  - `PatientEditDrawer.tsx`: marcate ca înainte — „Nume pacient *”, „CNP *”, „Telefon *”, „Oraș *”
    („Email” opțional).
- **Fișiere:** `frontend/src/shared/ui/float-field.tsx`,
  `frontend/src/modules/appointments/AppointmentsWizardPage.tsx`,
  `frontend/src/modules/patients/components/PatientEditDrawer.tsx`, `docs/SCHIMBARI.md`.
- **Verificare (comandă → output):** `tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` →
  „built in 5.73s”; deploy `frontend/dist -> dist-next-20261219-155041` (`index-Cu6OXIz7.js`).
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: pasul „Pacient” — „Oraș *”, „Nume pacient *”, „Telefon *” cu asterisc roșu; „CNP” fără
  asterisc.


### 128. „Adaugă programarea” rămîne activ; dacă lipsește un cîmp obligatoriu, cursorul sare în el (`MED-UX-061`)

- **Cererea utilizatorului (19.12.2026):** „ar trebui ca «Adaugă programarea» să fie activ, dar dacă
  nu are oraș să facă autofocus în acel cîmp”.
- **Ce s-a schimbat (`frontend/src/modules/appointments/AppointmentsWizardPage.tsx`):**
  - butonul „Adaugă programarea” nu mai are `disabled={!canSubmit}` — e inactiv doar cît se salvează;
  - la apăsare: dacă datele sînt complete → deschide confirmarea (ca înainte); dacă nu → duce
    cursorul în primul cîmp obligatoriu gol (`focusFirstMissingPatientField`): „Nume pacient”,
    „Telefon”, „Oraș”, apoi „CNP” (doar cînd e completat dar invalid), cu derulare lină la cîmp.
- **Verificare (comandă → output):** `tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` →
  „built in 5.51s”; deploy `frontend/dist -> dist-next-20261219-155258` (`index-femSSrMA.js`).
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: pasul „Pacient” cu „Oraș” gol → apăsarea pe „Adaugă programarea” duce cursorul în
  „Oraș” (tastatura se deschide), nu deschide confirmarea.


### 129. Platforma: alocarea contului de medic pentru un cont al clinicii (ex. manager) (`MED-SAAS-010`)

- **Cererea utilizatorului (19.12.2026):** „Vreau ca în admin platformă să pot seta în contul de
  manager ce cont de medic îi aloc”.
- **Ce s-a schimbat — backend:**
  - `users` (migrarea existentă `users.doctor_id`, folosită deja de `PATCH /auth/me/doctor`):
    `users.update` acceptă acum și `doctor_id` (`UsersUpdateRequestDto`, validator — `doctor_id`
    poate fi `null` = fără medic sau id întreg > 0; `undefined` = neschimbat);
  - `users.queries.ts`: `usersUpdateQuery` setează `doctor_id = CASE WHEN $7::boolean THEN $8::int ELSE
    doctor_id END`; query nou `doctorBelongsToClinicQuery` (medicul trebuie să fie al clinicii —
    verificat în `users.service.usersUpdate`, eroare `doctor_id`); `usersGetByIdQuery` întoarce
    `doctor_id`;
  - răspunsuri: `UsersUpdateResponseDto.doctor_id`, lista de utilizatori include `doctor_id`;
  - `superadmin`: `superadminClinicUsersListQuery` întoarce `u.doctor_id` + `d.display_name AS
    doctor_display_name`; query nou `superadminClinicDoctorsListQuery` (medicii clinicii);
    `listClinicUsers` întoarce `{ clinic_id, users, doctors }`; `updateClinicUser` acceptă
    `doctor_id` și îl trimite mai departe.
- **Ce s-a schimbat — frontend (`SuperAdminClinicPage`, tab „Echipa & conturi”):** coloană nouă
  **„Cont medic”** cu un select per utilizator („— fără medic —” + medicii clinicii, cei inactivi
  notați „(inactiv)”); la schimbare salvează imediat prin `PATCH /superadmin/clinics/:id/users/:userId`
  cu `doctor_id` (păstrând email/rol/stare), cu toast de succes/eroare. Restul acțiunilor (parolă,
  blocare) nu trimit `doctor_id`, deci nu șterg legătura.
- **Fișiere:** `backend/src/modules/users/{types/users.types.ts,dto/users-update.request.dto.ts,
  dto/users-update.response.dto.ts,types/users.repository-payloads.ts,validators/users.validator.ts,
  repositories/users.queries.ts,repositories/users.repository.ts,mappers/users.mapper.ts,
  services/users.service.ts}`, `backend/src/modules/superadmin/{repositories/superadmin.queries.ts,
  repositories/superadmin.repository.ts,types/superadmin.types.ts,services/superadmin.service.ts}`,
  `frontend/src/modules/superadmin/{superadmin.types.ts,superadmin.api.ts,SuperAdminClinicPage.tsx}`.
- **Backup:** `tmp/backup-med-saas-010.tar.gz` (versiunile din git HEAD `af6c087` pentru
  `users.validator.ts`, `superadmin.service.ts`, `SuperAdminClinicPage.tsx`); deploy-ul de backend
  face backup automat în `/root/backups/backend-dist-*`.
- **Verificare (comandă → output):** `tsc --noEmit` frontend → `FE TSC OK`, backend → `BE TSC OK`;
  build-uri `BE BUILD OK`, „built in 5.66s”; deploy `frontend -> dist-next-20261219-160158`,
  `backend -> TS=20261219-160159`; pe server `grep -c doctorBelongsToClinic
  modules/users/repositories/users.repository.js` → `2`, `grep -c listClinicDoctors
  modules/superadmin/services/superadmin.service.js` → `1`, `systemctl is-active medreminder-app` →
  `active`.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat în
  platformă: `/platforma` → clinica → „Echipa & conturi” → coloana „Cont medic” → alegerea unui
  medic pentru contul de manager se salvează și apare după reîncărcare; contul respectiv vede în
  meniu comutatorul „Manager / Medic” după reautentificare.


### 130. Cereri: filtre pe taburi orizontale, implicit „Noi”; scos „Refuzat”/„Expirat” (`MED-UX-062` / `-063`)

- **Cererile utilizatorului (19.12.2026):** „la secțiunea Cereri, nu e ok «Refuzat» și nici
  «Expirat»” (ales: „nu trebuie să existe în filtrul de status — scoate-le”) + „aș vrea să fie
  organizate pe taburi orizontale, default deschis «Noi»”.
- **Ce s-a schimbat (`frontend/src/modules/voice-requests/VoiceRequestsPanel.tsx`):**
  - dropdown-ul „Status” a fost înlocuit cu **taburi orizontale** (scroll orizontal fără bară):
    **Noi** (implicit), Preluate, Confirmate, Anulate, Toate; sub ele rămîn contorul „N cereri” și
    butonul „Resetează”. `data-testid="voice-requests-tab-<status>"`;
  - opțiunile „Refuzat” și „Expirat” au fost **eliminate** din filtre (nu fac parte din coada de lucru
    a recepției); statusul implicit rămîne `nou`.
- **Backup:** `tmp/backup-med-ux-062.tar.gz` / `tmp/backup-med-ux-063.tar.gz`
  (`tmp/VoiceRequestsPanel.pre-062.tsx` din git HEAD `99c2af4`).
- **Verificare (comandă → output):** `tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` →
  „built in 5.61s”; deploy `frontend/dist -> dist-next-20261219-160550` și
  `dist-next-20261219-160647` (`index-D9q_Ttkm.js`).
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: `/cereri` → taburi orizontale „Noi / Preluate / Confirmate / Anulate / Toate”, „Noi” activ
  implicit; nu mai există „Refuzat”/„Expirat”.


### 131. Cererea vocală se închide când operatorul o transformă în programare (`MED-VOICE-REQ-005`)

- **Cererea utilizatorului (19.12.2026):** „dacă operatorul preia cererea și o transformă în
  programare, cererea ar trebui să se închidă”.
- **Constatare:** calea agentului vocal lega cererea de programare (`voice-booking.queries.ts`:
  `appointment_id` + `status = 'confirmat'`), dar calea operatorului (wizard → `POST /appointments`)
  **nu** — cererea rămânea `preluat` cu `appointment_id` NULL și re-apărea în „Cereri de rezolvat”.
- **Ce s-a schimbat — backend:**
  - `POST /appointments` acceptă `voice_request_id` (DTO + validator: întreg > 0, opțional);
  - în aceeași tranzacție cu crearea programării (`appointment-booking.service.ts`): se verifică
    cererea clinicii (`voiceRequestForLinkQuery`) — dacă nu există sau are deja programare →
    `ValidationException` pe `voice_request_id` (programarea nu se mai creează); apoi
    `UPDATE voice_requests SET appointment_id = <nou>, status = 'confirmat', handled_by_user_id =
    COALESCE(..., operatorul), handled_at = COALESCE(..., now) WHERE ... AND appointment_id IS NULL`.
- **Ce s-a schimbat — frontend:** butonul „Programează” din `/cereri` trimite `voice_request_id` în
  URL și în sesiune (`wizard-prefill`), wizardul îl citește și îl trimite la creare; după succes se
  reîmprospătează `voice-requests`, `voice-requests-new-count` și `voice-request-details` (cererea
  dispare din listă).
- **Fișiere:** `backend/src/modules/appointments/{dto/appointments-create.request.dto.ts,
  validators/appointments.validator.ts,services/appointments.service.ts,
  services/appointment-booking.service.ts}`,
  `frontend/src/modules/{appointments/appointments.types.ts,appointments/wizard-prefill.ts,
  appointments/AppointmentsWizardPage.tsx,voice-requests/VoiceRequestsPanel.tsx}`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-voice-req-005.tar.gz` (`tmp/appointment-booking.service.pre-005.ts`
  din git HEAD `73a161f`); backendul face backup automat (`/root/backups/backend-dist-*`).
- **Verificare (comandă → output):** `FE TSC OK`, `BE TSC OK`, `BE BUILD OK`, „built in 5.60s”;
  deploy `frontend -> dist-next-20261219-161147`, `backend -> TS=20261219-161147`;
  `systemctl is-active medreminder-app` → `active`; `grep -c voiceRequestLinkAppointmentQuery
  .../dist/modules/appointments/services/appointment-booking.service.js` → `2`.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: `/cereri` → „Preia” → „Programează” → „Adaugă programarea” → cererea dispare din „Noi”,
  apare la tabul „Confirmate”, iar în baza `voice_requests.status = 'confirmat'` și
  `appointment_id` = programarea creată.


### 132. Zona medicului: carduri „Azi” (implicit) / „Mâine” / „Săptămâna asta” / „Următoarea programare” + filtrare pe locații (`MED-UX-064` / `-065`)

- **Cererile utilizatorului (19.12.2026):** „pe zona medicului ar trebui default să aibă programări
  azi, apoi încă un card cu mâine și unul cu săptămâna asta; ar trebui să apară și locațiile” +
  „mai corect ar «Următoarea programare»” + „să vadă când are următoarea programare și el să aibă
  niște carduri de filtrare cu locațiile”.
- **Ce s-a schimbat (`frontend/src/modules/doctor-workspace/DoctorWorkspacePage.tsx`):**
  - rînd de carduri rapide în antet: **Azi** (activ implicit — `periodMode = "zi"`, ancora = azi),
    **Mâine**, **Săptămâna asta** (`periodMode = "saptamana"`, ancora = azi) și **Următoarea
    programare** — afișează data/ora + numele pacientului primei programări viitoare
    (`listAppointments` cu `start_date_time_from = acum`, sortare crescătoare, 1 element, refresh la
    60 s) și sare la ziua aceea (`data-testid="doctor-workspace-card-urmatoarea"`);
  - **carduri de filtrare cu locațiile** medicului (`doctor-workspace-locatie-card`): locațiile din
    programul activ al medicului (sau toate ale clinicii cînd contul nu are medic legat), plus
    „Toate locațiile”; un clic filtrează lista pe `location_id` (se aplică și pe contoarele/taburile
    de flux), încă un clic scoate filtrul; rînd orizontal fără bară de scroll;
  - pe cardul programării, pe pagina medicului se afișează acum **locația** („Dr. X · locația” era
    redundant pentru medicul propriu).
- **Backup:** `tmp/backup-med-ux-064.tar.gz` (`tmp/DoctorWorkspacePage.pre-064.tsx` din git HEAD
  `1ae3382`).
- **Verificare (comandă → output):** `tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` →
  „built in 5.55s”; deploy `frontend/dist -> dist-next-20261219-161412` (`index-YrPcDNUE.css`).
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: `/zona-medicului` — „Azi” activ implicit, cardurile „Mâine”, „Săptămâna asta”,
  „Următoarea programare” (cu data/ora următoarei programări) și cardurile de locații filtrează
  lista.


### 133. Platforma: sesiunea superadminului rămîne activă pînă la deconectare (`MED-SAAS-011`)

- **Cererea utilizatorului (19.12.2026):** „odată autentificat în platformă, păstrează-i conexiunea
  activă pînă la deconectare”.
- **Constatare:** în producție `AUTH_SESSION_EXPIRES_IN_SECONDS` nu e setat, iar implicitul din
  `env.config.ts` este **3600 s (1 oră)** cînd `NODE_ENV=production` — de aici deconectarea din
  platformă după o oră.
- **Ce s-a schimbat — backend:**
  - `shared/auth/auth-session.service.ts`: `sign(authContext, expiresInSeconds?)` acceptă durata
    sesiunii;
  - `auth/services/auth.service.ts`: la login, dacă `user.is_super_admin === true` → token semnat
    cu **30 de zile** (`SUPERADMIN_SESSION_EXPIRES_IN_SECONDS = 60*60*24*30`), iar
    `expires_in_seconds` din răspuns raportează aceeași valoare; conturile de clinică rămîn pe
    valoarea existentă (1 h în producție). Frontendul nu are timer de deconectare (doar tratează
    401), deci nu e nevoie de altă schimbare.
- **Fișiere:** `backend/src/shared/auth/auth-session.service.ts`,
  `backend/src/modules/auth/services/auth.service.ts`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-saas-011.tar.gz` (`tmp/auth.service.pre-011.ts` din git HEAD
  `6ca570b`); deploy-ul de backend face backup automat în `/root/backups/backend-dist-*`.
- **Verificare (comandă → output):** `BE TSC OK`, `BE BUILD OK`; deploy `backend -> TS=20261219-161536`;
  `systemctl is-active medreminder-app` → `active`; `grep -c SUPERADMIN_SESSION_EXPIRES_IN_SECONDS
  .../dist/modules/auth/services/auth.service.js` → `2`.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat:
  login în `/platforma` cu contul de superadmin → `expires_in_seconds` în răspuns = `2592000`, iar
  sesiunea ține și după >1 h fără să ceară parola din nou; la „Deconectare” tokenul se șterge din
  browser (ca înainte).


### 134. Zona medicului: încadrare corectă pe ecranul mobil (`MED-UX-066`)

- **Cererea utilizatorului (19.12.2026):** „pagina de zona medicului nu se încadrează perfect în
  ecranul mobil, probleme de responsivitate”.
- **Ce s-a schimbat (`frontend/src/modules/doctor-workspace/DoctorWorkspacePage.tsx`):**
  - casetele de flux (`StatTile`) nu mai ies din ecran: `min-w-0 overflow-hidden`, padding
    `p-1.5 sm:p-2`, eticheta `break-words text-[11px] leading-[1.1] tracking-[0.02em]` (era 14px
    uppercase cu tracking mare — „AȘTEAPTĂ”/„LA CABINET” depășeau cele 4 coloane pe 320–360px);
  - rîndul de titlu al listei: `flex-wrap` și titlul fără `whitespace-nowrap` („Consultații
    finalizate” + „Vezi toți (N)” depășeau pe ecrane mici);
  - cardul „Următoarea programare” ocupă toată lățimea pe mobil (`col-span-2`, revine la 1 coloană
    de la `sm`), ca textul cu data + pacientul să nu fie înghesuit în 2 coloane;
  - nota de sub listă aliniată la același `px-4 lg:px-6` ca restul paginii.
- **Backup:** `tmp/backup-med-ux-064.tar.gz` (fișierul dinainte de prima editare din această
  serie); diff față de git HEAD `d2214a3`.
- **Verificare (comandă → output):** `tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` →
  „built in 5.89s”; deploy `frontend/dist -> dist-next-20261219-161804` (`index-b0D8X_-d.js`).
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon (360px/320px): `/zona-medicului` nu are derulare orizontală — casetele de flux intră pe
  ecran, titlul listei se rupe frumos, cardul „Următoarea programare” e pe toată lățimea.


### 135. Zona medicului: MedSoft pe toată perioada aleasă + filtrare pe locație, „Săptămâna” = 7 zile de azi, contrast mărit (`MED-UX-067`)

- **Cererile utilizatorului (19.12.2026):** „pe «Săptămâna asta» pe locația Proctohelp nu afișează
  nimic, deși sunt programări cel puțin din MedSoft; verifică informațiile pe toate locațiile și
  toate programările” + „intervalul de săptămână este de azi următoarele 7 zile, nu avem ce căuta pe
  14.12” + „fă contrastul mai puternic între text și carduri, este foarte șters”.
- **Cauze găsite:**
  1. `useMedsoftBusy(new Date(), 1, doctorId)` — blocurile „Ocupat (MedSoft)” se cereau **doar pentru
     ziua curentă**, indiferent de perioada aleasă (de aceea „Săptămâna asta” era goală);
  2. blocurile MedSoft **nu aveau locația**, deci nu puteau fi filtrate pe locație (erau ascunse la
     filtrare sau arătate greșit);
  3. `periodWindow("saptamana")` lua luni–duminica săptămânii calendaristice (includea zile trecute,
     ex. 14.12).
- **Ce s-a schimbat — backend (`medsoft-busy.service.ts`):** `MedsoftBusyBlock` are acum
  `location_id` (locația ferestrei din care vine blocul), trimis mai departe la `buildBlock`.
- **Ce s-a schimbat — frontend:**
  - `use-medsoft-busy.ts`: `MedsoftBusyBlock.location_id?: number | null`;
  - `DoctorWorkspacePage.tsx`: `useMedsoftBusy(interval.from, zileDinInterval, doctorId)` (1 zi pentru
    „Azi”/„Mâine”, 7 pentru săptămână, pînă la 31 pentru lună), iar blocurile se filtrează după
    locația selectată (`block.location_id === locatieFiltru`);
  - `shared/ui/period-nav.tsx`: `periodWindow("saptamana", ancora)` = `from = ancora (00:00)`,
    `to = +7 zile`, etichetă `zz.ll - zz.ll` — se aplică peste tot unde se foloseşte `PeriodNav`
    (Acasă, Finanțe, Cereri, Zona medicului);
  - contrast: `tailwind.config.ts` → `subdued` `#6E8189` → `#47585E` (≈3.8:1 → ≈7:1 pe alb);
    în Zona medicului: etichetele casetelor `text-gunmetal/80 font-medium`, „Dr./locația”
    `text-gunmetal/85`, butoanele `text-gunmetal/80–/90`, cardurile cu `border-[#C9D6D4]` +
    `shadow` fin (înainte `border-cloud/70`).
- **Fișiere:** `backend/src/modules/medsoft-busy/medsoft-busy.service.ts`,
  `frontend/src/modules/appointments/use-medsoft-busy.ts`,
  `frontend/src/modules/doctor-workspace/DoctorWorkspacePage.tsx`,
  `frontend/src/shared/ui/period-nav.tsx`, `frontend/tailwind.config.ts`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-ux-064.tar.gz` (wizardul/dr. workspace dinainte de serie); restul în
  git (diff față de `2811a3e`).
- **Verificare (comandă → output):** `FE TSC OK`, `BE TSC OK` (anterior), `BE BUILD OK`,
  „built in 5.56s”; deploy `frontend -> dist-next-20261219-162101`,
  `backend -> TS=20261219-162102`.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: `/zona-medicului` → „Săptămâna asta” (arată următoarele 7 zile, cu blocurile MedSoft) →
  cardul locației Proctohelp → apar și programările din aplicație și blocurile „Ocupat (MedSoft)”
  doar pentru locația aleasă; textul secundar mai închis la culoare.


### 136. Zona medicului: fără texte explicative sub listă; un singur mesaj cînd nu sînt programări (`MED-UX-068`)

- **Cererea utilizatorului (19.12.2026):** „după, în pagina cu toți pacienții, evită toate comentariile;
  lasă decît «nu sunt programări în această perioadă», dacă asta e corect”.
- **Ce s-a schimbat (`frontend/src/modules/doctor-workspace/DoctorWorkspacePage.tsx`):**
  - eliminat paragraful de sub listă („Ordinea este ora programării… Lista se reîmprospătează automat
    la 30 de secunde.”);
  - starea goală are un singur rînd: „Nu sunt programări în această perioadă.” pe tabul „Toți”
    (celelalte taburi păstrează mesajul scurt de stare: „Toți pacienții au fost preluați”,
    „Niciun pacient în consult acum” etc.), fără al doilea paragraf explicativ.
- **Verificare (comandă → output):** `tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` →
  „built in 5.53s”; deploy `frontend/dist -> dist-next-20261219-162227` (`index-C2WOOoIy.js`).
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: `/zona-medicului` → tab „Toți” fără textul de sub listă; cu perioadă fără programări apare
  doar „Nu sunt programări în această perioadă.”.


### 137. Programări: fără depășire orizontală la cea mai mică mișcare a paginii (`MED-UX-069`) + verificarea MedSoft pe 19–27.12

- **Cererea utilizatorului (19.12.2026):** „tot pe secțiunea programări, cum miști puțin pagina, parcă
  e mai mare decît ecranul — efect foarte neplăcut”.
- **Ce s-a schimbat:**
  - `frontend/src/app/globals.css`: `html` și `body` au acum `overflow-x: clip` (lîngă
    `max-width: 100%`) — fără derulare orizontală / „elasticitate” pe iOS la cea mai mică mișcare a
    paginii; `clip` nu rupe `position: sticky` (spre deosebire de `hidden`);
  - `shared/ui/period-nav.tsx`: rîndul cu Segmented + săgețile trece pe `flex-wrap`;
  - `DoctorWorkspacePage.tsx`: cardurile rapide au `min-w-0` (nu mai forțează lățimea minimă a
    gridului).
- **Verificarea datelor MedSoft (read-only, probe pe server, fără secrete afișate):**
  - `GET /medsoft-busy?from=2026-12-20&to=2026-12-27&doctor_id=5` (cont clinică 2) → **1 bloc**:
    `Cătălin Dudu, 2026-12-22T13:00Z–18:00Z (=15:00–20:00 RO), location_id = 2 (Proctohelp)`,
    `label „Ocupat (MedSoft)”` — blocurile apar acum cu locația și pe toată perioada;
  - `GET /medsoft-busy?from=2026-12-19&to=2026-12-20&doctor_id=5` → `blocks: []`;
  - apel direct MedSoft `doctorSchedule(1, …)` (cont MedSoft doctor 5): pentru 20–27.12 → 1 interval
    liber (22.12 18:35–20:00Z); pentru **19.12** (azi) → listă goală; pentru intervale care încep în
    trecut → eroare MedSoft „Data de inceput trebuie sa fie mai mare decat data curenta”. **MedSoft
    nu întoarce date pentru ziua curentă**, deci „Azi” nu poate afișa blocuri MedSoft;
  - în baza noastră: 0 programări în `appointments` între 19–22.12.2026.
- **Backup:** `tmp/backup-med-ux-064.tar.gz` (fișierele doctor-workspace); restul în git (diff față de
  `4c34089`).
- **Verificare (comandă → output):** `tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` →
  „built in 5.65s”; deploy `frontend/dist -> dist-next-20261219-162710` (`index-fgdG0qN4.css`).
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: pagina nu mai „elasticează” orizontal la scroll; „Săptămâna asta” + cardul Proctohelp
  arată blocul „Ocupat (MedSoft)” pe 22.12 (15:00–20:00).


### 138. Nu se mai deconectează: sesiune de 365 de zile pentru toate conturile și pentru impersonare (`MED-SAAS-012`)

- **Cererea utilizatorului (19.12.2026):** „rezolvă problema autentificării, ca ți-am mai cerut asta,
  nu să mai dezautentifice”.
- **Cauze găsite:**
  1. `env.config.ts`: implicitul `authSessionExpiresInSeconds` era **3600 s (1 oră)** cînd
     `NODE_ENV=production` (producția nu setează `AUTH_SESSION_EXPIRES_IN_SECONDS`), iar MED-SAAS-011
     prelungise doar tokenul de superadmin — conturile de clinică (inclusiv `admin@proctohelp.ro`)
     expirau în continuare după o oră, iar polling-ul din fundal (`/voice-requests?...`) primea 401 →
     interceptor-ul din `api/client.ts` ștergea `localStorage` și redirecționa la `/login`;
  2. `superadmin.service.impersonate` semna tokenul de impersonare cu durata scurtă (3600 s) —
     „Mod clinica” din platformă te scotea după o oră; tokenul de superadmin avea 30 de zile, nu cît
     restul.
- **Ce s-a schimbat — backend:**
  - `shared/config/env.config.ts`: implicitul devine **`60*60*24*365`** (365 de zile), pentru orice
    `NODE_ENV`; rămîne suprascrierea prin `AUTH_SESSION_EXPIRES_IN_SECONDS`;
  - `auth.service.ts`: `SUPERADMIN_SESSION_EXPIRES_IN_SECONDS` → 365 de zile;
  - `superadmin.service.ts` (`impersonate`): tokenul de impersonare se semnează cu 365 de zile, iar
    `expires_in_seconds` din răspuns raportează aceeași valoare.
- **Fișiere:** `backend/src/shared/config/env.config.ts`,
  `backend/src/modules/auth/services/auth.service.ts`,
  `backend/src/modules/superadmin/services/superadmin.service.ts`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-saas-012.tar.gz` (`tmp/env.config.pre-012.ts` din git HEAD `eab92e3`);
  deploy-ul de backend face backup automat în `/root/backups/backend-dist-*`.
- **Verificare (comandă → output):** `BE TSC OK`, `BE BUILD OK`; deploy `backend -> TS=20261219-162837`;
  `systemctl is-active medreminder-app` → `active`; `grep -n authSessionExpiresInSeconds
  /var/www/medreminder-app/backend/dist/shared/config/env.config.js` →
  `parseNumber(process.env.AUTH_SESSION_EXPIRES_IN_SECONDS, 60 * 60 * 24 * 365)`.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat:
  login o dată cu contul de clinică → `expires_in_seconds = 31536000`, iar sesiunea ține și după
  >1 h (fără redirect la `/login` din polling-ul `/voice-requests`); „Mod clinica” din platformă
  rămîne autentificat la fel. (Tokenurile vechi, emise cu 1 h, expiră — după următorul login nu se
  mai deconectează.)


### 139. Ecranul nu mai „alunecă” stînga-dreapta pe telefon + calendarul din antetul „Programări” pe toată lățimea (`MED-UX-070`)

- **Cererile utilizatorului (19.12.2026):** „ecranul tot se mișcă stînga dreapta, doar dacă fac zoom
  out apoi își revine și rămîne fix”; „potrivește calendarul din header să ocupe toată lățimea
  ecranului”.
- **Cauze găsite:**
  1. pe iOS Safari, orice `input`/`textarea` cu font **sub 16px** declanșează zoom automat la focus;
     după aceea ecranul rămîne mărit și se poate „plimba” stînga-dreapta pînă la un zoom-out manual —
     iar cîmpurile noastre aveau 14–15px (`FloatField`/`FloatInput`/`FloatTextarea` 15px,
     `.field-compact .input-base` 14px, `text-sm` 14px);
  2. Safari < 16 ignoră `overflow-x: clip` (introdus în #137), deci pagina rămîne trăgabilă lateral;
  3. în antetul „Programări” („Calendarul clinicii”), banda de zile era un `flex` cu butoane
     `w-[40px] shrink-0` — ocupa doar ~300px din lățimea ecranului, restul rămînea gol.
- **Ce s-a schimbat — `frontend/src/app/globals.css`:**
  - `html { touch-action: manipulation }` — fără zoom la dublu-tap (derularea și pinch-ul rămîn);
  - `@media (max-width: 1023px)`: `html { overflow-x: hidden; overflow-x: clip }` — fallback pentru
    Safari < 16 (pe mobil meniul e `fixed`, deci `hidden` nu rupe nimic);
  - `@media (max-width: 1023px)`: orice `input` (fără checkbox/radio/range/file), `select`,
    `textarea` → `font-size: 16px !important` — zoom-ul automat la focus nu mai apare deloc.
- **Ce s-a schimbat — `frontend/src/modules/reception/ProgramariMobilePage.tsx`:** banda de zile din
  antet e `grid w-full grid-cols-7` cînd arată o săptămînă (Zi / Săptămînă) — se întinde pe toată
  lățimea; în vizualizarea „Lună” (28–31 de zile) rămîne `flex` derulabil orizontal cu `w-[40px]`.
- **Fișiere:** `frontend/src/app/globals.css`,
  `frontend/src/modules/reception/ProgramariMobilePage.tsx` (+ `MedsoftBusySection.tsx`,
  `ProgramariPage.tsx` — folderul `frontend/src/modules/reception/` **nu era încă urmărit de git**,
  deși era în producție; l-am adăugat în acest commit), `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-ux-070.tar.gz` (`tmp/globals.pre-070.css` din git HEAD `16533a9`);
  deploy-urile de frontend păstrează versiunile vechi pe disc (`dist-next-*`).
- **Verificare (comandă → output):** `tsc --noEmit -p tsconfig.json` → `TSC OK`; `npm run build` →
  „built in 5.51s”; deploy `frontend -> TS=20261219-163148` (CSS) și `TS=20261219-163308` (calendar),
  ambele fără erori.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: (1) după focus într-un cîmp pagina nu se mai mărește și nu mai alunecă lateral; (2) pe
  „Programări” banda celor 7 zile din antet e pe toată lățimea; (3) în „Lună” banda se derulează
  orizontal ca înainte.


### 140. Ora României peste tot + orele MedSoft citite corect (ore locale, nu UTC) + data centrată sub selector + intervalul vizibil pe „Locații” (`MED-TZ-003`, `MED-UX-070`, `MED-UX-071`)

- **Cererile utilizatorului (19.12.2026):**
  1. „Corectează tot și folosește absolut peste tot ora României, mută data 21–27.12.2026 centrat
     sub selector săptămînă”;
  2. „atît pe rol manager cît și medic, verifică e2e să afișeze informații corecte nu hardcodat sau
     mockup, ex. pe Locații, pe toate am 0 programări pe toate locațiile dar nu văd intervalul pe
     care este selecția”.
- **Cauze găsite:**
  1. **MedSoft** trimite orele cu eticheta `+0000`, dar ele sînt **orele locale ale clinicii**:
     `doctorSchedule` pentru dr. Dudu (MedSoft 1) dă liber 22.12 18:35–20:00, 29.12 17:15–17:30 și
     17:35–20:00, 04.01 17:20–19:00, 05.01 15:10–15:55 / 16:35–17:00 / 17:05–17:35, 08.01 18:45–20:00
     — toate se termină cel mult la 20:00 și încep după 15:00 (programul nostru). Citite ca UTC
     ieșeau după închidere (20:35–22:00 pe 22.12), deci blocul „Ocupat (MedSoft)” apărea 15:00–20:00
     și orele oferite la programare erau 20:35–20:55;
  2. în interfață, formatele de oră/data foloseau fusul **dispozitivului** (`Intl` fără `timeZone`,
     `getHours()`, `new Date(y, m, d)`), deci pe un telefon setat pe alt fus orele și cheile de zi
     ieșeau altfel;
  3. pe „Programări”, data perioadei era aliniată la stînga, nu centrată sub selector;
  4. pe „Locații” antetul spunea doar „N programări · X lei în 7 zile”, fără datele intervalului.
- **Ce s-a schimbat — backend (MED-TZ-003):**
  - `superadmin/services/medsoft-busy.service.ts`: `medsoftWallClockToMs(...)` transformă orele
    MedSoft din ora clinicii în UTC (`localDateTimeToUtc`); `freeIntervals`/`load` primesc fusul
    clinicii; `preloadRange` la fel;
  - `medsoft-busy/medsoft-busy.queries.ts`: noua interogare `medsoftClinicTimezoneQuery`
    (`clinic_settings.timezone`, verificat: clinicile 1, 2, 4 = `Europe/Bucharest`);
  - `medsoft-busy/medsoft-busy.service.ts` și `appointment-availability.service.ts`: citesc fusul
    clinicii (implicit `Europe/Bucharest`) și îl pasează mai departe; blocurile și sloturile se
    calculează acum pe orele reale.
- **Ce s-a schimbat — frontend (MED-TZ-003):**
  - fișier nou `shared/time/ro-time.ts`: `RO_TIME_ZONE`, `roDateKey`, `roTimeKey`, `roIsoWeekday`,
    `roStartOfDay`, `roAddDays` (socotit pe cheia zilei, ca ziua de 25 de ore să nu întoarcă aceeași
    zi), `roWallClockToMs`, `roLocalInputValue`, `roLocalInputToIso`;
  - toate formatele `Intl.DateTimeFormat`/`toLocale*` din aplicație au primit
    `timeZone: "Europe/Bucharest"` (verificare: script pe `frontend/src` — 0 formate fără `timeZone`);
  - cheile de zi și navigarea pe perioade trec prin `ro-time`: `shared/ui/period-nav.tsx`,
    `ProgramariMobilePage`, `DoctorWorkspacePage`, `DoctorProfilePage`, `DoctorWeekProgramPage`,
    `DoctorDaysOffPicker`, `DoctorSchedulePage`, `AcasaPage`, `MediciPage`, `PatientsMobilePage`,
    `PatientsFormPage`, `RapoarteAnalizaPage`, `LocatiiPage`, `FinantePage`, `date-quick-picker`,
    `FollowUpDateField`, `VisitResultsWorkspace`, `PatientReferralCard`, `AppointmentsFormPage`,
    `AppointmentsWizardPage` (inclusiv conversia `datetime-local` ↔ UTC),
    `use-medsoft-busy`, `MedsoftBusySection`, `sms-gateway.local`;
  - „Programări”: data perioadei e centrată sub selectorul Zi / Săptămînă / Lună
    (`grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]`, text centrat), numărul de programări rămîne în
    dreapta.
- **Ce s-a schimbat — „Locații” (MED-UX-071):** antetul afișează acum intervalul citit
  (`19.12 – 25.12.2026` · N programări · X lei) și același interval apare și sub filtre
  (`data-testid="locatii-interval"`).
- **Verificarea datelor (manager + medic, read-only):**
  - `appointments` clinic 2, 19.12 00:00 – 26.12 00:00 (ora României): **1 rînd, cu status
    „Anulată”** (24.12 17:00, loc. 3) → 0 programări valide, deci „0 programări” pe toate locațiile
    **este corect**; următoarele programări valide sînt pe 29.12 (19:15–19:20, 19:40–19:45);
  - căutare în `frontend/src` după `mock|dummy|fake|hardcod`: zero surse de date false — mențiunile
    sînt doar comentarii/etichete de design; ecranele de manager și de medic citesc din API
    (`/appointments`, `/clinic-locations`, `/overview` etc.);
  - după deploy, `GET /medsoft-busy?from=2026-12-20&to=2027-01-08&doctor_id=5` →
    22.12 `13:00Z–16:35Z` (=15:00–18:35 RO), 29.12 `13:00Z–15:15Z` + `15:30Z–15:35Z`
    (=15:00–17:15 + 17:30–17:35 RO), 05.01 `13:00Z–13:10Z`, `13:55Z–14:35Z`, `15:00Z–15:05Z`,
    `15:35Z–18:00Z`, 08.01 `14:00Z–16:45Z` — se termină exact la închidere (20:00 RO).
- **Fișiere:** 4 backend (`superadmin/services/medsoft-busy.service.ts`,
  `appointment-availability/services/appointment-availability.service.ts`,
  `medsoft-busy/{medsoft-busy.queries.ts,medsoft-busy.service.ts}`) + 44 frontend (lista completă
  în `tmp/tz003-files.txt`), dintre care nou: `frontend/src/shared/time/ro-time.ts`.
- **Backup:** `tmp/backup-med-tz-003.tar.gz` (124 fișiere din lista de mai sus, 305 283 bytes);
  deploy-urile păstrează versiunile vechi (`/root/backups/backend-dist-*`, `dist-next-*`).
- **Verificare (comandă → output):** backend `tsc --noEmit` → exit 0, `tsc -p` → exit 0;
  frontend `tsc --noEmit` → `FE TSC exit=0`, `npm run build` → „built in 5.76s”; deploy backend
  `TS=20261219-165639`, frontend `TS=20261219-165643`, `systemctl is-active medreminder-app` →
  `active`; scriptul de verificare a formatelor → 5 lipsuri găsite, toate corectate (acum 0).
  Probe e2e pe API-ul intern (`tmp/probe-e2e.cjs`, token de clinică 2, doctor 5):
  `MANAGER 19-26.12` → 200, `total_count 1` (`24.12 17:00 Anulată loc=3 dr=5`); `MEDIC 19-26.12` →
  200, `total_count 1`; `MEDIC 29.12-05.01` → 200, 3 rînduri (`29.12 19:15-19:20 Programată`,
  `19:20-19:25 Anulată`, `19:40-19:45 Programată`, toate loc=2); `/clinic-locations` → 7 locații
  (2 Proctohelp, 35 Poiana Mare, 3 Medical One, 4 Policlinica Lisimed, 5 Smart Medical Clinic,
  6 Smart Medical Clinic Roșiori, 36 Policlinica Elixir).
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon/desktop: (1) orele apar la fel indiferent de fusul telefonului; (2) „Programări” — data
  este centrată sub selector; (3) „Locații” — se vede intervalul `19.12 – 25.12.2026`; (4) pe 22.12
  blocul MedSoft apare 15:00–18:35, nu 15:00–20:00.


### 141. Reparat `roStartOfDay` (dădea 01.01.1970!) + selectoarele Zi/Săptămînă/Lună pornesc de azi peste tot + contrast pe antetul verde (`MED-TZ-004`, `MED-UX-072`)

- **Reclamațiile utilizatorului (19.12.2026):**
  1. „pe Locații am intervalul 01.01–01.01.1970 în loc să am selectorul de zi / săpt / lună începînd de
     azi. mă iei la mișto?”; „probabil de asta am și 0 programări”;
  2. „și oricum este de 2 ori, odată sub textul Locații și încă o dată sub numele clinicilor”;
  3. „la admin proctohelp selecția pe săptămînă se face tot în urmă. Verifică toate zonele pe toate
     conturile unde mai sînt selectoare de săptămînă / lună, să nu mai fie nicăieri selecție implicită
     pe zile anterioare zilei”;
  4. „modifică font gri închis pe fundal verde închis”.
- **Cauza erorii 01.01.1970 (introdusă în #140):** `roStartOfDay` făcea două corecții de fus și apoi
  **mai scădea încă o dată** offsetul: `new Date(naive - second)` în loc de `new Date(second)`. Rezultatul
  era `1970-01-01T02:00Z` pentru orice zi → toate ferestrele trimise la API erau în 1970 (de aici
  „0 programări” pe toate locațiile) și toate datele afișate erau 01.01.1970. Reparat:
  `return new Date(second)`.
  - Verificat pe bundle-ul publicat (`tmp/ro-time-deployed.mjs`, importat în Node):
    `roStartOfDay(new Date())` → `2026-12-18T22:00:00.000Z` (19.12 00:00 RO); `roAddDays(..., 6)` →
    `2026-12-24T22:00:00.000Z` (25.12); peste trecerea la ora de iarnă `roAddDays('2026-10-25', 1)` →
    `2026-10-25T22:00:00.000Z` (26.10, nu 25.10); `roLocalInputToIso('2026-12-29T19:15')` →
    `2026-12-29T17:15:00.000Z`.
- **Locații (`MED-UX-071`):** s-a scos rîndul dublat cu intervalul; în antet a intrat `PeriodNav`
  (Zi / Săptămînă / Lună, implicit „Săptămînă” pornind de azi), fereastra și eticheta vin din
  `periodWindow`, iar filtrele/cardurile rămîn neschimbate.
- **Selecții implicite fără zile trecute (`MED-UX-072`), peste tot:**
  - `shared/ui/period-nav.tsx` — `periodWindow("luna")` pornește de AZI cînd luna conține ziua de azi
    (lunile din trecut/viitor rămîn complete); banda de 7 zile pornește de azi cînd săptămîna conține
    ziua de azi (înainte: luni–duminică cu zile trecute);
  - `AcasaPage` — fereastra proprie (luni–duminică / 1..31) înlocuită cu `periodWindow` (săptămîna și
    luna curentă pornesc de azi);
  - `ProgramariMobilePage` — vederea „Lună” pornește de azi și banda arată zilele rămase din lună;
  - `DoctorProfilePage` — „Săptămîna aceasta”, „Luna aceasta”, „Anul acesta” pornesc de azi;
  - `DoctorWeekProgramPage` — săptămîna curentă (offset 0) pornește de azi; zilele își iau ziua
    săptămînii din data reală (`roIsoWeekday`);
  - `RapoarteAnalizaPage` — „Luna aceasta” pornește de azi (rămîn explicite: „Ultimele 7/30 zile”,
    „Luna trecută”);
  - `DoctorDaysOffPicker`, `FollowUpDateField`, `date-quick-picker`, `DoctorProfilePage` (încărcare pe
    zile) — zilele săptămînii / numerele zilei nu mai vin din `getDay()/getDate()/getMonth()` (fusul
    telefonului), ci din `roIsoWeekday` / `roDateKey`.
- **Contrast pe antetul verde:** `Segmented` (Zi / Săptămînă / Lună) inactiv trece de la
  `text-white/85` la `text-white`, iar rîndul perioadei din `PeriodNav` la `text-white`; pe
  „Programări” eticheta zilelor neselectate din bandă trece de la `text-white/60` la `text-white/80`,
  iar în „Zona medicului” eticheta „Următoarea programare” și orașul de pe cardurile de locație de la
  `text-white/70–75` la `text-white/85` — fără text gri pe fundal verde închis.
- **Fișiere:** `frontend/src/shared/time/ro-time.ts`, `shared/ui/period-nav.tsx`,
  `shared/ui/mobile-kit.tsx`, `shared/ui/date-quick-picker.tsx`, `app/AcasaPage.tsx`,
  `modules/reception/ProgramariMobilePage.tsx`, `modules/reports/LocatiiPage.tsx`,
  `modules/reports/RapoarteAnalizaPage.tsx`, `modules/team/DoctorProfilePage.tsx`,
  `modules/team/DoctorWeekProgramPage.tsx`, `modules/doctor-schedules/DoctorDaysOffPicker.tsx`,
  `modules/appointments/components/FollowUpDateField.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** `tmp/backup-med-tz-003.tar.gz` (starea dinainte de #141 e în git `1b89e71`).
- **Verificare (comandă → output):** `tsc --noEmit` → `FE TSC exit=0`, `npm run build` →
  „built in 5.54s”; deploy `frontend -> TS=20261219-170957`; testul bundle-ului publicat în Node
  (vezi mai sus).
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon/desktop: Locații are Zi / Săptămînă / Lună (implicit Săptămînă: 19.12 – 25.12.2026, fără
  rînd dublat), același comportament pe Acasă / Finanțe / Programări / Zona medicului / profil medic /
  program săptămînal.


### 142. Lista de programări din perioada aleasă (Acasă): coloană separată de dată și de oră, o programare = un rînd (`MED-UX-073`)

- **Cererea utilizatorului (19.12.2026):** „în lista de programări din săptămîna aleasă fă-mi
  coloană separată de dată și de oră astfel încît 1 programare să fie pe 1 rînd”.
- **Cauza:** în `AcasaPage`, cînd perioada era „Săptămînă” sau „Lună”, data (`22.12`) și cele două ore
  (`15:00` deasupra lui `15:30`) stăteau toate trei stivuite în aceeași coloană de 48px
  (`w-12`) — rîndul arăta pe 3 rînduri.
- **Ce s-a schimbat (`frontend/src/app/AcasaPage.tsx`):**
  - coloană separată de dată (`w-10`, `dd.MM`, doar cînd perioada nu e „Zi”, `data-testid="acasa-rand-data"`);
  - coloană separată de oră pe un singur rînd: `HH:mm–HH:mm` (`w-[86px]`, `whitespace-nowrap`,
    `tabular-nums`, `data-testid="acasa-rand-ora"`);
  - aceeași structură și pentru rîndurile „MedSoft” (ora de sfîrșit vine din `medsoft.end_date_time`);
  - numele pacientului și linia „Dr. … · locația” rămîn în coloana flexibilă din mijloc.
- **Fișiere:** `frontend/src/app/AcasaPage.tsx`, `docs/SCHIMBARI.md`.
- **Backup:** starea precedentă e în git `9ac5c37`.
- **Verificare (comandă → output):** `tsc --noEmit` → `FE TSC exit=0`; `npm run build` →
  „built in 5.77s”; deploy `frontend -> TS=20261219-171406`.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: pe Acasă, cu „Săptămînă” / „Lună”, fiecare programare apare pe un singur rînd, cu data în
  coloana ei și ora `HH:mm–HH:mm` în coloana ei.


### 143. Agent vocal — pauze mai mici și „mă auziți?” rezolvat: endpointing mai scurt, filler la 2,5 s, 3 reguli noi în prompt (`MED-VOICE-TURN-001`)

- **Cererea utilizatorului (20.12.2026), după analiza ultimelor 2 apeluri:**
  „păstrează versiunea asta așa cum e acum să putem reveni dacă nu e ceva în regulă, și apoi fă
  îmbunătățirile din propuneri”.
- **Analiza care a stat la bază (20.12.2026, apelurile `conv_4101ma9msqdwfdfs3bbbs97znckq` — 13:53,
  153 s și `conv_1701ma986493efwa3zm35tqn2v0c` — 10:13, 219 s, agent `agent_6501m6rsr4t4f3xtvjmbas9mzp5j`,
  numărul +40351060014):**
  - pauza pînă la primul sunet: apel A medie 1,79 s (max 3,47 s), apel B medie **2,79 s** (max **6,27 s**);
  - componenta dominantă e **„tacerea” de endpointing**: medie 0,94 s / max 2,60 s (A), medie 1,51 s /
    p90 3,23 s (B); LLM 0,59–1,30 s, TTS 0,14–0,17 s, gateway-ul nostru 18–181 ms;
  - clientul: „Alo! Nu mă auziți?” (26 s, apel A, răspuns după 3,47 s), „Bună ziua! Mă auziți?” (6 s,
    apel B); 8 + 3 replici ale agentului întrerupte; în apel A `end_call` chemat de 2 ori cît clientul
    vorbea (`Tool execution was abandoned due to user input` ×2);
  - în apel B, `creeaza_solicitare` → **HTTP 400 `PATIENT_PHONE_INVALID`** cu `caller_phone = 0351430076`
    (numărul clinicii) → cererea nu s-a salvat (niciun rînd nou în `voice_requests` pe 20.12).
  - valorile de atunci: `turn.turn_eagerness = "patient"`, `turn.turn_timeout = 7.0`,
    `soft_timeout_config.timeout_seconds = 6.0`, `message = "Verific în sistem."`,
    `additional_soft_timeout_messages = []`, `max_soft_timeouts_per_generation = 1`.
- **Versiunea de dinainte, păstrată pentru revenire:**
  - backup complet (JSON) pe server: `/tmp/agent-live-backup-20261220.json` (identic cu
    `/root/agent-live-full.json`, 72 059 bytes) — **copie locală:** `tmp/agent-live-backup-20261220.json`;
  - promptul de dinainte: `docs/agent-vocal-proctohelp-prompt-live-2026-12-20-pre.txt` (18 143 bytes);
  - promptul de după: `docs/agent-vocal-proctohelp-prompt-live-2026-12-20.txt` (18 871 bytes);
  - script de revenire: `/root/revert-agent.py` (`python3 /root/revert-agent.py` = doar arată ce s-ar
    schimba; `python3 /root/revert-agent.py apply` = trimite PATCH-ul cu prompt + turn din backup).
- **Verificare obligatorie înainte de PATCH:** `GET /v1/convai/phone-numbers` →
  `+40351060014 → agent_6501m6rsr4t4f3xtvjmbas9mzp5j` (agentul care răspunde la apeluri).
- **Ce s-a schimbat (`PATCH /v1/convai/agents/agent_6501m6rsr4t4f3xtvjmbas9mzp5j`):**
  - `turn.turn_eagerness`: `"patient"` → `"normal"` (endpointing mai scurt; `interruption_ignore_terms`
    rămîne cum era — „da”, „mhm”, „ok” etc.);
  - `turn.turn_timeout`: `7.0` → `4.0` s;
  - `turn.soft_timeout_config.timeout_seconds`: `6.0` → **`2.5`** s (filler-ul „Verific în sistem.” apare
    acum după 2,5 s, nu după 6 s);
  - `soft_timeout_config.additional_soft_timeout_messages`: `[]` → `["O clipă, verific."]`;
  - `soft_timeout_config.max_soft_timeouts_per_generation`: `1` → `2` (`pause_after_filler` rămîne `false`);
  - **prompt — 3 reguli adăugate** (restul textului e identic, verificat prin diff):
    1. la „STIL”: „Dacă pacientul întreabă „Alo?” sau „Mă auziți?”, răspunzi imediat, în trei cuvinte:
       „Da, vă aud.”, apoi continui cu ce urma.”;
    2. la „NUMĂRUL DE TELEFON AL PACIENTULUI”: la eroare HTTP 400 de la `creeaza_solicitare` /
       `creeaza_hold` spune „Am nevoie de numărul dumneavoastră personal, vă rog”, cere numărul cifră cu
       cifră și recheamă unealta; **niciodată** în `caller_phone` numărul clinicii (0351430076);
    3. la „ÎNCHEIEREA APELULUI”: `end_call` se cheamă o singură dată, după formula de închidere; dacă
       clientul vorbește peste formulă, agentul răspunde la ce a spus și, dacă nu mai are o întrebare,
       rostește din nou `spoken_goodbye` și cheamă `end_call`.
- **Diff explicit după PATCH (față de backup):** prompt 16 894 → 17 571 caractere (+677, exact cele 3
  linii); `first_message` neschimbat („Clinica Proctohelp! Numele meu este Oana, cu ce vă pot ajuta?”);
  `asr.keywords` 71 → 71, identice; unelte 9 → 9, aceleași nume; `turn_eagerness` `"patient"` →
  `"normal"`; `turn_timeout` `7.0` → `4.0`; `soft_timeout.timeout_seconds` `6.0` → `2.5`;
  `additional_soft_timeout_messages` `[]` → `["O clipă, verific."]`;
  `max_soft_timeouts_per_generation` `1` → `2`; numărul +40351060014 → același agent.
- **Fișiere:** `docs/agent-vocal-proctohelp-prompt-live-2026-12-20-pre.txt`,
  `docs/agent-vocal-proctohelp-prompt-live-2026-12-20.txt`, `docs/SCHIMBARI.md`; scripturile locale
  `tmp/patch-agent.py`, `tmp/revert-agent.py`, `tmp/verif-agent.py` (urcate în `/root/`).
- **Neacoperit:** nu am făcut încă un apel de test după modificare — de urmărit pe următoarele 2–3
  apeluri: pauza medie (țintă < 1,8 s), dacă „Alo?/Mă auziți?” primesc răspuns imediat, dacă
  filler-ul la 2,5 s nu pare grăbit, și dacă `creeaza_solicitare` nu mai trimite numărul clinicii.
  Dacă ceva nu e în regulă: `python3 /root/revert-agent.py apply` (backup mai sus).


### 144. Sesiunea nu se mai pierde la închiderea browserului: `localStorage` + 30 de zile inactivitate (`MED-SAAS-013`)

- **Cererea utilizatorului (21.12.2026):** „aplicația încă deconectează utilizatorul, ar trebui să îl
  țină conectat pînă la deconectare manuală, sau 30 zile inactivitate”.
- **Cauza găsită:** sesiunea era salvată în **`sessionStorage`** (`frontend/src/shared/utils/storage.ts`),
  care se golește cînd se închide fila / browserul (pe telefon: cînd sistemul închide pagina) — deși
  tokenul JWT e valabil 365 de zile (MED-SAAS-012). În plus, cheia `VITE_SESSION_STORAGE_KEY` nu e
  definită în niciun `.env` al frontendului, deci sesiunea stătea de fapt sub cheia `undefined`.
- **Ce s-a schimbat — `frontend/src/shared/utils/storage.ts` (`authSessionStorage`):**
  - sesiunea se scrie în **`localStorage`** (cheie `medreminder.session`, cu fallback la
    `VITE_SESSION_STORAGE_KEY` dacă e definită) și rămîne după închiderea filei/browserului;
  - cheie nouă `medreminder.session.last_activity` — momentul ultimei activități;
  - `read()`: dacă au trecut **30 de zile** de la ultima activitate → șterge sesiunea și întoarce
    `null` (se cere autentificarea); altfel verifică și `exp` din token și, dacă e ok, atinge
    activitatea;
  - `touch()`: prelungește activitatea, cu limitare la o scriere pe minut;
  - migrare: o sesiune veche din `sessionStorage` (inclusiv cheia `undefined`) e mutată automat în
    `localStorage`, ca să nu se ceară o nouă autentificare la prima încărcare după actualizare;
  - `clear()` șterge și urma de activitate și cheile vechi.
- **`frontend/src/auth/auth-context.tsx`:** ascultă `pointerdown`, `keydown`, `touchstart`, `wheel`
  pe `window` și `visibilitychange` pe `document` → `authSessionStorage.touch()`; orice interacțiune
  a utilizatorului prelungește sesiunea.
- **`frontend/src/api/client.ts`:** pe 401 se șterg doar cheile de sesiune
  (`medreminder.session`, `medreminder.session.last_activity`, `kidsrap.access_token`,
  `medreminder.superadmin.return_session`) în loc de `localStorage.clear()`; un 401 de la
  `/auth/login` (parolă greșită) nu mai golește nimic și nu mai redirecționează.
- **Backend:** neschimbat (tokenul rămîne 365 de zile din MED-SAAS-012; fără
  `AUTH_SESSION_EXPIRES_IN_SECONDS` în `.env`, verificat: cheile din
  `/var/www/medreminder-app/backend/.env` nu includ variabila, iar bundle-ul compilat are
  `parseNumber(process.env.AUTH_SESSION_EXPIRES_IN_SECONDS, 60 * 60 * 24 * 365)`).
- **Fișiere:** `frontend/src/shared/utils/storage.ts`, `frontend/src/auth/auth-context.tsx`,
  `frontend/src/api/client.ts`, `docs/SCHIMBARI.md`.
- **Backup:** starea precedentă e în git `35872bf`.
- **Verificare (comandă → output):** `tsc --noEmit` → `FE TSC exit=0`; `npm run build` →
  „built in 18.87s”; deploy `frontend -> TS=20261221-071607`.
- **Neacoperit:** browserul integrat dă `connectOverCDP: Timeout 30000ms exceeded`; de confirmat pe
  telefon: login → închide complet browserul → redeschide aplicația → rămîne conectat; după 30 de
  zile fără nicio atingere cere parola; „Ieșire din cont” funcționează și șterge sesiunea.

