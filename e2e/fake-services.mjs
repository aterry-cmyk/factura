// Stands in for Anthropic, Resend and Twilio during browser tests, so the app runs its real code
// paths against them. Only the test config points the app here; production has no fake mode.
import http from "node:http";

const calls = [];
let azureFails = false;
let stripeReady = false; // tests flip this through /_stripe: has the business finished Stripe's sign-up?
let stripeAch = true; // /_stripe?ach=0: the account can't take bank payments // tests flip this through /_azure to check the fallback to the device's voice
const port = Number(process.env.FAKE_PORT || 3199);

function answerFor(text) {
  const request = /<request>\n([\s\S]*?)\n<\/request>/.exec(text)?.[1] ?? "";
  // What he added after being asked (a price, who it's for) counts as said.
  const added = /<answers>\n([\s\S]*?)\n<\/answers>/.exec(text)?.[1] ?? "";
  const isEstimate = /presupuesto|estimado|cotizaci|estimate/i.test(request);
  const items = [];
  if (/cocina/i.test(request)) items.push({ description: "Pintar la cocina", quantity: 1, unit_price: 2200, price_source: "said" });
  if (/ventanas/i.test(request))
    // Only says "3" when the request did: the app refuses a description with a number nobody said.
    items.push({ description: /3 ventanas/i.test(request) ? "Cambiar 3 ventanas" : "Cambio de ventanas", quantity: 1, unit_price: 1450, price_source: "suggested", basis: "Típico para 3 ventanas de vinilo estándar, instaladas." });
  // A door asks follow-up questions first; with <answers> it writes the line from them.
  let questions = [];
  if (/puerta/i.test(request)) {
    const answers = /<answers>\n([\s\S]*?)\n<\/answers>/.exec(text)?.[1] ?? "";
    const said = (q) => new RegExp(`${q}[^\n]*→ (.+)`).exec(answers)?.[1]?.trim();
    if (!answers) {
      questions = [
        { question: "¿Cuántas puertas?", options: ["1", "2", "3"] },
        { question: "¿De qué tipo?", options: ["Entrada", "Interior", "Corrediza"] },
        { question: "¿Incluye retiro de la vieja?", options: ["Sí", "No"] },
      ];
      items.push({ description: "Cambio de puerta", quantity: 1, unit_price: 900, price_source: "said" });
    } else {
      const count = said("Cuántas");
      const type = said("tipo");
      const removal = said("retiro");
      const d = ["Instalación de", count ? `${count} puerta${count === "1" ? "" : "s"}` : "puerta", type ? `de ${type.toLowerCase()}` : ""]
        .filter(Boolean).join(" ") + (removal === "Sí" ? ", con retiro y desecho de la puerta vieja" : "");
      items.push({ description: d, quantity: 1, unit_price: 900, price_source: "said" });
    }
  }
  // His own price list ("Mis precios"): feet he said times his rate per foot, marked as his price.
  const rate = /<my_prices>[\s\S]*?- Pintura interior: \$([\d.]+) per sq ft/.exec(text)?.[1];
  const feet = /(\d+) pies de pintura interior/i.exec(request)?.[1];
  if (rate && feet) items.push({ description: `Pintura interior, ${feet} pies cuadrados`, quantity: Number(feet), unit_price: Number(rate), price_source: "catalog" });
  // A job told in his own words, with no price: professional wording, and a price only once he says it.
  if (/sala/i.test(request)) {
    const price = /(\d{3,5})/.exec(`${request} ${added}`)?.[1];
    items.push({
      description: "Pintura interior de sala y retoque de pared",
      detail: "Se realizó el servicio de pintura interior en la sala, incluyendo preparación y retoque de las áreas afectadas de la pared, seguido de la aplicación profesional de pintura para un acabado uniforme.",
      quantity: 1, unit_price: price ? Number(price) : 900, price_source: price ? "said" : "suggested", ...(price ? {} : { basis: "Típico para una sala." }),
    });
  }
  if (!items.length) items.push({ description: "Trabajo", quantity: 1, unit_price: 100, price_source: "said" });
  const who = `${request} ${added}`;
  return {
    kind: isEstimate ? "estimate" : "invoice",
    customer_name: /juan/i.test(who) ? "Juan" : /ana/i.test(who) ? "Ana" : "",
    items: items.map((i) => ({ detail: "", ...i })),
    // Loro's own spoken words, only for the job the conversation tests tell (others keep the plain summary).
    ...(/sala/i.test(request) && !items.some((i) => i.price_source === "suggested") ? { say: `Ya quedó la de ${/juan/i.test(who) ? "Juan" : /ana/i.test(who) ? "Ana" : "tu cliente"}: la pintura de la sala. Échale un ojo.` } : {}),
    notes: "",
    questions,
  };
}

