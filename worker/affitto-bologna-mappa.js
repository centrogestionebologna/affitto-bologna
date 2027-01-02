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
  "@cf/meta/llama-4-scout-17b-16e-instruct",
  "@cf/mistralai/mistral-small-3.1-24b-instruct",
];

const ZONE = [
  "Barca",
  "Bertalia - Noce",
  "Beverara",
  "Birra - Bargellino - Lavino",
  "Bolognina",
  "Borgo Panigale",
  "Casteldebole - Pontelungo",
  "Cirenaica - Massarenti - Scandellara",
  "Corticella - Dozza",
  "Croce Del Biacco - Roveri",
  "Fossolo - Due Madonne",
  "Galvani",
  "Irnerio",
  "Lungo Savena",
  "Malpighi",
  "Marconi",
  "Murri",
  "Osservanza - Paderno",
  "Pontevecchio - Mazzini",
  "Saffi",
  "San Donato Nuovo",
  "San Donato Vecchio",
  "Santa Viola",
  "Saragozza - San Luca",
  "Via Toscana - S. Ruffillo - Monte Donato",
  // Comuni della provincia coperti dalla mappa e dagli annunci: tutti i
  // comuni della Città metropolitana di Bologna, più Castelfranco Emilia e
  // Vignola.
  "Alto Reno Terme",
  "Anzola dell'Emilia",
  "Argelato",
  "Baricella",
  "Bentivoglio",
  "Borgo Tossignano",
  "Budrio",
  "Calderara di Reno",
  "Camugnano",
  "Casalecchio di Reno",
  "Casalfiumanese",
  "Castel Guelfo di Bologna",
  "Castel Maggiore",
  "Castel San Pietro Terme",
  "Castel d'Aiano",
  "Castel del Rio",
  "Castel di Casio",
  "Castelfranco Emilia",
  "Castello d'Argile",
  "Castenaso",
  "Castiglione dei Pepoli",
  "Cento",
  "Crevalcore",
  "Dozza",
  "Fontanelice",
  "Gaggio Montano",
  "Galliera",
  "Granarolo dell'Emilia",
  "Grizzana Morandi",
  "Imola",
  "Lizzano in Belvedere",
  "Loiano",
  "Malalbergo",
  "Marzabotto",
  "Medicina",
  "Minerbio",
  "Molinella",
  "Monghidoro",
  "Monte San Pietro",
  "Monterenzio",
  "Monzuno",
  "Mordano",
  "Ozzano dell'Emilia",
  "Pianoro",
  "Pieve di Cento",
  "Sala Bolognese",
  "San Benedetto Val di Sambro",
  "San Giorgio di Piano",
  "San Giovanni in Persiceto",
  "San Lazzaro di Savena",
  "San Pietro in Casale",
  "Sant'Agata Bolognese",
  "Sasso Marconi",
  "Valsamoggia",
  "Vergato",
  "Vignola",
  "Zola Predosa",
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
  "Access-Control-Allow-Headers": "Content-Type, Authorization, If-None-Match",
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
// Autenticazione tramite Firebase ID token
// ---------------------------------------------------------------------------
async function verificaUtente(request, env) {
  const header = request.headers.get("authorization") || "";
  const idToken = header.startsWith("Bearer ") ? header.slice(7).trim() : "";

  if (!idToken) {
    return { errore: rispostaJson({ ok: false, error: "Accesso richiesto." }, 401) };
  }

  let uid;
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

  let profilo;
  try {
    const risposta = await fetch(`${FIRESTORE_BASE}/users/${uid}`, {
      headers: { authorization: `Bearer ${idToken}` },
    });

    if (!risposta.ok) {
      return {
        errore: rispostaJson({ ok: false, error: "Profilo non disponibile." }, 403),
      };
    }

    const doc = await risposta.json();
    profilo = fromFields(doc.fields || {});
  } catch {
    return {
      errore: rispostaJson({ ok: false, error: "Permesso non verificabile." }, 403),
    };
  }

  return { uid, profilo };
}

// Verifica solo che il token Firebase sia valido: nessuna lettura Firestore.
async function verificaSessione(request, env) {
  const header = request.headers.get("authorization") || "";
  const idToken = header.startsWith("Bearer ") ? header.slice(7).trim() : "";

  if (!idToken) {
    return { errore: rispostaJson({ ok: false, error: "Accesso richiesto." }, 401) };
  }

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
      return { errore: rispostaJson({ ok: false, error: "Sessione non valida." }, 401) };
    }

    const dati = await lookup.json();
    const uid = dati.users?.[0]?.localId || "";
    if (!uid) {
      return { errore: rispostaJson({ ok: false, error: "Sessione non valida." }, 401) };
    }

    return { uid };
  } catch {
    return {
      errore: rispostaJson({ ok: false, error: "Sessione non verificabile." }, 401),
    };
  }
}

async function verificaAdmin(request, env) {
  const utente = await verificaUtente(request, env);
  if (utente.errore) return utente;
  if (utente.profilo?.role !== "admin") {
    return {
      errore: rispostaJson(
        { ok: false, error: "Area riservata agli amministratori." },
        403
      ),
    };
  }
  return utente;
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
// Sincronizzazione chat <-> annunci
// ---------------------------------------------------------------------------
function tokenOspiteWorker() {
  return [...crypto.getRandomValues(new Uint8Array(24))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// Archivia in deletedMessages e toglie dalla chat tutti i messaggi collegati
// a un annuncio eliminato.
async function sincronizzaEliminazioneAnnuncio(
  env,
  listingId,
  listingType,
  deletedBy = "sistema"
) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(String(listingId || ""))) return 0;
  if (
    listingType !== COLLEZIONE_PROPERTIES &&
    listingType !== COLLEZIONE_ROOMMATES
  ) {
    return 0;
  }

  const adesso = new Date();
  const messaggi = await fsQuery(
    env,
    "chatMessages",
    [["listingId", listingId]],
    100
  );
  const writes = [];
  let aggiornati = 0;

  for (const messaggio of messaggi) {
    if (messaggio.deleted === true) continue;
    if (messaggio.listingType && messaggio.listingType !== listingType) continue;

    const dataOriginale = messaggio.createdAt
      ? new Date(messaggio.createdAt)
      : null;

    writes.push({
      update: {
        name: nomeDocumento(env, `deletedMessages/${idCasuale()}`),
        fields: toFields({
          originalId: messaggio.id,
          type: messaggio.type || "user",
          text: messaggio.text || "",
          event: messaggio.event || "",
          listingId: messaggio.listingId || "",
          listingType: messaggio.listingType || "",
          listingTitle: messaggio.listingTitle || "",
          senderId: messaggio.senderId || "",
          senderName: messaggio.senderName || "",
          senderRole: messaggio.senderRole || "user",
          guest: messaggio.guest === true || !messaggio.senderId,
          hasContact: messaggio.hasContact === true,
          originalCreatedAt:
            dataOriginale && !Number.isNaN(dataOriginale.getTime())
              ? dataOriginale
              : null,
          deletedAt: adesso,
          deletedBy,
        }),
      },
      currentDocument: { exists: false },
    });

    writes.push({
      delete: nomeDocumento(env, `chatMessages/${messaggio.id}`),
    });
    writes.push({
      delete: nomeDocumento(env, `chatContacts/${messaggio.id}`),
    });
    writes.push({
      delete: nomeDocumento(env, `chatLinks/${messaggio.id}`),
    });
    writes.push({
      delete: nomeDocumento(env, `chatPins/${messaggio.id}`),
    });
    aggiornati += 1;
  }

  await fsCommit(env, writes);
  return aggiornati;
}

// Controlla i messaggi della chat che puntano a un annuncio non più esistente.
// Gli annunci si leggono una sola volta dalla cache del Worker, non uno per messaggio.
async function sincronizzaChatOrfani(env) {
  let messaggi = [];
  try {
    messaggi = await fsQuery(
      env,
      "chatMessages",
      [["listingId", "", "NOT_EQUAL"]],
      1000
    );
  } catch (errore) {
    console.warn("Filtro messaggi collegati non riuscito:", errore.message);
    messaggi = await fsQuery(env, "chatMessages", [], 1000);
  }

  const cache = await leggiAnnunciCache(env);
  const esistenti = new Set([
    ...cache.properties.map((doc) => `${COLLEZIONE_PROPERTIES}/${doc.id}`),
    ...cache.roommateAds.map((doc) => `${COLLEZIONE_ROOMMATES}/${doc.id}`),
  ]);
  const visti = new Set();
  let aggiornati = 0;

  for (const messaggio of messaggi) {
    if (!messaggio.listingId || messaggio.deleted === true) continue;
    const tipo = messaggio.listingType;
    if (
      tipo !== COLLEZIONE_PROPERTIES &&
      tipo !== COLLEZIONE_ROOMMATES
    ) {
      continue;
    }
    const chiave = `${tipo}/${messaggio.listingId}`;
    if (visti.has(chiave)) continue;
    visti.add(chiave);

    if (esistenti.has(chiave)) continue;

    // La cache potrebbe essere vecchia: controlla il singolo documento prima
    // di dichiarare orfano il messaggio.
    const ancoraPresente = await fsLeggiDocumento(env, chiave);
    if (ancoraPresente) continue;

    aggiornati += await sincronizzaEliminazioneAnnuncio(
      env,
      messaggio.listingId,
      tipo,
      "sistema"
    );
  }

  return aggiornati;
}

// Estrae con AI i dati da un messaggio della chat e pubblica l'annuncio.
async function pubblicaAnnuncioDaChat(env, messageId, senderId, guest) {
  for (const collezione of [COLLEZIONE_PROPERTIES, COLLEZIONE_ROOMMATES]) {
    const trovati = await fsQuery(
      env,
      collezione,
      [["sourceMessageId", messageId]],
      2
    );
    if (trovati.length > 0) {
      return {
        pubblicato: false,
        motivo: "Annuncio già pubblicato",
        listingId: trovati[0].id,
        listingType: collezione,
      };
    }
  }

  const messaggio = await fsLeggiDocumento(env, `chatMessages/${messageId}`);
  if (!messaggio) {
    return { errore: "Messaggio non trovato.", stato: 404 };
  }
  if (
    messaggio.listingId &&
    (messaggio.listingType === COLLEZIONE_PROPERTIES ||
      messaggio.listingType === COLLEZIONE_ROOMMATES)
  ) {
    return {
      pubblicato: false,
      motivo: "Annuncio già pubblicato",
      listingId: messaggio.listingId,
      listingType: messaggio.listingType,
    };
  }

  const testo = String(messaggio.text || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 3000);
  if (!testo) return { pubblicato: false, motivo: "Messaggio vuoto." };

  let draft;
  let modello;
  try {
    const esito = await estraiConAI(env, testo, {
      consentiZonaVuota: true,
      consentiCampiVuoti: true,
    });
    draft = esito.draft;
    modello = esito.modello;
  } catch (erroreAI) {
    // Se l'AI non è disponibile (es. quota giornaliera esaurita), prova con
    // l'estrazione di riserva solo sui messaggi che sembrano annunci chiari.
    console.warn(
      "Estrazione AI da chat non riuscita, uso la conversione di riserva:",
      erroreAI.message
    );
    const fallback = estraiAnnuncioChatDeterministico(testo);
    if (!fallback) {
      return {
        pubblicato: false,
        motivo: "Messaggio non riconosciuto come annuncio.",
        modello: "fallback",
      };
    }
    draft = normalizzaDraft(fallback, {
      consentiZonaVuota: true,
      consentiCampiVuoti: true,
    });
    modello = "fallback";
  }
  const tipo = draft.listingType;
  const testoNorm = normalizzaTesto(testo);
  let prezzo = Number(draft.monthlyPrice) || 0;
  if (!(prezzo > 0) || !numeroNelTesto(prezzo, testo)) {
    // Il prezzo deve essere scritto nel messaggio.
    prezzo = prezzoDaTesto(testo);
  }
  if (
    (tipo !== COLLEZIONE_PROPERTIES && tipo !== COLLEZIONE_ROOMMATES) ||
    !(prezzo > 0)
  ) {
    return {
      pubblicato: false,
      motivo: "Il messaggio non è un annuncio pubblicabile.",
      modello,
    };
  }

  const cerco = draft.roommateType === "cerco";
  const propertyType = propertyTypeDaChat(draft.propertyType, tipo, testoNorm);
  const adesso = new Date();
  // Le zone si ricavano solo dal testo scritto nel messaggio: l'AI non può
  // aggiungerne di non nominate.
  const zones = zoneDaTestoTutte(testo);
  const zone = zones[0] || "";

  // Sottozona solo se scritta nel messaggio.
  const subzoneAI = testoPulito(draft.subzone, 120);
  const viaMatch = testo.match(
    /\b(?:via|viale|piazza|piazzale|vicolo|strada|largo|rotonda|circonvallazione)\s+[A-Za-zÀ-ÿ'’.\-]+(?:\s+[A-Za-zÀ-ÿ'’.\-]+){0,2}/i
  );
  const addressAI = testoPulito(draft.address, 180);
  const subzone = (
    subzoneAI &&
    normalizzaTesto(subzoneAI) !== normalizzaTesto(zone) &&
    testoNorm.includes(normalizzaTesto(subzoneAI))
      ? subzoneAI
      : viaMatch
        ? viaMatch[0].replace(/[.,;:]+$/, "").trim()
        : addressAI &&
            normalizzaTesto(addressAI) !== normalizzaTesto(zone) &&
            testoNorm.includes(normalizzaTesto(addressAI))
          ? addressAI
          : ""
  ).slice(0, 120);

  // Le offerte senza posizione non vengono pubblicate.
  if (!cerco && !zone && !subzone) {
    return {
      pubblicato: false,
      motivo: "L'annuncio non indica una posizione.",
      modello,
    };
  }

  const luogoTitolo = zone || subzone;
  const title = `${propertyType}${
    luogoTitolo ? ` – ${luogoTitolo}` : ""
  }`.slice(0, 100);

  // Spese, deposito e caparra solo se nominati nel messaggio.
  const expensesExcluded = cerco ? null : speseDaTesto(testo);
  const expensesAmount =
    !cerco &&
    expensesExcluded === true &&
    Number(draft.expensesAmount) > 0 &&
    numeroNelTesto(draft.expensesAmount, testo)
      ? numeroPulito(draft.expensesAmount)
      : 0;
  const depositoAI = Number(draft.deposit) || 0;
  const mensilitaDeposito = testo.match(/(\d+(?:[.,]\d+)?)\s*mensilit/i);
  const deposit = cerco
    ? 0
    : depositoAI > 0 &&
        /deposito|cauzion/i.test(testo) &&
        numeroNelTesto(depositoAI, testo)
      ? numeroPulito(depositoAI)
      : /deposito|cauzion/i.test(testo) && mensilitaDeposito
        ? Math.round(numeroIt(mensilitaDeposito[1]) * prezzo * 100) / 100
        : 0;
  const caparraAI = Number(draft.caparra) || 0;
  const caparra =
    caparraAI > 0 &&
    /caparra/i.test(testo) &&
    numeroNelTesto(caparraAI, testo)
      ? numeroPulito(caparraAI)
      : 0;

  const dati = {
    title,
    description: testo.slice(0, 2000),
    monthlyPrice: prezzo,
    expensesExcluded,
    expensesAmount,
    deposit,
    caparra,
    // Data solo se il messaggio parla di una disponibilità o di un mese.
    availableFrom:
      /subito|immediat|gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre|\d{1,2}[\/.-]\d{1,2}/.test(
        testoNorm
      ) && /^\d{4}-\d{2}-\d{2}$/.test(draft.availableFrom || "")
        ? draft.availableFrom
        : "",
    zone,
    zones,
    subzone,
    propertyType,
    genderPreference: genereDaChat(draft.genderPreference, testo),
    occupationPreference: occupazioneDaChat(draft.occupationPreference, testo),
    durationPreference:
      DURATE.includes(draft.durationPreference) &&
      /breve|lungo|termine|periodo|mes[ei]|ann[oi]|semestr/.test(testoNorm)
        ? draft.durationPreference
        : "Indifferente",
    petsAllowed: animaliDaTesto(testo),
    smokersAllowed: fumatoriDaTesto(testo),
    photos: [],
    contactInApp: false,
    ownerId: senderId || "",
    guest,
    source: "chat",
    sourceMessageId: messageId,
    sourceName: "Chat",
  };

  dati.roommateType = cerco ? "cerco" : "offro";
  if (cerco) {
    dati.propertyTypes = [propertyType];
  }

  const listingId = idCasuale();
  const completo = {
    ...dati,
    publicId: generaPublicId(),
    status: "active",
    verified: false,
    reportsCount: 0,
    likes: 0,
    dislikes: 0,
    createdAt: adesso,
    updatedAt: adesso,
  };

  const writes = [
    {
      update: {
        name: nomeDocumento(env, `${tipo}/${listingId}`),
        fields: toFields(completo),
      },
    },
    {
      update: {
        name: nomeDocumento(env, `chatMessages/${messageId}`),
        fields: toFields({
          listingId,
          listingType: tipo,
          listingTitle: completo.title,
        }),
      },
      updateMask: {
        fieldPaths: ["listingId", "listingType", "listingTitle"],
      },
    },
  ];

  let token = "";
  if (guest) {
    token = tokenOspiteWorker();
    writes.push({
      update: {
        name: nomeDocumento(env, `guestListingSecrets/${listingId}`),
        fields: toFields({
          listingId,
          token,
          deleted: false,
          createdAt: adesso,
        }),
      },
    });
  }

  await fsCommit(env, writes);
  await registraModificheCacheAnnunci(
    env,
    [{ tipo, id: listingId, azione: "set", dati: completo }],
    "chat"
  );
  return {
    pubblicato: true,
    listingId,
    listingType: tipo,
    listingTitle: completo.title,
    guest,
    token,
    modello,
  };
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

  // La zona nel testo di ricerca confonde Nominatim (es. "Cirenaica - Massarenti - Scandellara"),
  // quindi si cerca prima solo l'indirizzo; la zona resta un'informazione
  // accessoria per l'annuncio.
  const query = /italia/i.test(pulito)
    ? pulito
    : /bologna/i.test(pulito)
      ? pulito
      : `${pulito}, Italia`;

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
  // Limita la ricerca all'area coperta dalla mappa: Bologna e i comuni
  // della provincia (fino a Cento, Vignola, Pianoro, Medicina, Molinella).
  url.searchParams.set("viewbox", "10.9,44.8,11.75,44.3");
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

// Posizione pubblica di una via con numero civico: usa Nominatim e salva il
// risultato in una cache Firestore (leggibile e scrivibile solo dal Worker).
const cachePosizioniCiviche = new Map();

async function chiavePosizione(testo) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`civico|${testo}`)
  );
  return [...new Uint8Array(hash)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 32);
}

async function posizioneCivico(env, indirizzo) {
  const pulito = String(indirizzo || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
  if (!pulito) return null;

  const chiave = await chiavePosizione(pulito.toLowerCase());
  if (cachePosizioniCiviche.has(chiave)) {
    return cachePosizioniCiviche.get(chiave);
  }

  const percorso = `streetPositions/${chiave}`;
  try {
    const salvato = await fsLeggiDocumento(env, percorso);
    const latSalvata = Number(salvato?.lat);
    const lngSalvata = Number(salvato?.lng);
    if (
      salvato &&
      Number.isFinite(latSalvata) &&
      Number.isFinite(lngSalvata)
    ) {
      const posizione = { lat: latSalvata, lng: lngSalvata };
      if (cachePosizioniCiviche.size >= 500) cachePosizioniCiviche.clear();
      cachePosizioniCiviche.set(chiave, posizione);
      return posizione;
    }
  } catch (errore) {
    console.warn("Cache posizione non leggibile:", errore.message);
  }

  const geo = await geocodifica(pulito, "");
  if (!geo) return null;
  const posizione = { lat: geo.lat, lng: geo.lng };
  if (cachePosizioniCiviche.size >= 500) cachePosizioniCiviche.clear();
  cachePosizioniCiviche.set(chiave, posizione);

  try {
    await fsSalvaDocumento(env, percorso, {
      lat: posizione.lat,
      lng: posizione.lng,
      aggiornatoAt: new Date(),
    });
  } catch (errore) {
    console.warn("Cache posizione non salvata:", errore.message);
  }

  return posizione;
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
  "title": "titolo breve con solo il tipo di alloggio e la zona scritti nel messaggio, senza aggiungere altro",
  "description": "il testo del messaggio, senza aggiungere informazioni",
  "address": "via e numero civico se scritti nel messaggio, altrimenti stringa vuota",
  "zone": una tra "Barca", "Bertalia - Noce", "Beverara", "Birra - Bargellino - Lavino", "Bolognina", "Borgo Panigale", "Casteldebole - Pontelungo", "Cirenaica - Massarenti - Scandellara", "Corticella - Dozza", "Croce Del Biacco - Roveri", "Fossolo - Due Madonne", "Galvani", "Irnerio", "Lungo Savena", "Malpighi", "Marconi", "Murri", "Osservanza - Paderno", "Pontevecchio - Mazzini", "Saffi", "San Donato Nuovo", "San Donato Vecchio", "Santa Viola", "Saragozza - San Luca", "Via Toscana - S. Ruffillo - Monte Donato", "San Pietro in Casale", "Cento", "San Giovanni in Persiceto", "Castelfranco Emilia", "Vignola", "Sasso Marconi", "Pianoro", "Castel San Pietro Terme", "Medicina", "Molinella" oppure "",
  "zones": elenco di una o più zone scelte tra le stesse zone ufficiali; può essere vuoto,
  "subzone": "zona o via più precisa citata nel messaggio, altrimenti stringa vuota",
  "monthlyPrice": numero intero in euro oppure 0,
  "expensesExcluded": true se le spese sono escluse, false se sono incluse, null se il messaggio non parla di spese,
  "expensesAmount": numero in euro oppure 0,
  "deposit": numero in euro oppure 0,
  "caparra": numero in euro oppure 0,
  "availableFrom": "AAAA-MM-GG" oppure "",
  "propertyType": una tra "Camera singola", "Camera singola con bagno privato", "Camera doppia", "Camera doppia con bagno privato", "Intero appartamento" oppure "",
  "genderPreference": "Solo ragazze", "Preferibilmente ragazze", "Indifferente", "Preferibilmente ragazzi" oppure "Solo ragazzi",
  "occupationPreference": "Solo studenti", "Solo lavoratori", "Studenti e lavoratori" oppure "" se non scritto,
  "durationPreference": una tra "Solo breve termine", "Preferenza breve termine", "Indifferente", "Preferenza lungo termine", "Solo lungo termine",
  "petsAllowed": true, false oppure null se non scritto,
  "smokersAllowed": true, false oppure null se non scritto,
  "contactInApp": true oppure false,
  "notes": "eventuali dati mancanti o dubbi, altrimenti stringa vuota"
}
Regole:
- Se il messaggio è una normale conversazione, una domanda, un saluto, un commento o una comunicazione di servizio senza un annuncio chiaro, restituisci listingType "" e spiega il motivo in notes.
- Usa "properties" con roommateType "offro" se il messaggio OFFRE in affitto un appartamento, una casa o un alloggio intero, con un prezzo chiaro.
- Usa "properties" con roommateType "cerco" se il messaggio CERCA una casa o un appartamento, con un budget chiaro.
- Usa "roommateAds" con roommateType "cerco" se qualcuno cerca un posto letto o una camera in condivisione; usa "roommateAds" con roommateType "offro" se qualcuno offre un posto letto o una camera in condivisione.
- Per pubblicare un annuncio servono almeno il tipo di alloggio e un prezzo o budget maggiore di zero scritti nel messaggio. Se manca il prezzo, restituisci listingType "".
- Estrai la via esatta solo se è scritta nel messaggio. Non inventare indirizzi.
- Non inventare nulla: usa solo dati e parole scritte nel messaggio. Se un campo non è scritto, usa 0, "" oppure null come indicato.
- Converti i prezzi in numeri senza simbolo €. Se c'è "spese escluse" o "bollette escluse", imposta expensesExcluded a true e expensesAmount se indicato. Se il messaggio non parla di spese lascia expensesExcluded a null.
- Converti le date in formato AAAA-MM-GG usando come riferimento la "Data di oggi" indicata nel messaggio. Se manca l'anno, usa l'anno prossimo plausibile.
- Non inserire numeri di telefono, email, username o altri contatti personali.
- Se il messaggio è in inglese o in un'altra lingua, estrai comunque i dati.
- Imposta genderPreference a "Solo ragazze" se il testo richiede solo donne, ragazze o studentesse; "Preferibilmente ragazze" se indica una preferenza per donne o ragazze; "Solo ragazzi" se richiede solo uomini, ragazzi o maschi; "Preferibilmente ragazzi" se indica una preferenza per uomini o ragazzi; altrimenti "Indifferente".
- Imposta occupationPreference solo in base a ciò che il messaggio dice su studenti o lavoratori: "Solo studenti" se solo studenti, "Solo lavoratori" se solo lavoratori, "Studenti e lavoratori" se entrambi, "" se non è scritto.
- petsAllowed e smokersAllowed: true solo se il messaggio dice esplicitamente che animali o fumatori sono ammessi, false solo se dice esplicitamente che non sono ammessi, null se non ne parla.
- propertyType: usa "Camera doppia" per posto letto, posto in doppia, posto in bilocale, posto in tripla, camera doppia o matrimoniale; "Camera singola" per camera singola; "Camera singola con bagno privato" o "Camera doppia con bagno privato" solo se il messaggio parla di bagno privato; "Intero appartamento" per appartamento, casa, bilocale, trilocale, monolocale o attico.
- Scegli "zones" tra le 25 zone ufficiali elencate solo se il messaggio nomina chiaramente quella zona o una via o quartiere che le corrisponde (es. "Irnerio" per "zona universitaria", "via Zamboni", "via Irnerio", "piazza Verdi"; "Bolognina" per "Bolognina", "stazione"; "Beverara" per "via della Beverara"; "San Donato Vecchio" per "San Donato", "Fiera", "via del Lavoro"; "San Donato Nuovo" per "San Donato Nuovo", "Pilastro"; "Cirenaica - Massarenti - Scandellara" per "Massarenti", "Sant'Orsola", "via Mazzini", "Cirenaica"; "Murri" per "Murri", "Lunetta Gamberini", "via Nadi"; "Via Toscana - S. Ruffillo - Monte Donato" per "via Cilea", "San Ruffillo", "via dell'Uccellino"; "Pontevecchio - Mazzini" per "Ponte Vecchio", "via Lombardia"; "Saragozza - San Luca" per "Saragozza", "via Zucchi", "via Roncati"; "Saffi" per "Saffi", "via Montenero"; "Osservanza - Paderno" per "San Mamolo", "via di Barbiano"; "Santa Viola" per "Santa Viola", "zona MAST", "via Menganti"; "Casteldebole - Pontelungo" per "via del Triumvirato", "Casteldebole"; "Galvani" per "Santo Stefano", "Strada Maggiore", "Porta Castiglione", "Giardini Margherita"; "Malpighi" per "piazza Malpighi", "via San Felice", "viale Aldini", "centro"; "Marconi" per "via Milazzo", "via don Minzoni", "via Fontanina"). Se il messaggio nomina più zone, mettile tutte in "zones" in ordine di importanza e metti la prima in "zone"; se non ne nomina nessuna, lascia "zones" vuoto e "zone" a "". Se il messaggio cita Bologna in modo generico o una zona non riconducibile a una sola zona, lascia "zones" vuoto e riporta il testo originale della zona in "subzone".
- "caparra" è una somma facoltativa distinta da "deposit" (deposito cauzionale): valorizzala solo se il messaggio nomina una caparra (es. "caparra 500 €", "do una caparra", "caparra disponibile"), altrimenti 0. Non inventarla e non copiare il deposito.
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

function zonaUfficiale(valore) {
  const grezzo = testoPulito(valore, 80);
  if (!grezzo) return "";
  return (
    ZONE.find((z) => z.toLowerCase() === grezzo.toLowerCase()) ||
    ZONE.find((z) => normalizzaTesto(z) === normalizzaTesto(grezzo)) ||
    zonaDaTesto(grezzo) ||
    ""
  );
}

function normalizzaDraft(dati, opzioni = {}) {
  const d = dati && typeof dati === "object" ? dati : {};
  const tipo = d.listingType === "roommateAds" || d.listingType === "properties"
    ? d.listingType
    : "";

  let roommateType = ["offro", "cerco"].includes(d.roommateType)
    ? d.roommateType
    : "";
  if (tipo && !roommateType) roommateType = "offro";

  const zonesRaw = Array.isArray(d.zones)
    ? [...d.zones]
    : typeof d.zones === "string"
      ? d.zones.split(/[,;/|]+|\s+e\s+/i)
      : [];
  zonesRaw.push(d.zone);
  const zonesTrovate = [];
  for (const grezzo of zonesRaw) {
    const trovata = zonaUfficiale(grezzo);
    if (trovata && !zonesTrovate.includes(trovata)) zonesTrovate.push(trovata);
  }
  const zone =
    zonesTrovate[0] || (tipo && !opzioni.consentiZonaVuota ? "Irnerio" : "");
  const zones = zonesTrovate.length ? zonesTrovate : zone ? [zone] : [];

  const propertyTypeRaw = testoPulito(d.propertyType, 60);
  const propertyType =
    TIPOLOGIE.find((t) => t.toLowerCase() === propertyTypeRaw.toLowerCase()) ||
    TIPOLOGIE[0];

  const vuotiAmmessi = opzioni.consentiCampiVuoti === true;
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
    zones,
    subzone: testoPulito(d.subzone, 120),
    monthlyPrice: numeroPulito(d.monthlyPrice),
    expensesExcluded:
      typeof d.expensesExcluded === "boolean"
        ? d.expensesExcluded
        : vuotiAmmessi
          ? null
          : false,
    expensesAmount: numeroPulito(d.expensesAmount),
    deposit: numeroPulito(d.deposit),
    caparra: numeroPulito(d.caparra),
    availableFrom,
    propertyType,
    genderPreference: [
      "Solo ragazze",
      "Preferibilmente ragazze",
      "Solo ragazzi",
      "Preferibilmente ragazzi",
    ].includes(d.genderPreference)
      ? d.genderPreference
      : vuotiAmmessi
        ? ""
        : "Indifferente",
    occupationPreference: [
      "Solo studenti",
      "Solo lavoratori",
      "Studenti e lavoratori",
    ].includes(d.occupationPreference)
      ? d.occupationPreference
      : vuotiAmmessi
        ? ""
        : "Studenti e lavoratori",
    durationPreference:
      DURATE.includes(d.durationPreference) &&
      (!vuotiAmmessi || d.durationPreference !== "Indifferente")
        ? d.durationPreference
        : vuotiAmmessi
          ? ""
          : "Indifferente",
    petsAllowed:
      typeof d.petsAllowed === "boolean"
        ? d.petsAllowed
        : vuotiAmmessi
          ? null
          : false,
    smokersAllowed:
      typeof d.smokersAllowed === "boolean"
        ? d.smokersAllowed
        : vuotiAmmessi
          ? null
          : false,
    contactInApp: d.contactInApp === true,
    notes: testoPulito(d.notes, 300),
  };
}

