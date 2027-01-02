/**
 * Worker Cloudflare "affitto-bologna-push".
 *
 * Invia le notifiche push del browser (Web Push + VAPID) agli utenti di
 * Affitto Bologna.
 *
 * - Il sito scrive un lavoro nella collezione Firestore "pushJobs"
 *   (solo creazione, nessuna lettura da parte degli utenti).
 * - Il cron del Worker (ogni minuto) legge la coda e invia la notifica a
 *   tutti i dispositivi iscritti dell'utente, salvati in
 *   "pushSubscriptions/{uid}.devices".
 * - I dispositivi non più validi (risposta 404 o 410) vengono rimossi.
 *
 * Variabili richieste sul Worker:
 * FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY,
 * VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, MAINTENANCE_SECRET.
 */

// ---------------------------------------------------------------------------
// Firestore REST con service account
// ---------------------------------------------------------------------------
const API = "https://firestore.googleapis.com/v1";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/datastore";
let cachedToken = null;

function base64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlText(text) {
  return base64Url(new TextEncoder().encode(text));
}

function pemToDer(pem) {
  const normalized = String(pem || "").replace(/\\n/g, "\n");
  const body = normalized
    .replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "")
    .replace(/\s+/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

async function creaTokenAccessoSpeciale(env, uid) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const payload = {
    iss: env.FIREBASE_CLIENT_EMAIL,
    sub: env.FIREBASE_CLIENT_EMAIL,
    aud: "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit",
    iat: now,
    exp: now + 3600,
    uid,
  };
  const unsigned = `${base64UrlText(JSON.stringify(header))}.${base64UrlText(JSON.stringify(payload))}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToDer(env.FIREBASE_PRIVATE_KEY),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(unsigned)
  );
  return `${unsigned}.${base64Url(new Uint8Array(signature))}`;
}

async function getAccessToken(env) {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.expiresAt > now + 60) return cachedToken.token;

  const header = { alg: "RS256", typ: "JWT" };
  const payload = {
    iss: env.FIREBASE_CLIENT_EMAIL,
    scope: SCOPE,
    aud: TOKEN_URL,
    iat: now,
    exp: now + 3600,
  };
  const unsigned = `${base64UrlText(JSON.stringify(header))}.${base64UrlText(JSON.stringify(payload))}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToDer(env.FIREBASE_PRIVATE_KEY),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(unsigned)
  );
  const assertion = `${unsigned}.${base64Url(new Uint8Array(signature))}`;
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!response.ok) {
    throw new Error(`Token Google rifiutato (${response.status}): ${await response.text()}`);
  }
  const data = await response.json();
  cachedToken = { token: data.access_token, expiresAt: now + (data.expires_in || 3600) };
  return cachedToken.token;
}

function documentsUrl(env, path = "") {
  const base = `${API}/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents`;
  return path ? `${base}/${path}` : base;
}

function toValue(value) {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(toValue) } };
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
  const data = {};
  for (const [key, value] of Object.entries(fields || {})) data[key] = fromValue(value);
  return data;
}

