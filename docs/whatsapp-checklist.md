# Loro by voice and WhatsApp: everything to finish

Status: [x] done · [ ] to do · (you) = needs Alvaro · (Meta) = waiting on Meta

## A. Accounts and keys (Telnyx)
Keys go in with one command: `bash scripts/set-secrets.sh` (hidden typing, each key tested, saved to Vercel, then a redeploy). Alvaro can't add settings himself, so Claude does every other step.
Telnyx has no WhatsApp test number (Twilio's sandbox doesn't exist there), so the pilot runs on Loro's real WhatsApp number from day one. Because the contractors write to Loro first, Loro's replies to them are free-form and need no template; templates are only for Loro writing first to a client.
- [x] Voice notes to text: Azure Speech (already connected) does it since Dec 22, so no OpenAI key is needed. OpenAI is used instead only if `OPENAI_API_KEY` is ever added.
- [ ] (you) A Telnyx number for Loro's WhatsApp, in the Telnyx account Kapstone uses or a new one. It can't already be on the WhatsApp app (an existing Telnyx voice/SMS number is fine if it isn't).
- [ ] (you) Telnyx portal → Messaging → WhatsApp → connect a WhatsApp Business Account (Meta's sign-up inside Telnyx) and register that number.
- [ ] (Meta) Approve the display name "Loro" on that number. Meta business verification raises the daily limits; it can follow.
- [ ] (you) Telnyx portal: set the WhatsApp webhook to `https://factura-eight.vercel.app/api/whatsapp/webhook`.
- [ ] (you) Add to Vercel (`factura`): `TELNYX_API_KEY`, `TELNYX_PUBLIC_KEY` (Keys & Credentials → Public Key), `TELNYX_WHATSAPP_NUMBER` (e.g. `+17035550100`).
- [ ] (you + Meta) Submit the templates in section E; Meta usually approves within 24–48 h.
- [ ] (me) First real message from your WhatsApp to check the incoming message format Telnyx sends (its docs show two versions; Loro reads both).

## B. Voice in the app (server transcription)
- [x] Dec 22: the app's microphone streams to Azure Speech (es-US / en-US), words appear as he talks, same on iPhone, Android and browsers. Falls back to the phone's own recognition if Azure can't start.
- [x] Keep the browser's recognition as the fallback when no key is set (nothing faked).
- [x] Settings → Connections shows whether transcription is connected.

## C. Linking a contractor's WhatsApp
- [x] Settings → WhatsApp → "Connect my WhatsApp": WhatsApp opens with a one-time code already written to Loro's number; he taps Send; the card turns green. The number it came from is his (no code to type back, and it works inside WhatsApp's 24-hour rule).
- [x] One number, one person. A number already linked can't be linked again. Codes expire in 10 minutes; 10 wrong codes an hour per number.
- [x] Unlink anytime from the app.
- [x] Team members link their own numbers; their drafts land in the same business with their name.
- [x] A number that isn't linked gets one short reply and nothing else.

## D. Making invoices and estimates in WhatsApp
- [x] Voice note or typed message → transcribed → the same AI reading the app uses (his prices, his catalog, the same checks: no invented prices or numbers).
- [x] Follow-up questions asked one at a time in the chat, answered by number, text or voice.
- [x] Suggested prices are never used until he confirms them or says the right price.
- [x] Finds the client in his list by name; asks for a phone or email when the client is new and needs one to send.
- [x] Saves a **draft** in the app with his business defaults (tax, due date, payment methods), visible right away.
- [x] Replies with a short summary + total + link to open it in the app, and choices: 1 Send · 2 Edit in the app · 3 Cancel.
- [x] Nothing goes to a client until he answers "Send".
- [x] AI and document limits of his plan apply the same as in the app.

## E. Sending to the client
- [x] Way 2 (day one): "Send from my WhatsApp" on the invoice page and in the chat: opens his own WhatsApp with the message and link written; then "Mark as sent".
- [x] Way 1 (Loro number): a client record gets "agreed to WhatsApp messages"; Loro sends the approved template with the PDF and the pay link.
- [ ] (you + Meta) Create the templates in Telnyx (Messaging → WhatsApp → Templates; Spanish and English): new invoice, new estimate, payment reminder. Set each on Vercel as `name:language`, e.g. `TELNYX_WA_TPL_INVOICE_ES=loro_invoice_es:es`, and `TELNYX_WA_TPL_INVOICE_EN`, `TELNYX_WA_TPL_ESTIMATE_ES`, `_EN`, `TELNYX_WA_TPL_REMINDER_ES`, `_EN`. Text to submit is below.
- [x] Payment reminders go by WhatsApp for clients who agreed, using the reminder template.
- [x] Falls back to text or email when the client has no WhatsApp or didn't agree.
- [x] Every send, good or failed, is written to the document's history.

## E2. Later improvements
- [ ] Tap buttons instead of typing 1 / 2 / 3 (WhatsApp interactive buttons).
- [ ] Photos of handwritten notes in WhatsApp (the app already reads them).
- [ ] A "payment received" message to the client.
- [ ] Forwarding a client's reply when the contractor hasn't written to Loro in 24 hours (needs one more template).

## F. Client replies
- [x] A client who answers Loro's WhatsApp gets their message forwarded to the contractor's WhatsApp, with the invoice number.

## G. Safety
- [x] Every message from WhatsApp is checked as really coming from Telnyx (Ed25519 signature, under 5 minutes old).
- [ ] (later) Optional 4-digit PIN before sending or changing payment details from WhatsApp.
- [x] No business data ever in a reply to an unknown number.

## H. Tests and release
- [x] Unit tests (linking codes, message reading, the conversation steps), database tests, browser tests with a stand-in Telnyx and OpenAI.
- [x] Database change applied to the real database and the demo's (Dec 21).
- [x] Deployed (Dec 21): factura-eight and loro-demo; WhatsApp answers "not set up" until the keys are in.
- [ ] A real test from your own WhatsApp on Loro's number.
- [ ] Pilot: set up both contractors (logo, business details, price list, regular clients), link their numbers, 1-minute video of the voice flow.

## Template text to submit (variables: {{1}} client's first name, {{2}} business, {{3}} number, {{4}} amount, {{5}} link)
- invoice_es: "Hola {{1}}, {{2}} te envió la factura {{3}} por {{4}}. Puedes verla y pagarla aquí: {{5}}"
- invoice_en: "Hi {{1}}, {{2}} sent you invoice {{3}} for {{4}}. You can view and pay it here: {{5}}"
- estimate_es: "Hola {{1}}, {{2}} te envió el estimado {{3}} por {{4}}. Puedes verlo y aceptarlo aquí: {{5}}"
- estimate_en: "Hi {{1}}, {{2}} sent you estimate {{3}} for {{4}}. You can view and accept it here: {{5}}"
- reminder_es: "Hola {{1}}, te recordamos que la factura {{3}} de {{2}} por {{4}} está pendiente. Puedes pagarla aquí: {{5}}"
- reminder_en: "Hi {{1}}, a reminder that invoice {{3}} from {{2}} for {{4}} is still open. You can pay it here: {{5}}"
Category: Utility.