// Tipologia per un annuncio da chat: accetta la scelta dell'AI solo se il
// messaggio contiene le parole che la giustificano; altrimenti la ricava dal
// testo senza aggiungere nulla.
function propertyTypeDaChat(valore, tipo, testoNorm) {
  const proposto = TIPOLOGIE.includes(valore) ? valore : "";
  if (proposto) {
    const casa = proposto === "Intero appartamento";
    const doppia = /Camera doppia/.test(proposto);
    const bagno = /bagno privato/.test(proposto);
    const okCasa =
      /appartamento|casa|bilocale|trilocale|quadrilocale|monolocale|intero|attico|loft/.test(
        testoNorm
      );
    const okDoppia =
      /doppia|doppio|matrimoniale|posto letto|posto in|tripla/.test(testoNorm);
    const okSingola =
      /singola|singolo|camera|stanza/.test(testoNorm) &&
      !/doppia|doppio|matrimoniale|posto letto|posto in|tripla/.test(testoNorm);
    const okBagno = /bagno privato/.test(testoNorm);
    const ok = casa ? okCasa : doppia ? okDoppia : okSingola;
    if (ok && (!bagno || okBagno)) return proposto;
    if (ok && bagno && !okBagno) {
      return proposto.replace(" con bagno privato", "");
    }
  }
  // Testo completo del messaggio (non troncato) per la scelta di riserva.
  const t = testoNorm;
  const parlaCasa =
    /appartamento|intero|bilocale|trilocale|quadrilocale|monolocale|attico|loft/.test(
      t
    );
  const parlaCamera =
    /posto|camera|stanza|letto|doppia|singola|matrimoniale|tripla/.test(t);
  if (parlaCasa && !parlaCamera) return "Intero appartamento";
  if (/bagno privato/.test(t)) {
    return /doppia|matrimoniale|posto/.test(t)
      ? "Camera doppia con bagno privato"
      : "Camera singola con bagno privato";
  }
  if (/matrimoniale/.test(t) && /uso singolo/.test(t)) return "Camera singola";
  if (/posto letto|posto in|doppia|tripla|matrimoniale/.test(t)) {
    return "Camera doppia";
  }
  if (tipo === COLLEZIONE_PROPERTIES) {
    return /camera|stanza|singola|singolo/.test(t)
      ? "Camera singola"
      : "Intero appartamento";
  }
  return "Camera singola";
}

function genereDaChat(valore, testo) {
  const t = normalizzaTesto(testo);
  const femminile = /ragazz[ae]|donn[ae]|femmin|studentess[ae]/.test(t);
  const maschile = /ragazz[oi]|uomin[oi]|maschi[o]?/.test(t);
  const preferenza = /preferibil|preferirei|meglio/.test(t);
  const soloFemminile =
    (/\bsolo\b|\bsoltanto\b|\bunicamente\b/.test(t) && femminile) ||
    /\bno\s+(?:ragazzi|uomini|maschi)\b/.test(t) ||
    /\bper\s+(?:una\s+|un\s+)?(?:ragazza|ragazze|donna|donne|studentessa|studentesse|femmina)\b/.test(
      t
    );
  const soloMaschile =
    (/\bsolo\b|\bsoltanto\b|\bunicamente\b/.test(t) && maschile) ||
    /\bno\s+(?:ragazze|donne|femmine)\b/.test(t) ||
    /\bper\s+(?:un\s+|una\s+)?(?:ragazzo|ragazzi|uomo|uomini|studente|studenti|maschio)\b/.test(
      t
    );
  if (valore === "Preferibilmente ragazze" && femminile && preferenza) return valore;
  if (valore === "Solo ragazze" && soloFemminile && !preferenza) return valore;
  if (valore === "Preferibilmente ragazzi" && maschile && preferenza) return valore;
  if (valore === "Solo ragazzi" && soloMaschile && !preferenza) return valore;
  return "Indifferente";
}

function occupazioneDaChat(valore, testo) {
  const t = normalizzaTesto(testo);
  const studenti = /student|universitar/.test(t);
  const lavoratori = /lavorator|lavoratric/.test(t);
  if (!studenti && !lavoratori) return "";
  if (valore === "Solo studenti" && studenti && !lavoratori) return valore;
  if (valore === "Solo lavoratori" && lavoratori && !studenti) return valore;
  if (valore === "Studenti e lavoratori" && studenti && lavoratori) return valore;
  if (studenti && lavoratori) return "Studenti e lavoratori";
  return studenti ? "Solo studenti" : "Solo lavoratori";
}

function animaliDaTesto(testo) {
  const t = normalizzaTesto(testo);
  if (!/animal|pet friendly/.test(t)) return null;
  if (
    /no\s+(?:fumatori\s*)?animal|senza animal|animali non ammett|non ammett.*animal|vietat.*animal/.test(
      t
    )
  ) {
    return false;
  }
  if (
    /animali ammessi|animali ok|animali accettat|animali benvenut|accetto animal/.test(
      t
    )
  ) {
    return true;
  }
  return null;
}

function fumatoriDaTesto(testo) {
  const t = normalizzaTesto(testo);
  if (!/fumator|fumo|fumare|fumatric/.test(t)) return null;
  if (/no fumator|non fumator|vietato fumare|senza fumator|fumatori non ammett/.test(t)) {
    return false;
  }
  if (/fumatori ammessi|fumatori ok|fumator.*ammess|fumatric.*ammess/.test(t)) {
    return true;
  }
  return null;
}

// Conversione di riserva per i messaggi della chat, usata solo quando l'AI
// non è disponibile. Riconosce annunci espliciti con alloggio e prezzo.
function estraiAnnuncioChatDeterministico(testoGrezzo) {
  const testo = testoPulito(testoGrezzo, 3000);
  if (!testo) return null;
  const t = normalizzaTesto(testo);
  const tl = testo.toLowerCase();

  // Domande, commenti o conversazioni generiche non sono annunci.
  if (testo.includes("?")) return null;
  if (
    /\b(qualcuno|sapete|consigli|informazioni|come funziona|dove|quando|perche|pago|spendo|costa|mi costa)\b/.test(
      t
    )
  ) {
    return null;
  }

  const haAlloggio =
    /\b(camera|stanza|posto letto|posto in (?:doppia|tripla|bilocale)|appartamento|casa|bilocale|trilocale|monolocale|intero)\b/.test(
      t
    );
  if (!haAlloggio) return null;

  const cercaPosto =
    /\b(?:cerco|cerca|ricerco)\s+(?:(?:un|una|uno|il|la)\s+)?(?:posto letto|posto in (?:doppia|tripla|bilocale)|camera|stanza)\b/.test(
      t
    );
  const cercaCasa =
    /\b(?:cerco|cerca|ricerco)\s+(?:(?:un|una|uno|il|la)\s+)?(?:casa|appartamento|bilocale|trilocale|monolocale|alloggio)\b/.test(
      t
    );

  const prezzo = prezzoDaTesto(tl);
  if (!prezzo) return null;

  const zones = zoneDaTestoTutte(testo);
  const zona = zones[0] || "";
  const viaMatch = testo.match(
    /\b(?:via|viale|piazza|piazzale|vicolo|strada|largo|rotonda|circonvallazione)\s+[A-Za-zÀ-ÿ0-9'’.\-]+(?:\s+[A-Za-zÀ-ÿ0-9'’.\-]+){0,4}/i
  );
  const subzone = viaMatch
    ? viaMatch[0].replace(/[.,;:]+$/, "").trim().slice(0, 120)
    : "";
  const offre =
    /\b(affitto|affittasi|affittare|affittasi|offro|offresi|cedo|cedesi|libero|libera|disponibile|subaffitto)\b/.test(
      t
    );

  let tipo = "";
  let roommateType = "";
  if (cercaPosto) {
    tipo = "roommateAds";
    roommateType = "cerco";
  } else if (cercaCasa) {
    tipo = "properties";
    roommateType = "cerco";
  } else {
    // Un annuncio senza verbo esplicito è accettato solo con una zona o via.
    if (!offre && !zona && !subzone) return null;
    const soloAppartamento =
      /\b(appartamento|casa|bilocale|trilocale|monolocale|intero)\b/.test(t) &&
      !/\b(camera|stanza|posto letto|posto in)\b/.test(t);
    tipo = soloAppartamento ? "properties" : "roommateAds";
    roommateType = "offro";
  }

  let propertyType = "Camera singola";
  if (tipo === "properties") {
    propertyType = "Intero appartamento";
  } else if (/\bbagno privato\b/.test(t)) {
    propertyType = /\b(doppia|matrimoniale)\b/.test(t)
      ? "Camera doppia con bagno privato"
      : "Camera singola con bagno privato";
  } else if (
    /\b(doppia|matrimoniale|posto letto|posto in (?:doppia|tripla|bilocale)|bilocale|tripla)\b/.test(
      t
    )
  ) {
    propertyType = "Camera doppia";
  }

  let expensesExcluded = null;
  if (
    /\b(escluse|esclusi|a parte|non incluse|non inclusi)\b/.test(t) &&
    /\b(spese|bollette|utenze|riscaldamento|condominio)\b/.test(t)
  ) {
    expensesExcluded = true;
  } else if (
    /\b(incluse|inclusi|incluso|comprese|compresi|compreso)\b/.test(t) &&
    /\b(spese|bollette|utenze|riscaldamento|condominio|tutto)\b/.test(t)
  ) {
    expensesExcluded = false;
  }

  const importoScritto =
    "(\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d{2,4}(?:[.,]\\d{1,2})?)";
  const depositoMatch = tl.match(
    new RegExp(
      `(?:deposito(?:\\s+cauzionale)?|cauzione)\\s*(?:di\\s*)?(?:€\\s*|euro\\s*)?${importoScritto}`
    )
  );
  const deposit = depositoMatch ? numeroIt(depositoMatch[1]) : 0;
  const caparraMatch =
    tl.match(
      new RegExp(
        `(?:caparra(?:\\s+disponibile)?)\\s*(?:di\\s*)?(?:€\\s*|euro\\s*)?${importoScritto}`
      )
    ) ||
    tl.match(
      new RegExp(
        `${importoScritto}\\s*(?:€|euro)?\\s*(?:di\\s+)?caparra\\b`
      )
    );
  const caparra = caparraMatch ? numeroIt(caparraMatch[1]) : 0;

  let genderPreference = "Indifferente";
  if (
    /\b(?:preferibilmente|preferirei)\s+(?:ragazze|donne|femmine)\b/.test(t)
  ) {
    genderPreference = "Preferibilmente ragazze";
  } else if (
    /\b(?:preferibilmente|preferirei)\s+(?:ragazzi|uomini|maschi)\b/.test(t)
  ) {
    genderPreference = "Preferibilmente ragazzi";
  } else if (/(solo|per)\s+(?:ragazze|donne|femmine)|solo studentesse/.test(t)) {
    genderPreference = "Solo ragazze";
  } else if (/\b(solo|per)\s+(?:ragazzi|uomini|maschi)\b/.test(t)) {
    genderPreference = "Solo ragazzi";
  }

  const parlaStudenti = /\b(student[ei]|studentess[ae])\b/.test(t);
  const parlaLavoratori = /\b(lavorator[ei]|lavoratric[ei])\b/.test(t);
  let occupationPreference = "Studenti e lavoratori";
  if (parlaStudenti && !parlaLavoratori) {
    occupationPreference = "Solo studenti";
  } else if (parlaLavoratori && !parlaStudenti) {
    occupationPreference = "Solo lavoratori";
  }

  const petsAllowed =
    /\b(animali ammessi|animali ok|animali benvenuti|pet friendly|accetto animali)\b/.test(
      t
    );
  const smokersAllowed =
    /\b(fumatori ammessi|fumatori ok|fumatrici ammesse)\b/.test(t);

  let titoloBase;
  if (tipo === "properties") {
    titoloBase =
      roommateType === "cerco" ? "Cerco casa" : "Appartamento in affitto";
  } else if (roommateType === "cerco") {
    titoloBase = /\bposto letto\b|\bposto in\b/.test(t)
      ? "Cerco posto letto"
      : "Cerco camera";
  } else {
    titoloBase = /\bposto letto\b|\bposto in\b/.test(t)
      ? "Posto letto in affitto"
      : "Camera in affitto";
  }

  return {
    listingType: tipo,
    roommateType,
    title: `${titoloBase}${zona ? ` a ${zona}` : ""}`.slice(0, 100),
    description: testo.slice(0, 2000),
    zone: zona,
    zones,
    subzone,
    monthlyPrice: prezzo,
    expensesExcluded: roommateType === "cerco" ? null : expensesExcluded,
    expensesAmount: 0,
    deposit: roommateType === "cerco" ? 0 : deposit,
    caparra,
    availableFrom: "",
    propertyType,
    genderPreference,
    occupationPreference,
    durationPreference: "Indifferente",
    petsAllowed,
    smokersAllowed,
    contactInApp: false,
    notes: "conversione di riserva senza AI",
  };
}

// ---------------------------------------------------------------------------
// Provider AI esterni configurabili dalla dashboard (Google Gemini, Groq).
// Le credenziali vengono lette da Firestore (settings/ai) e messe in cache
// per un minuto per non rallentare ogni richiesta.
// ---------------------------------------------------------------------------
let cacheImpostazioniAI = { ts: 0, dati: null };

async function caricaImpostazioniAI(env, forza = false) {
  const adesso = Date.now();
  if (!forza && cacheImpostazioniAI.dati && adesso - cacheImpostazioniAI.ts < 60000) {
    return cacheImpostazioniAI.dati;
  }
  try {
    const dati = await fsLeggiDocumento(env, "settings/ai");
    cacheImpostazioniAI = { ts: adesso, dati: dati || {} };
    return cacheImpostazioniAI.dati;
  } catch (errore) {
    console.warn("Lettura impostazioni AI non riuscita:", errore.message);
    return {};
  }
}

function configProviderAI(impostazioni, nome, modelloDefault) {
  const grezzo = impostazioni?.[nome];
  const c = grezzo && typeof grezzo === "object" ? grezzo : {};
  const apiKey = String(c.apiKey || "").trim();
  return {
    // Una chiave API salvata rende il provider una riserva automatica.
    abilitato: Boolean(apiKey),
    apiKey,
    modello: String(c.model || modelloDefault).trim() || modelloDefault,
  };
}

// ---------------------------------------------------------------------------
// Consumi e limiti giornalieri dell'AI (azzerati alle 00:00 UTC)
// ---------------------------------------------------------------------------
const AI_USAGE_PREFIX = "aiUsage";
const QUOTA_NEURONI_CLOUDFLARE = 10000;
const RESET_QUOTA_AI = "00:00 UTC";
const PROVIDER_AI = ["cloudflare", "gemini", "groq"];
const LIMITI_AI_DEFAULT = { cloudflare: 0, gemini: 0, groq: 0 };

let cacheUsoAI = { ts: 0, giorno: "", dati: null };

function numeroLimiteAI(valore) {
  const n = Math.floor(Number(valore));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function limitiAI(impostazioni) {
  const grezzi =
    impostazioni?.limiti && typeof impostazioni.limiti === "object"
      ? impostazioni.limiti
      : {};
  const limiti = {};
  for (const nome of PROVIDER_AI) {
    limiti[nome] = numeroLimiteAI(grezzi[nome] ?? LIMITI_AI_DEFAULT[nome]);
  }
  return limiti;
}

function usoAIBase(giorno = oggiIso()) {
  return {
    giorno,
    cloudflare: {
      chiamate: 0,
      token: 0,
      errori: 0,
      esaurito: false,
      esauritoAt: "",
      ultimoErrore: "",
    },
    gemini: { chiamate: 0, token: 0, errori: 0 },
    groq: { chiamate: 0, token: 0, errori: 0 },
    sostituzioni: 0,
    aggiornatoAt: "",
  };
}

function normalizzaUsoAI(dati, giorno) {
  const base = usoAIBase(giorno);
  const sorgente = dati && typeof dati === "object" ? dati : {};
  for (const nome of PROVIDER_AI) {
    const voce =
      sorgente[nome] && typeof sorgente[nome] === "object" ? sorgente[nome] : {};
    base[nome] = {
      ...base[nome],
      chiamate: Math.max(0, Math.floor(Number(voce.chiamate) || 0)),
      token: Math.max(0, Math.floor(Number(voce.token) || 0)),
      errori: Math.max(0, Math.floor(Number(voce.errori) || 0)),
    };
    if (nome === "cloudflare") {
      base.cloudflare.esaurito = voce.esaurito === true;
      base.cloudflare.esauritoAt = String(voce.esauritoAt || "");
      base.cloudflare.ultimoErrore = String(voce.ultimoErrore || "").slice(0, 200);
    }
  }
  base.sostituzioni = Math.max(0, Math.floor(Number(sorgente.sostituzioni) || 0));
  base.aggiornatoAt = String(sorgente.aggiornatoAt || "");
  return base;
}

async function caricaUsoAI(env, forza = false) {
  const giorno = oggiIso();
  const adesso = Date.now();
  if (
    !forza &&
    cacheUsoAI.dati &&
    cacheUsoAI.giorno === giorno &&
    adesso - cacheUsoAI.ts < 30000
  ) {
    return cacheUsoAI.dati;
  }
  let salvato = null;
  try {
    salvato = await fsLeggiDocumento(env, `${AI_USAGE_PREFIX}/${giorno}`);
  } catch (errore) {
    console.warn("Consumi AI non letti:", errore.message);
    if (cacheUsoAI.dati && cacheUsoAI.giorno === giorno) return cacheUsoAI.dati;
  }
  const dati = normalizzaUsoAI(salvato, giorno);
  cacheUsoAI = { ts: adesso, giorno, dati };
  return dati;
}

async function registraUsoAI(env, provider, evento = {}) {
  try {
    const giorno = oggiIso();
    const uso = await caricaUsoAI(env);
    const voce = uso[provider];
    if (!voce) return;
    voce.chiamate += 1;
    voce.token += Math.max(0, Math.round(Number(evento.token) || 0));
    if (evento.errore) voce.errori += 1;
    if (provider === "cloudflare" && evento.esaurito) {
      voce.esaurito = true;
      voce.esauritoAt = new Date().toISOString();
      voce.ultimoErrore = String(evento.messaggio || "").slice(0, 200);
    }
    if (evento.sostituzione) {
      uso.sostituzioni = Number(uso.sostituzioni || 0) + 1;
    }
    uso.aggiornatoAt = new Date().toISOString();
    cacheUsoAI = { ts: Date.now(), giorno, dati: uso };
    await fsSalvaDocumento(env, `${AI_USAGE_PREFIX}/${giorno}`, uso);
  } catch (errore) {
    console.warn("Consumi AI non salvati:", errore.message);
  }
}

function contaTokenAI(usage, testi = []) {
  const diretto = Number(
    usage?.total_tokens ??
      usage?.totalTokens ??
      usage?.totalTokenCount ??
      usage?.total_token_count
  );
  if (Number.isFinite(diretto) && diretto > 0) return Math.round(diretto);
  const prompt = Number(usage?.prompt_tokens ?? usage?.promptTokens);
  const completion = Number(
    usage?.completion_tokens ?? usage?.completionTokens
  );
  if (Number.isFinite(prompt) && Number.isFinite(completion)) {
    return Math.round(prompt + completion);
  }
  const caratteri = testi.reduce(
    (totale, testo) => totale + String(testo || "").length,
    0
  );
  return Math.ceil(caratteri / 4);
}

function limiteRaggiuntoAI(voce, limite) {
  const massimo = Number(limite) || 0;
  return massimo > 0 && Number(voce?.chiamate || 0) >= massimo;
}

async function chiamaGemini(config, systemPrompt, userContent, opzioni = {}) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    config.modello
  )}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
  const body = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents: [{ role: "user", parts: [{ text: userContent }] }],
    generationConfig: {
      temperature: 0.1,
      maxOutputTokens: Number(opzioni.maxTokens || 1200),
    },
  };
  const risposta = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!risposta.ok) {
    const testo = await risposta.text();
    throw new Error(`Gemini ha risposto ${risposta.status}: ${testo.slice(0, 200)}`);
  }
  const dati = await risposta.json();
  const parti = dati?.candidates?.[0]?.content?.parts || [];
  const testo = parti.map((p) => p?.text || "").join("").trim();
  if (!testo) throw new Error("Gemini non ha restituito testo.");
  return {
    testo,
    token: contaTokenAI(dati?.usageMetadata, [systemPrompt, userContent, testo]),
  };
}

