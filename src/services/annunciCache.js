import { auth } from "../firebase";
import { PROPERTIES, ROOMMATES } from "../utils/helpers";

const WORKER_MAPPA =
  import.meta.env.VITE_MAPPA_WORKER_URL ||
  "https://affitto-bologna-mappa.centrogestionebologna.workers.dev";

// Stato salvato in IndexedDB (un elemento per variante: ospite o utente).
const DB_NOME = "affitto-bologna-annunci";
const DB_STORE = "cache";
const DB_VERSION = 1;
const VERSIONE_STATO = 2;
const CHIAVI_VECCHIE = ["affitto_annunci_cache_v1", "affitto_annunci_cache_ospite_v1"];

// Per questo tempo il browser usa la copia locale senza nemmeno chiedere
// la revisione al Worker. Scaduto il tempo manda la revisione che ha:
// se il Worker non ha modifiche risponde 304, altrimenti solo le voci cambiate.
const INTERVALLO_CONTROLLO_MS = 5 * 60 * 1000;
// Se il Worker non risponde in tempo, si usa la copia locale.
const ATTESA_MASSIMA_MS = 12000;

// Stesso ordine delle voci compatte (array JSON) usate dal Worker.
const CHIAVI_VOCE = [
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

const CAMPI_TEMPO = ["createdAt", "updatedAt", "importedAt", "deletedAt"];

const statoMemoria = new Map();
const statoInCaricamento = new Map();
const codePerVariante = new Map();
const listePronte = new Map();
let dbPromise = null;

function varianteCorrente() {
  return auth.currentUser ? "utente" : "ospite";
}

function pulisciVecchieChiaviLocali() {
  try {
    CHIAVI_VECCHIE.forEach((chiave) => localStorage.removeItem(chiave));
  } catch {
    // localStorage non disponibile
  }
}

pulisciVecchieChiaviLocali();

function oggettoTempo(valore) {
  if (
    valore &&
    typeof valore === "object" &&
    typeof valore.seconds === "number"
  ) {
    const ms = valore.seconds * 1000;
    return {
      ...valore,
      toDate: () => new Date(ms),
      toMillis: () => ms,
    };
  }

  if (
    valore &&
    typeof valore === "object" &&
    typeof valore._seconds === "number"
  ) {
    const ms = valore._seconds * 1000;
    return {
      seconds: valore._seconds,
      nanoseconds: valore._nanoseconds || 0,
      toDate: () => new Date(ms),
      toMillis: () => ms,
    };
  }

  if (typeof valore === "string") {
    const ms = Date.parse(valore);
    if (Number.isFinite(ms)) {
      return {
        seconds: Math.floor(ms / 1000),
        nanoseconds: (ms % 1000) * 1000000,
        toDate: () => new Date(ms),
        toMillis: () => ms,
      };
    }
  }

  return valore;
}

function preparaAnnuncio(annuncio) {
  const copia = { ...annuncio };
  CAMPI_TEMPO.forEach((campo) => {
    if (copia[campo] !== undefined && copia[campo] !== null) {
      copia[campo] = oggettoTempo(copia[campo]);
    }
  });
  return copia;
}

function preparaElenco(lista) {
  return Array.isArray(lista) ? lista.map(preparaAnnuncio) : [];
}

function decodificaVoce(array) {
  const annuncio = {};
  if (!Array.isArray(array)) return annuncio;
  CHIAVI_VOCE.forEach((chiave, indice) => {
    const valore = array[indice];
    if (valore !== null && valore !== undefined) {
      annuncio[chiave] = valore;
    }
  });
  return annuncio;
}

function tipoVuoto() {
  return { rev: 0, aggiornatoAt: "", controllatoAt: 0, items: [] };
}

function statoVuoto() {
  return {
    v: VERSIONE_STATO,
    tipi: {
      [PROPERTIES]: tipoVuoto(),
      [ROOMMATES]: tipoVuoto(),
    },
  };
}

function normalizzaTipo(voce) {
  return {
    rev: Number.isFinite(Number(voce?.rev)) ? Number(voce.rev) : 0,
    aggiornatoAt: typeof voce?.aggiornatoAt === "string" ? voce.aggiornatoAt : "",
    controllatoAt: Number(voce?.controllatoAt) || 0,
    items: Array.isArray(voce?.items)
      ? voce.items.filter((x) => x && typeof x === "object" && x.id)
      : [],
  };
}

function normalizzaStato(dati) {
  if (!dati || dati.v !== VERSIONE_STATO || !dati.tipi) return null;
  return {
    v: VERSIONE_STATO,
    tipi: {
      [PROPERTIES]: normalizzaTipo(dati.tipi[PROPERTIES]),
      [ROOMMATES]: normalizzaTipo(dati.tipi[ROOMMATES]),
    },
  };
}

function aggiornaTipo(stato, tipo, voce) {
  return {
    v: VERSIONE_STATO,
    tipi: {
      ...stato.tipi,
      [tipo]: { ...(stato.tipi[tipo] || tipoVuoto()), ...voce },
    },
  };
}

function apriDbAnnunci() {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB non disponibile."));
  }
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const richiesta = indexedDB.open(DB_NOME, DB_VERSION);
    richiesta.onupgradeneeded = () => {
      const database = richiesta.result;
      if (!database.objectStoreNames.contains(DB_STORE)) {
        database.createObjectStore(DB_STORE);
      }
    };
    richiesta.onsuccess = () => resolve(richiesta.result);
    richiesta.onerror = () => {
      dbPromise = null;
      reject(richiesta.error || new Error("IndexedDB non apribile."));
    };
  });
  return dbPromise;
}

