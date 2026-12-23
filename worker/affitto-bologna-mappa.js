/**
 * Worker Cloudflare "affitto-bologna-mappa".
 *
 * Funzioni riservate agli amministratori di Affitto Bologna:
 * - POST /api/estrai  : estrae i dati di un annuncio da un messaggio in chat
 *                       con Workers AI e geocodifica la via (solo admin).
 * - POST /api/estrai-ospite : estrae i dati da un messaggio scritto da un
 *                       ospite in chat (senza accesso) per pubblicarlo.
 * - POST /api/geocode : geocodifica un indirizzo di Bologna con Nominatim.
 *
 * Autenticazione: Firebase ID token dell'utente admin nel header
 * "Authorization: Bearer <idToken>". Il Worker verifica il token e legge
 * users/{uid} con le regole Firestore per controllare role == "admin".
 *
 * Variabili/binding richiesti:
 * - AI: binding Workers AI (configurato in wrangler.jsonc)
 * - FIREBASE_API_KEY (opzionale: usa la chiave web pubblica del progetto)
 */

const FIREBASE_API_KEY =
  "AIzaSyBY68G0pllARMzZzWYZgwOhbNr2JINwoec";
const PROJECT_ID = "affitto-bologna";
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const USER_AGENT =
  "AffittoBolognaMappa/1.0 (https://affitto-bologna.centrogestionebologna.workers.dev; centrogestionebologna@gmail.com)";

const MODELLI_AI = [
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  "@cf/meta/llama-3.1-8b-instruct-fast",
  "@cf/meta/llama-3.1-8b-instruct",
];

const ZONE = [
  "Città Universitaria",
  "Bolognina",
  "Massarenti",
  "Murri",
  "Saragozza",
];

const TIPOLOGIE = [
  "Camera singola",
  "Camera singola con bagno privato",
  "Camera doppia",
  "Camera doppia con bagno privato",
  "Intero appartamento",
];

const DURATE = [
  "Solo breve termine",
  "Preferenza breve termine",
  "Indifferente",
  "Preferenza lungo termine",
  "Solo lungo termine",
];

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400",
};

function rispostaJson(dati, stato = 200) {
  return new Response(JSON.stringify(dati), {
    status: stato,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...CORS,
    },
  });
}

// ---------------------------------------------------------------------------
// Autenticazione admin tramite Firebase ID token
// ---------------------------------------------------------------------------
async function verificaAdmin(request, env) {
  const header = request.headers.get("authorization") || "";
  const idToken = header.startsWith("Bearer ") ? header.slice(7).trim() : "";

  if (!idToken) {
    return { errore: rispostaJson({ ok: false, error: "Accesso richiesto." }, 401) };
  }

  let uid = "";
  try {
    const apiKey = env.FIREBASE_API_KEY || FIREBASE_API_KEY;
    const lookup = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${apiKey}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ idToken }),
      }
    );

    if (!lookup.ok) {
      return {
        errore: rispostaJson({ ok: false, error: "Sessione non valida." }, 401),
      };
    }

    const dati = await lookup.json();
    uid = dati.users?.[0]?.localId || "";
  } catch {
    return {
      errore: rispostaJson({ ok: false, error: "Sessione non verificabile." }, 401),
    };
  }

  if (!uid) {
    return {
      errore: rispostaJson({ ok: false, error: "Sessione non valida." }, 401),
    };
  }

  try {
    const profilo = await fetch(`${FIRESTORE_BASE}/users/${uid}`, {
      headers: { authorization: `Bearer ${idToken}` },
    });

    if (!profilo.ok) {
      return {
        errore: rispostaJson(
          { ok: false, error: "Area riservata agli amministratori." },
          403
        ),
      };
    }

    const doc = await profilo.json();
    if (doc.fields?.role?.stringValue !== "admin") {
      return {
        errore: rispostaJson(
          { ok: false, error: "Area riservata agli amministratori." },
          403
        ),
      };
    }
  } catch {
    return {
      errore: rispostaJson({ ok: false, error: "Permesso non verificabile." }, 403),
    };
  }

  return { uid };
}