async function chiamaGroq(config, systemPrompt, userContent, opzioni = {}) {
  const body = {
    model: config.modello,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userContent },
    ],
    temperature: 0.1,
    max_tokens: Number(opzioni.maxTokens || 1200),
  };
  const risposta = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify(body),
  });
  if (!risposta.ok) {
    const testo = await risposta.text();
    throw new Error(`Groq ha risposto ${risposta.status}: ${testo.slice(0, 200)}`);
  }
  const dati = await risposta.json();
  const testo = String(
    dati?.choices?.[0]?.message?.content ?? dati?.choices?.[0]?.text ?? ""
  ).trim();
  if (!testo) throw new Error("Groq non ha restituito testo.");
  return {
    testo,
    token: contaTokenAI(dati?.usage, [systemPrompt, userContent, testo]),
  };
}

// Prova i provider in ordine: Cloudflare Workers AI, Google Gemini, Groq.
// Se Cloudflare esaurisce la quota o raggiunge il limite giornaliero, le
// riserve con chiave API si attivano da sole e restano in uso fino al giorno
// successivo (00:00 UTC). Se una riserva non risponde, si passa all'altra.
async function estraiTestoAI(env, systemPrompt, userContent, opzioni = {}) {
  const errori = [];
  const impostazioni = await caricaImpostazioniAI(env);
  const uso = await caricaUsoAI(env);
  const limiti = limitiAI(impostazioni);
  let cloudflareNonDisponibile = Boolean(uso.cloudflare?.esaurito);

  if (!env.AI) {
    cloudflareNonDisponibile = true;
  } else if (uso.cloudflare?.esaurito) {
    // Quota già esaurita oggi: si usano direttamente le riserve.
  } else if (limiteRaggiuntoAI(uso.cloudflare, limiti.cloudflare)) {
    errori.push(`Cloudflare: limite giornaliero raggiunto (${limiti.cloudflare})`);
    cloudflareNonDisponibile = true;
  } else {
    for (const modello of MODELLI_AI) {
      try {
        const risultato = await env.AI.run(modello, {
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userContent },
          ],
          temperature: 0.1,
          max_tokens: Number(opzioni.maxTokens || 900),
        });
        const contenuto =
          risultato?.response ??
          risultato?.choices?.[0]?.message?.content ??
          risultato;
        const testo =
          typeof contenuto === "string"
            ? contenuto.trim()
            : String(contenuto || "").trim();
        if (testo) {
          const token = contaTokenAI(risultato?.usage, [
            systemPrompt,
            userContent,
            testo,
          ]);
          await registraUsoAI(env, "cloudflare", { token });
          return { testo, modello: `cloudflare/${modello}` };
        }
        errori.push(`${modello}: risposta vuota`);
        await registraUsoAI(env, "cloudflare", { errore: true });
      } catch (errore) {
        const messaggio = String(errore?.message || errore || "");
        errori.push(`${modello}: ${messaggio}`);
        console.warn(`Modello ${modello} non disponibile:`, messaggio);
        const quotaEsaurita = /free allocation|4006|quota|neurons/i.test(
          messaggio
        );
        await registraUsoAI(env, "cloudflare", {
          errore: true,
          esaurito: quotaEsaurita,
          messaggio,
        });
        if (quotaEsaurita) {
          cloudflareNonDisponibile = true;
          break;
        }
      }
    }
    if (errori.length > 0) cloudflareNonDisponibile = true;
  }

  const riserve = [
    ["gemini", "gemini-3.1-flash-lite", chiamaGemini],
    ["groq", "openai/gpt-oss-120b", chiamaGroq],
  ];
  for (const [nome, modelloDefault, chiama] of riserve) {
    const config = configProviderAI(impostazioni, nome, modelloDefault);
    if (!config.abilitato || !config.apiKey) continue;
    if (limiteRaggiuntoAI(uso[nome], limiti[nome])) {
      errori.push(`${nome}: limite giornaliero raggiunto (${limiti[nome]})`);
      continue;
    }
    try {
      const esito = await chiama(
        config,
        systemPrompt,
        userContent,
        opzioni
      );
      if (esito?.testo) {
        await registraUsoAI(env, nome, {
          token: esito.token,
          sostituzione: cloudflareNonDisponibile,
        });
        return { testo: esito.testo, modello: `${nome}/${config.modello}` };
      }
      errori.push(`${nome}: risposta vuota`);
      await registraUsoAI(env, nome, { errore: true });
    } catch (errore) {
      const messaggio = String(errore?.message || errore || "");
      errori.push(`${nome}: ${messaggio}`);
      console.warn(`${nome} non disponibile:`, messaggio);
      await registraUsoAI(env, nome, { errore: true });
    }
  }

  throw new Error(errori.join(" | ") || "Nessun provider AI disponibile.");
}

async function estraiConAI(env, testo, opzioni = {}) {
  const contenutoUtente = `${testo}\n\nData di oggi: ${oggiIso()}.`;
  const { testo: risposta, modello } = await estraiTestoAI(
    env,
    SYSTEM_PROMPT,
    contenutoUtente,
    { maxTokens: 900 }
  );
  const parsed = typeof risposta === "string" ? estraiJson(risposta) : risposta;
  if (parsed && typeof parsed === "object") {
    return { draft: normalizzaDraft(parsed, opzioni), modello };
  }
  throw new Error("Risposta AI non valida.");
}

// ---------------------------------------------------------------------------
// Import automatico degli annunci dal foglio Google Excel
// ---------------------------------------------------------------------------
const SPREADSHEET_ID = "1fNhTLU6x6qS8ts8GwhZZLNxOFusxG0xC";
const COLLEZIONE_PROPERTIES = "properties";
const COLLEZIONE_ROOMMATES = "roommateAds";
const STATO_EXCEL_DOC = "excelImport/stato";
const SCADUTI_EXCEL_DOC = "excelImport/scaduti";
const MESI_VALIDITA_EXCEL = 3;
// Pulizia automatica quando la memoria stimata degli annunci supera la soglia.
const MEMORIA_LIMITE_BYTES_DEFAULT = 1024 * 1024 * 1024; // 1 GiB
const MEMORIA_SOGLIA = 0.7;
const MEMORIA_OBIETTIVO = 0.6;

const oggiIso = () => new Date().toISOString().slice(0, 10);

const EXCEL_SYSTEM_PROMPT = `Sei un assistente che converte righe di un foglio Excel di annunci immobiliari di Bologna in annunci JSON.
Ricevi un elenco di righe numerate (RIGA n). Restituisci SOLO un array JSON valido, senza testo prima o dopo e senza markdown, con un oggetto per ogni riga nello stesso ordine.
Ogni oggetto deve avere le chiavi:
{
  "n": numero della riga,
  "listingType": "properties" oppure "roommateAds",
  "roommateType": "offro" oppure "cerco" oppure "",
  "title": "solo tipo e zona scritti nella riga, senza aggiungere altro",
  "description": "solo il riassunto e i requisiti scritti nella riga, senza aggiungere informazioni",
  "zone": la prima zona di "zones" oppure "",
  "zones": elenco di una o più zone tra "Barca", "Bertalia - Noce", "Beverara", "Birra - Bargellino - Lavino", "Bolognina", "Borgo Panigale", "Casteldebole - Pontelungo", "Cirenaica - Massarenti - Scandellara", "Corticella - Dozza", "Croce Del Biacco - Roveri", "Fossolo - Due Madonne", "Galvani", "Irnerio", "Lungo Savena", "Malpighi", "Marconi", "Murri", "Osservanza - Paderno", "Pontevecchio - Mazzini", "Saffi", "San Donato Nuovo", "San Donato Vecchio", "Santa Viola", "Saragozza - San Luca", "Via Toscana - S. Ruffillo - Monte Donato", "San Pietro in Casale", "Cento", "San Giovanni in Persiceto", "Castelfranco Emilia", "Vignola", "Sasso Marconi", "Pianoro", "Castel San Pietro Terme", "Medicina", "Molinella" oppure elenco vuoto,
  "subzone": "la Via scritta nella riga, altrimenti la zona",
  "monthlyPrice": numero intero o decimale in euro SOLO se il prezzo è scritto nella riga; 0 se manca o dice "non indicato",
  "expensesExcluded": true se la riga dice che le spese sono escluse, false se dice che sono incluse, "" se la riga non parla di spese,
  "expensesAmount": numero in euro SOLO se scritto, altrimenti 0,
  "deposit": numero in euro SOLO se scritto, altrimenti 0,
  "caparra": numero in euro SOLO se scritto nella riga, altrimenti 0,
  "availableFrom": "AAAA-MM-GG" se la riga indica la disponibilità; "" se manca o dice "non indicato",
  "propertyType": una tra "Camera singola", "Camera singola con bagno privato", "Camera doppia", "Camera doppia con bagno privato", "Intero appartamento",
  "genderPreference": "Solo ragazze", "Preferibilmente ragazze", "Solo ragazzi" o "Preferibilmente ragazzi" solo se scritto nella riga, altrimenti "",
  "occupationPreference": "Solo studenti", "Solo lavoratori" o "Studenti e lavoratori" solo se scritto nella riga, altrimenti "",
  "durationPreference": una tra "Solo breve termine", "Preferenza breve termine", "Indifferente", "Preferenza lungo termine", "Solo lungo termine" oppure "" se non scritto,
  "petsAllowed": true se scritto che sono ammessi, false se scritto che non sono ammessi, "" se non scritto,
  "smokersAllowed": true se scritto che sono ammessi, false se scritto "no fumatori", "" se non scritto,
  "notes": "eventuali dubbi, altrimenti stringa vuota"
}
Regole:
- Non inventare informazioni che non sono scritte nella riga. Se un dato manca, lascialo vuoto ("" oppure 0) senza fare supposizioni.
- Non aggiungere metri quadri, piano, arredamento, servizi, distanze, numero di stanze o altri dettagli non presenti nella riga. Non scrivere "spese incluse" se non è scritto.
- title: usa solo il tipo e la zona scritti nella riga. description: usa solo il riassunto e i requisiti scritti nella riga, senza aggiungere nulla.
- Se la riga riporta le colonne Sezione, Offro/Cerco, Tipologia alloggio, Zona, Via, Genere, Occupazione, Deposito, Caparra, Animali ammessi, Fumatori ammessi, usa quei valori come fonte principale.
- listingType: se Sezione contiene "Cerca Coinquilini" usa "roommateAds"; se contiene "Cerca Casa" usa "properties". roommateType: usa "cerco" se Offro/Cerco dice "Cerco", altrimenti "offro" (vale sia per "properties" sia per "roommateAds").
- Usa "roommateAds" con roommateType "offro" per posti letto, posti in doppia, posti in bilocale, posti in tripla.
- Usa "properties" per camere singole, matrimoniali uso singolo, singole in subentro, camere uso singola, appartamenti interi.
- propertyType: usa la colonna Tipologia alloggio se è una di "Camera singola", "Camera singola con bagno privato", "Camera doppia", "Camera doppia con bagno privato", "Intero appartamento"; altrimenti "Camera doppia" per posti letto o posti in doppia, "Camera singola" per singole, matrimoniali uso singolo e singole in subentro, "Intero appartamento" per appartamenti interi, bilocali, trilocali, quadrilocali, monolocali e attici; "posto in bilocale" e "posto in trilocale" sono "Camera doppia".
- Genere: usa la colonna Genere ("Solo ragazze", "Preferibilmente ragazze", "Solo ragazzi", "Preferibilmente ragazzi"; "tutti" o "non indicato" significano ""). Occupazione: usa la colonna Occupazione se compilata. Deposito: usa il numero della colonna Deposito, 0 se "non indicato". Caparra: usa il numero della colonna Caparra o il testo della riga (es. "caparra 500", "caparra disponibile"), 0 se manca o dice "non indicato"; la caparra è distinta dal deposito cauzionale, non copiare il deposito in caparra e non inventare. Animali/Fumatori: usa Sì/No nelle colonne Animali ammessi e Fumatori ammessi.
- Prezzo: converti in numero senza simbolo € solo il prezzo scritto; se manca o dice "non indicato" scrivi 0. Non stimare né inventare prezzi. "a testa" o "a posto" è il prezzo per persona. "spese escluse", "bollette escluse", "utenze escluse" significano expensesExcluded true con expensesAmount 0 se non indicato; "condominio incluso", "tutto incluso", "spese incluse" significano expensesExcluded false; se la riga non parla di spese, condominio, bollette o utenze lascia expensesExcluded "" e expensesAmount 0. Se c'è un importo separato per spese o condominio, mettilo in expensesAmount e imposta expensesExcluded true.
- Disponibilità: converti in AAAA-MM-GG se la riga indica una data di disponibilità, usando la data di oggi indicata nel messaggio ("subito" = data di oggi; "gennaio" = 1 gennaio; "metà gennaio" = 15 gennaio; "1 febbraio" = 1 febbraio dell'anno prossimo se la data è già passata). Se manca o dice "non indicato" lascia availableFrom vuoto (""): non usare la data di oggi. Se la riga indica solo una scadenza o un periodo senza una data di inizio chiara (es. "fino a marzo"), lascia availableFrom vuoto.
- Requisiti: "solo donne", "studentesse", "ragazza" significano genderPreference "Solo ragazze"; "preferibilmente donne/ragazze" significa "Preferibilmente ragazze"; "solo maschi", "ragazzi" significano "Solo ragazzi"; "preferibilmente uomini/ragazzi" significa "Preferibilmente ragazzi"; se non è scritto lascia genderPreference "". "studenti" o "studentesse" significano occupationPreference "Solo studenti"; "lavoratori" o "lavoratrici" "Solo lavoratori"; entrambi "Studenti e lavoratori"; se non è scritto lascia occupationPreference "". "no fumatori" significa smokersAllowed false, fumatori ammessi solo se scritto esplicitamente, altrimenti ""; animali ammessi solo se scritto esplicitamente, "no animali" significa false, altrimenti "". durationPreference solo se la riga indica una durata, altrimenti "".
- zones: scegli una o più delle 25 zone ufficiali SOLO se la riga nomina chiaramente quelle zone, una via o un quartiere che le corrisponde (es. "Irnerio" per "via Zamboni", "zona universitaria", "via Irnerio", "Piazza Verdi"; "Bolognina" per "Bolognina", "stazione", "via della Liberazione"; "Beverara" per "via della Beverara"; "San Donato Vecchio" per "San Donato", "Fiera", "via del Lavoro"; "San Donato Nuovo" per "San Donato Nuovo", "Pilastro"; "Cirenaica - Massarenti - Scandellara" per "Massarenti", "Sant'Orsola", "via Mazzini"; "Murri" per "Murri", "Lunetta Gamberini", "via Nadi"; "Via Toscana - S. Ruffillo - Monte Donato" per "via Cilea", "San Ruffillo", "via dell'Uccellino"; "Pontevecchio - Mazzini" per "Ponte Vecchio", "via Lombardia"; "Saragozza - San Luca" per "Saragozza", "via Zucchi", "via Roncati"; "Saffi" per "Saffi", "via Montenero"; "Osservanza - Paderno" per "San Mamolo", "via di Barbiano"; "Santa Viola" per "Santa Viola", "zona MAST", "via Menganti"; "Casteldebole - Pontelungo" per "via del Triumvirato"; "Galvani" per "Santo Stefano", "Strada Maggiore", "Porta Castiglione"; "Malpighi" per "piazza Malpighi", "via San Felice", "viale Aldini", "centro"; "Marconi" per "via Milazzo", "via don Minzoni", "via Fontanina"). Se la riga nomina più zone, inseriscile tutte in "zones" in ordine e metti la prima in "zone". Se la riga cita una zona di Bologna non riconducibile a una di queste 25 zone o è troppo generica, lascia "zones" vuoto e riporta il testo originale della zona in "subzone".
- subzone: riporta la via e la zona scritte nella riga, senza inventare.
- Non inserire numeri di telefono, email, username o altri contatti personali.
- Se una riga non contiene un annuncio immobiliare, restituisci comunque l'oggetto con listingType "" e il motivo in notes.`;

// ---------------------------------------------------------------------------
// Firestore REST con il token del proprietario del progetto (solo Worker)
// ---------------------------------------------------------------------------
let cacheTokenFirestore = null;

async function tokenFirestore(env) {
  const refresh = env.FIREBASE_REFRESH_TOKEN;
  const clientId = env.FIREBASE_CLIENT_ID;
  const clientSecret = env.FIREBASE_CLIENT_SECRET;

  if (!refresh || !clientId || !clientSecret) {
    throw new Error("Credenziali Firestore non configurate sul Worker.");
  }

  const adesso = Date.now();
  if (cacheTokenFirestore && cacheTokenFirestore.scade > adesso + 60000) {
    return cacheTokenFirestore.token;
  }

  const risposta = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refresh,
      grant_type: "refresh_token",
    }),
  });

  if (!risposta.ok) {
    throw new Error(`Token Firestore rifiutato (${risposta.status}).`);
  }

  const dati = await risposta.json();
  cacheTokenFirestore = {
    token: dati.access_token,
    scade: adesso + (dati.expires_in || 3600) * 1000,
  };
  return cacheTokenFirestore.token;
}

function toValue(value) {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    return Number.isInteger(value)
      ? { integerValue: String(value) }
      : { doubleValue: value };
  }
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map(toValue) } };
  }
  const fields = {};
  for (const [key, val] of Object.entries(value)) {
    if (val !== undefined) fields[key] = toValue(val);
  }
  return { mapValue: { fields } };
}

function toFields(object) {
  const fields = {};
  for (const [key, value] of Object.entries(object)) {
    if (value !== undefined) fields[key] = toValue(value);
  }
  return fields;
}

function fromValue(value) {
  if (!value) return null;
  if ("nullValue" in value) return null;
  if ("stringValue" in value) return value.stringValue;
  if ("booleanValue" in value) return value.booleanValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return Number(value.doubleValue);
  if ("timestampValue" in value) return value.timestampValue;
  if ("arrayValue" in value) return (value.arrayValue.values || []).map(fromValue);
  if ("mapValue" in value) return fromFields(value.mapValue.fields || {});
  return null;
}

function fromFields(fields) {
  const object = {};
  for (const [key, value] of Object.entries(fields || {})) {
    object[key] = fromValue(value);
  }
  return object;
}

function nomeDocumento(env, path) {
  return `projects/${PROJECT_ID}/databases/(default)/documents/${path}`;
}

const D1_TIPI_ANNUNCI = [COLLEZIONE_PROPERTIES, COLLEZIONE_ROOMMATES];

function d1Db(env) {
  if (!env?.ANNUNCI_DB) {
    throw new Error("Database annunci D1 non configurato.");
  }
  return env.ANNUNCI_DB;
}

function percorsoDaNome(nome) {
  const testo = String(nome || "");
  const indice = testo.indexOf("/documents/");
  return indice >= 0 ? testo.slice(indice + "/documents/".length) : "";
}

function tipoAnnuncioDaPath(path) {
  const m = /^(properties|roommateAds)\/([^/]+)$/.exec(path);
  return m ? { tipo: m[1], id: m[2] } : null;
}

function segretoDaPath(path) {
  const m = /^guestListingSecrets\/([^/]+)$/.exec(path);
  return m ? m[1] : null;
}

async function d1LeggiAnnuncio(env, tipo, id) {
  const riga = await d1Db(env)
    .prepare("SELECT dati FROM annunci WHERE tipo = ? AND id = ?")
    .bind(tipo, id)
    .first();
  if (!riga) return null;
  try {
    const dati = JSON.parse(riga.dati);
    return dati && typeof dati === "object" ? dati : null;
  } catch {
    return null;
  }
}

async function d1SalvaAnnuncio(env, tipo, id, campi, maschera = null) {
  let dati = campi && typeof campi === "object" ? { ...campi } : {};
  if (maschera && Array.isArray(maschera)) {
    const esistente = (await d1LeggiAnnuncio(env, tipo, id)) || {};
    const aggiornato = { ...esistente };
    for (const campo of maschera) {
      if (campo in dati) aggiornato[campo] = dati[campo];
    }
    dati = aggiornato;
  }
  delete dati.id;
  await d1Db(env)
    .prepare(
      "INSERT INTO annunci (tipo, id, dati, aggiornato_at) VALUES (?, ?, ?, ?) " +
        "ON CONFLICT(tipo, id) DO UPDATE SET dati = excluded.dati, aggiornato_at = excluded.aggiornato_at"
    )
    .bind(tipo, id, JSON.stringify(dati), Date.now())
    .run();
  return dati;
}

async function d1EliminaAnnuncio(env, tipo, id) {
  await d1Db(env)
    .prepare("DELETE FROM annunci WHERE tipo = ? AND id = ?")
    .bind(tipo, id)
    .run();
}

async function d1TuttiAnnunci(env, tipo) {
  const risultato = await d1Db(env)
    .prepare("SELECT id, dati FROM annunci WHERE tipo = ? ORDER BY aggiornato_at DESC")
    .bind(tipo)
    .all();
  const lista = [];
  for (const riga of risultato?.results || []) {
    try {
      const dati = JSON.parse(riga.dati);
      if (dati && typeof dati === "object") {
        lista.push({ ...dati, id: riga.id });
      }
    } catch {
      // riga non valida: si ignora
    }
  }
  return lista;
}

async function d1LeggiSegreto(env, id) {
  const riga = await d1Db(env)
    .prepare("SELECT dati FROM segreti_ospiti WHERE id = ?")
    .bind(id)
    .first();
  if (!riga) return null;
  try {
    return JSON.parse(riga.dati);
  } catch {
    return null;
  }
}

async function d1SalvaSegreto(env, id, dati) {
  await d1Db(env)
    .prepare(
      "INSERT INTO segreti_ospiti (id, dati, aggiornato_at) VALUES (?, ?, ?) " +
        "ON CONFLICT(id) DO UPDATE SET dati = excluded.dati, aggiornato_at = excluded.aggiornato_at"
    )
    .bind(id, JSON.stringify(dati || {}), Date.now())
    .run();
}

async function d1EliminaSegreto(env, id) {
  await d1Db(env)
    .prepare("DELETE FROM segreti_ospiti WHERE id = ?")
    .bind(id)
    .run();
}

function annunciDaD1ConFiltri(lista, filtri, massimo = 500) {
  let risultato = lista;
  for (const filtro of filtri || []) {
    const [campo, valore, operatore = "EQUAL"] = filtro;
    risultato = risultato.filter((doc) => {
      const attuale = doc[campo];
      switch (operatore) {
        case "EQUAL":
        case "==":
          return attuale === valore;
        case "NOT_EQUAL":
        case "!=":
          return attuale !== valore;
        case "IN":
          return Array.isArray(valore) && valore.includes(attuale);
        case "ARRAY_CONTAINS":
          return Array.isArray(attuale) && attuale.includes(valore);
        case "GREATER_THAN":
          return attuale > valore;
        case "GREATER_THAN_OR_EQUAL":
          return attuale >= valore;
        case "LESS_THAN":
          return attuale < valore;
        case "LESS_THAN_OR_EQUAL":
          return attuale <= valore;
        default:
          return true;
      }
    });
  }
  return risultato.slice(0, massimo);
}

async function annunciDaD1ConFiltriAsync(env, tipo, filtri, massimo = 500) {
  const lista = await d1TuttiAnnunci(env, tipo);
  return annunciDaD1ConFiltri(lista, filtri, massimo);
}

async function fsQuery(env, collectionId, filtri = [], massimo = 500) {
  if (D1_TIPI_ANNUNCI.includes(collectionId)) {
    return annunciDaD1ConFiltriAsync(env, collectionId, filtri, massimo);
  }

  const token = await tokenFirestore(env);
  const structuredQuery = {
    from: [{ collectionId }],
    limit: massimo,
  };

  if (filtri.length > 0) {
    structuredQuery.where = {
      compositeFilter: {
        op: "AND",
        filters: filtri.map(([campo, valore, operatore = "EQUAL"]) => ({
          fieldFilter: {
            field: { fieldPath: campo },
            op: operatore,
            value: toValue(valore),
          },
        })),
      },
    };
  }

  const risposta = await fetch(`${FIRESTORE_BASE}:runQuery`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ structuredQuery }),
  });

  if (!risposta.ok) {
    throw new Error(`Firestore runQuery ha risposto ${risposta.status}.`);
  }

  const righe = await risposta.json();
  return (Array.isArray(righe) ? righe : [])
    .filter((riga) => riga.document)
    .map((riga) => ({
      id: riga.document.name.split("/").pop(),
      ...fromFields(riga.document.fields || {}),
    }));
}