function createFirestore(env) {
  async function authHeaders() {
    return {
      authorization: `Bearer ${await getAccessToken(env)}`,
      "content-type": "application/json",
    };
  }

  async function getDoc(path) {
    const response = await fetch(documentsUrl(env, path), { headers: await authHeaders() });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Lettura ${path} fallita (${response.status}): ${await response.text()}`);
    const doc = await response.json();
    return {
      id: doc.name.split("/").pop(),
      path,
      data: fromFields(doc.fields),
      updateTime: doc.updateTime,
    };
  }

  async function query(collectionPath, { where, orderBy, limit } = {}) {
    const segments = collectionPath.split("/").filter(Boolean);
    const collectionId = segments.pop();
    const parent = segments.join("/");
    const structuredQuery = { from: [{ collectionId }] };

    if (where && where.length) {
      const [field, op, value] = where[0];
      const ops = {
        "==": "EQUAL",
        "!=": "NOT_EQUAL",
        "<": "LESS_THAN",
        "<=": "LESS_THAN_OR_EQUAL",
        ">": "GREATER_THAN",
        ">=": "GREATER_THAN_OR_EQUAL",
        "array-contains": "ARRAY_CONTAINS",
        in: "IN",
      };
      structuredQuery.where = {
        fieldFilter: {
          field: { fieldPath: field },
          op: ops[op] || "EQUAL",
          value: toValue(value),
        },
      };
    }
    if (orderBy && orderBy.length) {
      structuredQuery.orderBy = orderBy.map(([field, dir = "asc"]) => ({
        field: { fieldPath: field },
        direction: dir === "desc" ? "DESCENDING" : "ASCENDING",
      }));
    }
    if (typeof limit === "number") structuredQuery.limit = limit;

    const url = `${documentsUrl(env, parent)}:runQuery`;
    const response = await fetch(url, {
      method: "POST",
      headers: await authHeaders(),
      body: JSON.stringify({ structuredQuery }),
    });
    if (!response.ok) {
      throw new Error(`Query ${collectionPath} fallita (${response.status}): ${await response.text()}`);
    }
    const rows = await response.json();
    return rows
      .filter((row) => row.document)
      .map((row) => ({
        id: row.document.name.split("/").pop(),
        path: `${collectionPath}/${row.document.name.split("/").pop()}`,
        data: fromFields(row.document.fields),
        updateTime: row.document.updateTime,
      }));
  }

  async function commit(writes) {
    const response = await fetch(`${documentsUrl(env)}:commit`, {
      method: "POST",
      headers: await authHeaders(),
      body: JSON.stringify({ writes }),
    });
    if (!response.ok) {
      const error = new Error(`Commit fallito (${response.status}): ${await response.text()}`);
      error.status = response.status;
      throw error;
    }
    return response.json();
  }

  return {
    getDoc,
    query,
    commit,
    async update(path, data, updateTime) {
      const write = {
        update: {
          name: documentsUrl(env, path).replace(`${API}/`, ""),
          fields: toFields(data),
        },
        updateMask: { fieldPaths: Object.keys(data) },
      };
      if (updateTime) write.currentDocument = { updateTime };
      return commit([write]);
    },
    // Crea o sovrascrive un documento (usato per il cursore della chat).
    async set(path, data) {
      return commit([
        {
          update: {
            name: documentsUrl(env, path).replace(`${API}/`, ""),
            fields: toFields(data),
          },
        },
      ]);
    },
    async remove(path) {
      return commit([{ delete: documentsUrl(env, path).replace(`${API}/`, "") }]);
    },
  };
}

// ---------------------------------------------------------------------------
// Ponte chat con il gruppo "AFFITTO BOLOGNA" di Spotted Bologna
// ---------------------------------------------------------------------------
const SPOTTED_CHAT_URL =
  "https://spotted-bologna.centrogestionebologna.workers.dev/?chat=affitto-bologna";
const SPOTTED_BRIDGE_URL =
  "https://spotted-bologna-push.centrogestionebologna.workers.dev/affitto-chat/mirror";
const AFFITTO_WEB_API_KEY = "AIzaSyBY68G0pllARMzZzWYZgwOhbNr2JINwoec";
const BRIDGE_STATE_PATH = "bridgeState/chatSpotted";

async function verificaTokenAffitto(env, idToken) {
  const chiave = env.FIREBASE_WEB_API_KEY || AFFITTO_WEB_API_KEY;
  const risposta = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(chiave)}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ idToken }),
    }
  );
  if (!risposta.ok) return "";
  const dati = await risposta.json().catch(() => null);
  return String(dati?.users?.[0]?.localId || "");
}

function nomeMittenteAffitto(dati) {
  if (dati?.type === "listing") return "Affitto Bologna";
  if (dati?.guest === true || !dati?.senderId) return "Ospite";
  return String(dati?.senderName || "Utente").trim().slice(0, 60) || "Utente";
}

async function inoltraMessaggioAffittoASpotted(env, payload) {
  if (!env.AFFITTO_BRIDGE_SECRET) return false;
  try {
    const risposta = await fetch(SPOTTED_BRIDGE_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-affitto-bridge-secret": env.AFFITTO_BRIDGE_SECRET,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    const dati = await risposta.json().catch(() => null);
    return Boolean(risposta.ok && dati?.success !== false);
  } catch (errore) {
    console.warn(
      "Messaggio non inoltrato a Spotted Bologna:",
      errore?.message || errore
    );
    return false;
  }
}

async function syncChatAffittoVersoSpotted(env, db) {
  if (!env.AFFITTO_BRIDGE_SECRET) {
    return { skipped: "ponte non configurato" };
  }
  const nowIso = new Date().toISOString();
  const state = await db.getDoc(BRIDGE_STATE_PATH);
  if (!state) {
    await db.set(BRIDGE_STATE_PATH, {
      initializedAt: nowIso,
      lastCreatedAt: nowIso,
      lastIds: [],
    });
    return { initialized: true, messages: 0, mirrored: 0, failed: 0 };
  }

  const datiStato = state.data || {};
  let lastCreatedAt = datiStato.lastCreatedAt || nowIso;
  let lastIds = Array.isArray(datiStato.lastIds) ? [...datiStato.lastIds] : [];
  const summary = { messages: 0, mirrored: 0, failed: 0 };
  let processati = 0;

  for (let giro = 0; giro < 5; giro += 1) {
    const messaggi = await db.query("chatMessages", {
      where: [["createdAt", ">=", new Date(lastCreatedAt)]],
      orderBy: [["createdAt", "asc"]],
      limit: 20,
    });
    if (!messaggi.length) break;

    let nuoviInQuestoGiro = 0;
    let avanzato = false;

    for (const message of messaggi) {
      if (processati >= 100) break;
      const dati = message.data || {};
      const createdAt = dati.createdAt;
      if (!createdAt) continue;
      if (createdAt === lastCreatedAt && lastIds.includes(message.id)) continue;
      if (createdAt < lastCreatedAt) continue;

      if (dati.deleted !== true && dati.origin !== "spotted" && dati.type !== "system") {
        const testo = String(dati.text || "").trim();
        const photo = typeof dati.photo === "string" ? dati.photo : "";
        if (testo || photo) {
          const ok = await inoltraMessaggioAffittoASpotted(env, {
            id: message.id,
            text: (testo || "📷 Foto").slice(0, 1000),
            senderId: String(dati.senderId || ""),
            senderName: nomeMittenteAffitto(dati),
            createdAt,
            photo,
          });
          if (ok) summary.mirrored += 1;
          else summary.failed += 1;
        }
      }

      summary.messages += 1;
      processati += 1;
      nuoviInQuestoGiro += 1;

      if (createdAt > lastCreatedAt) {
        lastCreatedAt = createdAt;
        lastIds = [message.id];
        avanzato = true;
      } else if (!lastIds.includes(message.id)) {
        lastIds.push(message.id);
        avanzato = true;
      }
    }

    await db.set(BRIDGE_STATE_PATH, {
      updatedAt: nowIso,
      lastCreatedAt,
      lastIds: lastIds.slice(-50),
    });

    if (messaggi.length < 20) break;
    if (nuoviInQuestoGiro === 0 || !avanzato) break;
  }

  return summary;
}

// ---------------------------------------------------------------------------
// Web Push (RFC 8291 aes128gcm + VAPID RFC 8292) con WebCrypto
// ---------------------------------------------------------------------------
const encoder = new TextEncoder();
const RECORD_SIZE = 4096;
const HEADER_SIZE = 21 + 65;
const MAX_PLAINTEXT = RECORD_SIZE - HEADER_SIZE - 17;

function base64UrlToBytes(value) {
  const normalized = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToBase64Url(value) {
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function concatBytes(...chunks) {
  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt, info },
    key,
    length * 8
  );
  return new Uint8Array(bits);
}

async function encryptNotification(subscription, payload) {
  if (payload.byteLength > MAX_PLAINTEXT) {
    throw new Error(`Payload di ${payload.byteLength} byte: il massimo è ${MAX_PLAINTEXT}.`);
  }
  const clientPublicBytes = base64UrlToBytes(subscription?.keys?.p256dh);
  const authSecret = base64UrlToBytes(subscription?.keys?.auth);
  if (clientPublicBytes.byteLength !== 65) throw new Error("Chiave p256dh non valida.");
  if (authSecret.byteLength < 16) throw new Error("Segreto auth non valido.");

  const clientPublicKey = await crypto.subtle.importKey(
    "raw",
    clientPublicBytes,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    []
  );
  const localKeys = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"]
  );
  const localPublicBytes = new Uint8Array(await crypto.subtle.exportKey("raw", localKeys.publicKey));
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: clientPublicKey },
      localKeys.privateKey,
      256
    )
  );

  const keyInfo = concatBytes(
    encoder.encode("WebPush: info\0"),
    clientPublicBytes,
    localPublicBytes
  );
  const ikm = await hkdf(authSecret, sharedSecret, keyInfo, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode("Content-Encoding: nonce\0"), 12);

  // Padding: delimitatore 0x02 in fondo al blocco (compatibile con tutti i push service).
  const padded = new Uint8Array(MAX_PLAINTEXT + 1);
  padded.set(payload);
  padded[payload.byteLength] = 2;

  const cekKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM", length: 128 }, false, [
    "encrypt",
  ]);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, tagLength: 128 }, cekKey, padded)
  );

  const body = new Uint8Array(HEADER_SIZE + ciphertext.byteLength);
  body.set(salt, 0);
  new DataView(body.buffer).setUint32(16, RECORD_SIZE, false);
  body[20] = localPublicBytes.byteLength;
  body.set(localPublicBytes, 21);
  body.set(ciphertext, HEADER_SIZE);
  return body;
}

const vapidCache = new Map();

async function vapidAuthorization(env, endpoint) {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
    throw new Error("VAPID non configurato sul Worker.");
  }
  const url = new URL(endpoint);
  if (url.protocol !== "https:") throw new Error("Endpoint push non https.");
  const audience = url.origin;

  const cached = vapidCache.get(audience);
  if (cached && cached.expiresAt > Date.now() + 60000) return cached.header;

  const publicKeyBytes = base64UrlToBytes(env.VAPID_PUBLIC_KEY);
  if (publicKeyBytes.byteLength !== 65) throw new Error("VAPID_PUBLIC_KEY non valida.");

  const key = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x: bytesToBase64Url(publicKeyBytes.slice(1, 33)),
      y: bytesToBase64Url(publicKeyBytes.slice(33, 65)),
      d: bytesToBase64Url(base64UrlToBytes(env.VAPID_PRIVATE_KEY)),
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );

  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iat: now,
    aud: audience,
    exp: now + 12 * 3600,
    sub: env.VAPID_SUBJECT || "mailto:centrogestionebologna@gmail.com",
  };
  const unsigned = [
    bytesToBase64Url(encoder.encode(JSON.stringify({ typ: "JWT", alg: "ES256" }))),
    bytesToBase64Url(encoder.encode(JSON.stringify(claims))),
  ].join(".");
  const signature = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, encoder.encode(unsigned))
  );
  const header = `vapid t=${unsigned}.${bytesToBase64Url(signature)}, k=${env.VAPID_PUBLIC_KEY}`;
  vapidCache.set(audience, { header, expiresAt: claims.exp * 1000 });
  return header;
}

function topicFor(tag) {
  const clean = String(tag || "").replace(/[^A-Za-z0-9_-]/g, "");
  return clean ? clean.slice(0, 32) : null;
}

async function sendWebPush(env, subscription, message) {
  if (!subscription?.endpoint) throw new Error("Subscription senza endpoint.");
  const payload = encoder.encode(JSON.stringify(message));
  const body = await encryptNotification(subscription, payload);
  const headers = {
    authorization: await vapidAuthorization(env, subscription.endpoint),
    "content-encoding": "aes128gcm",
    "content-type": "application/octet-stream",
    ttl: "3600",
    urgency: "high",
  };
  const topic = topicFor(message?.tag);
  if (topic) headers.topic = topic;

  const response = await fetch(subscription.endpoint, {
    method: "POST",
    headers,
    body,
  });
  if (response.status < 200 || response.status >= 300) {
    const dettaglio = await response.text().catch(() => "");
    console.warn(
      `Push service risposta ${response.status}: ${dettaglio.slice(0, 180)}`
    );
    return response.status;
  }
  // Il corpo non serve: teniamo libera la connessione.
  try {
    await response.arrayBuffer();
  } catch {
    // ignora
  }
  return response.status;
}

// ---------------------------------------------------------------------------
// Coda delle notifiche
// ---------------------------------------------------------------------------
const MAX_JOBS = 25;
const MAX_SENDS = 100;

const cleanText = (value, max) =>
  String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

function cleanUrl(value) {
  const url = String(value || "").trim();
  if (!url.startsWith("/") || url.startsWith("//")) return "/notifiche";
  return url.slice(0, 200);
}

async function dropDevices(db, dead) {
  const byUser = new Map();
  for (const { uid, deviceId } of dead) {
    if (!byUser.has(uid)) byUser.set(uid, new Set());
    byUser.get(uid).add(deviceId);
  }
  let removed = 0;
  for (const [uid, deviceIds] of byUser) {
    try {
      const row = await db.getDoc(`pushSubscriptions/${uid}`);
      if (!row) continue;
      const devices = { ...(row.data.devices || {}) };
      for (const id of deviceIds) {
        if (devices[id]) {
          delete devices[id];
          removed += 1;
        }
      }
      await db.update(
        `pushSubscriptions/${uid}`,
        { devices, updatedAt: new Date() },
        row.updateTime
      );
    } catch (error) {
      console.warn(`Dispositivi scaduti non rimossi per ${uid}`, error.message);
    }
  }
  return removed;
}

async function dispatchPushQueue(env, db) {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
    return { skipped: "VAPID non configurato" };
  }

  const jobs = await db.query("pushJobs", { orderBy: [["createdAt", "asc"]], limit: MAX_JOBS });
  const summary = { jobs: jobs.length, sent: 0, failed: 0, removedDevices: 0 };
  const dead = [];

  for (const job of jobs) {
    if (summary.sent >= MAX_SENDS) break;
    const data = job.data || {};
    let successi = 0;
    let temporanei = 0;

    try {
      if (data.userId) {
        const row = await db.getDoc(`pushSubscriptions/${data.userId}`);
        const devices = Object.entries(row?.data?.devices || {});
        if (devices.length) {
          const message = {
            title: cleanText(data.title, 120) || "Affitto Bologna",
            body: cleanText(data.body, 300),
            url: cleanUrl(data.url),
            tag: cleanText(data.tag, 40) || undefined,
          };

          for (const [deviceId, device] of devices) {
            if (summary.sent >= MAX_SENDS) break;
            if (!device?.endpoint || !device?.keys?.p256dh || !device?.keys?.auth) continue;
            summary.sent += 1;
            try {
              const status = await sendWebPush(env, device, message);
              if (status >= 200 && status < 300) {
                successi += 1;
              } else if (status === 404 || status === 410) {
                dead.push({ uid: data.userId, deviceId });
              } else {
                summary.failed += 1;
                temporanei += 1;
                console.warn(`Push rifiutata (${status}) per ${data.userId}`);
              }
            } catch (error) {
              summary.failed += 1;
              temporanei += 1;
              console.warn(`Push non inviata (${job.id})`, error.message);
            }
          }
        }
      }
    } catch (error) {
      summary.failed += 1;
      temporanei += 1;
      console.warn(`Notifica ${job.id} non processata`, error.message);
    }

    // Se nessun dispositivo ha ricevuto la notifica per un errore
    // temporaneo (rete o push service), riprova nei prossimi giri.
    const tentativi = Number(data.tentativi || 0);
    if (successi === 0 && temporanei > 0 && tentativi < 2) {
      try {
        await db.update(
          `pushJobs/${job.id}`,
          { tentativi: tentativi + 1, ultimoTentativoAt: new Date() },
          job.updateTime
        );
        continue;
      } catch (error) {
        console.warn(`Notifica ${job.id} non rimessa in coda`, error.message);
      }
    }

    try {
      await db.remove(`pushJobs/${job.id}`);
    } catch (error) {
      console.warn(`Notifica ${job.id} non rimossa`, error.message);
    }
  }

  if (dead.length) summary.removedDevices = await dropDevices(db, dead);
  return summary;
}

// ---------------------------------------------------------------------------
// Notifiche push per i messaggi in chat (utenti, ospiti e annunci)
// ---------------------------------------------------------------------------
const CHAT_STATE_PATH = "pushState/chat";
const MAX_MESSAGES_CHAT = 40;

function testoTipologie(annuncio) {
  const lista = Array.isArray(annuncio.propertyTypes) && annuncio.propertyTypes.length
    ? annuncio.propertyTypes
    : annuncio.propertyType
      ? [annuncio.propertyType]
      : [];
  return lista.map((t) => String(t)).filter(Boolean);
}

function testoZone(annuncio) {
  const lista = Array.isArray(annuncio.zones) && annuncio.zones.length
    ? annuncio.zones
    : annuncio.zone
      ? [annuncio.zone]
      : [];
  return lista.map((z) => String(z)).filter(Boolean);
}

async function leggiPreferenze(db, uid, cache) {
  if (cache.has(uid)) return cache.get(uid);
  let prefs = {};
  try {
    const row = await db.getDoc(`preferenzeNotifiche/${uid}`);
    prefs = row?.data || {};
  } catch (error) {
    console.warn(`Preferenze non lette per ${uid}`, error.message);
  }
  cache.set(uid, prefs);
  return prefs;
}

function preferisce(prefs, notifica) {
  if (!prefs || typeof prefs !== "object") return true;
  if (notifica.kind === "chat") return prefs.chat !== false;
  const info = notifica.info || {};
  if (prefs.annunci === false) return false;
  if (info.tipo === "properties" && prefs.case === false) return false;
  if (info.tipo === "roommateAds" && prefs.coinquilini === false) return false;
  if (
    prefs.intento &&
    prefs.intento !== "tutti" &&
    info.intento &&
    prefs.intento !== info.intento
  ) {
    return false;
  }
  const tipologie = Array.isArray(prefs.tipologie) ? prefs.tipologie : [];
  const tipologieAnnuncio = Array.isArray(info.tipologie) ? info.tipologie : [];
  if (tipologie.length && tipologieAnnuncio.length) {
    if (!tipologieAnnuncio.some((t) => tipologie.includes(t))) return false;
  }
  const zone = Array.isArray(prefs.zone) ? prefs.zone : [];
  const zoneAnnuncio = Array.isArray(info.zone) ? info.zone : [];
  if (zone.length && zoneAnnuncio.length) {
    if (!zoneAnnuncio.some((z) => zone.includes(z))) return false;
  }
  return true;
}

// Gli annunci vivono nel database D1 condiviso con il Worker mappa
// (binding ANNUNCI_DB, tabella annunci). Qui si legge il dettaglio.
// - trovato=true: annuncio attivo letto dal database
// - trovato=false: annuncio inesistente o non attivo
// - trovato=null: lettura non riuscita (si usa il testo del messaggio)
async function leggiAnnuncioDallApi(env, tipo, id) {
  if (!env?.ANNUNCI_DB) {
    console.warn("Binding D1 ANNUNCI_DB non configurato sul Worker push.");
    return { trovato: null, errore: "ANNUNCI_DB mancante" };
  }
  try {
    const riga = await env.ANNUNCI_DB
      .prepare("SELECT dati FROM annunci WHERE tipo = ? AND id = ?")
      .bind(tipo, id)
      .first();
    if (!riga) return { trovato: false };
    const dati = JSON.parse(riga.dati);
    if (!dati || typeof dati !== "object") return { trovato: false };
    if (dati.status && dati.status !== "active") return { trovato: false };
    return { trovato: true, annuncio: dati };
  } catch (error) {
    console.warn(
      `Annuncio ${tipo}/${id} non letto per la notifica: ${error.message}`
    );
    return { trovato: null, errore: error.message };
  }
}

async function preparaInfoChat(db, env, message) {
  const data = message.data || {};
  const testo = cleanText(data.text, 240);
  const listingType =
    data.listingType === "roommateAds" ? "roommateAds" : "properties";

  if (data.type === "listing" || data.listingId) {
    if (!data.listingId) return null;

    const esito = await leggiAnnuncioDallApi(env, listingType, data.listingId);
    // Annuncio eliminato o non attivo -> nessuna notifica.
    if (esito.trovato === false) return null;

    const dati = esito.trovato ? esito.annuncio || {} : {};
    if (dati.status && dati.status !== "active") return null;

    const cerco = dati.roommateType
      ? dati.roommateType === "cerco"
      : /\bcerco\b/i.test(data.listingTitle || testo);
    const titolo =
      data.event === "reactivated"
        ? "🏠 Annuncio di nuovo attivo"
        : listingType === "roommateAds"
          ? "👥 Nuovo annuncio coinquilini"
          : "🏠 Nuovo annuncio casa";

    return {
      kind: "listing",
      senderId: data.senderId || "",
      info: {
        tipo: listingType,
        // Se l'API non risponde, l'intento resta vuoto e i filtri su di esso
        // non bloccano la notifica.
        intento: esito.trovato ? (cerco ? "cerco" : "offro") : "",
        tipologie: esito.trovato ? testoTipologie(dati) : [],
        zone: esito.trovato ? testoZone(dati) : [],
      },
      messaggio: {
        title: titolo,
        body:
          testo ||
          cleanText(dati.title || data.listingTitle, 180) ||
          "Nuovo annuncio pubblicato",
        url:
          listingType === "roommateAds"
            ? `/coinquilino/${data.listingId}`
            : `/annuncio/${data.listingId}`,
        tag: "annunci",
      },
    };
  }

  if (!testo) return null;
  const autore = cleanText(data.senderName, 60);
  const ospite = data.guest === true || !data.senderId;
  const corpo = autore ? testo : ospite ? `Ospite: ${testo}` : testo;

  return {
    kind: "chat",
    senderId: data.senderId || "",
    info: { tipo: "chat" },
    messaggio: {
      title: autore ? `💬 ${autore}` : "💬 Nuovo messaggio in chat",
      body: corpo,
      url: "/chat",
      tag: "chat",
    },
  };
}

async function dispatchChatNotifications(env, db) {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
    return { skipped: "VAPID non configurato" };
  }

  const nowIso = new Date().toISOString();
  const state = await db.getDoc(CHAT_STATE_PATH);

  // Al primo avvio si parte da adesso: i messaggi vecchi non vengono inviati.
  if (!state) {
    await db.set(CHAT_STATE_PATH, {
      initializedAt: nowIso,
      lastCreatedAt: nowIso,
      lastIds: [],
    });
    return { initialized: true, messages: 0, sent: 0, failed: 0, removedDevices: 0 };
  }

  const dataStato = state.data || {};
  let lastCreatedAt = dataStato.lastCreatedAt || nowIso;
  let lastIds = Array.isArray(dataStato.lastIds) ? dataStato.lastIds : [];

  const summary = { messages: 0, sent: 0, failed: 0, removedDevices: 0 };
  const dead = [];
  const prefsCache = new Map();
  let sottoscrizioni = null;
  let messaggiProcessati = 0;

  for (let giro = 0; giro < 5; giro += 1) {
    const messaggi = await db.query("chatMessages", {
      where: [["createdAt", ">=", new Date(lastCreatedAt)]],
      orderBy: [["createdAt", "asc"]],
      limit: 20,
    });

    if (!messaggi.length) break;

    let nuoviInQuestoGiro = 0;
    let avanzato = false;

    for (const message of messaggi) {
      if (messaggiProcessati >= MAX_MESSAGES_CHAT || summary.sent >= MAX_SENDS) break;
      const createdAt = message.data?.createdAt;
      if (!createdAt) continue;
      if (createdAt === lastCreatedAt && lastIds.includes(message.id)) continue;
      if (createdAt < lastCreatedAt) continue;

      const notifica = await preparaInfoChat(db, env, message);
      if (notifica) {
        if (!sottoscrizioni) {
          try {
            sottoscrizioni = await db.query("pushSubscriptions", { limit: 500 });
          } catch (error) {
            console.warn("Sottoscrizioni push non lette", error.message);
            sottoscrizioni = [];
          }
        }

        for (const row of sottoscrizioni) {
          if (summary.sent >= MAX_SENDS) break;
          const uid = row.id;
          if (notifica.senderId && uid === notifica.senderId) continue;

          const prefs = await leggiPreferenze(db, uid, prefsCache);
          if (!preferisce(prefs, notifica)) continue;

          const devices = Object.entries(row.data?.devices || {});
          for (const [deviceId, device] of devices) {
            if (summary.sent >= MAX_SENDS) break;
            if (!device?.endpoint || !device?.keys?.p256dh || !device?.keys?.auth) continue;
            summary.sent += 1;
            try {
              const status = await sendWebPush(env, device, notifica.messaggio);
              if (status === 404 || status === 410) {
                dead.push({ uid, deviceId });
              } else if (status < 200 || status >= 300) {
                summary.failed += 1;
                console.warn(`Push chat rifiutata (${status}) per ${uid}`);
              }
            } catch (error) {
              summary.failed += 1;
              console.warn(`Push chat non inviata (${message.id})`, error.message);
            }
          }
        }
      }

      summary.messages += 1;
      messaggiProcessati += 1;
      nuoviInQuestoGiro += 1;

      if (createdAt > lastCreatedAt) {
        lastCreatedAt = createdAt;
        lastIds = [message.id];
        avanzato = true;
      } else if (!lastIds.includes(message.id)) {
        lastIds.push(message.id);
        avanzato = true;
      }
    }

    await db.set(CHAT_STATE_PATH, {
      updatedAt: nowIso,
      lastCreatedAt,
      lastIds: lastIds.slice(-50),
    });

    if (messaggi.length < 20) break;
    if (nuoviInQuestoGiro === 0 || !avanzato) break;
  }

  if (dead.length) summary.removedDevices = await dropDevices(db, dead);
  return summary;
}

async function run(env) {
  const db = createFirestore(env);
  const queue = await dispatchPushQueue(env, db);
  let chat = null;
  try {
    chat = await dispatchChatNotifications(env, db);
  } catch (error) {
    console.error("Notifiche chat non inviate", error.stack || error.message);
    chat = { error: error.message };
  }
  let bridge = null;
  try {
    bridge = await syncChatAffittoVersoSpotted(env, db);
  } catch (error) {
    console.error("Ponte chat non eseguito", error.stack || error.message);
    bridge = { error: error.message };
  }
  return { ...queue, chat, bridge };
}

export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(
      run(env).then(
        (summary) => console.log("affitto-bologna-push", JSON.stringify(summary)),
        (error) => console.error("affitto-bologna-push errore", error.stack || error.message)
      )
    );
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    const corsPonte = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "content-type, authorization, x-affitto-bridge-secret",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
    };

    if (url.pathname === "/bridge/da-spotted") {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: corsPonte });
      }
      if (request.method !== "POST") {
        return Response.json(
          { ok: false, error: "Metodo non consentito" },
          { status: 405, headers: corsPonte }
        );
      }
      const chiave = request.headers.get("x-affitto-bridge-secret") || "";
      if (!env.AFFITTO_BRIDGE_SECRET || chiave !== env.AFFITTO_BRIDGE_SECRET) {
        return Response.json(
          { ok: false, error: "Non autorizzato" },
          { status: 401, headers: corsPonte }
        );
      }
      try {
        const body = await request.json().catch(() => null);
        const id = String(body?.id || "").trim();
        const testo = String(body?.text || "").trim().slice(0, 1000);
        const senderId = String(body?.userId || "").trim().slice(0, 80);
        const senderName =
          String(body?.nickname || "Utente Spotted").trim().slice(0, 60) ||
          "Utente Spotted";
        const photoGrezza = String(body?.photo || "");
        const photo =
          /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photoGrezza) &&
          photoGrezza.length <= 700000
            ? photoGrezza
            : "";
        if (!/^[A-Za-z0-9_-]{1,80}$/.test(id) || (!testo && !photo)) {
          return Response.json(
            { ok: false, error: "Messaggio non valido" },
            { status: 400, headers: corsPonte }
          );
        }
        const dataCreazione = new Date(String(body?.createdAt || ""));
        const createdAt = Number.isNaN(dataCreazione.getTime())
          ? new Date()
          : dataCreazione;
        const docId = `sp-${id}`;
        const db = createFirestore(env);
        const esistente = await db.getDoc(`chatMessages/${docId}`);
        if (esistente) {
          return Response.json(
            { ok: true, duplicate: true, id: docId },
            { headers: corsPonte }
          );
        }
        const dati = {
          type: "user",
          text: testo || "📷 Foto",
          senderId: `spotted:${senderId || "ospite"}`,
          senderName,
          senderRole: "user",
          guest: false,
          hasContact: false,
          hasLink: false,
          origin: "spotted",
          originMessageId: id,
          originUrl: SPOTTED_CHAT_URL,
          createdAt,
        };
        if (photo) dati.photo = photo;
        await db.set(`chatMessages/${docId}`, dati);
        return Response.json({ ok: true, id: docId }, { headers: corsPonte });
      } catch (error) {
        console.error("Ponte da Spotted non riuscito", error.stack || error.message);
        return Response.json(
          { ok: false, error: error.message || "Errore interno" },
          { status: 500, headers: corsPonte }
        );
      }
    }

    if (url.pathname === "/bridge/invia-spotted") {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: corsPonte });
      }
      if (request.method !== "POST") {
        return Response.json(
          { ok: false, error: "Metodo non consentito" },
          { status: 405, headers: corsPonte }
        );
      }
      const auth = request.headers.get("authorization") || "";
      const idToken = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
      if (!idToken) {
        return Response.json(
          { ok: false, error: "Accedi per inviare in chat." },
          { status: 401, headers: corsPonte }
        );
      }
      try {
        const uid = await verificaTokenAffitto(env, idToken);
        if (!uid) {
          return Response.json(
            { ok: false, error: "Sessione non valida." },
            { status: 401, headers: corsPonte }
          );
        }
        const body = await request.json().catch(() => null);
        const messageId = String(body?.messageId || "").trim();
        if (!/^[A-Za-z0-9_-]{1,80}$/.test(messageId)) {
          return Response.json(
            { ok: false, error: "Messaggio non valido." },
            { status: 400, headers: corsPonte }
          );
        }
        const db = createFirestore(env);
        const documento = await db.getDoc(`chatMessages/${messageId}`);
        if (!documento) {
          return Response.json(
            { ok: false, error: "Messaggio non trovato." },
            { status: 404, headers: corsPonte }
          );
        }
        const dati = documento.data || {};
        if (dati.deleted === true || dati.origin === "spotted") {
          return Response.json({ ok: true, ignored: true }, { headers: corsPonte });
        }
        if (String(dati.senderId || "") !== uid) {
          return Response.json(
            { ok: false, error: "Messaggio non tuo." },
            { status: 403, headers: corsPonte }
          );
        }
        const testo = String(dati.text || "").trim();
        const photo = typeof dati.photo === "string" ? dati.photo : "";
        if (!testo && !photo) {
          return Response.json({ ok: true, ignored: true }, { headers: corsPonte });
        }
        const ok = await inoltraMessaggioAffittoASpotted(env, {
          id: messageId,
          text: (testo || "📷 Foto").slice(0, 1000),
          senderId: uid,
          senderName: nomeMittenteAffitto(dati),
          createdAt: dati.createdAt || new Date().toISOString(),
          photo,
        });
        return Response.json(
          ok ? { ok: true } : { ok: false, error: "Copia non riuscita." },
          { status: ok ? 200 : 502, headers: corsPonte }
        );
      } catch (error) {
        console.error("Ponte verso Spotted non riuscito", error.stack || error.message);
        return Response.json(
          { ok: false, error: error.message || "Errore interno" },
          { status: 500, headers: corsPonte }
        );
      }
    }

    if (url.pathname === "/accesso-speciale") {
      const cors = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
      };
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: cors });
      }
      if (request.method !== "POST") {
        return Response.json(
          { error: "Metodo non consentito" },
          { status: 405, headers: cors }
        );
      }

      let body;
      try {
        body = await request.json();
      } catch {
        body = null;
      }

      const email = String(body?.email || "").trim().toLowerCase();
      const password = String(body?.password || "");
      if (email !== "muse@gmail.com" || password !== "Muse") {
        return Response.json(
          { error: "Email o password non corretti." },
          { status: 401, headers: cors }
        );
      }

      if (!env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) {
        return Response.json(
          { error: "Accesso speciale non configurato." },
          { status: 500, headers: cors }
        );
      }

      try {
        const token = await creaTokenAccessoSpeciale(
          env,
          "nUwvZVpciOWsexAY739rxu68PMy1"
        );
        return Response.json({ ok: true, token }, { headers: cors });
      } catch (error) {
        return Response.json(
          { error: `Token non creato: ${error.message}` },
          { status: 500, headers: cors }
        );
      }
    }

    if (url.pathname === "/health") {
      return Response.json({
        ok: true,
        service: "affitto-bologna-push",
        vapid: Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY),
        firebase: Boolean(
          env.FIREBASE_PROJECT_ID && env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY
        ),
        time: new Date().toISOString(),
      });
    }

    if (url.pathname === "/") {
      return Response.json({
        service: "Affitto Bologna — notifiche push",
        endpoints: ["/health", "/push?key=…"],
        cron: "* * * * *",
      });
    }

    if (url.pathname === "/push") {
      const key = url.searchParams.get("key") || request.headers.get("x-maintenance-secret");
      if (!env.MAINTENANCE_SECRET || key !== env.MAINTENANCE_SECRET) {
        return Response.json({ error: "Non autorizzato" }, { status: 401 });
      }
      try {
        const summary = await run(env);
        return Response.json({ ok: true, summary });
      } catch (error) {
        return Response.json({ ok: false, error: error.message }, { status: 500 });
      }
    }

    return Response.json({ error: "Not found" }, { status: 404 });
  },
};
