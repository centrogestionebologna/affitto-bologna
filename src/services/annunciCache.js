import { collection, getDocs } from "firebase/firestore";

import { auth, db } from "../firebase";
import { PROPERTIES, ROOMMATES } from "../utils/helpers";

const WORKER_MAPPA =
  import.meta.env.VITE_MAPPA_WORKER_URL ||
  "https://affitto-bologna-mappa.centrogestionebologna.workers.dev";

const CHIAVE_CACHE = "affitto_annunci_cache_v1";
const CHIAVE_CACHE_OSPITE = "affitto_annunci_cache_ospite_v1";

// La copia degli ospiti ha dati già filtrati (senza contatti né link) e
// resta separata da quella degli utenti registrati.
const chiaveCache = () =>
  auth.currentUser ? CHIAVE_CACHE : CHIAVE_CACHE_OSPITE;

// Per questo tempo il browser usa la copia locale senza nemmeno chiedere
// la versione al Worker. Scaduto il tempo controlla solo la versione:
// se non è cambiata il Worker risponde 304 e Firestore non viene riletto.
const INTERVALLO_CONTROLLO_MS = 5 * 60 * 1000;
// Se il Worker non risponde in tempo, si usa la copia locale.
const ATTESA_MASSIMA_MS = 8000;

const CAMPI_TEMPO = ["createdAt", "updatedAt", "importedAt", "deletedAt"];

let cacheMemoria = null;
let richiestaInCorso = null;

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

function leggiCacheLocale(chiave) {
  try {
    const raw = localStorage.getItem(chiave);
    if (!raw) return null;

    const dati = JSON.parse(raw);
    if (
      !dati ||
      typeof dati !== "object" ||
      !Array.isArray(dati.properties) ||
      !Array.isArray(dati.roommateAds)
    ) {
      return null;
    }

    return {
      versione: String(dati.versione || ""),
      aggiornatoAt: dati.aggiornatoAt || "",
      controllatoAt: Number(dati.controllatoAt) || 0,
      properties: preparaElenco(dati.properties),
      roommateAds: preparaElenco(dati.roommateAds),
    };
  } catch {
    return null;
  }
}

function scriviCacheLocale(dati) {
  try {
    localStorage.setItem(dati.chiave, JSON.stringify(dati));
  } catch {
    // Memoria piena o localStorage non disponibile: resta la copia in memoria.
  }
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

async function scaricaDalWorker(versioneConosciuta) {
  const utente = auth.currentUser;
  const token = utente ? await tokenUtente() : "";
  if (utente && !token) throw new Error("Accesso richiesto.");

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), ATTESA_MASSIMA_MS);

  try {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (versioneConosciuta) {
      headers["If-None-Match"] = `"${versioneConosciuta}"`;
    }

    const risposta = await fetch(`${WORKER_MAPPA}/api/annunci`, {
      headers,
      signal: controller.signal,
    });

    if (risposta.status === 304) return { nonModificato: true };

    if (!risposta.ok) {
      throw new Error(`Worker annunci ha risposto ${risposta.status}.`);
    }

    const dati = await risposta.json();
    if (
      !dati?.ok ||
      !Array.isArray(dati.properties) ||
      !Array.isArray(dati.roommateAds)
    ) {
      throw new Error("Risposta annunci non valida.");
    }

    return {
      nonModificato: false,
      versione: String(dati.versione || ""),
      aggiornatoAt: dati.aggiornatoAt || "",
      properties: preparaElenco(dati.properties),
      roommateAds: preparaElenco(dati.roommateAds),
    };
  } finally {
    window.clearTimeout(timer);
  }
}

// Ultimo ripiego se il Worker non è ancora aggiornato o non risponde:
// lettura diretta da Firestore (tutti gli annunci, anche non attivi).
async function scaricaDaFirestore() {
  if (!auth.currentUser) {
    throw new Error("Worker annunci non disponibile.");
  }

  const [snapCase, snapCoinq] = await Promise.all([
    getDocs(collection(db, PROPERTIES)),
    getDocs(collection(db, ROOMMATES)),
  ]);

  const mappa = (snap) =>
    snap.docs.map((documento) => ({
      id: documento.id,
      ...documento.data(),
    }));

  return {
    properties: mappa(snapCase),
    roommateAds: mappa(snapCoinq),
  };
}

// Restituisce tutti gli annunci (attivi e non). Le pagine filtrano
// status === "active" per liste e mappa; i preferiti usano anche i non attivi.
export async function caricaAnnunci({ forza = false } = {}) {
  const chiave = chiaveCache();
  const inMemoria =
    cacheMemoria && cacheMemoria.chiave === chiave ? cacheMemoria : null;
  const locale = leggiCacheLocale(chiave) || inMemoria;
  const adesso = Date.now();

  if (
    !forza &&
    locale &&
    adesso - locale.controllatoAt < INTERVALLO_CONTROLLO_MS
  ) {
    return locale;
  }

  if (richiestaInCorso) return richiestaInCorso;

  richiestaInCorso = (async () => {
    try {
      const esito = await scaricaDalWorker(locale?.versione);

      if (esito.nonModificato && locale) {
        const aggiornata = { ...locale, chiave, controllatoAt: adesso };
        cacheMemoria = aggiornata;
        scriviCacheLocale(aggiornata);
        return aggiornata;
      }

      const dati = {
        chiave,
        versione: esito.versione,
        aggiornatoAt: esito.aggiornatoAt,
        controllatoAt: adesso,
        properties: esito.properties,
        roommateAds: esito.roommateAds,
      };
      cacheMemoria = dati;
      scriviCacheLocale(dati);
      return dati;
    } catch (errore) {
      console.warn("Cache annunci del Worker non disponibile:", errore.message);

      if (locale) {
        // Riprova tra un minuto, continuando a usare la copia locale.
        const aggiornata = {
          ...locale,
          chiave,
          controllatoAt: adesso - INTERVALLO_CONTROLLO_MS + 60000,
        };
        cacheMemoria = aggiornata;
        return aggiornata;
      }

      const diretto = await scaricaDaFirestore();
      const dati = {
        chiave,
        versione: "",
        aggiornatoAt: "",
        controllatoAt: adesso - INTERVALLO_CONTROLLO_MS + 60000,
        ...diretto,
      };
      cacheMemoria = dati;
      return dati;
    } finally {
      richiestaInCorso = null;
    }
  })();

  return richiestaInCorso;
}

// Svuota solo la copia del browser (utile dopo un'eliminazione già
// notificata al Worker da un altro endpoint).
export function svuotaCacheLocaleAnnunci() {
  cacheMemoria = null;
  try {
    localStorage.removeItem(CHIAVE_CACHE);
    localStorage.removeItem(CHIAVE_CACHE_OSPITE);
  } catch {
    // niente da fare
  }
}

// Da chiamare dopo ogni modifica agli annunci: svuota la copia locale e
// cambia la versione nel Worker, così tutti ricaricano una volta sola.
export async function invalidaCacheAnnunci() {
  svuotaCacheLocaleAnnunci();

  try {
    const token = await tokenUtente();
    if (!token) return;

    await fetch(`${WORKER_MAPPA}/api/annunci/versione`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ motivo: "modifica annuncio" }),
    });
  } catch (errore) {
    console.warn("Cache annunci non invalidata:", errore.message);
  }
}