async function fsCommit(env, writes) {
  if (writes.length === 0) return;

  const scrittureFirestore = [];
  for (const write of writes) {
    const path = write.update
      ? percorsoDaNome(write.update.name)
      : write.delete
        ? percorsoDaNome(write.delete)
        : "";
    const annuncio = tipoAnnuncioDaPath(path);
    if (annuncio) {
      if (write.delete) {
        await d1EliminaAnnuncio(env, annuncio.tipo, annuncio.id);
      } else {
        const campi = fromFields(write.update.fields || {});
        const maschera = write.updateMask?.fieldPaths || null;
        await d1SalvaAnnuncio(env, annuncio.tipo, annuncio.id, campi, maschera);
      }
      continue;
    }

    const segretoId = segretoDaPath(path);
    if (segretoId) {
      if (write.delete) {
        await d1EliminaSegreto(env, segretoId);
      } else {
        await d1SalvaSegreto(env, segretoId, fromFields(write.update.fields || {}));
      }
      continue;
    }

    scrittureFirestore.push(write);
  }

  if (scrittureFirestore.length === 0) return;

  const token = await tokenFirestore(env);
  for (let i = 0; i < scrittureFirestore.length; i += 400) {
    const gruppo = scrittureFirestore.slice(i, i + 400);
    const risposta = await fetch(`${FIRESTORE_BASE}:commit`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ writes: gruppo }),
    });

    if (!risposta.ok) {
      const testo = await risposta.text();
      throw new Error(`Firestore commit non riuscito (${risposta.status}): ${testo.slice(0, 200)}`);
    }
  }
}

async function fsSalvaDocumento(env, path, dati) {
  const annuncio = tipoAnnuncioDaPath(path);
  if (annuncio) {
    await d1SalvaAnnuncio(env, annuncio.tipo, annuncio.id, dati);
    return;
  }
  const segretoId = segretoDaPath(path);
  if (segretoId) {
    await d1SalvaSegreto(env, segretoId, dati);
    return;
  }

  const token = await tokenFirestore(env);
  const risposta = await fetch(`${FIRESTORE_BASE}/${path}`, {
    method: "PATCH",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ fields: toFields(dati) }),
  });

  if (!risposta.ok) {
    const testo = await risposta.text();
    throw new Error(`Firestore scrittura non riuscita (${risposta.status}): ${testo.slice(0, 200)}`);
  }
}

async function fsLeggiDocumento(env, path) {
  const annuncio = tipoAnnuncioDaPath(path);
  if (annuncio) {
    return d1LeggiAnnuncio(env, annuncio.tipo, annuncio.id);
  }
  const segretoId = segretoDaPath(path);
  if (segretoId) {
    return d1LeggiSegreto(env, segretoId);
  }

  const token = await tokenFirestore(env);
  const risposta = await fetch(`${FIRESTORE_BASE}/${path}`, {
    headers: { authorization: `Bearer ${token}` },
  });

  if (risposta.status === 404) return null;
  if (!risposta.ok) {
    const testo = await risposta.text();
    throw new Error(`Firestore lettura non riuscita (${risposta.status}): ${testo.slice(0, 200)}`);
  }

  const documento = await risposta.json();
  return fromFields(documento.fields || {});
}

async function fsQueryTutti(env, collectionId, filtri = [], dimensioneBlocco = 1000) {
  if (D1_TIPI_ANNUNCI.includes(collectionId)) {
    return annunciDaD1ConFiltriAsync(env, collectionId, filtri, 100000);
  }

  const tutti = [];
  let ultimo = "";

  for (;;) {
    const token = await tokenFirestore(env);
    const structuredQuery = {
      from: [{ collectionId }],
      orderBy: [{ field: { fieldPath: "__name__" }, direction: "ASCENDING" }],
      limit: dimensioneBlocco,
    };

    if (filtri.length > 0) {
      structuredQuery.where = {
        compositeFilter: {
          op: "AND",
          filters: filtri.map(([campo, valore, operatore = "EQUAL"]) => ({
            fieldFilter: {
              field: { fieldPath: campo },
              op: operatore,
              value: toValue(valore),
            },
          })),
        },
      };
    }

    if (ultimo) {
      structuredQuery.startAt = {
        values: [{ referenceValue: ultimo }],
      };
    }

    const risposta = await fetch(`${FIRESTORE_BASE}:runQuery`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ structuredQuery }),
    });

    if (!risposta.ok) {
      throw new Error(`Firestore runQuery ha risposto ${risposta.status}.`);
    }

    const righe = await risposta.json();
    const documenti = (Array.isArray(righe) ? righe : []).filter(
      (riga) => riga.document
    );
    const trovati = documenti.map((riga) => ({
      id: riga.document.name.split("/").pop(),
      ...fromFields(riga.document.fields || {}),
    }));

    tutti.push(...trovati);
    if (trovati.length < dimensioneBlocco) break;
    ultimo = documenti[documenti.length - 1].document.name;
  }

  return tutti;
}

async function fsLeggiDocumenti(env, paths, campi = null) {
  const mappa = new Map();
  if (!paths.length) return mappa;

  const pathsFirestore = [];
  for (const path of paths) {
    const annuncio = tipoAnnuncioDaPath(path);
    if (annuncio) {
      const dati = await d1LeggiAnnuncio(env, annuncio.tipo, annuncio.id);
      if (dati) {
        let valore = dati;
        if (Array.isArray(campi)) {
          valore = {};
          for (const campo of campi) valore[campo] = dati[campo];
        }
        mappa.set(path, valore);
      }
      continue;
    }
    const segretoId = segretoDaPath(path);
    if (segretoId) {
      const dati = await d1LeggiSegreto(env, segretoId);
      if (dati) mappa.set(path, dati);
      continue;
    }
    pathsFirestore.push(path);
  }

  if (pathsFirestore.length === 0) return mappa;

  const token = await tokenFirestore(env);
  const corpo = {
    documents: pathsFirestore.map((path) => nomeDocumento(env, path)),
  };
  if (campi) corpo.mask = { fieldPaths: campi };

  const risposta = await fetch(`${FIRESTORE_BASE}:batchGet`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(corpo),
  });

  if (!risposta.ok) {
    const testo = await risposta.text();
    throw new Error(
      `Firestore batchGet non riuscito (${risposta.status}): ${testo.slice(0, 200)}`
    );
  }

  const righe = await risposta.json();
  for (const riga of Array.isArray(righe) ? righe : []) {
    if (!riga?.found?.name) continue;
    const path = riga.found.name.split("/documents/")[1];
    mappa.set(path, fromFields(riga.found.fields || {}));
  }
  return mappa;
}

// ---------------------------------------------------------------------------
// Cache degli annunci a blocchi in Cloudflare KV (aggiornamento incrementale)
// ---------------------------------------------------------------------------
// Gli annunci vivono in Cloudflare D1 (tabella annunci). La cache della
// revisione vive in Cloudflare KV (binding ANNUNCI_KV):
//   annunci:meta               revisione, generazioni, numero blocchi
//   annunci:b:<tipo>:<gen>:<i> un blocco di annunci (dati, pubblico, privato)
//   annunci:mod:<rev>          modifiche di una revisione (delta)
// Una modifica riscrive solo i blocchi toccati e aggiunge il delta: il browser
// riceve solo le voci cambiate. Le risposte complete restano nella Cache API.
const CACHE_ANNUNCI_SCHEMA = 3;
const CACHE_ANNUNCI_RETENTION = 400;
const CACHE_ANNUNCI_MAX_DELTA = 200;
const CACHE_ANNUNCI_CAPACITA_BLOCCO = 300;
const CACHE_ANNUNCI_BLOCCHI_MAX = 64;
const CACHE_ANNUNCI_BLOCCHI_INIZIALI = {
  [COLLEZIONE_PROPERTIES]: 8,
  [COLLEZIONE_ROOMMATES]: 16,
};
const CACHE_ANNUNCI_TIPI = [COLLEZIONE_PROPERTIES, COLLEZIONE_ROOMMATES];
const KV_META_KEY = "annunci:meta";
const KV_MOD_PREFIX = "annunci:mod:";

const VOCI_ANNUNCIO = [
  "id",
  "title",
  "description",
  "status",
  "roommateType",
  "propertyType",
  "propertyTypes",
  "zone",
  "zones",
  "subzone",
  "monthlyPrice",
  "expensesExcluded",
  "expensesAmount",
  "deposit",
  "caparra",
  "availableFrom",
  "durationPreference",
  "genderPreference",
  "occupationPreference",
  "petsAllowed",
  "smokersAllowed",
  "verified",
  "guest",
  "contactInApp",
  "publicId",
  "selfInfo",
  "hiddenFields",
  "createdAt",
  "foto",
  "fotoN",
  "ownerId",
];
const VOCI_INTERNE = [
  ...VOCI_ANNUNCIO,
  "updatedAt",
  "importedAt",
  "reportsCount",
  "likes",
  "dislikes",
  "source",
  "sourceUrl",
  "sourceName",
  "sourceMessageId",
  "excelKey",
  "excelRowHash",
];

function nuovaGenerazioneCache() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function valoreVoce(valore) {
  return valore === undefined ? null : valore;
}

function creaVoceInterna(doc) {
  const voce = {};
  for (const chiave of VOCI_INTERNE) {
    let valore;
    if (chiave === "foto") {
      valore = Array.isArray(doc.photos)
        ? doc.photos[0] || ""
        : typeof doc.foto === "string"
          ? doc.foto
          : "";
    } else if (chiave === "fotoN") {
      valore = Array.isArray(doc.photos)
        ? doc.photos.length
        : Number(doc.fotoN) || 0;
    } else if (chiave === "status") {
      valore = doc.status || "active";
    } else {
      valore = doc[chiave];
    }
    voce[chiave] = valoreVoce(valore);
  }
  return voce;
}

function voceInternaAdArray(voce) {
  return VOCI_INTERNE.map((chiave) => valoreVoce(voce[chiave]));
}

function voceInternaDaArray(array) {
  const voce = {};
  VOCI_INTERNE.forEach((chiave, indice) => {
    voce[chiave] = valoreVoce(array?.[indice]);
  });
  return voce;
}

function voceBrowser(voce, pubblico) {
  if (pubblico && (voce.status || "active") !== "active") return null;
  return VOCI_ANNUNCIO.map((chiave) => {
    if (chiave === "ownerId") {
      return pubblico ? null : valoreVoce(voce.ownerId ?? "");
    }
    return valoreVoce(voce[chiave]);
  });
}

function testiBlocco(vociInterne) {
  const dati = [];
  const pubblico = [];
  const privato = [];
  for (const array of vociInterne) {
    dati.push(array);
    const voce = voceInternaDaArray(array);
    const pub = voceBrowser(voce, true);
    if (pub) pubblico.push(pub);
    privato.push(voceBrowser(voce, false));
  }
  return {
    dati: JSON.stringify(dati),
    pubblico: JSON.stringify(pubblico),
    privato: JSON.stringify(privato),
  };
}

function indiceBlocco(chiave, blocchi) {
  let hash = 2166136261;
  const testo = String(chiave || "");
  for (let i = 0; i < testo.length; i += 1) {
    hash ^= testo.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % Math.max(1, blocchi);
}

function numeroBlocchiIniziali(tipo, quanti) {
  const base = CACHE_ANNUNCI_BLOCCHI_INIZIALI[tipo] || 8;
  const necessari = Math.ceil((quanti || 0) / CACHE_ANNUNCI_CAPACITA_BLOCCO);
  return Math.min(CACHE_ANNUNCI_BLOCCHI_MAX, Math.max(base, necessari));
}

function kvAnnunci(env) {
  if (!env?.ANNUNCI_KV) {
    throw new Error("Cache annunci KV non configurata.");
  }
  return env.ANNUNCI_KV;
}

function chiaveBlocco(tipo, generazione, indice) {
  return `annunci:b:${tipo}:${generazione}:${indice}`;
}

function chiaveModifiche(revisione) {
  return `${KV_MOD_PREFIX}${String(revisione).padStart(10, "0")}`;
}

async function kvLeggiJson(env, chiave) {
  const testo = await kvAnnunci(env).get(chiave);
  if (!testo) return null;
  try {
    return JSON.parse(testo);
  } catch {
    return null;
  }
}

async function kvScriviJson(env, chiave, valore) {
  await kvAnnunci(env).put(chiave, JSON.stringify(valore));
}

async function leggiMetaCacheAnnunci(env) {
  const meta = await kvLeggiJson(env, KV_META_KEY);
  if (!meta) return null;
  if (
    meta.schema !== CACHE_ANNUNCI_SCHEMA ||
    !meta.gen ||
    !meta.blocchi ||
    !Number.isFinite(Number(meta.revisione))
  ) {
    return null;
  }
  return meta;
}

async function componiRispostaCompletaCache(env, meta, tipi, pubblico) {
  const campo = pubblico ? "pubblico" : "privato";
  const parti = [];

  for (const tipo of tipi) {
    const generazione = meta.gen?.[tipo];
    const quanti = Number(meta.blocchi?.[tipo]) || 0;
    const chiavi = [];
    for (let indice = 0; indice < quanti; indice += 1) {
      chiavi.push(chiaveBlocco(tipo, generazione, indice));
    }
    const blocchi = await Promise.all(
      chiavi.map((chiave) => kvLeggiJson(env, chiave))
    );
    const pezzi = [];
    for (const blocco of blocchi) {
      const testo = blocco?.[campo];
      if (typeof testo !== "string" || testo.length <= 2) continue;
      pezzi.push(testo.slice(1, -1));
    }
    parti.push(`"${tipo}":[${pezzi.join(",")}]`);
  }

  return `{"ok":true,"completo":true,"rev":${Number(
    meta.revisione
  )},"versione":"${Number(meta.revisione)}","aggiornatoAt":${JSON.stringify(
    meta.aggiornatoAt || ""
  )},"ospite":${pubblico ? "true" : "false"},${parti.join(",")}}`;
}

async function componiRispostaModificheCache(
  env,
  meta,
  revClient,
  tipi,
  pubblico
) {
  const revisione = Number(meta.revisione);
  const baseRev = Number(meta.baseRev) || 0;
  const minima = Math.max(baseRev, revisione - CACHE_ANNUNCI_RETENTION);
  if (revClient > revisione || revClient < minima) return null;

  const chiavi = [];
  let cursor;
  do {
    const risultato = await kvAnnunci(env).list({
      prefix: KV_MOD_PREFIX,
      cursor,
    });
    chiavi.push(...(risultato.keys || []).map((chiave) => chiave.name));
    cursor = risultato.list_complete ? undefined : risultato.cursor;
  } while (cursor);

  const numeri = chiavi
    .map((chiave) => Number(chiave.slice(KV_MOD_PREFIX.length)))
    .filter((numero) => Number.isFinite(numero) && numero > revClient && numero <= revisione)
    .sort((a, b) => a - b);
  if (numeri.length > CACHE_ANNUNCI_MAX_DELTA) return null;

  const documenti = await Promise.all(
    numeri.map((numero) => kvLeggiJson(env, chiaveModifiche(numero)))
  );
  if (documenti.some((documento) => !documento)) return null;

  const modifiche = [];
  for (const documento of documenti) {
    const elenco = Array.isArray(documento.modifiche)
      ? documento.modifiche
      : [];
    for (const modifica of elenco) {
      const tipo = modifica?.tipo;
      const id = String(modifica?.id || "");
      if (!tipi.includes(tipo) || !id) continue;
      if (modifica.azione !== "set" || !modifica.voce) {
        modifiche.push({ t: tipo, id, z: "delete" });
        continue;
      }
      let array;
      try {
        array = JSON.parse(modifica.voce);
      } catch {
        array = null;
      }
      if (!Array.isArray(array)) {
        modifiche.push({ t: tipo, id, z: "delete" });
        continue;
      }
      const voce = voceInternaDaArray(array);
      const lean = voceBrowser(voce, pubblico);
      if (!lean) modifiche.push({ t: tipo, id, z: "delete" });
      else modifiche.push({ t: tipo, id, z: "set", d: lean });
    }
  }

  return JSON.stringify({
    ok: true,
    rev: revisione,
    versione: String(revisione),
    aggiornatoAt: meta.aggiornatoAt || "",
    ospite: pubblico,
    modifiche,
  });
}

async function ricostruisciCacheAnnunciDaFirestore(env, motivo = "ricostruzione") {
  for (let tentativo = 0; tentativo < 3; tentativo += 1) {
    const precedente = await leggiMetaCacheAnnunci(env);

    const [properties, roommateAds] = await Promise.all([
      fsQueryTutti(env, COLLEZIONE_PROPERTIES),
      fsQueryTutti(env, COLLEZIONE_ROOMMATES),
    ]);

    const elenchi = {
      [COLLEZIONE_PROPERTIES]: properties || [],
      [COLLEZIONE_ROOMMATES]: roommateAds || [],
    };
    const revisione = (Number(precedente?.revisione) || 0) + 1;
    const gen = {};
    const blocchi = {};
    const conteggi = {};

    for (const tipo of CACHE_ANNUNCI_TIPI) {
      const annunci = elenchi[tipo];
      const numero = numeroBlocchiIniziali(tipo, annunci.length);
      gen[tipo] = nuovaGenerazioneCache();
      blocchi[tipo] = numero;
      conteggi[tipo] = annunci.length;

      const gruppi = Array.from({ length: numero }, () => []);
      for (const doc of annunci) {
        const voce = voceInternaAdArray(creaVoceInterna(doc));
        gruppi[indiceBlocco(doc.id, numero)].push(voce);
      }
      await Promise.all(
        gruppi.map((gruppo, indice) =>
          kvScriviJson(
            env,
            chiaveBlocco(tipo, gen[tipo], indice),
            testiBlocco(gruppo)
          )
        )
      );
    }

    const nuovaMeta = {
      schema: CACHE_ANNUNCI_SCHEMA,
      revisione,
      baseRev: revisione,
      aggiornatoAt: new Date().toISOString(),
      gen,
      blocchi,
      conteggi,
    };
    await kvScriviJson(env, KV_META_KEY, nuovaMeta);

    console.log(
      `Cache annunci ricostruita in KV (${motivo}): rev ${revisione}, ` +
        `${conteggi[COLLEZIONE_PROPERTIES]} case, ${conteggi[COLLEZIONE_ROOMMATES]} coinquilini.`
    );
    return nuovaMeta;
  }

  throw new Error("Cache annunci non ricostruita: troppi tentativi.");
}

async function assicuraCacheAnnunci(env, motivo = "lettura") {
  const meta = await leggiMetaCacheAnnunci(env);
  if (meta) return meta;
  return ricostruisciCacheAnnunciDaFirestore(env, motivo);
}

async function ribilanciaBlocchiCache(env, tipo) {
  for (let tentativo = 0; tentativo < 3; tentativo += 1) {
    const meta = await assicuraCacheAnnunci(env, "ribilanciamento");
    const vecchiBlocchi = Number(meta.blocchi?.[tipo]) || 0;
    if (vecchiBlocchi >= CACHE_ANNUNCI_BLOCCHI_MAX) return meta;
    if (
      (Number(meta.conteggi?.[tipo]) || 0) <=
      vecchiBlocchi * CACHE_ANNUNCI_CAPACITA_BLOCCO
    ) {
      return meta;
    }

    const nuoviBlocchi = Math.min(CACHE_ANNUNCI_BLOCCHI_MAX, vecchiBlocchi * 2);
    const generazione = meta.gen?.[tipo];
    const chiavi = [];
    for (let indice = 0; indice < vecchiBlocchi; indice += 1) {
      chiavi.push(chiaveBlocco(tipo, generazione, indice));
    }
    const blocchi = await Promise.all(
      chiavi.map((chiave) => kvLeggiJson(env, chiave))
    );
    const voci = [];
    for (const blocco of blocchi) {
      if (typeof blocco?.dati !== "string") continue;
      try {
        const righe = JSON.parse(blocco.dati);
        if (Array.isArray(righe)) voci.push(...righe);
      } catch {
        // blocco illeggibile: si ignora
      }
    }

    const gruppi = Array.from({ length: nuoviBlocchi }, () => []);
    for (const voce of voci) {
      gruppi[indiceBlocco(String(voce?.[0] || ""), nuoviBlocchi)].push(voce);
    }

    const nuovaGenerazione = nuovaGenerazioneCache();
    await Promise.all(
      gruppi.map((gruppo, indice) =>
        kvScriviJson(
          env,
          chiaveBlocco(tipo, nuovaGenerazione, indice),
          testiBlocco(gruppo)
        )
      )
    );

    const revisione = Number(meta.revisione) + 1;
    const nuovaMeta = {
      schema: CACHE_ANNUNCI_SCHEMA,
      revisione,
      baseRev: revisione,
      aggiornatoAt: new Date().toISOString(),
      gen: { ...meta.gen, [tipo]: nuovaGenerazione },
      blocchi: { ...meta.blocchi, [tipo]: nuoviBlocchi },
      conteggi: { ...meta.conteggi, [tipo]: voci.length },
    };
    await kvScriviJson(env, KV_META_KEY, nuovaMeta);

    console.log(
      `Cache annunci: ${tipo} passa a ${nuoviBlocchi} blocchi (rev ${revisione}).`
    );
    return nuovaMeta;
  }
  return leggiMetaCacheAnnunci(env);
}

function normalizzaModificheCache(modifiche) {
  const perChiave = new Map();
  for (const modifica of Array.isArray(modifiche) ? modifiche : []) {
    const tipo = modifica?.tipo;
    if (!CACHE_ANNUNCI_TIPI.includes(tipo)) continue;
    const id = String(modifica?.id || "").trim();
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) continue;
    let azione = modifica?.azione || (modifica?.dati ? "set" : "auto");
    if (!["set", "delete", "auto"].includes(azione)) azione = "auto";
    perChiave.set(`${tipo}/${id}`, {
      tipo,
      id,
      azione,
      dati: modifica?.dati,
    });
  }
  return [...perChiave.values()];
}

async function registraModificheCacheAnnunci(
  env,
  modificheGrezze,
  motivo = "modifica"
) {
  const modifiche = normalizzaModificheCache(modificheGrezze);
  if (modifiche.length === 0) return leggiMetaCacheAnnunci(env);

  const daLeggere = modifiche.filter(
    (modifica) =>
      modifica.azione === "auto" ||
      (modifica.azione === "set" && !modifica.dati)
  );
  if (daLeggere.length > 0) {
    for (const modifica of daLeggere) {
      const documento = await fsLeggiDocumento(
        env,
        `${modifica.tipo}/${modifica.id}`
      );
      if (documento) {
        modifica.azione = "set";
        modifica.dati = { ...documento, id: modifica.id };
      } else {
        modifica.azione = "delete";
        modifica.dati = null;
      }
    }
  }

  for (const modifica of modifiche) {
    if (modifica.azione === "set" && modifica.dati) {
      modifica.voce = voceInternaAdArray(
        creaVoceInterna({ ...modifica.dati, id: modifica.id })
      );
    } else {
      modifica.azione = "delete";
    }
  }

  const meta = await assicuraCacheAnnunci(env, motivo);
  const revisione = Number(meta.revisione) + 1;

  const blocchiTipo = {};
  for (const tipo of CACHE_ANNUNCI_TIPI) {
    const quanti = Math.max(1, Number(meta.blocchi?.[tipo]) || 1);
    const indici = new Set();
    for (const modifica of modifiche) {
      if (modifica.tipo === tipo) {
        indici.add(indiceBlocco(modifica.id, quanti));
      }
    }
    blocchiTipo[tipo] = indici;
  }

  const conteggi = {
    [COLLEZIONE_PROPERTIES]:
      Number(meta.conteggi?.[COLLEZIONE_PROPERTIES]) || 0,
    [COLLEZIONE_ROOMMATES]:
      Number(meta.conteggi?.[COLLEZIONE_ROOMMATES]) || 0,
  };

  for (const tipo of CACHE_ANNUNCI_TIPI) {
    const quanti = Math.max(1, Number(meta.blocchi?.[tipo]) || 1);
    for (const indice of blocchiTipo[tipo]) {
      const chiave = chiaveBlocco(tipo, meta.gen[tipo], indice);
      const blocco = await kvLeggiJson(env, chiave);
      let voci = [];
      if (typeof blocco?.dati === "string") {
        try {
          const righe = JSON.parse(blocco.dati);
          if (Array.isArray(righe)) voci = righe;
        } catch {
          voci = [];
        }
      }
      const mappa = new Map(
        voci.map((voce) => [String(voce?.[0] || ""), voce])
      );
      for (const modifica of modifiche) {
        if (modifica.tipo !== tipo) continue;
        if (indiceBlocco(modifica.id, quanti) !== indice) continue;
        if (modifica.azione === "set" && modifica.voce) {
          mappa.set(modifica.id, modifica.voce);
        } else {
          mappa.delete(modifica.id);
        }
      }
      const nuoveVoci = [...mappa.values()];
      conteggi[tipo] += nuoveVoci.length - voci.length;
      await kvScriviJson(env, chiave, testiBlocco(nuoveVoci));
    }
  }

  await kvScriviJson(env, chiaveModifiche(revisione), {
    rev: revisione,
    modifiche: modifiche.map((modifica) => ({
      tipo: modifica.tipo,
      id: modifica.id,
      azione: modifica.azione,
      voce: modifica.azione === "set" ? JSON.stringify(modifica.voce) : "",
    })),
  });

  const baseRev = Number(meta.baseRev) || Number(meta.revisione) || 1;
  const nuovaMeta = {
    schema: CACHE_ANNUNCI_SCHEMA,
    revisione,
    baseRev,
    aggiornatoAt: new Date().toISOString(),
    gen: { ...meta.gen },
    blocchi: { ...meta.blocchi },
    conteggi,
  };
  await kvScriviJson(env, KV_META_KEY, nuovaMeta);

  const daEliminare = revisione - CACHE_ANNUNCI_RETENTION;
  if (daEliminare > baseRev) {
    try {
      await kvAnnunci(env).delete(chiaveModifiche(daEliminare));
    } catch {
      // niente
    }
  }

  for (const tipo of CACHE_ANNUNCI_TIPI) {
    const quanti = Number(meta.blocchi?.[tipo]) || 0;
    if (
      quanti > 0 &&
      quanti < CACHE_ANNUNCI_BLOCCHI_MAX &&
      conteggi[tipo] > quanti * CACHE_ANNUNCI_CAPACITA_BLOCCO
    ) {
      try {
        await ribilanciaBlocchiCache(env, tipo);
      } catch (errore) {
        console.warn(
          "Ribilanciamento cache annunci non riuscito:",
          errore.message
        );
      }
    }
  }

  return nuovaMeta;
}

