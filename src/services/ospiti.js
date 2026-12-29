import { addDoc, collection, serverTimestamp } from "firebase/firestore";

import { db } from "../firebase";
import { riepilogoChat } from "../utils/helpers";
import {
  creaAnnuncioOspiteWorker,
  eliminaAnnuncioOspiteWorker,
  segnaCacheDaRicaricare,
} from "./annunciCache";

// Un annuncio pubblicato come ospite si può eliminare per 10 minuti.
export const DURATA_ELIMINAZIONE_MS = 10 * 60 * 1000;
const CHIAVE_STORAGE = "affitto_annunci_ospite";

function tokenCasuale() {
  const byte = new Uint8Array(24);
  crypto.getRandomValues(byte);
  return Array.from(byte, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function leggiAnnunciOspite() {
  try {
    const raw = localStorage.getItem(CHIAVE_STORAGE);
    const lista = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(lista)) return [];
    return lista.filter((x) => x && x.id && x.token && x.tipo);
  } catch {
    return [];
  }
}

function scriviAnnunciOspite(lista) {
  try {
    localStorage.setItem(CHIAVE_STORAGE, JSON.stringify(lista));
  } catch {
    // localStorage non disponibile: l'annuncio resta pubblicato.
  }
}

export async function creaAnnuncioOspite(tipo, dati) {
  const risultato = await creaAnnuncioOspiteWorker(tipo, dati);

  const record = {
    id: risultato.id,
    tipo: risultato.tipo || tipo,
    token: risultato.token,
    createdAt: risultato.createdAt || Date.now(),
    title: risultato.title || dati.title || "",
  };

  try {
    await addDoc(collection(db, "chatMessages"), {
      type: "listing",
      event: "new",
      text: riepilogoChat({ id: record.id, ...dati }, tipo),
      listingId: record.id,
      listingType: tipo,
      listingTitle: record.title,
      senderId: "",
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.error("Messaggio in chat non creato", error);
  }

  await segnaCacheDaRicaricare([tipo]);

  const lista = [
    record,
    ...leggiAnnunciOspite().filter((x) => x.id !== record.id),
  ];
  scriviAnnunciOspite(lista);
  return record;
}

export function tempoRimastoOspite(record, adesso = Date.now()) {
  return Math.max(0, record.createdAt + DURATA_ELIMINAZIONE_MS - adesso);
}

export async function eliminaAnnuncioOspite(record) {
  if (tempoRimastoOspite(record) <= 0) {
    throw new Error("Tempo scaduto: non puoi più eliminare questo annuncio.");
  }

  await eliminaAnnuncioOspiteWorker({
    listingId: record.id,
    tipo: record.tipo,
    token: record.token,
  });

  scriviAnnunciOspite(
    leggiAnnunciOspite().filter((x) => x.id !== record.id)
  );
  await segnaCacheDaRicaricare([record.tipo]);
}

export function dimenticaAnnuncioOspite(id) {
  scriviAnnunciOspite(leggiAnnunciOspite().filter((x) => x.id !== id));
}

// Salva in locale l'annuncio pubblicato dal Worker a partire da un messaggio
// ospite, così l'ospite può eliminarlo nei 10 minuti successivi.
export function ricordaAnnuncioOspiteLocale(record) {
  if (!record?.id || !record?.token || !record?.tipo) return;

  scriviAnnunciOspite([
    ...leggiAnnunciOspite().filter((x) => x.id !== record.id),
    {
      id: record.id,
      tipo: record.tipo,
      token: record.token,
      createdAt: record.createdAt || Date.now(),
      title: record.title || "",
    },
  ]);
}