http
  .createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const send = (status, json) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(json));
      };
      if (req.url === "/_calls") return send(200, calls);
      if (req.url?.startsWith("/_stripe")) {
        stripeReady = req.url.includes("ready=1");
        stripeAch = !req.url.includes("ach=0");
        return send(200, { stripeReady, stripeAch });
      }
      if (req.url?.startsWith("/_azure")) {
        azureFails = req.url.includes("fail=1");
        return send(200, { azureFails });
      }
      calls.push({ url: req.url, body });
      if (req.url?.startsWith("/v1/messages")) {
        const params = JSON.parse(body);
        // Photos: a real (bigger) photo reads as a contractor's notes; a tiny blank one has nothing written.
        if (params.tools?.[0]?.name === "record_reading") {
          const image = params.messages[0].content.find((b) => b.type === "image");
          const readable = (image?.source?.data?.length ?? 0) > 3000;
          return send(200, {
            id: "msg_fake", type: "message", role: "assistant", model: params.model, stop_reason: "tool_use", stop_sequence: null,
            usage: { input_tokens: 900, output_tokens: 40 },
            content: [{ type: "tool_use", id: "toolu_fake", name: "record_reading", input: readable
              ? { readable: true, text: "Estimado para Juan\nPintar cocina 2200\nCambiar 3 ventanas", kind_hint: "estimate" }
              : { readable: false, text: "", kind_hint: "unknown" } }],
          });
        }
        // The estimator: a kitchen photo, and the products in its preview.
        if (params.tools?.[0]?.name === "record_space") {
          // A bathroom the photos don't show: Loro says what it sees and how to take a better photo.
          if (/says this is: Bathroom/.test(String(params.system))) {
            return send(200, {
              id: "msg_fake", type: "message", role: "assistant", model: params.model, stop_reason: "tool_use", stop_sequence: null,
              usage: { input_tokens: 800, output_tokens: 40 },
              content: [{ type: "tool_use", id: "toolu_fake", name: "record_space", input: {
                is_home: false, space: "room", summary: "Solo veo una mano frente a la cámara.", condition: "fair", observations: [], suggestions: [],
                photo_tips: ["Da un paso atrás hasta una esquina del baño."],
              } }],
            });
          }
          return send(200, {
            id: "msg_fake", type: "message", role: "assistant", model: params.model, stop_reason: "tool_use", stop_sequence: null,
            usage: { input_tokens: 800, output_tokens: 60 },
            content: [{ type: "tool_use", id: "toolu_fake", name: "record_space", input: {
              is_home: true, space: "kitchen", summary: "Una cocina con gabinetes de roble y encimeras de laminado.", condition: "worn",
              observations: ["Gabinetes de roble gastados", "Encimeras de laminado"],
              suggestions: [{ trade: "kitchen", reason: "Gabinetes y encimeras viejos", priority: "high" }, { trade: "roofing", reason: "no aplica", priority: "high" }, { trade: "flooring", reason: "Piso rayado", priority: "low" }],
            } }],
          });
        }
        if (params.tools?.[0]?.name === "record_products") {
          return send(200, {
            id: "msg_fake", type: "message", role: "assistant", model: params.model, stop_reason: "tool_use", stop_sequence: null,
            usage: { input_tokens: 700, output_tokens: 80 },
            content: [{ type: "tool_use", id: "toolu_fake", name: "record_products", input: {
              products: [
                { category: "Gabinetes", name: "Gabinetes tipo shaker", details: "Azul marino", search: "navy shaker cabinets" },
                { category: "Encimeras", name: "Encimera de cuarzo", details: "Blanca", search: "white quartz countertop" },
                { category: "Grifo", name: "Grifo de cocina", details: "Negro mate", search: "matte black kitchen faucet" },
              ],
              notes: ["Confirmar las medidas de la isla."],
            } }],
          });
        }
        // Loro's chat: a plain answer that repeats a figure from the page, or a plan when asked for one
        // on the new-project page.
        // Loro's chat on a page of the app (the WhatsApp reading has its own tool, further down).
        if (String(params.system ?? "").startsWith("You are Loro") && !(params.tools ?? []).some((t) => t.name === "read_turn")) {
          const last = params.messages[params.messages.length - 1];
          const asked = String(typeof last.content === "string" ? last.content : JSON.stringify(last.content));
          const page = /<page>\n([\s\S]*?)\n<\/page>/.exec(String(params.messages[0].content))?.[1] ?? "";
          const canPlan = (params.tools ?? []).some((t) => t.name === "plan_project");
          if (canPlan && /plan|hitos|anticipo/i.test(asked)) {
            return send(200, {
              id: "msg_fake", type: "message", role: "assistant", model: params.model, stop_reason: "tool_use", stop_sequence: null,
              usage: { input_tokens: 400, output_tokens: 90 },
              content: [
                { type: "text", text: "Listo, puse el plan en el formulario: cuatro hitos con 20% de anticipo." },
                { type: "tool_use", id: "toolu_fake", name: "plan_project", input: { milestones: [
                  { name: "Anticipo", share_percent: 20, days: 1, steps: ["Fecha de inicio acordada"] },
                  { name: "Demolición", share_percent: 20, days: 3, steps: ["Proteger el área", "Quitar lo viejo"] },
                  { name: "Instalación", share_percent: 40, days: 7, steps: ["Plomería", "Azulejo", "Muebles"] },
                  { name: "Entrega", share_percent: 20, days: 1, steps: ["Limpieza", "Recorrido final"] },
                ] } },
              ],
            });
          }
          const contract = /contract (\$[\d,.]+)/.exec(page)?.[1];
          const owed = /Owed on sent invoices: (\$[\d,.]+)/.exec(page)?.[1];
          const text = contract ? `El contrato es de ${contract}. Lo que falta por cobrar lo ves en la pestaña Avance.` : owed ? `Te deben ${owed} en facturas enviadas.` : "Eso no lo tengo en esta página.";
          return send(200, {
            id: "msg_fake", type: "message", role: "assistant", model: params.model, stop_reason: "end_turn", stop_sequence: null,
            usage: { input_tokens: 300, output_tokens: 30 },
            content: [{ type: "text", text: `**${text}**` }],
          });
        }
        const toolNames = (params.tools ?? []).map((t) => t.name);
        const toolMsg = (name, input, extra = []) => send(200, {
          id: "msg_fake", type: "message", role: "assistant", model: params.model, stop_reason: "tool_use", stop_sequence: null,
          usage: { input_tokens: 300, output_tokens: 60 },
          content: [...extra, { type: "tool_use", id: "toolu_fake", name, input }],
        });
        // The proposal builder: one round of questions, then the scope. A "history" line that matches
        // the owner's past price and a suggested one; the app marks each.
        if (toolNames.includes("ask_scope")) {
          const text = String(params.messages[0].content);
          const answered = /<answers>\n- /.test(text);
          return toolMsg("ask_scope", answered
            ? { ready: true, questions: [] }
            : { ready: false, questions: [{ question: "¿Cuántos pies cuadrados tiene la cocina?", options: ["100", "150", "200"] }, { question: "¿Incluye quitar lo viejo?", options: ["Sí", "No"] }] });
        }
        if (toolNames.includes("record_proposal")) {
          const text = String(params.messages[0].content);
          const sf = /→ (\d+)/.exec(text)?.[1] ?? "150";
          return toolMsg("record_proposal", { summary: "Remodelación completa de la cocina.", sections: [
            { title: "Demolición", lines: [{ description: "Quitar gabinetes y encimera viejos", quantity: 1, unit: "LS", unit_cost: 600, cost_source: "suggested", basis: "Un día de dos personas con desecho" }] },
            { title: "Pintura", lines: [{ description: "Pintar cocina", quantity: 1, unit: "LS", unit_cost: 2200, cost_source: "history", basis: "Pintar cocina, tu precio anterior" }] },
            { title: "Piso", lines: [{ description: "Porcelanato instalado", quantity: Number(sf), unit: "SF", unit_cost: 0, cost_source: "suggested", basis: "" }] },
          ] });
        }
        // Costs: "Pedro 8 horas" and a material with an amount; an amount nobody said is flagged by the app.
        if (toolNames.includes("record_costs")) {
          const spent = /<spent>\n([\s\S]*?)\n<\/spent>/.exec(String(params.messages[0].content))?.[1] ?? "";
          const entries = [];
          if (/pedro/i.test(spent)) entries.push({ code: "labor", amount: 0, description: "Jornada", vendor: "", worker: "Pedro", hours: 8, spent_on: "2026-10-27" });
          if (/pintura/i.test(spent)) entries.push({ code: "materials", amount: 340, description: "Pintura", vendor: "Home Depot", worker: "", hours: 0, spent_on: "2026-10-27" });
          if (/plomero/i.test(spent)) entries.push({ code: "subs", amount: 650, description: "Plomero", vendor: "", worker: "", hours: 0, spent_on: "2026-10-27" });
          return toolMsg("record_costs", { entries });
        }
        // "Dile a Loro tus precios": the prices in his words, plus one nobody said, which the app must drop.
        if (toolNames.includes("record_price_list")) {
          const said = /<prices>\n([\s\S]*?)\n<\/prices>/.exec(String(params.messages[0].content))?.[1] ?? "";
          const items = [];
          if (/pie/i.test(said)) items.push({ description: "Pintura interior", unit: "sqft", unit_price: 3 });
          if (/hora/i.test(said)) items.push({ description: "Mano de obra", unit: "hour", unit_price: 65 });
          if (/cuarto/i.test(said)) items.push({ description: "Pintura de un cuarto", unit: "room", unit_price: 450 });
          if (/cerca/i.test(said)) items.push({ description: "Pintura de cerca", unit: "lf", unit_price: 8 });
          items.push({ description: "Pintura de gabinetes", unit: "job", unit_price: 1200 });
          return toolMsg("record_price_list", { items });
        }
        // Loro's price guide: a range for the jobs it knows, "not known" for the rest, by number.
        if (toolNames.includes("record_guides")) {
          const jobs = /<jobs>\n([\s\S]*?)\n<\/jobs>/.exec(String(params.messages[0].content))?.[1] ?? "";
          const guides = jobs.split("\n").map((line) => {
            const n = Number(/^(\d+)\./.exec(line)?.[1]);
            if (/pintura interior/i.test(line) && /square foot/.test(line)) return { n, known: true, low: 2.5, high: 4.5, note: "Sube con techos altos y mucha preparación." };
            if (/mano de obra/i.test(line)) return { n, known: true, low: 60, high: 95, note: "Depende de la experiencia del equipo." };
            if (/cocina/i.test(line)) return { n, known: true, low: 1800, high: 3200, note: "Sube con gabinetes y reparaciones de pared." };
            return { n, known: false, low: 0, high: 0, note: "" };
          });
          return toolMsg("record_guides", { guides });
        }
        if (toolNames.includes("record_receipt")) {
          const image = params.messages[0].content.find((b) => b.type === "image");
          const readable = (image?.source?.data?.length ?? 0) > 3000;
          return toolMsg("record_receipt", readable
            ? { readable: true, vendor: "Home Depot", date: "2026-10-20", total: 184.32, lines: [{ description: "Drywall 1/2 4x8", amount: 120 }, { description: "Tornillos", amount: 64.32 }] }
            : { readable: false, vendor: "", date: "", total: 0, lines: [] });
        }
        if (toolNames.includes("record_takeoff")) {
          return toolMsg("record_takeoff", { readable: true, summary: "Planos de una sala", lines: [
            { item: "Piso de madera", quantity: 320, unit: "SF", where: "A-2, sala 16x20" },
            { item: "Zoclo", quantity: 72, unit: "LF", where: "A-2" },
          ] });
        }
        if (toolNames.includes("record_prices")) {
          return toolMsg("record_prices", { options: [
            { vendor: "Home Depot", product: "1/2 in. x 4 ft. x 8 ft. Drywall", price: 15.98, unit: "per sheet", url: "https://www.homedepot.com/p/drywall-123", where: "Beltsville" },
            { vendor: "Nowhere", product: "Drywall", price: 2, unit: "each", url: "https://made-up.example/x", where: "" },
          ] }, [
            { type: "server_tool_use", id: "srvtoolu_fake", name: "web_search", input: { query: "drywall" } },
            { type: "web_search_tool_result", tool_use_id: "srvtoolu_fake", content: [{ type: "web_search_result", url: "https://www.homedepot.com/p/drywall-123", title: "Drywall", encrypted_content: "x", page_age: null }] },
          ]);
        }
        // The planner: a short plan for any job, shares adding up to 100.
        if (params.tools?.[0]?.name === "plan_project") {
          return send(200, {
            id: "msg_fake", type: "message", role: "assistant", model: params.model, stop_reason: "tool_use", stop_sequence: null,
            usage: { input_tokens: 500, output_tokens: 120 },
            content: [{ type: "tool_use", id: "toolu_fake", name: "plan_project", input: { milestones: [
              { name: "Anticipo", share_percent: 20, steps: ["Fecha de inicio acordada"] },
              { name: "Preparación y pintura", share_percent: 50, steps: ["Proteger pisos y muebles", "Resanar paredes", "Dos manos de pintura"] },
              { name: "Entrega", share_percent: 30, steps: ["Limpieza", "Recorrido final con el cliente"] },
            ] } }],
          });
        }
        const text = String(params.messages[0].content);
        // What a WhatsApp message means: thanks and small talk are conversation, "más corta" is about
        // the draft, an answer is an answer when something was asked, and work is work.
        if (toolNames.includes("read_turn")) {
          const said = /<message[^>]*>\n([\s\S]*?)\n<\/message>/.exec(text)?.[1] ?? "";
          const asked = /You asked/.test(/<waiting>\n([\s\S]*?)\n<\/waiting>/.exec(text)?.[1] ?? "");
          const hasDraft = !/<draft>\n\(no draft\)/.test(text);
          const turn = (intent, o = {}) => toolMsg("read_turn", { intent, reply: "", change: "", value: "", ...o });
          if (/gracias|thank/i.test(said)) return turn("chat", { reply: "¡De nada!" });
          if (hasDraft && /m[aá]s corta|shorter|m[aá]s profesional/i.test(said)) return turn("revise", { change: said });
          if (asked) return turn("answer", { value: said });
          if (/pint|arregl|instal|cambi[eé]/i.test(said)) return turn("job");
          return turn("chat", { reply: "Jaja, aquí andamos." });
        }
        // A change to the draft: the wording gets shorter, every price stays.
        if (toolNames.includes("record_revision")) {
          const draft = /<draft>\n([\s\S]*?)\n<\/draft>/.exec(text)?.[1] ?? "";
          const lines = [...draft.matchAll(/^line \d+: description=("(?:[^"\\]|\\.)*") detail=("(?:[^"\\]|\\.)*") quantity=([\d.]+) unit_price=([\d.]+)$/gm)];
          return toolMsg("record_revision", {
            customer_name: /^customer_name: (.*)$/m.exec(draft)?.[1] ?? "",
            items: lines.map((l) => ({ description: JSON.parse(l[1]), detail: "Pintura interior de la sala con retoque de pared.", quantity: Number(l[3]), unit_price: Number(l[4]), price_source: "kept" })),
            notes: "",
            summary: "Listo, la dejé más corta.",
          });
        }
        return send(200, {
          id: "msg_fake", type: "message", role: "assistant", model: params.model, stop_reason: "tool_use", stop_sequence: null,
          usage: { input_tokens: 10, output_tokens: 10 },
          content: [{ type: "tool_use", id: "toolu_fake", name: "record_request", input: answerFor(text) }],
        });
      }
      // fal.ai: example pictures and the preview.
      if (req.url?.startsWith("/fal-ai/")) return send(200, { images: [{ url: `https://v3b.fal.media/files/fake/${req.url.split("/")[2]}.jpg` }] });
      // 1build's gateway: a GraphQL sources query, answered with county rates.
      if (req.url === "/" && req.method === "POST" && body.includes("query sources")) {
        if (req.headers["1build-api-key"] !== "1build_fake") return send(401, { errors: [{ message: "unauthorized" }] });
        const vars = JSON.parse(body).variables?.input ?? {};
        const nodes = /drywall|porcelanato|tile/i.test(vars.searchTerm ?? "")
          ? [{ id: "ob-1", name: "Porcelain tile floor, installed", uom: "SF", materialRateUsdCents: 450, laborRateUsdCents: 2800, burdenedLaborRateUsdCents: 3600, calculatedUnitRateUsdCents: 1250, externalProductUrl: "" }]
          : [];
        return send(200, { data: { sources: { nodes, dataLocation: { countyName: "Prince George's County", stateName: "Maryland" } } } });
      }
      // The voices this stand-in Azure account has: everything in Settings' list but one HD voice,
      // which only answers when tried (as in a region where it isn't listed).
      if (req.url === "/cognitiveservices/voices/list") {
        if (azureFails) return send(401, { error: "bad key" });
        return send(200, ["es-MX-DaliaNeural", "es-MX-JorgeNeural", "es-US-PalomaNeural", "es-US-AlonsoNeural", "es-PE-CamilaNeural", "en-US-JennyNeural", "en-US-GuyNeural", "es-MX-Ximena:DragonHDLatestNeural"].map((ShortName) => ({ ShortName })));
      }
      if (req.url === "/cognitiveservices/v1" && /Tristan:DragonHD/.test(body)) return send(400, { error: "voice not in this region" });
      if (req.url === "/cognitiveservices/v1") {
        if (azureFails) return send(401, { error: "bad key" });
        // Not real audio: the tests record what the page asks to play rather than hearing it.
        res.writeHead(200, { "Content-Type": "audio/mpeg" });
        return res.end(Buffer.from("ID3-fake-mp3"));
      }
      // Stripe: accounts, onboarding links, dashboard links and payment pages.
      if (req.url === "/v1/accounts" && req.method === "POST") return send(200, { id: "acct_fake123", charges_enabled: false, details_submitted: false });
      if (req.url?.startsWith("/v1/accounts/") && req.url.endsWith("/login_links")) return send(200, { url: "https://connect.stripe.test/express/acct_fake123" });
      if (req.url?.startsWith("/v1/accounts/")) return send(200, {
        id: "acct_fake123", charges_enabled: stripeReady, details_submitted: stripeReady,
        capabilities: { card_payments: stripeReady ? "active" : "inactive", transfers: stripeReady ? "active" : "inactive", us_bank_account_ach_payments: stripeReady && stripeAch ? "active" : "inactive" },
      });
      if (req.url === "/v1/account_links") return send(200, { url: "https://connect.stripe.test/setup/acct_fake123" });
      if (req.url === "/v1/checkout/sessions") {
        const p = new URLSearchParams(body);
        return send(200, {
          id: "cs_test_fake", url: "https://checkout.stripe.test/pay/cs_test_fake", payment_status: "unpaid", payment_intent: null,
          amount_total: Number(p.get("line_items[0][price_data][unit_amount]")), metadata: {},
        });
      }
      if (req.url === "/emails") return send(200, { id: "email_fake" });
      if (req.url?.includes("/Messages.json")) return send(201, { sid: "SM_fake" });
      // OpenAI speech to text: every voice note says the same thing.
      // OpenAI's voice (off with the same switch as Azure's, to test the device's own voice).
      if (req.url === "/v1/audio/speech") {
        if (azureFails) return send(401, { error: { message: "bad key" } });
        res.writeHead(200, { "Content-Type": JSON.parse(body || "{}").response_format === "opus" ? "audio/ogg" : "audio/mpeg" });
        return res.end(Buffer.from("fake-voice"));
      }
      if (req.url === "/v1/audio/transcriptions") return send(200, { text: "Factura para Juan, pintar la cocina 2200", usage: { type: "duration", seconds: 6 } });
      // Telnyx WhatsApp: sending, and a voice note Telnyx kept.
      if (req.url === "/v2/messages/whatsapp") return send(200, { data: { id: "wa_fake", record_type: "message" } });
      if (req.url === "/v2/messages") return send(200, { data: { id: "sms_fake", record_type: "message" } });
      if (req.url?.startsWith("/media/")) {
        res.writeHead(200, { "Content-Type": "audio/ogg" });
        return res.end(Buffer.alloc(4000, 7));
      }
      send(404, { error: "unknown" });
    });
  })
  .listen(port, () => console.log(`fake services on ${port}`));