async function applicaModificheCacheInBlocco(
  env,
  modificheGrezze,
  motivo = "blocco"
) {
  return registraModificheCacheAnnunci(env, modificheGrezze, motivo);
}

async function leggiAnnunciCache(env, _metaIniziale) {
  const meta = await assicuraCacheAnnunci(env, "lettura interna");
  const risultato = {
    versione: String(meta.revisione),
    aggiornatoAt: meta.aggiornatoAt || "",
    properties: [],
    roommateAds: [],
  };

  for (const tipo of CACHE_ANNUNCI_TIPI) {
    const generazione = meta.gen?.[tipo];
    const quanti = Number(meta.blocchi?.[tipo]) || 0;
    const chiavi = [];
    for (let indice = 0; indice < quanti; indice += 1) {
      chiavi.push(chiaveBlocco(tipo, generazione, indice));
    }
    const blocchi = await Promise.all(
      chiavi.map((chiave) => kvLeggiJson(env, chiave))
    );
    const voci = [];
    for (const blocco of blocchi) {
      if (typeof blocco?.dati !== "string") continue;
      try {
        const righe = JSON.parse(blocco.dati);
        if (Array.isArray(righe)) {
          for (const array of righe) voci.push(voceInternaDaArray(array));
        }
      } catch {
        // blocco illeggibile: si ignora
      }
    }
    risultato[tipo] = voci;
  }
  return risultato;
}

async function invalidaCacheAnnunci(env, motivo = "client") {
  const meta = await ricostruisciCacheAnnunciDaFirestore(env, motivo);
  return String(meta.revisione);
}

async function leggiRispostaCacheEdge(chiave) {
  try {
    if (typeof caches === "undefined" || !caches.default) return null;
    return (await caches.default.match(new Request(chiave))) || null;
  } catch {
    return null;
  }
}

async function salvaRispostaCacheEdge(chiave, corpo) {
  try {
    if (typeof caches === "undefined" || !caches.default) return;
    await caches.default.put(
      new Request(chiave),
      new Response(corpo, {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=31536000, immutable",
        },
      })
    );
  } catch {
    // Cache API non disponibile: la risposta resta comunque corretta.
  }
}

// ---------------------------------------------------------------------------
// Lettura CSV del foglio Google
// ---------------------------------------------------------------------------
function parseCsv(testo) {
  const righe = [];
  let riga = [];
  let campo = "";
  let virgolette = false;

  for (let i = 0; i < testo.length; i += 1) {
    const c = testo[i];
    if (virgolette) {
      if (c === '"') {
        if (testo[i + 1] === '"') {
          campo += '"';
          i += 1;
        } else {
          virgolette = false;
        }
      } else {
        campo += c;
      }
    } else if (c === '"') {
      virgolette = true;
    } else if (c === ",") {
      riga.push(campo);
      campo = "";
    } else if (c === "\n") {
      riga.push(campo);
      righe.push(riga);
      riga = [];
      campo = "";
    } else if (c !== "\r") {
      campo += c;
    }
  }

  if (campo.length || riga.length) {
    riga.push(campo);
    righe.push(riga);
  }

  return righe.filter((r) => r.some((v) => String(v).trim() !== ""));
}

const normalizzaTesto = (valore) =>
  String(valore || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

async function scaricaRigheExcel(env) {
  const id = env.EXCEL_SHEET_ID || SPREADSHEET_ID;
  const url = `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&_=${Date.now()}`;

  const risposta = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "text/csv,*/*" },
    redirect: "follow",
    signal: AbortSignal.timeout(20000),
  });

  if (!risposta.ok) {
    throw new Error(`Foglio Excel non scaricabile (${risposta.status}).`);
  }

  const testo = await risposta.text();
  if (!testo.trim() || /^\s*</.test(testo)) {
    throw new Error("Il foglio Excel non è pubblico o non è leggibile come CSV.");
  }

  const matrice = parseCsv(testo);
  if (matrice.length === 0) return [];

  const intestazioni = matrice[0].map(normalizzaTesto);
  const indice = (...nomi) =>
    intestazioni.findIndex((h) => nomi.some((nome) => h.includes(nome)));

  const colonne = {
    tipo: indice("tipologia", "tipo"),
    zona: indice("zona"),
    via: indice("via"),
    sezione: indice("sezione"),
    offroCerco: indice("offro", "cerco"),
    genere: indice("genere"),
    occupazione: indice("occupazione"),
    prezzo: indice("prezzo"),
    disponibilita: indice("disponibil"),
    deposito: indice("deposito"),
    caparra: indice("caparra"),
    animali: indice("animali"),
    fumatori: indice("fumatori"),
    requisiti: indice("requisit"),
    riassunto: indice("riassunto"),
    link: indice("link"),
    fonte: indice("fonte"),
  };

  const leggi = (riga, chiave, fallback) => {
    const i = colonne[chiave] >= 0 ? colonne[chiave] : fallback;
    return i >= 0 ? String(riga[i] ?? "").trim() : "";
  };

  return matrice
    .slice(1)
    .map((riga) => ({
      tipo: leggi(riga, "tipo", 1),
      zona: leggi(riga, "zona", 2),
      via: leggi(riga, "via", -1),
      sezione: leggi(riga, "sezione", -1),
      offroCerco: leggi(riga, "offroCerco", -1),
      genere: leggi(riga, "genere", -1),
      occupazione: leggi(riga, "occupazione", -1),
      prezzo: leggi(riga, "prezzo", 3),
      disponibilita: leggi(riga, "disponibilita", 4),
      deposito: leggi(riga, "deposito", -1),
      caparra: leggi(riga, "caparra", -1),
      animali: leggi(riga, "animali", -1),
      fumatori: leggi(riga, "fumatori", -1),
      requisiti: leggi(riga, "requisiti", 5),
      riassunto: leggi(riga, "riassunto", 6),
      link: leggi(riga, "link", 7),
      fonte: leggi(riga, "fonte", 8),
    }))
    .filter((r) => r.tipo || r.link || r.riassunto || r.zona || r.via);
}

function testoRigaExcel(riga) {
  return [
    riga.sezione && `Sezione: ${riga.sezione}`,
    riga.offroCerco && `Offro/Cerco: ${riga.offroCerco}`,
    riga.tipo && `Tipo: ${riga.tipo}`,
    riga.zona && `Zona: ${riga.zona}`,
    riga.via && `Via: ${riga.via}`,
    riga.genere && `Genere: ${riga.genere}`,
    riga.occupazione && `Occupazione: ${riga.occupazione}`,
    riga.prezzo && `Prezzo: ${riga.prezzo}`,
    riga.disponibilita && `Disponibilità: ${riga.disponibilita}`,
    riga.deposito && `Deposito: ${riga.deposito}`,
    riga.caparra && `Caparra: ${riga.caparra}`,
    riga.animali && `Animali ammessi: ${riga.animali}`,
    riga.fumatori && `Fumatori ammessi: ${riga.fumatori}`,
    riga.requisiti && `Requisiti: ${riga.requisiti}`,
    riga.riassunto && `Riassunto: ${riga.riassunto}`,
  ]
    .filter(Boolean)
    .join("\n");
}

const MESI = {
  gennaio: 1,
  febbraio: 2,
  marzo: 3,
  aprile: 4,
  maggio: 5,
  giugno: 6,
  luglio: 7,
  agosto: 8,
  settembre: 9,
  ottobre: 10,
  novembre: 11,
  dicembre: 12,
};

function numeroIt(testo) {
  const m = String(testo || "").match(/\d[\d.,]*/);
  if (!m) return 0;

  let s = m[0].replace(/[.,]+$/, "");
  if (s.includes(",")) {
    // Virgola decimale all'italiana: 1.200,50 -> 1200.50
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    // Punto come separatore delle migliaia: 1.200 -> 1200
    s = s.replace(/\./g, "");
  }

  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

// Controlla che un numero sia scritto nel testo, anche con punti o virgole.
function numeroNelTesto(numero, testo) {
  const cifre = String(numero ?? "").replace(/[^\d]/g, "");
  if (!cifre) return false;
  const compatto = normalizzaTesto(testo).replace(/\s+/g, "");
  return compatto.includes(cifre);
}

// Dice se il testo parla di spese: true = escluse, false = incluse,
// null = non ne parla.
function speseDaTesto(testo) {
  const grezzo = String(testo || "");
  const t = normalizzaTesto(grezzo);
  const parla =
    /spes|bollett|utenze|condominio|riscaldamento|tutto|tasse|forfait|esclus|inclus|compres|a parte/.test(
      t
    );
  const haPiu = /\+/.test(grezzo);
  if (!parla && !haPiu) return null;
  if (/esclus|non inclus|a parte|oltre/.test(t)) return true;
  if (/inclus|compres|senza spes|no spes/.test(t)) return false;
  return true;
}

// Prezzo scritto nel messaggio (prima cifra plausibile come canone/budget).
function prezzoDaTesto(testo) {
  const tl = String(testo || "").toLowerCase();
  const numero =
    "(\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d{3,4}(?:[.,]\\d{1,2})?)";
  const schemi = [
    new RegExp(`(?:€|eur(?:o|i)?)\\s*${numero}`),
    new RegExp(`${numero}\\s*(?:€|eur(?:o|i)?\\b)`),
    new RegExp(
      `(?:\\bbudget|\\bprezzo|\\bcanone|\\baffitto|\\bmassimo|\\bmax)\\b\\s*(?:di\\s*)?(?:€\\s*)?${numero}`
    ),
    new RegExp(`${numero}\\s*(?:al mese|\\/mese|mensili|mensile)\\b`),
  ];
  for (const schema of schemi) {
    const match = tl.match(schema);
    if (!match) continue;
    const valore = Math.round(numeroIt(match[1]));
    if (Number.isFinite(valore) && valore >= 100 && valore <= 5000) {
      return valore;
    }
  }
  return 0;
}

function dataDaTesto(testo) {
  const t = normalizzaTesto(testo);
  if (!t || /non indicato|non specificato/.test(t)) return "";
  if (/subito|immediat/.test(t)) return oggiIso();
  // Una scadenza o un periodo senza una data di inizio chiara non sono una
  // data di disponibilità: meglio lasciare il campo vuoto.
  if (/\bfino a\b|\bentro\b/.test(t)) return "";

  for (const [nome, mese] of Object.entries(MESI)) {
    if (!t.includes(nome)) continue;

    let giorno = 1;
    const gm = t.match(new RegExp(`\\b(\\d{1,2})\\s+${nome}`));
    if (gm) giorno = Number(gm[1]);
    else if (t.includes("meta")) giorno = 15;
    giorno = Math.min(31, Math.max(1, giorno));

    const oggi = new Date();
    const annoOggi = oggi.getUTCFullYear();
    const meseOggi = oggi.getUTCMonth();
    const giornoOggi = oggi.getUTCDate();
    let anno = annoOggi;
    if (mese - 1 < meseOggi || (mese - 1 === meseOggi && giorno < giornoOggi)) {
      anno += 1;
    }

    return `${anno}-${String(mese).padStart(2, "0")}-${String(giorno).padStart(2, "0")}`;
  }

  return "";
}

const OCCUPAZIONI_RIGA = [
  "Solo studenti",
  "Solo lavoratori",
  "Studenti e lavoratori",
];

function valoreValido(valore) {
  const testo = String(valore ?? "").trim();
  return /^(?:non indicato|non specificato|-)?$/i.test(testo) ? "" : testo;
}

function booleanoDaColonna(valore) {
  const testo = normalizzaTesto(valore);
  if (!testo || /non indicato|non specificato/.test(testo)) return null;
  if (/^(si|yes|vero|true|ok|ammessi|ammesso|ammesse|ammessa)$/.test(testo)) {
    return true;
  }
  if (/^(no|non ammessi|non ammesso|non ammesse|non ammessa|falso|false|vietati|vietato)$/.test(testo)) {
    return false;
  }
  return null;
}

function genereDaColonna(valore) {
  const testo = normalizzaTesto(valore);
  if (!testo || /non indicato|non specificato/.test(testo)) return "";
  if (/tutti|tutte|indifferent|entrambi|nessuna preferenza/.test(testo)) {
    return "Indifferente";
  }
  if (/preferibil\w*\s+(?:ragazze|donne|femmine)|preferenza\s+(?:ragazze|donne|femmine)/.test(testo)) {
    return "Preferibilmente ragazze";
  }
  if (/preferibil\w*\s+(?:ragazzi|uomini|maschi)|preferenza\s+(?:ragazzi|uomini|maschi)/.test(testo)) {
    return "Preferibilmente ragazzi";
  }
  if (/solo ragazze|solo donne|ragazze|donne|femmin/.test(testo)) {
    return "Solo ragazze";
  }
  if (/solo ragazzi|solo uomini|ragazzi|uomini|maschi/.test(testo)) {
    return "Solo ragazzi";
  }
  return "";
}

function tipoDaRiga(riga) {
  const sezione = normalizzaTesto(riga.sezione);
  if (sezione.includes("coinquilin")) return COLLEZIONE_ROOMMATES;
  if (sezione.includes("cerca casa")) return COLLEZIONE_PROPERTIES;
  return /posto|posti/.test(normalizzaTesto(riga.tipo))
    ? COLLEZIONE_ROOMMATES
    : COLLEZIONE_PROPERTIES;
}

const ZONE_RIGA = [
  ["Irnerio", ["universitaria", "zamboni", "piazza verdi", "oberdan", "irnerio", "todaro", "porta san donato"]],
  ["Bolognina", ["bolognina", "jacopo della quercia", "ferrarese", "piazza dell unita", "della liberazione", "serlio"]],
  ["Beverara", ["beverara"]],
  ["Bertalia - Noce", ["bertalia", "noce"]],
  ["Corticella - Dozza", ["corticella", "dozza"]],
  ["San Donato Nuovo", ["san donato nuovo", "pilastro", "caab", "cadriano"]],
  ["San Donato Vecchio", ["san donato", "fiera", "via del lavoro", "mercato san donato"]],
  ["Via Toscana - S. Ruffillo - Monte Donato", ["cilea", "via toscana", "s ruffillo", "san ruffillo", "monte donato", "uccellino"]],
  ["Murri", ["murri", "lunetta gamberini", "via nadi", "casanova", "mezzofanti", "via alberti"]],
  ["Pontevecchio - Mazzini", ["ponte vecchio", "via lombardia"]],
  ["Cirenaica - Massarenti - Scandellara", ["cirenaica", "massarenti", "sant orsola", "scandellara", "mazzini", "agnesi"]],
  ["Croce Del Biacco - Roveri", ["croce del biacco", "biacco", "roveri"]],
  ["Fossolo - Due Madonne", ["fossolo", "due madonne"]],
  ["Lungo Savena", ["lungo savena"]],
  ["Galvani", ["galvani", "strada maggiore", "castiglione", "santo stefano", "giardini margherita"]],
  ["Marconi", ["marconi", "milazzo", "minzoni", "fontanina"]],
  ["Malpighi", ["malpighi", "san felice", "aldini"]],
  ["Saffi", ["saffi", "montenero"]],
  ["Saragozza - San Luca", ["saragozza", "zucchi", "roncati", "guerrini", "turati"]],
  ["Osservanza - Paderno", ["osservanza", "paderno", "san mamolo", "barbiano"]],
  ["Santa Viola", ["santa viola", "zona mast", "menganti"]],
  ["Casteldebole - Pontelungo", ["casteldebole", "pontelungo", "triumvirato"]],
  ["Barca", ["zona barca", "barca"]],
  ["Borgo Panigale", ["borgo panigale"]],
  ["Birra - Bargellino - Lavino", ["bargellino", "lavino", "la birra", "birra"]],
  // Comuni della provincia.
  ["San Pietro in Casale", ["san pietro in casale"]],
  ["San Giovanni in Persiceto", ["san giovanni in persiceto", "persiceto"]],
  ["Castelfranco Emilia", ["castelfranco emilia", "castelfranco"]],
  ["Castel San Pietro Terme", ["castel san pietro terme", "castel san pietro"]],
  ["Sasso Marconi", ["sasso marconi"]],
  ["Pianoro", ["pianoro"]],
  ["Vignola", ["vignola"]],
  ["Medicina", ["medicina"]],
  ["Molinella", ["molinella"]],
  ["Cento", ["cento"]],
  // Altri comuni della provincia.
  ["Alto Reno Terme", ["alto reno terme"]],
  ["Anzola dell'Emilia", ["anzola dell emilia", "anzola"]],
  ["Argelato", ["argelato"]],
  ["Baricella", ["baricella"]],
  ["Bentivoglio", ["bentivoglio"]],
  ["Borgo Tossignano", ["borgo tossignano"]],
  ["Budrio", ["budrio"]],
  ["Calderara di Reno", ["calderara di reno", "calderara"]],
  ["Camugnano", ["camugnano"]],
  ["Casalecchio di Reno", ["casalecchio di reno", "casalecchio"]],
  ["Casalfiumanese", ["casalfiumanese"]],
  ["Castel Guelfo di Bologna", ["castel guelfo di bologna", "castel guelfo"]],
  ["Castel Maggiore", ["castel maggiore"]],
  ["Castel d'Aiano", ["castel d aiano"]],
  ["Castel del Rio", ["castel del rio"]],
  ["Castel di Casio", ["castel di casio"]],
  ["Castello d'Argile", ["castello d argile"]],
  ["Castenaso", ["castenaso"]],
  ["Castiglione dei Pepoli", ["castiglione dei pepoli"]],
  ["Crevalcore", ["crevalcore"]],
  ["Dozza", ["dozza"]],
  ["Fontanelice", ["fontanelice"]],
  ["Gaggio Montano", ["gaggio montano"]],
  ["Galliera", ["galliera"]],
  ["Granarolo dell'Emilia", ["granarolo dell emilia", "granarolo"]],
  ["Grizzana Morandi", ["grizzana morandi"]],
  ["Imola", ["imola"]],
  ["Lizzano in Belvedere", ["lizzano in belvedere", "lizzano"]],
  ["Loiano", ["loiano"]],
  ["Malalbergo", ["malalbergo"]],
  ["Marzabotto", ["marzabotto"]],
  ["Minerbio", ["minerbio"]],
  ["Monghidoro", ["monghidoro"]],
  ["Monte San Pietro", ["monte san pietro"]],
  ["Monterenzio", ["monterenzio"]],
  ["Monzuno", ["monzuno"]],
  ["Mordano", ["mordano"]],
  ["Ozzano dell'Emilia", ["ozzano dell emilia", "ozzano"]],
  ["Pieve di Cento", ["pieve di cento"]],
  ["Sala Bolognese", ["sala bolognese"]],
  ["San Benedetto Val di Sambro", ["san benedetto val di sambro"]],
  ["San Giorgio di Piano", ["san giorgio di piano", "san giorgio"]],
  ["San Lazzaro di Savena", ["san lazzaro di savena", "san lazzaro"]],
  ["Sant'Agata Bolognese", ["sant agata bolognese"]],
  ["Valsamoggia", ["valsamoggia"]],
  ["Vergato", ["vergato"]],
  ["Zola Predosa", ["zola predosa"]],
  // Ripiego per indicazioni generiche come "centro" o "dentro le mura".
  ["Malpighi", ["centro", "dentro le mura"]],
];

function zoneDaTestoTutte(testo) {
  const t = normalizzaTesto(testo);
  if (!t) return [];
  const trovate = [];
  const chiaviUsate = new Set();
  for (const [zona, chiavi] of ZONE_RIGA) {
    if (trovate.includes(zona)) continue;
    // Una stessa parola chiave non può indicare due zone diverse
    // (es. "dozza" è sia un quartiere sia un comune).
    const chiave = chiavi.find((k) => t.includes(k));
    if (!chiave || chiaviUsate.has(chiave)) continue;
    chiaviUsate.add(chiave);
    trovate.push(zona);
  }
  return trovate;
}

function zonaDaTesto(testo) {
  return zoneDaTestoTutte(testo)[0] || "";
}

// Zone ricavate da una riga Excel: prima la colonna Zona, poi la via e il
// testo della riga. Restituisce tutte le zone riconosciute, senza duplicati.
function zoneDaRiga(riga) {
  const zonaRiga = valoreValido(riga.zona);
  const viaRiga = valoreValido(riga.via);
  const trovate = [];
  const aggiungi = (zona) => {
    if (zona && ZONE.includes(zona) && !trovate.includes(zona)) trovate.push(zona);
  };

  // La colonna Zona può contenere più zone (es. "Irnerio / Bolognina").
  String(zonaRiga)
    .split(/[,;/|]+|\s+e\s+/i)
    .forEach((parte) => aggiungi(zonaUfficiale(parte)));

  // Se la colonna Zona indica già zone ufficiali, sono quelle le zone della
  // riga; altrimenti si ricavano dalla via e dal testo.
  if (trovate.length === 0) {
    zoneDaTestoTutte(
      `${zonaRiga} ${viaRiga} ${riga.riassunto || ""} ${riga.requisiti || ""} ${riga.tipo || ""}`
    ).forEach(aggiungi);
  }

  return trovate;
}

// Tipologia alloggio ricavata dal solo testo scritto (colonna o messaggio).
// Restituisce "" se il testo non permette di capire la tipologia.
function tipoAlloggioDaTesto(valore) {
  const grezzo = testoPulito(valore, 80);
  if (!grezzo) return "";
  if (TIPOLOGIE.includes(grezzo)) return grezzo;
  const t = normalizzaTesto(grezzo);
  if (!t) return "";
  if (/bagno privato/.test(t)) {
    return /doppia|matrimoniale|posto/.test(t)
      ? "Camera doppia con bagno privato"
      : "Camera singola con bagno privato";
  }
  const parlaAppartamento =
    /appartamento|intero|bilocale|trilocale|quadrilocale|monolocale|attico|loft/.test(
      t
    );
  const parlaCamera =
    /camera|stanza|posto|letto|posto in|doppia|tripla|matrimoniale|singola|singole/.test(
      t
    );
  if (parlaCamera && !parlaAppartamento) {
    if (/matrimoniale/.test(t) && /uso singolo/.test(t)) return "Camera singola";
    if (/posto letto|posto in|doppia|tripla|matrimoniale/.test(t)) {
      return "Camera doppia";
    }
    return "Camera singola";
  }
  if (parlaAppartamento) {
    // "Posto in bilocale" è un posto letto, non un appartamento intero.
    if (/posto|camera|stanza|letto|doppia|singola|matrimoniale|tripla/.test(t)) {
      if (/matrimoniale/.test(t) && /uso singolo/.test(t)) return "Camera singola";
      if (/posto letto|posto in|doppia|tripla|matrimoniale/.test(t)) {
        return "Camera doppia";
      }
      return "Camera singola";
    }
    return "Intero appartamento";
  }
  return "";
}

// Deposito dalla colonna Deposito: importo in euro, oppure "N mensilità"
// calcolate sul canone scritto.
function depositoDaRiga(riga, prezzo) {
  const testo = valoreValido(riga.deposito);
  if (!testo) return 0;
  const mensilita = testo.match(/(\d+(?:[.,]\d+)?)\s*mensilit/);
  if (mensilita) {
    const quante = numeroIt(mensilita[1]);
    return quante > 0 && prezzo > 0
      ? Math.round(quante * prezzo * 100) / 100
      : 0;
  }
  return numeroIt(testo);
}

// Caparra scritta nella riga (colonna Caparra o testo): mai inventata.
function caparraDaRiga(riga) {
  const colonna = valoreValido(riga.caparra);
  if (colonna) {
    const numero = numeroIt(colonna);
    if (numero > 0) return numero;
  }
  const testo = `${riga.riassunto || ""} ${riga.requisiti || ""} ${
    riga.prezzo || ""
  }`.toLowerCase();
  const importo =
    "(\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d{2,4}(?:[.,]\\d{1,2})?)";
  const match =
    testo.match(
      new RegExp(
        `caparra(?:\\s+disponibile)?\\s*(?:di\\s*)?(?:€\\s*|euro\\s*)?${importo}`
      )
    ) ||
    testo.match(
      new RegExp(
        `${importo}\\s*(?:€|euro)?\\s*(?:di\\s+)?caparra\\b`
      )
    );
  return match ? numeroIt(match[1]) : 0;
}

// Conversione di riserva, usata quando l'AI non è disponibile (es. quota
// giornaliera esaurita) o non restituisce la riga. I campi seguono lo
// stesso schema dell'estrazione AI.
function draftDaRigaExcel(riga) {
  const tipoRiga = valoreValido(riga.tipo);
  const zonaRiga = valoreValido(riga.zona);
  const viaRiga = valoreValido(riga.via);
  const genereColonna = normalizzaTesto(riga.genere);
  const occupazioneColonna = normalizzaTesto(riga.occupazione);
  const animaliColonna = normalizzaTesto(riga.animali);
  const fumatoriColonna = normalizzaTesto(riga.fumatori);
  const prezzoTesto = String(riga.prezzo || "");
  const prezzo = /non indicato/i.test(prezzoTesto) ? 0 : numeroIt(prezzoTesto);
  const speseMatch = prezzoTesto.match(/\+\s*(?:circa\s*)?(\d+(?:[.,]\d+)?)\s*€/);
  const testoSpese = `${prezzoTesto} ${riga.riassunto || ""} ${riga.requisiti || ""}`;
  const expensesExcluded = speseDaTesto(testoSpese);
  const requisiti = normalizzaTesto(riga.requisiti);
  const riassunto = normalizzaTesto(riga.riassunto);
  const testoRequisiti = `${requisiti} ${riassunto}`;

  const propertyType = tipoAlloggioDaTesto(tipoRiga) || "Camera singola";

  let genderPreference = "";
  if (genereColonna) {
    genderPreference = genereDaColonna(riga.genere);
  } else if (/preferibil\w*\s+(?:donne|ragazze|femmine)/.test(requisiti)) {
    genderPreference = "Preferibilmente ragazze";
  } else if (/preferibil\w*\s+(?:uomini|ragazzi|maschi)/.test(requisiti)) {
    genderPreference = "Preferibilmente ragazzi";
  } else if (/solo donne|studentess|ragazza|solo ragazze/.test(requisiti)) {
    genderPreference = "Solo ragazze";
  } else if (/solo maschi|solo ragazzi|ragazzi|\buomo\b|\buomini\b/.test(requisiti)) {
    genderPreference = "Solo ragazzi";
  }

  let occupationPreference = "";
  if (occupazioneColonna) {
    occupationPreference =
      OCCUPAZIONI_RIGA.find((o) => normalizzaTesto(o) === occupazioneColonna) ||
      "";
  } else {
    const studenti = /student/.test(requisiti);
    const lavoratori = /lavorator|lavoratric/.test(requisiti);
    if (studenti && lavoratori) occupationPreference = "Studenti e lavoratori";
    else if (studenti) occupationPreference = "Solo studenti";
    else if (lavoratori) occupationPreference = "Solo lavoratori";
  }

  let petsAllowed = null;
  if (animaliColonna) {
    petsAllowed = booleanoDaColonna(riga.animali);
  } else if (/animal/.test(testoRequisiti)) {
    petsAllowed = /no\s+(?:fumator\w*\s*\/?\s*)?animal|senza animal|non ammett.*animal|animali non/.test(
      testoRequisiti
    )
      ? false
      : /animali ammessi|animali ok|animali accett/.test(testoRequisiti)
        ? true
        : null;
  }
  let smokersAllowed = null;
  if (fumatoriColonna) {
    smokersAllowed = booleanoDaColonna(riga.fumatori);
  } else if (/no fumator|non fumator/.test(testoRequisiti)) smokersAllowed = false;
  else if (/fumator.*ammess|fumatori ok|fumatori ammessi/.test(testoRequisiti)) {
    smokersAllowed = true;
  }
  let durationPreference = "";
  if (/breve periodo|breve termine|pochi mesi/.test(testoRequisiti)) {
    durationPreference = "Preferenza breve termine";
  } else if (/lungo periodo|lungo termine/.test(testoRequisiti)) {
    durationPreference = "Preferenza lungo termine";
  }

  const zones = zoneDaRiga(riga);
  const zone = zones[0] || "";
  const luogoTitolo = zone || viaRiga;
  const titleBase = tipoRiga || propertyType;
  const title = `${titleBase.charAt(0).toUpperCase()}${titleBase.slice(1)}${
    luogoTitolo ? ` – ${luogoTitolo}` : ""
  }`.slice(0, 100);
  const descrizione = [
    riga.riassunto,
    riga.requisiti && riga.requisiti.toLowerCase() !== "non indicato"
      ? `Requisiti: ${riga.requisiti}`
      : "",
  ]
    .filter(Boolean)
    .join(" ")
    .slice(0, 2000);
  const tipo = tipoDaRiga(riga);
  const cerco = normalizzaTesto(riga.offroCerco) === "cerco";

  return {
    listingType: tipo,
    roommateType: cerco ? "cerco" : "offro",
    title,
    description: descrizione || riga.riassunto || title,
    zone,
    zones,
    subzone: (
      viaRiga ||
      (zone && normalizzaTesto(zonaRiga) === normalizzaTesto(zone)
        ? ""
        : zonaRiga) ||
      ""
    ).slice(0, 120),
    monthlyPrice: prezzo,
    expensesExcluded: cerco ? null : expensesExcluded,
    expensesAmount: speseMatch ? numeroIt(speseMatch[1]) : 0,
    deposit: cerco ? 0 : depositoDaRiga(riga, prezzo),
    caparra: caparraDaRiga(riga),
    availableFrom: dataDaTesto(riga.disponibilita),
    propertyType,
    genderPreference,
    occupationPreference,
    durationPreference,
    petsAllowed,
    smokersAllowed,
    notes: "",
  };
}

async function hashRigaExcel(riga) {
  const base = [
    "v5",
    riga.tipo,
    riga.zona,
    riga.via,
    riga.sezione,
    riga.offroCerco,
    riga.genere,
    riga.occupazione,
    riga.prezzo,
    riga.disponibilita,
    riga.deposito,
    riga.caparra,
    riga.animali,
    riga.fumatori,
    riga.requisiti,
    riga.riassunto,
    riga.link,
    riga.fonte,
  ]
    .join("|")
    .toLowerCase();
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(base)
  );
  return [...new Uint8Array(hash)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 24);
}