async function leggiStatoArchivio(variante) {
  try {
    const database = await apriDbAnnunci();
    return await new Promise((resolve) => {
      try {
        const tx = database.transaction(DB_STORE, "readonly");
        const richiesta = tx.objectStore(DB_STORE).get(variante);
        richiesta.onsuccess = () => {
          const raw = richiesta.result;
          if (typeof raw !== "string") {
            resolve(null);
            return;
          }
          try {
            resolve(normalizzaStato(JSON.parse(raw)));
          } catch {
            resolve(null);
          }
        };
        richiesta.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  } catch {
    return null;
  }
}

async function scriviStatoArchivio(variante, stato) {
  try {
    const database = await apriDbAnnunci();
    await new Promise((resolve) => {
      try {
        const tx = database.transaction(DB_STORE, "readwrite");
        tx.objectStore(DB_STORE).put(JSON.stringify(stato), variante);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  } catch {
    // Resta la copia in memoria.
  }
}

async function leggiStato(variante) {
  if (statoMemoria.has(variante)) return statoMemoria.get(variante);
  if (statoInCaricamento.has(variante)) return statoInCaricamento.get(variante);

  const promessa = (async () => {
    const salvato = await leggiStatoArchivio(variante);
    const stato = salvato || statoVuoto();
    if (!statoMemoria.has(variante)) statoMemoria.set(variante, stato);
    statoInCaricamento.delete(variante);
    return statoMemoria.get(variante);
  })();
  statoInCaricamento.set(variante, promessa);
  return promessa;
}

async function salvaStato(variante, stato) {
  statoMemoria.set(variante, stato);
  await scriviStatoArchivio(variante, stato);
}

// Le operazioni sulla stessa variante vanno in fila: due caricamenti
// contemporanei (case e coinquilini) non si sovrascrivono a vicenda.
function conBlocco(variante, funzione) {
  const precedente = codePerVariante.get(variante) || Promise.resolve();
  const prossima = precedente.then(funzione, funzione);
  codePerVariante.set(variante, prossima.catch(() => {}));
  return prossima;
}

function preparaTipo(variante, tipo, voce) {
  const items = voce?.items || [];
  const chiave = `${variante}:${tipo}`;
  const pronta = listePronte.get(chiave);
  if (pronta && pronta.items === items) return pronta.lista;
  const lista = preparaElenco(items);
  listePronte.set(chiave, { items, lista });
  return lista;
}

async function tokenUtente() {
  const utente = auth.currentUser;
  if (!utente) return "";
  try {
    return await utente.getIdToken();
  } catch {
    return "";
  }
}

async function richiediAnnunci({ tipo = "", rev = null } = {}) {
  const utente = auth.currentUser;
  const token = utente ? await tokenUtente() : "";
  if (utente && !token) throw new Error("Accesso richiesto.");

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), ATTESA_MASSIMA_MS);

  try {
    const params = new URLSearchParams();
    if (tipo) params.set("tipo", tipo);
    if (rev !== null && rev !== undefined) params.set("rev", String(rev));
    const query = params.toString();
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;

    const risposta = await fetch(
      `${WORKER_MAPPA}/api/annunci${query ? `?${query}` : ""}`,
      { headers, signal: controller.signal }
    );

    if (risposta.status === 304) return { nonModificato: true };
    if (!risposta.ok) {
      throw new Error(`Worker annunci ha risposto ${risposta.status}.`);
    }

    const dati = await risposta.json();
    if (!dati?.ok) throw new Error("Risposta annunci non valida.");
    return { nonModificato: false, dati };
  } finally {
    window.clearTimeout(timer);
  }
}

async function sincronizzaTipo(variante, tipo, forza) {
  return conBlocco(variante, async () => {
    let stato = await leggiStato(variante);
    const voce = stato.tipi[tipo];
    const adesso = Date.now();

    if (
      !forza &&
      voce &&
      voce.controllatoAt &&
      adesso - voce.controllatoAt < INTERVALLO_CONTROLLO_MS
    ) {
      return stato;
    }

    const revConosciuta =
      voce && Number(voce.rev) > 0 ? Number(voce.rev) : null;

    try {
      const esito = await richiediAnnunci({ tipo, rev: revConosciuta });

      if (esito.nonModificato) {
        stato = aggiornaTipo(stato, tipo, { ...voce, controllatoAt: adesso });
      } else {
        const dati = esito.dati;
        if (Array.isArray(dati.modifiche)) {
          if (revConosciuta === null) {
            throw new Error("Risposta modifiche senza copia locale.");
          }
          const mappa = new Map(
            (voce?.items || []).map((annuncio) => [annuncio.id, annuncio])
          );
          for (const modifica of dati.modifiche) {
            if (!modifica || modifica.t !== tipo || !modifica.id) continue;
            if (modifica.z === "delete") {
              mappa.delete(modifica.id);
            } else if (Array.isArray(modifica.d)) {
              mappa.set(modifica.id, decodificaVoce(modifica.d));
            }
          }
          stato = aggiornaTipo(stato, tipo, {
            rev: Number(dati.rev) || revConosciuta,
            aggiornatoAt: dati.aggiornatoAt || "",
            controllatoAt: adesso,
            items: [...mappa.values()],
          });
        } else if (Array.isArray(dati[tipo])) {
          stato = aggiornaTipo(stato, tipo, {
            rev: Number(dati.rev) || 0,
            aggiornatoAt: dati.aggiornatoAt || "",
            controllatoAt: adesso,
            items: dati[tipo].map(decodificaVoce),
          });
        } else {
          throw new Error("Risposta annunci non valida.");
        }
      }
    } catch (errore) {
      console.warn("Cache annunci del Worker non disponibile:", errore.message);

      if (voce && Array.isArray(voce.items) && voce.items.length > 0) {
        // Riprova tra un minuto, continuando a usare la copia locale.
        stato = aggiornaTipo(stato, tipo, {
          ...voce,
          controllatoAt: adesso - INTERVALLO_CONTROLLO_MS + 60000,
        });
      } else if (voce && voce.rev > 0) {
        stato = aggiornaTipo(stato, tipo, {
          ...voce,
          controllatoAt: adesso - INTERVALLO_CONTROLLO_MS + 60000,
        });
      } else {
        const momento = adesso - INTERVALLO_CONTROLLO_MS + 60000;
        stato = aggiornaTipo(stato, tipo, {
          rev: 0,
          aggiornatoAt: "",
          controllatoAt: momento,
          items: [],
        });
      }
    }

    await salvaStato(variante, stato);
    return stato;
  });
}

// Restituisce gli annunci di un tipo, già preparati per le pagine.
export async function caricaAnnunciTipo(tipo, { forza = false } = {}) {
  if (![PROPERTIES, ROOMMATES].includes(tipo)) return [];
  const variante = varianteCorrente();
  const stato = await sincronizzaTipo(variante, tipo, forza);
  return preparaTipo(variante, tipo, stato.tipi[tipo]);
}

// Restituisce tutti gli annunci (attivi e non). Le pagine filtrano
// status === "active" per liste e mappa; i preferiti usano anche i non attivi.
export async function caricaAnnunci({ forza = false } = {}) {
  const [properties, roommateAds] = await Promise.all([
    caricaAnnunciTipo(PROPERTIES, { forza }),
    caricaAnnunciTipo(ROOMMATES, { forza }),
  ]);
  const stato = await leggiStato(varianteCorrente());
  const revP = Number(stato.tipi[PROPERTIES]?.rev) || 0;
  const revR = Number(stato.tipi[ROOMMATES]?.rev) || 0;
  return {
    versione: String(Math.max(revP, revR)),
    aggiornatoAt:
      stato.tipi[PROPERTIES]?.aggiornatoAt ||
      stato.tipi[ROOMMATES]?.aggiornatoAt ||
      "",
    properties,
    roommateAds,
  };
}

// Dettaglio di un singolo annuncio (una sola lettura Firestore lato Worker).
export async function caricaDettaglioAnnuncio(tipo, id) {
  if (![PROPERTIES, ROOMMATES].includes(tipo) || !id) return null;
  const utente = auth.currentUser;
  const token = utente ? await tokenUtente() : "";
  const params = new URLSearchParams({ tipo, id });

  try {
    const risposta = await fetch(
      `${WORKER_MAPPA}/api/annunci/dettaglio?${params.toString()}`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} }
    );
    if (risposta.status === 404) return null;
    if (!risposta.ok) {
      throw new Error(`Worker annuncio ha risposto ${risposta.status}.`);
    }
    const dati = await risposta.json();
    if (!dati?.ok || !dati.annuncio) return null;
    return preparaAnnuncio(dati.annuncio);
  } catch (errore) {
    console.warn("Dettaglio annuncio non disponibile dal Worker:", errore.message);
    return null;
  }
}

// Segna i tipi indicati come da riallineare: al prossimo caricamento il
// browser chiede al Worker solo le modifiche dopo la revisione che ha.
export async function segnaCacheDaRicaricare(tipi = [PROPERTIES, ROOMMATES]) {
  const elenco = (Array.isArray(tipi) ? tipi : [tipi]).filter((tipo) =>
    [PROPERTIES, ROOMMATES].includes(tipo)
  );
  if (elenco.length === 0) return;
  const variante = varianteCorrente();
  await conBlocco(variante, async () => {
    let stato = await leggiStato(variante);
    const tipiNuovi = { ...stato.tipi };
    for (const tipo of elenco) {
      tipiNuovi[tipo] = {
        ...(tipiNuovi[tipo] || tipoVuoto()),
        controllatoAt: 0,
      };
    }
    stato = { v: VERSIONE_STATO, tipi: tipiNuovi };
    await salvaStato(variante, stato);
  });
}

// Svuota solo la copia del browser.
export function svuotaCacheLocaleAnnunci() {
  statoMemoria.clear();
  statoInCaricamento.clear();
  listePronte.clear();
  codePerVariante.clear();
  pulisciVecchieChiaviLocali();
  try {
    apriDbAnnunci()
      .then((database) => {
        const tx = database.transaction(DB_STORE, "readwrite");
        tx.objectStore(DB_STORE).delete("utente");
        tx.objectStore(DB_STORE).delete("ospite");
      })
      .catch(() => {});
  } catch {
    // niente da fare
  }
}

// Da chiamare dopo ogni modifica agli annunci: comunica al Worker i singoli
// annunci toccati (così aggiorna un solo blocco) e segna la copia locale da
// riallineare. Senza modifiche il Worker ricostruisce tutta la cache.
export async function invalidaCacheAnnunci(
  modifiche = [],
  motivo = "modifica annuncio",
  tokenOspite = ""
) {
  const elenco = (Array.isArray(modifiche) ? modifiche : [])
    .filter(
      (modifica) =>
        modifica &&
        [PROPERTIES, ROOMMATES].includes(modifica.tipo) &&
        modifica.id
    )
    .slice(0, 50)
    .map((modifica) => ({
      tipo: modifica.tipo,
      id: String(modifica.id),
    }));
  const tipi = elenco.length
    ? [...new Set(elenco.map((modifica) => modifica.tipo))]
    : [PROPERTIES, ROOMMATES];

  try {
    const token = await tokenUtente();
    if (!token && !tokenOspite) return;

    const body = { motivo };
    if (elenco.length > 0) body.modifiche = elenco;
    if (tokenOspite) body.token = tokenOspite;
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;

    const risposta = await fetch(`${WORKER_MAPPA}/api/annunci/versione`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    if (!risposta.ok) {
      console.warn(`Cache annunci non aggiornata (${risposta.status}).`);
    }
  } catch (errore) {
    console.warn("Cache annunci non invalidata:", errore.message);
  } finally {
    await segnaCacheDaRicaricare(tipi);
  }
}


// Chiamata autenticata al Worker per le operazioni sugli annunci (D1).
async function chiamataWorkerAnnunci(percorso, { method = "GET", body } = {}) {
  const token = await tokenUtente();
  if (!token) throw new Error("Devi accedere per questa operazione.");
  const headers = { Authorization: `Bearer ${token}` };
  if (body !== undefined) headers["Content-Type"] = "application/json";

  let risposta;
  try {
    risposta = await fetch(`${WORKER_MAPPA}${percorso}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    throw new Error("Servizio non raggiungibile. Riprova tra poco.", {
      cause: error,
    });
  }

  let dati = null;
  try {
    dati = await risposta.json();
  } catch {
    dati = null;
  }
  if (!risposta.ok || !dati?.ok) {
    throw new Error(dati?.error || `Operazione non riuscita (${risposta.status}).`);
  }
  return dati;
}

export async function caricaMieiAnnunci() {
  const dati = await chiamataWorkerAnnunci("/api/annunci/miei");
  return {
    properties: preparaElenco(dati.properties || []),
    roommateAds: preparaElenco(dati.roommateAds || []),
  };
}

export async function caricaAnnunciAdmin() {
  const dati = await chiamataWorkerAnnunci("/api/admin/annunci");
  return {
    properties: preparaElenco(dati.properties || []),
    roommateAds: preparaElenco(dati.roommateAds || []),
  };
}

export async function salvaAnnuncioWorker({ tipo, id = "", dati, campi, ownerId }) {
  const body = { tipo };
  if (id) body.id = id;
  if (dati !== undefined) body.dati = dati;
  if (campi !== undefined) body.campi = campi;
  if (ownerId !== undefined) body.ownerId = ownerId;
  const datiRisposta = await chiamataWorkerAnnunci("/api/annunci/salva", {
    method: "POST",
    body,
  });
  return {
    id: datiRisposta.id,
    annuncio: preparaAnnuncio(datiRisposta.annuncio || {}),
  };
}

export async function creaAnnuncioOspiteWorker(tipo, dati) {
  let risposta;
  try {
    risposta = await fetch(`${WORKER_MAPPA}/api/annunci/ospite`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tipo, dati }),
    });
  } catch (error) {
    throw new Error("Servizio non raggiungibile. Riprova tra poco.", {
      cause: error,
    });
  }
  const risultato = await risposta.json().catch(() => null);
  if (!risposta.ok || !risultato?.ok) {
    throw new Error(
      risultato?.error || `Pubblicazione non riuscita (${risposta.status}).`
    );
  }
  return risultato;
}

export async function eliminaAnnuncioOspiteWorker({ listingId, tipo, token }) {
  let risposta;
  try {
    risposta = await fetch(`${WORKER_MAPPA}/api/annunci/elimina-ospite`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ listingId, tipo, token }),
    });
  } catch (error) {
    throw new Error("Servizio non raggiungibile. Riprova tra poco.", {
      cause: error,
    });
  }
  const risultato = await risposta.json().catch(() => null);
  if (!risposta.ok || !risultato?.ok) {
    throw new Error(
      risultato?.error || `Eliminazione non riuscita (${risposta.status}).`
    );
  }
  return risultato;
}