// ---------------------------------------------------------------------------
// Verifica che il messaggio esista e sia stato scritto da un ospite
// ---------------------------------------------------------------------------
async function leggiMessaggioOspite(messageId, env) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(messageId || ""))) return null;

  const apiKey = env.FIREBASE_API_KEY || FIREBASE_API_KEY;
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents:runQuery?key=${apiKey}`;
  const query = {
    structuredQuery: {
      from: [{ collectionId: "chatMessages" }],
      where: {
        fieldFilter: {
          field: { fieldPath: "__name__" },
          op: "EQUAL",
          value: {
            referenceValue: `projects/${PROJECT_ID}/databases/(default)/documents/chatMessages/${messageId}`,
          },
        },
      },
      limit: 1,
    },
  };

  const risposta = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(query),
  });

  if (!risposta.ok) {
    throw new Error(`Firestore ha risposto ${risposta.status}`);
  }

  const righe = await risposta.json();
  const documento = Array.isArray(righe)
    ? righe.find((riga) => riga.document)?.document
    : null;

  if (!documento) return null;

  const campi = documento.fields || {};
  const guest = campi.guest?.booleanValue === true;
  const type = campi.type?.stringValue || "";
  const text = campi.text?.stringValue || "";

  if (!guest || type !== "user" || !text.trim()) return null;

  return { id: messageId, text };
}

// ---------------------------------------------------------------------------
// Geocodifica con Nominatim (OpenStreetMap)
// ---------------------------------------------------------------------------
const cacheGeocode = new Map();
let ultimaChiamataGeocode = 0;

const attesa = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function geocodifica(indirizzo, zona = "") {
  const pulito = String(indirizzo || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);

  if (!pulito) return null;

  // La zona nel testo di ricerca confonde Nominatim (es. "Città Universitaria"),
  // quindi si cerca prima solo via + Bologna; la zona resta un'informazione
  // accessoria per l'annuncio.
  const query = /bologna/i.test(pulito) ? pulito : `${pulito}, Bologna, Italia`;

  const chiave = query.toLowerCase();
  if (cacheGeocode.has(chiave)) return cacheGeocode.get(chiave);

  // Rispetta il limite di Nominatim: massimo 1 richiesta al secondo.
  const pausa = Math.max(0, 1000 - (Date.now() - ultimaChiamataGeocode));
  if (pausa > 0) await attesa(pausa);
  ultimaChiamataGeocode = Date.now();

  const url = new URL(NOMINATIM_URL);
  url.searchParams.set("q", query);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "1");
  url.searchParams.set("countrycodes", "it");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("accept-language", "it");
  // Limita la ricerca all'area urbana di Bologna per evitare risultati
  // fuori città (es. comuni limitrofi).
  url.searchParams.set("viewbox", "11.25,44.56,11.43,44.43");
  url.searchParams.set("bounded", "1");

  const risposta = await fetch(url.toString(), {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(12000),
  });

  if (!risposta.ok) {
    throw new Error(`Nominatim ha risposto ${risposta.status}`);
  }

  const lista = await risposta.json();
  const primo = Array.isArray(lista) ? lista[0] : null;
  if (!primo) return null;

  const lat = Number(primo.lat);
  const lng = Number(primo.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const risultato = {
    lat,
    lng,
    displayName: String(primo.display_name || query).slice(0, 300),
  };

  if (cacheGeocode.size >= 200) cacheGeocode.clear();
  cacheGeocode.set(chiave, risultato);
  return risultato;
}

// ---------------------------------------------------------------------------
// Estrazione dati annuncio con Workers AI
// ---------------------------------------------------------------------------
const SYSTEM_PROMPT = `Sei un assistente che estrae dati di annunci immobiliari da messaggi di chat in italiano per la città di Bologna.
Restituisci SOLO un oggetto JSON valido, senza testo prima o dopo e senza markdown.
Chiavi richieste:
{
  "listingType": "properties" oppure "roommateAds" oppure "",
  "roommateType": "offro" oppure "cerco" oppure "",
  "title": "titolo breve e chiaro dell'annuncio",
  "description": "descrizione dell'annuncio ricavata dal messaggio",
  "address": "via e numero civico se scritti nel messaggio, altrimenti stringa vuota",
  "zone": una tra "Città Universitaria", "Bolognina", "Massarenti", "Murri", "Saragozza" oppure "",
  "subzone": "zona o via più precisa citata nel messaggio, altrimenti stringa vuota",
  "monthlyPrice": numero intero in euro oppure 0,
  "expensesExcluded": true oppure false,
  "expensesAmount": numero in euro oppure 0,
  "deposit": numero in euro oppure 0,
  "availableFrom": "AAAA-MM-GG" oppure "",
  "propertyType": una tra "Camera singola", "Camera singola con bagno privato", "Camera doppia", "Camera doppia con bagno privato", "Intero appartamento" oppure "",
  "genderPreference": "Solo ragazze", "Solo ragazzi" oppure "Indifferente",
  "occupationPreference": "Solo studenti", "Solo lavoratori" oppure "Studenti e lavoratori",
  "durationPreference": una tra "Solo breve termine", "Preferenza breve termine", "Indifferente", "Preferenza lungo termine", "Solo lungo termine",
  "petsAllowed": true oppure false,
  "smokersAllowed": true oppure false,
  "contactInApp": true oppure false,
  "notes": "eventuali dati mancanti o dubbi, altrimenti stringa vuota"
}
Regole:
- Usa "properties" se si affitta un appartamento, una stanza o una casa.
- Usa "roommateAds" con roommateType "cerco" se qualcuno cerca un posto letto; usa "offro" se qualcuno offre un posto letto.
- Estrai la via esatta solo se è scritta nel messaggio. Non inventare indirizzi.
- Converti i prezzi in numeri senza simbolo €. Se c'è "spese escluse" o "bollette escluse", imposta expensesExcluded a true e expensesAmount se indicato.
- Converti le date in formato AAAA-MM-GG. Se manca l'anno, usa l'anno prossimo plausibile.
- Non inserire numeri di telefono, email, username o altri contatti personali.
- Se il messaggio è in inglese o in un'altra lingua, estrai comunque i dati.
- Se non è indicata una zona tra quelle elencate ma si parla del centro di Bologna, usa "Città Universitaria".
- Se il messaggio non parla di un annuncio immobiliare, restituisci listingType "" e spiega il motivo in notes.`;

function estraiJson(dalTesto) {
  let testo = String(dalTesto || "").trim();
  testo = testo
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    return JSON.parse(testo);
  } catch {
    // fallback: prende il primo blocco {...}
  }

  const inizio = testo.indexOf("{");
  const fine = testo.lastIndexOf("}");
  if (inizio >= 0 && fine > inizio) {
    try {
      return JSON.parse(testo.slice(inizio, fine + 1));
    } catch {
      return null;
    }
  }

  return null;
}

const testoPulito = (valore, massimo = 500) =>
  typeof valore === "string"
    ? valore.replace(/\s+/g, " ").trim().slice(0, massimo)
    : "";

function numeroPulito(valore, massimo = 100000) {
  const numero = Number(
    String(valore ?? "")
      .replace(",", ".")
      .replace(/[^\d.-]/g, "")
  );
  if (!Number.isFinite(numero) || numero < 0 || numero > massimo) return 0;
  return Math.round(numero * 100) / 100;
}

function normalizzaDraft(dati) {
  const d = dati && typeof dati === "object" ? dati : {};
  const tipo = d.listingType === "roommateAds" || d.listingType === "properties"
    ? d.listingType
    : "";

  let roommateType = ["offro", "cerco"].includes(d.roommateType)
    ? d.roommateType
    : "";
  if (tipo === "roommateAds" && !roommateType) roommateType = "offro";

  const zoneRaw = testoPulito(d.zone, 60);
  const zonaTrovata =
    ZONE.find((z) => z.toLowerCase() === zoneRaw.toLowerCase()) || "";
  const zone = zonaTrovata || (tipo ? "Città Universitaria" : "");

  const propertyTypeRaw = testoPulito(d.propertyType, 60);
  const propertyType =
    TIPOLOGIE.find((t) => t.toLowerCase() === propertyTypeRaw.toLowerCase()) ||
    TIPOLOGIE[0];

  const availableRaw = testoPulito(d.availableFrom, 10);
  const availableFrom = /^\d{4}-\d{2}-\d{2}$/.test(availableRaw)
    ? availableRaw
    : "";

  return {
    listingType: tipo,
    roommateType,
    title: testoPulito(d.title, 100),
    description: testoPulito(d.description, 2000),
    address: testoPulito(d.address, 180),
    zone,
    subzone: testoPulito(d.subzone, 120),
    monthlyPrice: numeroPulito(d.monthlyPrice),
    expensesExcluded: d.expensesExcluded === true,
    expensesAmount: numeroPulito(d.expensesAmount),
    deposit: numeroPulito(d.deposit),
    availableFrom,
    propertyType,
    genderPreference: ["Solo ragazze", "Solo ragazzi", "Indifferente"].includes(
      d.genderPreference
    )
      ? d.genderPreference
      : "Indifferente",
    occupationPreference: [
      "Solo studenti",
      "Solo lavoratori",
      "Studenti e lavoratori",
    ].includes(d.occupationPreference)
      ? d.occupationPreference
      : "Studenti e lavoratori",
    durationPreference: DURATE.includes(d.durationPreference)
      ? d.durationPreference
      : "Indifferente",
    petsAllowed: d.petsAllowed === true,
    smokersAllowed: d.smokersAllowed === true,
    contactInApp: d.contactInApp === true,
    notes: testoPulito(d.notes, 300),
  };
}

async function estraiConAI(env, testo) {
  if (!env.AI) {
    throw new Error("Binding AI non configurato sul Worker.");
  }

  let ultimoErrore = null;

  for (const modello of MODELLI_AI) {
    try {
      const risultato = await env.AI.run(modello, {
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: testo },
        ],
        temperature: 0.1,
        max_tokens: 900,
      });

      const contenuto =
        risultato?.response ??
        risultato?.choices?.[0]?.message?.content ??
        risultato;

      const parsed =
        typeof contenuto === "string" ? estraiJson(contenuto) : contenuto;

      if (parsed && typeof parsed === "object") {
        return { draft: normalizzaDraft(parsed), modello };
      }

      ultimoErrore = new Error("Risposta AI non valida.");
    } catch (errore) {
      ultimoErrore = errore;
      console.warn(`Modello ${modello} non disponibile:`, errore.message);
    }
  }

  throw ultimoErrore || new Error("AI non disponibile.");
}

// ---------------------------------------------------------------------------
// Handler HTTP
// ---------------------------------------------------------------------------
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS });
    }

    if (url.pathname === "/health") {
      return rispostaJson({
        ok: true,
        service: "affitto-bologna-mappa",
        ai: Boolean(env.AI),
        time: new Date().toISOString(),
      });
    }

    if (url.pathname === "/") {
      return rispostaJson({
        service: "Affitto Bologna — mappa admin",
        endpoints: ["/health", "/api/geocode", "/api/estrai", "/api/estrai-ospite"],
      });
    }

    if (url.pathname === "/api/geocode" && request.method === "POST") {
      const admin = await verificaAdmin(request, env);
      if (admin.errore) return admin.errore;

      let body;
      try {
        body = await request.json();
      } catch {
        return rispostaJson({ ok: false, error: "Richiesta non valida." }, 400);
      }

      const address = String(body?.address || "").trim();
      const zone = String(body?.zone || "").trim();

      if (!address) {
        return rispostaJson({ ok: false, error: "Inserisci un indirizzo." }, 400);
      }

      try {
        const geocode = await geocodifica(address, zone);
        if (!geocode) {
          return rispostaJson(
            { ok: false, error: "Indirizzo non trovato a Bologna." },
            404
          );
        }
        return rispostaJson({ ok: true, ...geocode });
      } catch (errore) {
        return rispostaJson(
          { ok: false, error: `Geocodifica non riuscita: ${errore.message}` },
          502
        );
      }
    }

    if (url.pathname === "/api/estrai" && request.method === "POST") {
      const admin = await verificaAdmin(request, env);
      if (admin.errore) return admin.errore;

      let body;
      try {
        body = await request.json();
      } catch {
        return rispostaJson({ ok: false, error: "Richiesta non valida." }, 400);
      }

      const testo = String(body?.testo || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 3000);

      if (!testo) {
        return rispostaJson(
          { ok: false, error: "Inserisci o scegli un messaggio." },
          400
        );
      }

      try {
        const { draft, modello } = await estraiConAI(env, testo);

        let geocode = null;
        if (draft.address) {
          try {
            geocode = await geocodifica(draft.address, draft.zone);
          } catch (errore) {
            console.warn("Geocodifica automatica non riuscita:", errore.message);
          }
        }

        return rispostaJson({ ok: true, draft, geocode, modello });
      } catch (errore) {
        return rispostaJson(
          { ok: false, error: `Estrazione AI non riuscita: ${errore.message}` },
          502
        );
      }
    }

    if (url.pathname === "/api/estrai-ospite" && request.method === "POST") {
      let body;
      try {
        body = await request.json();
      } catch {
        return rispostaJson({ ok: false, error: "Richiesta non valida." }, 400);
      }

      const messageId = String(body?.messageId || "").trim();

      try {
        const messaggio = await leggiMessaggioOspite(messageId, env);
        if (!messaggio) {
          return rispostaJson(
            { ok: false, error: "Messaggio ospite non trovato." },
            404
          );
        }

        const testo = messaggio.text
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 3000);

        const { draft, modello } = await estraiConAI(env, testo);
        return rispostaJson({ ok: true, draft, modello });
      } catch (errore) {
        return rispostaJson(
          { ok: false, error: `Estrazione AI non riuscita: ${errore.message}` },
          502
        );
      }
    }

    return rispostaJson({ ok: false, error: "Not found" }, 404);
  },
};