function estraiOggettiJson(dalTesto) {
  const grezzo = String(dalTesto || "");
  const testo = grezzo
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const risultati = [];

  const raccogli = (valore) => {
    if (Array.isArray(valore)) {
      valore.forEach((v) => {
        if (v && typeof v === "object" && !Array.isArray(v)) risultati.push(v);
      });
      return risultati.length > 0;
    }
    if (valore && typeof valore === "object") {
      const lista = Object.values(valore).find((v) => Array.isArray(v));
      if (lista) {
        lista.forEach((v) => {
          if (v && typeof v === "object" && !Array.isArray(v)) risultati.push(v);
        });
        return risultati.length > 0;
      }
      if ("listingType" in valore || "n" in valore) {
        risultati.push(valore);
        return true;
      }
    }
    return false;
  };

  try {
    if (raccogli(JSON.parse(testo))) return risultati;
  } catch {
    // continua con gli altri metodi
  }

  const inizioArr = testo.indexOf("[");
  const fineArr = testo.lastIndexOf("]");
  if (inizioArr >= 0 && fineArr > inizioArr) {
    try {
      if (raccogli(JSON.parse(testo.slice(inizioArr, fineArr + 1)))) {
        return risultati;
      }
    } catch {
      // continua con gli oggetti singoli
    }
  }

  // Estrae i singoli oggetti {...} contando le parentesi.
  risultati.length = 0;
  let profondita = 0;
  let inizio = -1;
  let inStringa = false;
  let escape = false;

  for (let i = 0; i < testo.length; i += 1) {
    const c = testo[i];
    if (inStringa) {
      if (escape) escape = false;
      else if (c === "\\") escape = true;
      else if (c === '"') inStringa = false;
      continue;
    }
    if (c === '"') {
      inStringa = true;
      continue;
    }
    if (c === "{") {
      if (profondita === 0) inizio = i;
      profondita += 1;
    } else if (c === "}") {
      profondita -= 1;
      if (profondita === 0 && inizio >= 0) {
        try {
          const obj = JSON.parse(testo.slice(inizio, i + 1));
          if (obj && typeof obj === "object" && !Array.isArray(obj)) {
            risultati.push(obj);
          }
        } catch {
          // oggetto non valido
        }
        inizio = -1;
      }
    }
  }

  return risultati;
}

async function estraiExcelConAI(env, gruppo) {
  const contenuto = gruppo.map((r) => `RIGA ${r.n}\n${r.testo}`).join("\n\n");
  const userContent = `Data di oggi: ${oggiIso()}.\n\n${contenuto}`;

  try {
    const { testo: risposta, modello } = await estraiTestoAI(
      env,
      EXCEL_SYSTEM_PROMPT,
      userContent,
      { maxTokens: 2600 }
    );
    const oggetti = estraiOggettiJson(risposta);
    if (oggetti.length === 0) return null;

    const perNumero = new Map();
    oggetti.forEach((item, i) => {
      const n = Number(item.n);
      const chiave = Number.isFinite(n) ? n : gruppo[i]?.n;
      if (chiave !== undefined) perNumero.set(chiave, item);
    });

    if (perNumero.size > 0) {
      return { perNumero, modello };
    }
    return null;
  } catch (errore) {
    const messaggio = errore?.message || String(errore);
    console.warn("Estrazione Excel con AI non riuscita:", messaggio);
    if (/allocation|subrequests|deprecated|quota|free allocation|neurons|4006|limite giornaliero/i.test(messaggio)) {
      const definitivo = new Error(messaggio);
      definitivo.definitivo = true;
      throw definitivo;
    }
    return null;
  }
}

function linkCompleto(link) {
  const pulito = String(link || "").trim();
  if (!pulito) return "";
  return /^https?:\/\//i.test(pulito) ? pulito : `https://${pulito}`;
}

function linkNormalizzato(link) {
  const completo = linkCompleto(link);
  if (!completo) return "";
  try {
    const url = new URL(completo);
    return `${url.hostname.toLowerCase()}${url.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return completo.toLowerCase();
  }
}

// I link generici di un gruppo Facebook non identificano un singolo annuncio.
function linkPerChiave(link) {
  const completo = linkCompleto(link);
  if (!completo) return "";
  try {
    const url = new URL(completo);
    const host = url.hostname.toLowerCase();
    const path = url.pathname.replace(/\/+$/, "");
    if (!path) return "";
    if (/(^|\.)facebook\.com$/.test(host) && /^\/groups\/[^/]+$/i.test(path)) {
      return "";
    }
    return linkNormalizzato(link);
  } catch {
    return linkNormalizzato(link);
  }
}

async function chiaveExcel(riga) {
  const link = linkPerChiave(riga.link);
  const base =
    link ||
    [
      riga.tipo,
      riga.zona,
      riga.via,
      riga.prezzo,
      riga.disponibilita,
      riga.riassunto,
    ]
      .join("|")
      .toLowerCase();

  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(base)
  );
  const hex = [...new Uint8Array(hash)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return hex.slice(0, 24);
}

function contenutoExcel(riga) {
  return [
    tipoDaRiga(riga),
    normalizzaTesto(riga.tipo),
    normalizzaTesto(riga.zona),
    normalizzaTesto(riga.via),
    normalizzaTesto(riga.prezzo),
    normalizzaTesto(riga.disponibilita),
    normalizzaTesto(riga.riassunto),
  ].join("|");
}

function idCasuale() {
  return [...crypto.getRandomValues(new Uint8Array(12))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

const generaPublicId = () => Math.floor(1000 + Math.random() * 9000);

function datiAnnuncioExcel(riga, draft, chiave, hash) {
  const tipo = tipoDaRiga(riga);
  const tipoRiga = valoreValido(riga.tipo);
  const zonaRiga = valoreValido(riga.zona);
  const viaRiga = valoreValido(riga.via);
  const offroCerco = normalizzaTesto(riga.offroCerco);
  // Prezzo, titolo e descrizione vengono presi solo dal testo della riga:
  // l'AI non può inventare cifre, aggettivi o dettagli non scritti.
  const prezzo = /non indicato/i.test(riga.prezzo || "")
    ? 0
    : numeroIt(riga.prezzo);
  if (!(prezzo > 0)) {
    return { errore: "Prezzo non indicato" };
  }

  const cerco =
    offroCerco === "cerco" ||
    (!offroCerco && draft.roommateType === "cerco");
  const propertyType =
    tipoAlloggioDaTesto(tipoRiga) ||
    (TIPOLOGIE.includes(draft.propertyType) ? draft.propertyType : "") ||
    "Camera singola";
  const titleBase = tipoRiga || propertyType;
  const zones = zoneDaRiga(riga);
  const aggiungiZona = (valore) => {
    if (ZONE.includes(valore) && !zones.includes(valore)) zones.push(valore);
  };
  const testoZone = normalizzaTesto(
    `${zonaRiga} ${viaRiga} ${riga.riassunto || ""} ${riga.requisiti || ""} ${riga.tipo || ""}`
  );
  (Array.isArray(draft.zones) ? draft.zones : []).forEach((valore) => {
    if (!ZONE.includes(valore)) return;
    const chiavi = (ZONE_RIGA.find(([nome]) => nome === valore)?.[1] || []).concat(
      normalizzaTesto(valore)
    );
    if (chiavi.some((chiave) => chiave && testoZone.includes(chiave))) {
      aggiungiZona(valore);
    }
  });
  const zone = zones[0] || "";
  const luogoTitolo = zone || viaRiga;
  const title = `${titleBase.charAt(0).toUpperCase()}${titleBase.slice(1)}${
    luogoTitolo ? ` – ${luogoTitolo}` : ""
  }`.slice(0, 100);
  const descrizioneRiga = [
    String(riga.riassunto || "").trim(),
    riga.requisiti && normalizzaTesto(riga.requisiti) !== "non indicato"
      ? `Requisiti: ${String(riga.requisiti).trim()}`
      : "",
  ]
    .filter(Boolean)
    .join(" ")
    .slice(0, 2000);
  const description = (descrizioneRiga || title).slice(0, 2000);
  const testoSubzone = normalizzaTesto(
    `${zonaRiga} ${viaRiga} ${riga.riassunto || ""} ${riga.requisiti || ""} ${riga.tipo || ""}`
  );
  const subzoneAI = testoPulito(draft.subzone, 120);
  const subzone = (
    viaRiga ||
    (subzoneAI &&
    normalizzaTesto(subzoneAI) !== normalizzaTesto(zone) &&
    testoSubzone.includes(normalizzaTesto(subzoneAI))
      ? subzoneAI
      : "") ||
    (zone ? "" : zonaRiga) ||
    ""
  ).slice(0, 120);

  // Le offerte senza posizione non vengono considerate.
  if (!cerco && !zone && !subzone) {
    return { errore: "Posizione non indicata" };
  }

  // La caparra si salva solo se scritta nella riga (colonna o testo):
  // l'AI può leggerla, ma non inventarla.
  const testoCaparra = `${riga.caparra || ""} ${riga.riassunto || ""} ${riga.requisiti || ""} ${riga.prezzo || ""}`;
  const caparraScritta = /caparra/i.test(testoCaparra);
  const caparra = caparraScritta
    ? Number(draft.caparra) > 0
      ? numeroPulito(draft.caparra)
      : caparraDaRiga(riga)
    : 0;

  // Anche i campi ricavati dall'AI vengono accettati solo se la riga contiene
  // un appiglio testuale: altrimenti restano vuoti (nessuna supposizione).
  const testoRequisiti = normalizzaTesto(
    `${riga.requisiti || ""} ${riga.riassunto || ""}`
  );
  const testoSpese = `${riga.prezzo || ""} ${riga.riassunto || ""} ${riga.requisiti || ""}`;
  const expensesExcluded = cerco ? null : speseDaTesto(testoSpese);
  const speseMatch = String(riga.prezzo || "").match(
    /\+\s*(?:circa\s*)?(\d+(?:[.,]\d+)?)\s*€/
  );
  const speseTesto =
    !cerco && expensesExcluded === true
      ? normalizzaTesto(`${riga.riassunto || ""} ${riga.requisiti || ""}`).match(
          /(?:spese|condominio|utenze)\s*(?:circa\s*)?(?:di\s*)?(\d{2,4})/
        )
      : null;
  const expensesAmount =
    !cerco && expensesExcluded === true
      ? speseMatch
        ? numeroIt(speseMatch[1])
        : speseTesto
          ? Number(speseTesto[1])
          : Number(draft.expensesAmount) > 0 &&
              numeroNelTesto(draft.expensesAmount, testoSpese)
            ? numeroPulito(draft.expensesAmount)
            : 0
      : 0;

  const disponibilitaTesto = normalizzaTesto(riga.disponibilita);
  let availableFrom = /^\d{4}-\d{2}-\d{2}$/.test(draft.availableFrom || "")
    ? draft.availableFrom
    : "";
  if (
    !disponibilitaTesto ||
    /non indicato|non specificato/.test(disponibilitaTesto) ||
    /\bfino a\b|\bentro\b/.test(disponibilitaTesto)
  ) {
    availableFrom = "";
  }

  const genereColonna = normalizzaTesto(riga.genere);
  let genderPreference = "";
  if (genereColonna) {
    genderPreference = genereDaColonna(riga.genere);
  } else {
    genderPreference = [
      "Solo ragazze",
      "Preferibilmente ragazze",
      "Solo ragazzi",
      "Preferibilmente ragazzi",
    ].includes(draft.genderPreference)
      ? draft.genderPreference
      : "";
    if (
      (genderPreference.includes("ragazze") &&
        !/donn|ragazz|studentess|femmin/.test(testoRequisiti)) ||
      (genderPreference.includes("ragazzi") &&
        !/maschi|ragazz|uomin/.test(testoRequisiti))
    ) {
      genderPreference = "";
    }
  }

  const occupazioneColonna = normalizzaTesto(riga.occupazione);
  let occupationPreference = "";
  if (occupazioneColonna) {
    occupationPreference =
      OCCUPAZIONI_RIGA.find((o) => normalizzaTesto(o) === occupazioneColonna) ||
      "";
  } else {
    occupationPreference = [
      "Solo studenti",
      "Solo lavoratori",
      "Studenti e lavoratori",
    ].includes(draft.occupationPreference)
      ? draft.occupationPreference
      : "";
    const haStudenti = /student/.test(testoRequisiti);
    const haLavoratori = /lavorator|lavoratric/.test(testoRequisiti);
    if (
      (occupationPreference === "Solo studenti" && !haStudenti) ||
      (occupationPreference === "Solo lavoratori" && !haLavoratori) ||
      (occupationPreference === "Studenti e lavoratori" &&
        !(haStudenti && haLavoratori))
    ) {
      occupationPreference = "";
    }
  }

  const animaliColonna = normalizzaTesto(riga.animali);
  let petsAllowed = null;
  if (animaliColonna) {
    petsAllowed = booleanoDaColonna(riga.animali);
  } else if (/animal/.test(testoRequisiti)) {
    if (/no\s+(?:fumator\w*\s*\/?\s*)?animal|senza animal|animali non ammett|non ammett.*animal/.test(testoRequisiti)) {
      petsAllowed = false;
    } else if (/animali ammessi|animali ok|animali accett/.test(testoRequisiti)) {
      petsAllowed = true;
    }
  }

  const fumatoriColonna = normalizzaTesto(riga.fumatori);
  let smokersAllowed = null;
  if (fumatoriColonna) {
    smokersAllowed = booleanoDaColonna(riga.fumatori);
  } else if (/fumator|fumo/.test(testoRequisiti)) {
    if (/no fumator|non fumator|fumatori non ammess|vietato fumare/.test(testoRequisiti)) {
      smokersAllowed = false;
    } else if (/fumatori ammessi|fumatori ok|fumatori ammess/.test(testoRequisiti)) {
      smokersAllowed = true;
    }
  }

  let durationPreference =
    DURATE.includes(draft.durationPreference) &&
    draft.durationPreference !== "Indifferente"
      ? draft.durationPreference
      : "";
  if (!/breve|lungo|termine|periodo|mes[ei]|ann[oi]/.test(testoRequisiti)) {
    durationPreference = "";
  }

  const dati = {
    title,
    description,
    monthlyPrice: prezzo,
    expensesExcluded: cerco ? null : expensesExcluded,
    expensesAmount,
    deposit: cerco ? 0 : depositoDaRiga(riga, prezzo),
    caparra,
    availableFrom,
    zone,
    zones,
    subzone,
    propertyType,
    genderPreference,
    occupationPreference,
    durationPreference,
    petsAllowed,
    smokersAllowed,
    contactInApp: false,
    photos: [],
    ownerId: "",
    guest: false,
    source: "excel",
    sourceUrl: linkCompleto(riga.link),
    sourceName: (riga.fonte || "").slice(0, 120),
    excelKey: chiave,
    excelRowHash: hash,
  };

  dati.roommateType = cerco ? "cerco" : "offro";
  if (cerco) {
    dati.propertyTypes = [propertyType];
  }

  return { tipo, dati };
}

const CAMPI_CONFRONTO = [
  "title",
  "description",
  "monthlyPrice",
  "expensesExcluded",
  "expensesAmount",
  "deposit",
  "caparra",
  "availableFrom",
  "zone",
  "zones",
  "subzone",
  "propertyType",
  "roommateType",
  "genderPreference",
  "occupationPreference",
  "durationPreference",
  "petsAllowed",
  "smokersAllowed",
  "sourceUrl",
  "sourceName",
];

function stessoValore(a, b) {
  if (Array.isArray(a) || Array.isArray(b)) {
    const uno = Array.isArray(a) ? a : [];
    const due = Array.isArray(b) ? b : [];
    return uno.length === due.length && uno.every((v, i) => v === due[i]);
  }
  return a === b;
}

// Testo del messaggio di servizio in chat per un annuncio creato dall'Excel.
// Segue lo stesso formato di riepilogoChat nel sito.
function riepilogoAnnuncioChat(a, tipo) {
  const casa = tipo === COLLEZIONE_PROPERTIES;
  const cerco =
    (tipo === COLLEZIONE_ROOMMATES || tipo === COLLEZIONE_PROPERTIES) &&
    a.roommateType === "cerco";
  const tipologia =
    Array.isArray(a.propertyTypes) && a.propertyTypes.length
      ? a.propertyTypes.join(", ")
      : a.propertyType || "";
  const categoria = cerco
    ? casa
      ? "Ricerca casa"
      : "Ricerca posto coinquilino/a"
    : casa
      ? "Offerta casa"
      : "Offerta posto coinquilino/a";
  const icona = cerco ? "🔎" : casa ? "🏠" : "👥";
  const cosa = tipologia ? `${categoria}: ${tipologia}` : categoria;

  const preferenza = String(a.genderPreference || "").trim();
  const soloGenere = /^solo\b/i.test(preferenza);
  const sesso = /(?:solo|preferibilmente|preferenza)\s*(?:ragazze|donne|femmine)/i.test(
    preferenza
  )
    ? "femmina"
    : /(?:solo|preferibilmente|preferenza)\s*(?:ragazzi|uomini|maschi)/i.test(
          preferenza
        )
      ? "maschio"
      : "";
  const genereEmoji = sesso === "femmina" ? "🩷" : sesso === "maschio" ? "🩵" : "";
  const rigaTipologia =
    soloGenere && genereEmoji ? `${cosa} ${genereEmoji} ${preferenza}` : cosa;

  const zone = Array.isArray(a.zones) && a.zones.length ? a.zones : a.zone ? [a.zone] : [];
  const zonaTesto = zone.filter(Boolean).join(" • ");
  const rigaZona = zonaTesto || a.subzone || "";

  let rigaPrezzo;
  if (cerco) {
    rigaPrezzo = `Budget: € ${a.monthlyPrice}/mese`;
  } else if (a.expensesExcluded === true) {
    const spese =
      Number(a.expensesAmount) > 0
        ? ` + € ${a.expensesAmount} spese`
        : " + spese escluse";
    rigaPrezzo = `€ ${a.monthlyPrice}/mese${spese}`;
  } else if (a.expensesExcluded === false) {
    rigaPrezzo = `€ ${a.monthlyPrice}/mese (spese incluse)`;
  } else {
    rigaPrezzo = `€ ${a.monthlyPrice}/mese`;
  }

  const rigaCaparra =
    Number(a.caparra) > 0
      ? `🤝 ${cerco ? "Caparra disponibile" : "Caparra"}: € ${a.caparra}`
      : "";

  return [
    `${icona} ${rigaTipologia}`,
    `📍 ${rigaZona || "Zona non indicata"}`,
    `💶 ${rigaPrezzo}`,
    rigaCaparra,
  ]
    .filter(Boolean)
    .join("\n");
}

function dataValida(valore) {
  if (!valore) return null;
  const data = valore instanceof Date ? valore : new Date(valore);
  return Number.isNaN(data.getTime()) ? null : data;
}

// Un annuncio importato dall'Excel scade dopo 3 mesi dall'ultimo aggiornamento
// utile (o dall'importazione se non è mai stato aggiornato).
function annuncioExcelScaduto(annuncio, adesso = new Date()) {
  const riferimento =
    dataValida(annuncio.updatedAt) ||
    dataValida(annuncio.importedAt) ||
    dataValida(annuncio.createdAt);
  if (!riferimento) return false;
  const limite = new Date(adesso.getTime());
  limite.setMonth(limite.getMonth() - MESI_VALIDITA_EXCEL);
  return riferimento.getTime() < limite.getTime();
}

async function leggiScadutiExcel(env) {
  try {
    const documento = await fsLeggiDocumento(env, SCADUTI_EXCEL_DOC);
    const chiavi = documento?.chiavi;
    const mappa = new Map();
    if (chiavi && typeof chiavi === "object") {
      for (const [chiave, hash] of Object.entries(chiavi)) {
        if (typeof hash === "string") mappa.set(chiave, hash);
      }
    }
    return mappa;
  } catch (errore) {
    console.warn("Righe Excel scadute non lette:", errore.message);
    return new Map();
  }
}

async function salvaScadutiExcel(env, mappa) {
  const chiavi = {};
  for (const [chiave, hash] of mappa) chiavi[chiave] = hash;
  await fsSalvaDocumento(env, SCADUTI_EXCEL_DOC, {
    chiavi,
    aggiornatoAt: new Date(),
  });
}

// Elimina definitivamente gli annunci importati dall'Excel più vecchi di 3 mesi.
// Ricorda chiave e impronta della riga: se la riga del foglio non cambia non
// viene reimportata; se cambia torna come nuovo annuncio.
async function eliminaAnnunciExcelScaduti(env, adesso = new Date()) {
  const cache = await leggiAnnunciCache(env);
  const elenco = [
    ...cache.properties.map((doc) => ({
      ...doc,
      _tipo: COLLEZIONE_PROPERTIES,
    })),
    ...cache.roommateAds.map((doc) => ({
      ...doc,
      _tipo: COLLEZIONE_ROOMMATES,
    })),
  ].filter(
    (doc) => doc.source === "excel" && annuncioExcelScaduto(doc, adesso)
  );

  if (elenco.length === 0) return 0;

  await fsCommit(
    env,
    elenco.map((doc) => ({
      delete: nomeDocumento(env, `${doc._tipo}/${doc.id}`),
    }))
  );

  const scaduti = await leggiScadutiExcel(env);
  elenco.forEach((doc) => {
    if (doc.excelKey) scaduti.set(doc.excelKey, String(doc.excelRowHash || ""));
  });
  try {
    await salvaScadutiExcel(env, scaduti);
  } catch (errore) {
    console.warn("Righe Excel scadute non salvate:", errore.message);
  }

  for (const doc of elenco) {
    try {
      await sincronizzaEliminazioneAnnuncio(env, doc.id, doc._tipo, "sistema");
    } catch (errore) {
      console.warn(
        "Messaggi chat dell'annuncio scaduto non rimossi:",
        errore.message
      );
    }
  }

  try {
    await applicaModificheCacheInBlocco(
      env,
      elenco.map((doc) => ({ tipo: doc._tipo, id: doc.id, azione: "delete" })),
      "excel-scaduti"
    );
  } catch (errore) {
    console.warn("Cache non aggiornata dopo scaduti Excel:", errore.message);
  }
  return elenco.length;
}

function dataAnnuncio(doc) {
  return (
    dataValida(doc?.createdAt) ||
    dataValida(doc?.updatedAt) ||
    dataValida(doc?.importedAt) ||
    new Date(0)
  );
}

function stimaByteAnnuncio(doc) {
  try {
    return new TextEncoder().encode(JSON.stringify(doc || {})).length;
  } catch {
    return 0;
  }
}

// Cancella gli annunci più vecchi quando la memoria stimata supera la soglia.
async function pulisciMemoriaAnnunci(env) {
  const limite = Number(env?.MEMORIA_LIMITE_BYTES) || MEMORIA_LIMITE_BYTES_DEFAULT;
  const soglia = limite * MEMORIA_SOGLIA;
  const obiettivo = limite * MEMORIA_OBIETTIVO;

  let cache;
  try {
    cache = await leggiAnnunciCache(env);
  } catch (errore) {
    console.warn("Memoria annunci non leggibile:", errore.message);
    return 0;
  }

  const annunci = [
    ...(cache?.properties || []).map((doc) => ({
      ...doc,
      _tipo: COLLEZIONE_PROPERTIES,
    })),
    ...(cache?.roommateAds || []).map((doc) => ({
      ...doc,
      _tipo: COLLEZIONE_ROOMMATES,
    })),
  ];

  let totale = annunci.reduce((s, doc) => s + stimaByteAnnuncio(doc), 0);
  if (totale <= soglia) return 0;

  const ordinati = [...annunci].sort(
    (a, b) => dataAnnuncio(a).getTime() - dataAnnuncio(b).getTime()
  );

  let eliminati = 0;
  const eliminatiExcel = new Map();
  const modificheCache = [];
  for (const doc of ordinati) {
    if (totale <= obiettivo) break;
    const byte = stimaByteAnnuncio(doc);
    try {
      const writes = [
        { delete: nomeDocumento(env, `${doc._tipo}/${doc.id}`) },
      ];
      if (doc.guest === true) {
        writes.push({
          delete: nomeDocumento(env, `guestListingSecrets/${doc.id}`),
        });
      }
      await fsCommit(env, writes);
      try {
        await sincronizzaEliminazioneAnnuncio(env, doc.id, doc._tipo, "sistema");
      } catch (errore) {
        console.warn(
          "Messaggi chat dell'annuncio rimosso per memoria non aggiornati:",
          errore.message
        );
      }
      if (doc.source === "excel" && doc.excelKey) {
        eliminatiExcel.set(
          String(doc.excelKey),
          String(doc.excelRowHash || "")
        );
      }
      modificheCache.push({
        tipo: doc._tipo,
        id: doc.id,
        azione: "delete",
      });
      totale -= byte;
      eliminati += 1;
    } catch (errore) {
      console.warn(
        `Eliminazione annuncio ${doc.id} per memoria non riuscita:`,
        errore.message
      );
    }
  }

  // Ricorda le righe Excel rimosse per memoria: il prossimo import non le
  // deve ricreare.
  if (eliminatiExcel.size > 0) {
    try {
      const scaduti = await leggiScadutiExcel(env);
      for (const [chiave, hash] of eliminatiExcel) {
        scaduti.set(chiave, hash);
      }
      await salvaScadutiExcel(env, scaduti);
    } catch (errore) {
      console.warn(
        "Righe Excel rimosse per memoria non ricordate:",
        errore.message
      );
    }
  }

  if (eliminati > 0) {
    try {
      await applicaModificheCacheInBlocco(env, modificheCache, "memoria");
    } catch (errore) {
      console.warn("Cache non aggiornata dopo pulizia memoria:", errore.message);
    }
  }
  return eliminati;
}

async function eseguiImportExcel(env, trigger) {
  const inizio = Date.now();
  const adesso = new Date();
  const stato = {
    lastRunAt: adesso,
    trigger,
    esito: "ok",
    errore: "",
    righe: 0,
    creati: 0,
    aggiornati: 0,
    invariati: 0,
    saltati: 0,
    duplicati: 0,
    eliminati: 0,
    scaduti: 0,
    conAI: 0,
    fallback: 0,
    problemi: [],
    modello: "",
    totaleExcel: 0,
    durataMs: 0,
  };

  try {
    // Prima elimina gli annunci Excel più vecchi di 3 mesi.
    try {
      stato.eliminati = await eliminaAnnunciExcelScaduti(env, adesso);
    } catch (errore) {
      console.warn(
        "Eliminazione annunci Excel scaduti non riuscita:",
        errore.message
      );
    }

    const scaduti = await leggiScadutiExcel(env);
    let scadutiCambiati = false;
    const righe = (await scaricaRigheExcel(env)).map((r, i) => ({
      ...r,
      n: i + 1,
    }));
    stato.righe = righe.length;

    if (righe.length === 0) {
      throw new Error("Il foglio Excel non contiene annunci.");
    }

    // Gli annunci esistenti si leggono una sola volta dalla cache del Worker
    // (non piu in blocco da Firestore a ogni controllo del foglio).
    const cacheAnnunci = await leggiAnnunciCache(env);
    const esistenti = new Map();
    const linkEsistenti = new Map();
    for (const collezione of [COLLEZIONE_PROPERTIES, COLLEZIONE_ROOMMATES]) {
      const documenti =
        collezione === COLLEZIONE_PROPERTIES
          ? cacheAnnunci.properties
          : cacheAnnunci.roommateAds;
      documenti.forEach((doc) => {
        const voce = { ...doc, _tipo: collezione };
        if (doc.source === "excel" && doc.excelKey) {
          esistenti.set(doc.excelKey, voce);
        }
        const linkEsistente = linkPerChiave(doc.sourceUrl || "");
        if (linkEsistente) linkEsistenti.set(linkEsistente, voce);
      });
    }

    // Per ogni riga: chiave (dal link), impronta del contenuto e tipo atteso.
    // Una riga già pubblicata e non cambiata non richiede nessuna AI.
    // Le righe duplicate nel foglio (stesso link o stesso contenuto) e quelle
    // con lo stesso link di un annuncio già presente vengono saltate.
    const vistiLink = new Map();
    const vistiContenuto = new Map();
    const lavori = [];
    for (const riga of righe) {
      const chiave = await chiaveExcel(riga);
      const hash = await hashRigaExcel(riga);
      const tipoAtteso = tipoDaRiga(riga);
      const esistente = esistenti.get(chiave) || null;
      const rigaScaduta = scaduti.get(chiave) === hash;
      if (!rigaScaduta && scaduti.has(chiave)) {
        // La riga è cambiata: può tornare come nuovo annuncio.
        scaduti.delete(chiave);
        scadutiCambiati = true;
      }
      const prezzoMancante =
        !esistente &&
        (/non indicato/i.test(riga.prezzo || "") || !(numeroIt(riga.prezzo) > 0));

      const linkKey = linkPerChiave(riga.link);
      const contenutoKey = contenutoExcel(riga);
      let motivoDuplicato = "";
      if (!prezzoMancante && !rigaScaduta) {
        const rigaDuplicata =
          (linkKey && vistiLink.get(linkKey)) ||
          vistiContenuto.get(contenutoKey) ||
          null;
        if (rigaDuplicata) {
          motivoDuplicato = `Duplicato della riga ${rigaDuplicata} del foglio`;
        } else if (linkKey && linkEsistenti.has(linkKey)) {
          const perLink = linkEsistenti.get(linkKey);
          const stessoAnnuncio =
            esistente &&
            perLink.id === esistente.id &&
            perLink._tipo === esistente._tipo;
          if (!stessoAnnuncio) {
            motivoDuplicato = "Già presente tra gli annunci (stesso link)";
          }
        }
        if (!motivoDuplicato) {
          if (linkKey) vistiLink.set(linkKey, riga.n);
          vistiContenuto.set(contenutoKey, riga.n);
        }
      }
      const duplicato = Boolean(motivoDuplicato);
      const daElaborare =
        !rigaScaduta &&
        !prezzoMancante &&
        !duplicato &&
        (!esistente ||
          esistente.excelRowHash !== hash ||
          esistente._tipo !== tipoAtteso);
      lavori.push({
        riga,
        chiave,
        hash,
        esistente,
        daElaborare,
        prezzoMancante,
        duplicato,
        motivoDuplicato,
        scaduto: rigaScaduta,
      });
    }

    // Estrazione AI a gruppi di 4 righe solo per le righe nuove o cambiate.
    // Se l'AI non è disponibile si usa la conversione di riserva.
    const bozze = new Map();
    let aiBloccato = false;
    const daEstrarre = lavori.filter((l) => l.daElaborare);
    const DIM_GRUPPO = 4;

    for (let i = 0; i < daEstrarre.length; i += DIM_GRUPPO) {
      const gruppoLavori = daEstrarre.slice(i, i + DIM_GRUPPO);

      if (!aiBloccato) {
        const gruppo = gruppoLavori.map((l) => ({
          n: l.riga.n,
          testo: testoRigaExcel(l.riga),
        }));

        let batch = null;
        try {
          batch = await estraiExcelConAI(env, gruppo);
        } catch (errore) {
          console.warn("Estrazione Excel con AI non riuscita:", errore.message);
          if (errore?.definitivo) aiBloccato = true;
        }

        if (batch) {
          stato.modello = batch.modello;
          gruppoLavori.forEach((l) => {
            const item = batch.perNumero.get(l.riga.n);
            if (!item) return;
            bozze.set(l.riga.n, {
              draft: normalizzaDraft(item, {
                consentiZonaVuota: true,
                consentiCampiVuoti: true,
              }),
              ai: true,
            });
          });
        }
      }

      gruppoLavori.forEach((l) => {
        if (!bozze.has(l.riga.n)) {
          bozze.set(l.riga.n, { draft: draftDaRigaExcel(l.riga), ai: false });
        }
      });
    }

    const writes = [];
    const modificheCache = [];
    let creati = 0;
    let aggiornati = 0;
    let invariati = 0;
    let saltati = 0;
    let duplicati = 0;
    let righeScadute = 0;

    for (const lavoro of lavori) {
      const { riga, chiave, hash, esistente, daElaborare, prezzoMancante } = lavoro;

      if (lavoro.scaduto) {
        righeScadute += 1;
        continue;
      }

      if (prezzoMancante) {
        saltati += 1;
        stato.problemi.push({
          n: riga.n,
          titolo: riga.tipo || "Riga",
          motivo: "Prezzo non indicato",
        });
        continue;
      }

      if (lavoro.duplicato) {
        duplicati += 1;
        stato.problemi.push({
          n: riga.n,
          titolo: riga.tipo || "Riga",
          motivo: lavoro.motivoDuplicato,
        });
        continue;
      }

      if (!daElaborare) {
        invariati += 1;
        continue;
      }

      const b = bozze.get(riga.n);
      if (!b) {
        saltati += 1;
        stato.problemi.push({
          n: riga.n,
          titolo: riga.tipo || "Riga",
          motivo: "Estrazione non riuscita",
        });
        continue;
      }

      if (b.ai) stato.conAI += 1;
      else stato.fallback += 1;

      const risultato = datiAnnuncioExcel(riga, b.draft, chiave, hash);
      if (risultato.errore) {
        saltati += 1;
        stato.problemi.push({
          n: riga.n,
          titolo: riga.tipo || "Riga",
          motivo: risultato.errore,
        });
        continue;
      }

      const { tipo, dati } = risultato;

      if (esistente && esistente._tipo !== tipo) {
        // Sposta l'annuncio nella collezione corretta mantenendo i dati.
        writes.push({
          delete: nomeDocumento(env, `${esistente._tipo}/${esistente.id}`),
        });
        const spostato = {
          ...dati,
          publicId: esistente.publicId || generaPublicId(),
          status: esistente.status || "active",
          verified: esistente.verified === true,
          reportsCount: esistente.reportsCount || 0,
          likes: esistente.likes || 0,
          dislikes: esistente.dislikes || 0,
          createdAt: esistente.createdAt ? new Date(esistente.createdAt) : adesso,
          importedAt: esistente.importedAt ? new Date(esistente.importedAt) : adesso,
          updatedAt: adesso,
        };
        writes.push({
          update: {
            name: nomeDocumento(env, `${tipo}/${esistente.id}`),
            fields: toFields(spostato),
          },
        });
        esistenti.set(chiave, { ...spostato, id: esistente.id, _tipo: tipo });
        modificheCache.push({
          tipo: esistente._tipo,
          id: esistente.id,
          azione: "delete",
        });
        modificheCache.push({
          tipo,
          id: esistente.id,
          azione: "set",
          dati: { ...spostato, id: esistente.id },
        });
        aggiornati += 1;
        continue;
      }

      if (esistente) {
        const modifiche = {};
        CAMPI_CONFRONTO.forEach((campo) => {
          if (!stessoValore(esistente[campo], dati[campo])) {
            modifiche[campo] = dati[campo];
          }
        });

        const semantiche = Object.keys(modifiche).length > 0;
        modifiche.excelRowHash = hash;
        if (semantiche) modifiche.updatedAt = adesso;

        writes.push({
          update: {
            name: nomeDocumento(env, `${tipo}/${esistente.id}`),
            fields: toFields(modifiche),
          },
          updateMask: { fieldPaths: Object.keys(modifiche) },
        });
        esistenti.set(chiave, { ...esistente, ...modifiche });
        if (semantiche) {
          modificheCache.push({
            tipo,
            id: esistente.id,
            azione: "set",
            dati: { ...esistente, ...modifiche, id: esistente.id },
          });
          aggiornati += 1;
        } else {
          invariati += 1;
        }
        continue;
      }

      const nuovoId = idCasuale();
      const completo = {
        ...dati,
        publicId: generaPublicId(),
        status: "active",
        verified: false,
        reportsCount: 0,
        likes: 0,
        dislikes: 0,
        createdAt: adesso,
        importedAt: adesso,
        updatedAt: adesso,
      };

      writes.push({
        update: {
          name: nomeDocumento(env, `${tipo}/${nuovoId}`),
          fields: toFields(completo),
        },
        currentDocument: { exists: false },
      });
      // Ogni nuovo annuncio dell'Excel viene annunciato anche in chat.
      writes.push({
        update: {
          name: nomeDocumento(env, `chatMessages/${idCasuale()}`),
          fields: toFields({
            type: "listing",
            event: "new",
            text: riepilogoAnnuncioChat(completo, tipo),
            listingId: nuovoId,
            listingType: tipo,
            listingTitle: completo.title || "",
            senderId: "",
            createdAt: adesso,
          }),
        },
        currentDocument: { exists: false },
      });
      esistenti.set(chiave, { ...completo, id: nuovoId, _tipo: tipo });
      modificheCache.push({
        tipo,
        id: nuovoId,
        azione: "set",
        dati: { ...completo, id: nuovoId },
      });
      creati += 1;
    }

    await fsCommit(env, writes);

    if (modificheCache.length > 0) {
      try {
        await applicaModificheCacheInBlocco(env, modificheCache, "excel");
      } catch (errore) {
        console.warn("Cache non aggiornata dopo import Excel:", errore.message);
        try {
          await ricostruisciCacheAnnunciDaFirestore(env, "excel-riparazione");
        } catch (errore2) {
          console.warn("Ricostruzione cache non riuscita:", errore2.message);
        }
      }
    }

    if (scadutiCambiati) {
      try {
        await salvaScadutiExcel(env, scaduti);
      } catch (errore) {
        console.warn("Righe Excel scadute non aggiornate:", errore.message);
      }
    }

    stato.creati = creati;
    stato.aggiornati = aggiornati;
    stato.invariati = invariati;
    stato.saltati = saltati;
    stato.duplicati = duplicati;
    stato.scaduti = righeScadute;
    stato.problemi = stato.problemi.slice(0, 40);
    stato.totaleExcel = esistenti.size;
    stato.durataMs = Date.now() - inizio;
  } catch (errore) {
    console.error("Import Excel non riuscito:", errore);
    stato.esito = "errore";
    stato.errore = errore.message || "Import non riuscito";
    stato.durataMs = Date.now() - inizio;
  }

  try {
    await fsSalvaDocumento(env, STATO_EXCEL_DOC, stato);
  } catch (errore) {
    console.error("Stato import Excel non salvato:", errore);
  }

  return stato;
}

// ---------------------------------------------------------------------------
// Promemoria annunci: avvisa chi ha un annuncio online da 3 settimane.
// La notifica ha i pulsanti "Ancora disponibile" e "Elimina annuncio".
// ---------------------------------------------------------------------------
const GIORNI_PROMEMORIA = 21;
const GIORNI_RIPETIZIONE_PROMEMORIA = 14;
const MAX_PROMEMORIA_PER_GIRO = 40;
const MILLISECONDI_GIORNO = 24 * 60 * 60 * 1000;

async function inviaPromemoriaAnnunci(env) {
  const adesso = Date.now();
  const soglia = adesso - GIORNI_PROMEMORIA * MILLISECONDI_GIORNO;
  const ripeti = GIORNI_RIPETIZIONE_PROMEMORIA * MILLISECONDI_GIORNO;
  const scritture = [];
  let inviati = 0;

  for (const tipo of D1_TIPI_ANNUNCI) {
    const lista = await d1TuttiAnnunci(env, tipo);
    for (const annuncio of lista) {
      if (inviati >= MAX_PROMEMORIA_PER_GIRO) break;
      if ((annuncio.status || "active") !== "active") continue;
      if (!annuncio.ownerId || annuncio.guest === true || annuncio.sourceUrl) continue;
      if (annuncio.source === "excel") continue;

      const creato = Date.parse(annuncio.createdAt || "");
      if (!Number.isFinite(creato)) continue;
      const ultimaConferma = Date.parse(annuncio.ultimaConfermaAt || "") || creato;
      if (ultimaConferma > soglia) continue;

      const ultimoPromemoria = Date.parse(annuncio.promemoriaInviatoAt || "") || 0;
      if (ultimoPromemoria && adesso - ultimoPromemoria < ripeti) continue;

      const titolo = String(annuncio.title || "il tuo annuncio").slice(0, 120);
      const messaggio =
        `Il tuo annuncio "${titolo}" è ancora disponibile? ` +
        "Confermalo per tenerlo online oppure eliminalo.";
      const id = `promemoria_${tipo}_${annuncio.id}_${adesso}`;

      scritture.push({
        update: {
          name: nomeDocumento(env, `notifications/${id}`),
          fields: toFields({
            userId: annuncio.ownerId,
            type: "renew",
            message: messaggio,
            listingId: annuncio.id,
            listingType: tipo,
            read: false,
            createdAt: new Date(adesso),
          }),
        },
      });
      scritture.push({
        update: {
          name: nomeDocumento(env, `pushJobs/${id}`),
          fields: toFields({
            userId: annuncio.ownerId,
            title: "⏳ Il tuo annuncio è ancora disponibile?",
            body: messaggio,
            url: "/notifiche",
            createdAt: new Date(adesso),
          }),
        },
      });

      // Segna il promemoria inviato: non si ripete per 14 giorni.
      await d1SalvaAnnuncio(env, tipo, annuncio.id, {
        ...annuncio,
        promemoriaInviatoAt: new Date(adesso).toISOString(),
      });
      inviati += 1;
    }
  }

  if (scritture.length) await fsCommit(env, scritture);
  return inviati;
}

// ---------------------------------------------------------------------------
// Handler HTTP
// ---------------------------------------------------------------------------
export default {
  async scheduled(event, env) {
    const cron = event?.cron || "";
    const prova = cron === "* * * * *";

    try {
      await sincronizzaChatOrfani(env);
    } catch (errore) {
      console.error("Sincronizzazione chat non riuscita:", errore.message);
    }
    await eseguiImportExcel(env, prova ? "prova" : "cron");
    try {
      const rimossi = await pulisciMemoriaAnnunci(env);
      if (rimossi > 0) {
        console.log(`Pulizia memoria: ${rimossi} annunci rimossi.`);
      }
    } catch (errore) {
      console.error("Pulizia memoria non riuscita:", errore.message);
    }
    try {
      const promemoria = await inviaPromemoriaAnnunci(env);
      if (promemoria > 0) {
        console.log(`Promemoria annunci inviati: ${promemoria}.`);
      }
    } catch (errore) {
      console.error("Promemoria annunci non riusciti:", errore.message);
    }
  },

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
        endpoints: [
          "/health",
          "/api/geocode",
          "/api/posizione-civico",
          "/api/annunci",
          "/api/annunci/dettaglio",
          "/api/annunci/versione",
          "/api/annunci/ricostruisci",
          "/api/estrai",
          "/api/estrai-ospite",
          "/api/chat/pubblica",
          "/api/annunci/salva",
          "/api/annunci/miei",
          "/api/annunci/ospite",
          "/api/annunci/elimina-ospite",
          "/api/annunci/elimina",
          "/api/admin/annunci",
          "/api/chat/sincronizza-eliminato",
          "/api/excel/importa",
        ],
      });
    }

    // Annunci per liste e mappa: arrivano dalla cache a blocchi del Worker.
    // - senza parametri: risposta completa (nella Cache API per revisione)
    // - ?tipo=properties|roommateAds: solo quel tipo
    // - ?rev=N: 304 se nulla e cambiato, altrimenti solo le modifiche dopo N
    // - If-None-Match: 304 se coincide (compatibilita col vecchio sito)
    if (url.pathname === "/api/annunci" && request.method === "GET") {
      // Chi non ha un account può vedere gli annunci attivi, ma senza
      // contatti e link (campi tolti dalla risposta).
      const intestazione = (request.headers.get("authorization") || "").trim();
      const ospite = !intestazione;
      if (!ospite) {
        const sessione = await verificaSessione(request, env);
        if (sessione.errore) return sessione.errore;
      }

      try {
        const tipoRichiesto = url.searchParams.get("tipo") || "";
        const tipi = CACHE_ANNUNCI_TIPI.includes(tipoRichiesto)
          ? [tipoRichiesto]
          : CACHE_ANNUNCI_TIPI;
        const meta = await assicuraCacheAnnunci(env, "api annunci");
        const revisione = Number(meta.revisione);
        const etag = `"${revisione}"`;
        const pubblico = ospite;

        const revParam = (url.searchParams.get("rev") || "").trim();
        const revClient = /^\d+$/.test(revParam) ? Number(revParam) : null;
        const ifNoneMatch = (request.headers.get("if-none-match") || "")
          .replace(/^W\//, "")
          .trim();

        if (
          (revClient !== null && revClient === revisione) ||
          (revClient === null &&
            !revParam &&
            ifNoneMatch &&
            ifNoneMatch === etag)
        ) {
          return new Response(null, {
            status: 304,
            headers: { ETag: etag, "Cache-Control": "no-store", ...CORS },
          });
        }

        const intestazioni = {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          ETag: etag,
          ...CORS,
        };

        if (revClient !== null) {
          const corpo = await componiRispostaModificheCache(
            env,
            meta,
            revClient,
            tipi,
            pubblico
          );
          if (corpo) {
            return new Response(corpo, { status: 200, headers: intestazioni });
          }
        }

        // Risposta completa: dalla Cache API se già pronta per questa revisione.
        const chiaveCache = `https://cache-affitto-bologna.internal/annunci?rev=${revisione}&g=${encodeURIComponent(
          `${meta.gen?.[COLLEZIONE_PROPERTIES] || ""}-${meta.gen?.[COLLEZIONE_ROOMMATES] || ""}`
        )}&t=${tipi.join(",")}&v=${pubblico ? "p" : "u"}`;
        const inCache = await leggiRispostaCacheEdge(chiaveCache);
        if (inCache) {
          const testo = await inCache.text();
          return new Response(testo, { status: 200, headers: intestazioni });
        }

        const corpo = await componiRispostaCompletaCache(
          env,
          meta,
          tipi,
          pubblico
        );
        await salvaRispostaCacheEdge(chiaveCache, corpo);
        return new Response(corpo, { status: 200, headers: intestazioni });
      } catch (errore) {
        return rispostaJson(
          { ok: false, error: `Annunci non disponibili: ${errore.message}` },
          502
        );
      }
    }

    // Dettaglio di un singolo annuncio: una sola lettura Firestore.
    if (url.pathname === "/api/annunci/dettaglio" && request.method === "GET") {
      const intestazione = (request.headers.get("authorization") || "").trim();
      const ospite = !intestazione;
      if (!ospite) {
        const sessione = await verificaSessione(request, env);
        if (sessione.errore) return sessione.errore;
      }

      const tipo = (url.searchParams.get("tipo") || "").trim();
      const id = (url.searchParams.get("id") || "").trim();
      if (
        !CACHE_ANNUNCI_TIPI.includes(tipo) ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(id)
      ) {
        return rispostaJson({ ok: false, error: "Annuncio non valido." }, 400);
      }

      try {
        const annuncio = await fsLeggiDocumento(env, `${tipo}/${id}`);
        if (!annuncio) {
          return rispostaJson({ ok: false, error: "Annuncio non trovato." }, 404);
        }
        if (ospite) {
          if ((annuncio.status || "active") !== "active") {
            return rispostaJson({ ok: false, error: "Annuncio non trovato." }, 404);
          }
          const { ownerId, sourceUrl, sourceName, reportsCount, ...pubblico } =
            annuncio;
          return rispostaJson({
            ok: true,
            ospite: true,
            annuncio: { ...pubblico, id },
          });
        }
        return rispostaJson({ ok: true, annuncio: { ...annuncio, id } });
      } catch (errore) {
        return rispostaJson(
          { ok: false, error: `Annuncio non disponibile: ${errore.message}` },
          502
        );
      }
    }

    // Chiamato dal sito dopo una modifica a un annuncio. Con
    // { modifiche: [{ tipo, id }] } il Worker rilegge solo quei documenti e
    // aggiorna un solo blocco. Senza modifiche ricostruisce tutta la cache.
    if (url.pathname === "/api/annunci/versione" && request.method === "POST") {
      let body = {};
      try {
        body = await request.json();
      } catch {
        // corpo facoltativo
      }
      const motivo = String(body?.motivo || "client").slice(0, 80);
      const modifiche = Array.isArray(body?.modifiche) ? body.modifiche : [];
      const intestazione = (request.headers.get("authorization") || "").trim();

      try {
        if (intestazione) {
          const sessione = await verificaSessione(request, env);
          if (sessione.errore) return sessione.errore;
          if (modifiche.length > 0) {
            const ammesse = normalizzaModificheCache(modifiche)
              .slice(0, 50)
              .map((m) => ({
                tipo: m.tipo,
                id: m.id,
                azione: "auto",
              }));
            const meta = await registraModificheCacheAnnunci(
              env,
              ammesse,
              motivo
            );
            return rispostaJson({
              ok: true,
              rev: meta?.revisione,
              versione: String(meta?.revisione || ""),
            });
          }
          const versione = await invalidaCacheAnnunci(env, motivo);
          return rispostaJson({
            ok: true,
            rev: Number(versione),
            versione,
          });
        }

        // Ospite: puo segnalare solo modifiche fatte con il token del suo annuncio.
        const token = String(body?.token || "").trim();
        if (modifiche.length === 0 || !token) {
          return rispostaJson({ ok: false, error: "Accesso richiesto." }, 401);
        }
        const ammesse = [];
        for (const modifica of modifiche.slice(0, 20)) {
          const tipo = modifica?.tipo;
          const id = String(modifica?.id || "").trim();
          if (
            !CACHE_ANNUNCI_TIPI.includes(tipo) ||
            !/^[A-Za-z0-9_-]{1,128}$/.test(id)
          ) {
            continue;
          }
          const segreto = await fsLeggiDocumento(
            env,
            `guestListingSecrets/${id}`
          );
          if (!segreto || segreto.token !== token) continue;
          ammesse.push({ tipo, id, azione: "auto" });
        }
        if (ammesse.length === 0) {
          return rispostaJson(
            { ok: false, error: "Modifica non autorizzata." },
            403
          );
        }
        const meta = await registraModificheCacheAnnunci(
          env,
          ammesse,
          motivo
        );
        return rispostaJson({
          ok: true,
          rev: meta?.revisione,
          versione: String(meta?.revisione || ""),
        });
      } catch (errore) {
        return rispostaJson(
          { ok: false, error: `Cache non aggiornata: ${errore.message}` },
          502
        );
      }
    }

    // Ricostruisce tutta la cache (solo admin, per manutenzione).
    if (
      url.pathname === "/api/annunci/ricostruisci" &&
      request.method === "POST"
    ) {
      const admin = await verificaAdmin(request, env);
      if (admin.errore) return admin.errore;
      try {
        const meta = await ricostruisciCacheAnnunciDaFirestore(env, "admin");
        return rispostaJson({
          ok: true,
          rev: meta.revisione,
          versione: String(meta.revisione),
          conteggi: meta.conteggi,
          blocchi: meta.blocchi,
        });
      } catch (errore) {
        return rispostaJson(
          { ok: false, error: `Ricostruzione non riuscita: ${errore.message}` },
          502
        );
      }
    }

    // Posizione pubblica di una via con civico per la mappa degli annunci.
    if (url.pathname === "/api/posizione-civico" && request.method === "POST") {
      let body;
      try {
        body = await request.json();
      } catch {
        return rispostaJson({ ok: false, error: "Richiesta non valida." }, 400);
      }

      const indirizzo = String(body?.indirizzo || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 200);

      if (!indirizzo) {
        return rispostaJson({ ok: false, error: "Inserisci una via." }, 400);
      }
      if (!/(?:via|viale|piazza|piazzale|strada|vicolo|largo|rotonda|circonvallazione|borgo)\b/i.test(indirizzo)) {
        return rispostaJson({ ok: false, error: "Via non valida." }, 400);
      }

      try {
        const posizione = await posizioneCivico(env, indirizzo);
        if (!posizione) {
          return rispostaJson(
            { ok: false, error: "Via non trovata nell'area di Bologna." },
            404
          );
        }
        return rispostaJson({ ok: true, ...posizione });
      } catch (errore) {
        return rispostaJson(
          { ok: false, error: `Geocodifica non riuscita: ${errore.message}` },
          502
        );
      }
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
            { ok: false, error: "Indirizzo non trovato nell'area di Bologna." },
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

    // Pubblica in chat -> sistema: l'AI riconosce un annuncio e lo crea.
    if (url.pathname === "/api/chat/pubblica" && request.method === "POST") {
      let body;
      try {
        body = await request.json();
      } catch {
        return rispostaJson({ ok: false, error: "Richiesta non valida." }, 400);
      }

      const messageId = String(body?.messageId || "").trim();
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(messageId)) {
        return rispostaJson({ ok: false, error: "Messaggio non valido." }, 400);
      }

      try {
        const messaggio = await fsLeggiDocumento(
          env,
          `chatMessages/${messageId}`
        );
        if (!messaggio) {
          return rispostaJson(
            { ok: false, error: "Messaggio non trovato." },
            404
          );
        }
        if (
          messaggio.type !== "user" ||
          messaggio.deleted === true ||
          !String(messaggio.text || "").trim()
        ) {
          return rispostaJson({
            ok: true,
            pubblicato: false,
            motivo: "Messaggio non pubblicabile.",
          });
        }

        const senderId = String(messaggio.senderId || "");
        const guest = messaggio.guest === true || !senderId;

        if (!guest) {
          const utente = await verificaUtente(request, env);
          if (utente.errore) return utente.errore;
          if (utente.uid !== senderId && utente.profilo?.role !== "admin") {
            return rispostaJson(
              { ok: false, error: "Non puoi pubblicare questo messaggio." },
              403
            );
          }
        } else if (messaggio.guest !== true) {
          return rispostaJson(
            { ok: false, error: "Autore del messaggio non valido." },
            403
          );
        }

        const risultato = await pubblicaAnnuncioDaChat(
          env,
          messageId,
          senderId,
          guest
        );
        if (risultato.errore) {
          return rispostaJson(
            { ok: false, error: risultato.errore },
            risultato.stato || 400
          );
        }
        return rispostaJson({ ok: true, ...risultato });
      } catch (errore) {
        return rispostaJson(
          {
            ok: false,
            error: `Pubblicazione annuncio non riuscita: ${errore.message}`,
          },
          502
        );
      }
    }

    // Annunci dell'utente collegato (lettura completa da D1).
    if (url.pathname === "/api/annunci/miei" && request.method === "GET") {
      const utente = await verificaUtente(request, env);
      if (utente.errore) return utente.errore;
      try {
        const [properties, roommateAds] = await Promise.all([
          d1TuttiAnnunci(env, COLLEZIONE_PROPERTIES),
          d1TuttiAnnunci(env, COLLEZIONE_ROOMMATES),
        ]);
        const miei = (lista) => lista.filter((a) => a.ownerId === utente.uid);
        return rispostaJson({
          ok: true,
          properties: miei(properties),
          roommateAds: miei(roommateAds),
        });
      } catch (errore) {
        return rispostaJson(
          { ok: false, error: `Annunci non disponibili: ${errore.message}` },
          502
        );
      }
    }

    // Tutti gli annunci per le pagine di amministrazione (solo admin).
    if (url.pathname === "/api/admin/annunci" && request.method === "GET") {
      const admin = await verificaAdmin(request, env);
      if (admin.errore) return admin.errore;
      try {
        const [properties, roommateAds] = await Promise.all([
          d1TuttiAnnunci(env, COLLEZIONE_PROPERTIES),
          d1TuttiAnnunci(env, COLLEZIONE_ROOMMATES),
        ]);
        return rispostaJson({ ok: true, properties, roommateAds });
      } catch (errore) {
        return rispostaJson(
          { ok: false, error: `Annunci non disponibili: ${errore.message}` },
          502
        );
      }
    }

    // Crea o aggiorna un annuncio (proprietario o admin).
    if (url.pathname === "/api/annunci/salva" && request.method === "POST") {
      const utente = await verificaUtente(request, env);
      if (utente.errore) return utente.errore;
      const admin = utente.profilo?.role === "admin";

      let body;
      try {
        body = await request.json();
      } catch {
        return rispostaJson({ ok: false, error: "Richiesta non valida." }, 400);
      }

      const tipo = String(body?.tipo || "").trim();
      if (!D1_TIPI_ANNUNCI.includes(tipo)) {
        return rispostaJson({ ok: false, error: "Tipo annuncio non valido." }, 400);
      }
      const idRichiesto = String(body?.id || "").trim();
      if (idRichiesto && !/^[A-Za-z0-9_-]{1,128}$/.test(idRichiesto)) {
        return rispostaJson({ ok: false, error: "Annuncio non valido." }, 400);
      }
      const datiIn = body?.dati && typeof body.dati === "object" ? body.dati : {};
      const campiIn = body?.campi && typeof body.campi === "object" ? body.campi : null;

      try {
        const adesso = new Date().toISOString();
        let id = idRichiesto;
        let annuncio;

        if (id) {
          const esistente = await d1LeggiAnnuncio(env, tipo, id);
          if (!esistente) {
            return rispostaJson({ ok: false, error: "Annuncio non trovato." }, 404);
          }
          if (!admin && esistente.ownerId !== utente.uid) {
            return rispostaJson(
              { ok: false, error: "Non puoi modificare questo annuncio." },
              403
            );
          }
          const modifiche = { ...(campiIn || datiIn) };
          if (!admin) delete modifiche.ownerId;
          annuncio = {
            ...esistente,
            ...modifiche,
            updatedAt: adesso,
          };
          delete annuncio.id;
          await d1SalvaAnnuncio(env, tipo, id, annuncio);
        } else {
          id = idCasuale();
          const campi = { ...datiIn };
          if (!admin && body?.ownerId) delete campi.ownerId;
          annuncio = {
            ...campi,
            ownerId: admin && body?.ownerId ? String(body.ownerId) : campi.ownerId || utente.uid,
            publicId: campi.publicId || generaPublicId(),
            status: campi.status || "active",
            verified: campi.verified === true,
            reportsCount: Number(campi.reportsCount) || 0,
            likes: Number(campi.likes) || 0,
            dislikes: Number(campi.dislikes) || 0,
            createdAt: campi.createdAt || adesso,
            updatedAt: adesso,
          };
          delete annuncio.id;
          await d1SalvaAnnuncio(env, tipo, id, annuncio);
        }

        await registraModificheCacheAnnunci(
          env,
          [{ tipo, id, azione: "set", dati: { ...annuncio, id } }],
          "salvataggio annuncio"
        );
        return rispostaJson({ ok: true, id, annuncio: { ...annuncio, id } });
      } catch (errore) {
        return rispostaJson(
          { ok: false, error: `Salvataggio non riuscito: ${errore.message}` },
          502
        );
      }
    }

    // Pubblica un annuncio come ospite in D1 con token per eliminarlo.
    if (url.pathname === "/api/annunci/ospite" && request.method === "POST") {
      let body;
      try {
        body = await request.json();
      } catch {
        return rispostaJson({ ok: false, error: "Richiesta non valida." }, 400);
      }
      const tipo = String(body?.tipo || "").trim();
      if (!D1_TIPI_ANNUNCI.includes(tipo)) {
        return rispostaJson({ ok: false, error: "Tipo annuncio non valido." }, 400);
      }
      const dati = body?.dati && typeof body.dati === "object" ? body.dati : {};
      try {
        const id = idCasuale();
        const adesso = new Date().toISOString();
        const token = Array.from(crypto.getRandomValues(new Uint8Array(24)))
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
        const annuncio = {
          ...dati,
          ownerId: "",
          guest: true,
          contactInApp: false,
          publicId: generaPublicId(),
          status: "active",
          verified: false,
          reportsCount: 0,
          likes: 0,
          dislikes: 0,
          createdAt: adesso,
          updatedAt: adesso,
        };
        delete annuncio.id;
        await d1SalvaAnnuncio(env, tipo, id, annuncio);
        await d1SalvaSegreto(env, id, {
          listingId: id,
          token,
          deleted: false,
          createdAt: adesso,
        });
        await registraModificheCacheAnnunci(
          env,
          [{ tipo, id, azione: "set", dati: { ...annuncio, id } }],
          "nuovo annuncio ospite"
        );
        return rispostaJson({
          ok: true,
          id,
          tipo,
          token,
          createdAt: Date.now(),
          title: annuncio.title || "",
        });
      } catch (errore) {
        return rispostaJson(
          { ok: false, error: `Pubblicazione non riuscita: ${errore.message}` },
          502
        );
      }
    }

    // Elimina un annuncio ospite entro 10 minuti con il token segreto.
    if (
      url.pathname === "/api/annunci/elimina-ospite" &&
      request.method === "POST"
    ) {
      let body;
      try {
        body = await request.json();
      } catch {
        return rispostaJson({ ok: false, error: "Richiesta non valida." }, 400);
      }
      const listingId = String(body?.listingId || "").trim();
      const tipo = String(body?.tipo || "").trim();
      const token = String(body?.token || "").trim();
      if (
        !/^[A-Za-z0-9_-]{1,128}$/.test(listingId) ||
        !D1_TIPI_ANNUNCI.includes(tipo) ||
        !token
      ) {
        return rispostaJson({ ok: false, error: "Annuncio non valido." }, 400);
      }
      try {
        const segreto = await d1LeggiSegreto(env, listingId);
        if (!segreto || segreto.token !== token) {
          return rispostaJson(
            { ok: false, error: "Eliminazione non autorizzata." },
            403
          );
        }
        const quando = Date.parse(segreto.createdAt || "");
        if (!Number.isFinite(quando) || Date.now() - quando > 10 * 60 * 1000) {
          return rispostaJson(
            { ok: false, error: "Tempo scaduto: non puoi più eliminare questo annuncio." },
            403
          );
        }
        const annuncio = await d1LeggiAnnuncio(env, tipo, listingId);
        if (annuncio) {
          await d1EliminaAnnuncio(env, tipo, listingId);
        }
        await d1EliminaSegreto(env, listingId);
        let messaggiAggiornati = 0;
        try {
          messaggiAggiornati = await sincronizzaEliminazioneAnnuncio(
            env,
            listingId,
            tipo,
            "sistema"
          );
        } catch (errore) {
          console.warn("Sync chat eliminazione ospite non riuscita:", errore.message);
        }
        await registraModificheCacheAnnunci(
          env,
          [{ tipo, id: listingId, azione: "delete" }],
          "eliminazione ospite"
        );
        return rispostaJson({
          ok: true,
          eliminato: Boolean(annuncio),
          messaggiAggiornati,
        });
      } catch (errore) {
        return rispostaJson(
          { ok: false, error: `Eliminazione non riuscita: ${errore.message}` },
          502
        );
      }
    }

    // Elimina un annuncio (admin o proprietario) e svuota i messaggi collegati.
    if (url.pathname === "/api/annunci/elimina" && request.method === "POST") {
      const utente = await verificaUtente(request, env);
      if (utente.errore) return utente.errore;

      let body;
      try {
        body = await request.json();
      } catch {
        return rispostaJson({ ok: false, error: "Richiesta non valida." }, 400);
      }

      const listingId = String(body?.listingId || "").trim();
      const listingType = String(body?.listingType || "").trim();
      if (
        !/^[A-Za-z0-9_-]{1,128}$/.test(listingId) ||
        ![COLLEZIONE_PROPERTIES, COLLEZIONE_ROOMMATES].includes(listingType)
      ) {
        return rispostaJson({ ok: false, error: "Annuncio non valido." }, 400);
      }

      try {
        const annuncio = await fsLeggiDocumento(
          env,
          `${listingType}/${listingId}`
        );
        const admin = utente.profilo?.role === "admin";
        if (annuncio && !admin && annuncio.ownerId !== utente.uid) {
          return rispostaJson(
            { ok: false, error: "Non puoi eliminare questo annuncio." },
            403
          );
        }

        if (annuncio) {
          const writes = [
            { delete: nomeDocumento(env, `${listingType}/${listingId}`) },
          ];
          if (annuncio.guest === true) {
            writes.push({
              delete: nomeDocumento(env, `guestListingSecrets/${listingId}`),
            });
          }
          await fsCommit(env, writes);
          // Se l'annuncio veniva dal foglio Excel, ricorda la riga eliminata:
          // così il prossimo import non lo ricrea.
          if (annuncio.source === "excel" && annuncio.excelKey) {
            try {
              const scaduti = await leggiScadutiExcel(env);
              scaduti.set(
                String(annuncio.excelKey),
                String(annuncio.excelRowHash || "")
              );
              await salvaScadutiExcel(env, scaduti);
            } catch (errore) {
              console.warn(
                "Riga Excel eliminata non ricordata:",
                errore.message
              );
            }
          }
          await registraModificheCacheAnnunci(
            env,
            [{ tipo: listingType, id: listingId, azione: "delete" }],
            "eliminazione"
          );
        }

        const messaggiAggiornati = await sincronizzaEliminazioneAnnuncio(
          env,
          listingId,
          listingType,
          utente.uid
        );
        return rispostaJson({
          ok: true,
          eliminato: Boolean(annuncio),
          messaggiAggiornati,
        });
      } catch (errore) {
        return rispostaJson(
          { ok: false, error: `Eliminazione non riuscita: ${errore.message}` },
          502
        );
      }
    }

    // Sincronizza i messaggi collegati dopo un'eliminazione fatta dal client.
    if (
      url.pathname === "/api/chat/sincronizza-eliminato" &&
      request.method === "POST"
    ) {
      let body;
      try {
        body = await request.json();
      } catch {
        return rispostaJson({ ok: false, error: "Richiesta non valida." }, 400);
      }

      const listingId = String(body?.listingId || "").trim();
      const listingType = String(body?.listingType || "").trim();
      if (
        !/^[A-Za-z0-9_-]{1,128}$/.test(listingId) ||
        ![COLLEZIONE_PROPERTIES, COLLEZIONE_ROOMMATES].includes(listingType)
      ) {
        return rispostaJson({ ok: false, error: "Annuncio non valido." }, 400);
      }

      try {
        const esistente = await fsLeggiDocumento(
          env,
          `${listingType}/${listingId}`
        );
        if (esistente) {
          return rispostaJson(
            { ok: false, error: "L'annuncio esiste ancora." },
            409
          );
        }
        const messaggiAggiornati = await sincronizzaEliminazioneAnnuncio(
          env,
          listingId,
          listingType,
          "sistema"
        );
        await registraModificheCacheAnnunci(
          env,
          [{ tipo: listingType, id: listingId, azione: "delete" }],
          "eliminato"
        );
        return rispostaJson({ ok: true, messaggiAggiornati });
      } catch (errore) {
        return rispostaJson(
          { ok: false, error: `Sincronizzazione non riuscita: ${errore.message}` },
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

    if (url.pathname === "/api/excel/importa" && request.method === "POST") {
      const admin = await verificaAdmin(request, env);
      if (admin.errore) return admin.errore;

      try {
        const stato = await eseguiImportExcel(env, "manuale");
        if (stato.esito !== "ok") {
          return rispostaJson(
            { ok: false, error: stato.errore || "Import non riuscito.", stato },
            502
          );
        }
        return rispostaJson({ ok: true, stato });
      } catch (errore) {
        return rispostaJson(
          { ok: false, error: `Import non riuscito: ${errore.message}` },
          502
        );
      }
    }

    if (url.pathname === "/api/ai/uso" && request.method === "GET") {
      const admin = await verificaAdmin(request, env);
      if (admin.errore) return admin.errore;

      const giorno = oggiIso();
      const uso = await caricaUsoAI(env, true);
      const impostazioni = await caricaImpostazioniAI(env, true);
      const limiti = limitiAI(impostazioni);
      const gemini = configProviderAI(
        impostazioni,
        "gemini",
        "gemini-3.1-flash-lite"
      );
      const groq = configProviderAI(
        impostazioni,
        "groq",
        "openai/gpt-oss-120b"
      );
      return rispostaJson({
        ok: true,
        giorno,
        adesso: new Date().toISOString(),
        uso,
        limiti,
        cloudflare: {
          disponibile: Boolean(env.AI),
          esaurito: uso.cloudflare?.esaurito === true,
          limiteRaggiunto: limiteRaggiuntoAI(
            uso.cloudflare,
            limiti.cloudflare
          ),
          quotaNeuroniGiorno: QUOTA_NEURONI_CLOUDFLARE,
          reset: RESET_QUOTA_AI,
        },
        riserve: {
          gemini: {
            configurata: Boolean(gemini.apiKey),
            modello: gemini.modello,
          },
          groq: {
            configurata: Boolean(groq.apiKey),
            modello: groq.modello,
          },
        },
      });
    }

    if (url.pathname === "/api/ai/test" && request.method === "POST") {
      const admin = await verificaAdmin(request, env);
      if (admin.errore) return admin.errore;

      let body;
      try {
        body = await request.json();
      } catch {
        return rispostaJson({ ok: false, error: "Richiesta non valida." }, 400);
      }

      const provider = String(body?.provider || "").toLowerCase().trim();
      const apiKey = String(body?.apiKey || "").trim();
      const modelloRichiesto = String(body?.model || "").trim();
      if (!apiKey) {
        return rispostaJson({ ok: false, error: "Inserisci la chiave API." }, 400);
      }

      const systemPrompt =
        "Sei un assistente di test. Rispondi solo con JSON valido.";
      const userContent =
        'Rispondi con {"ok":true,"messaggio":"connessione riuscita"}.';

      try {
        let testo;
        let modello;
        if (provider === "gemini") {
          const config = {
            abilitato: true,
            apiKey,
            modello: modelloRichiesto || "gemini-3.1-flash-lite",
          };
          const esito = await chiamaGemini(config, systemPrompt, userContent, {
            maxTokens: 100,
          });
          testo = esito.testo;
          modello = `gemini/${config.modello}`;
        } else if (provider === "groq") {
          const config = {
            abilitato: true,
            apiKey,
            modello: modelloRichiesto || "openai/gpt-oss-120b",
          };
          const esito = await chiamaGroq(config, systemPrompt, userContent, {
            maxTokens: 100,
          });
          testo = esito.testo;
          modello = `groq/${config.modello}`;
        } else {
          return rispostaJson(
            { ok: false, error: "Provider non supportato." },
            400
          );
        }
        return rispostaJson({
          ok: true,
          modello,
          anteprima: String(testo).slice(0, 300),
        });
      } catch (errore) {
        return rispostaJson(
          { ok: false, error: errore?.message || "Test non riuscito." },
          502
        );
      }
    }

    return rispostaJson({ ok: false, error: "Not found" }, 404);
  },
};
