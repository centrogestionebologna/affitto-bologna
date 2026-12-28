import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from "firebase/firestore";

import { db } from "../firebase";
import { generaPublicId, riepilogoChat } from "../utils/helpers";
import { sincronizzaAnnuncioEliminato } from "./sincronia";
import {
  invalidaCacheAnnunci,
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
  const listingRef = doc(collection(db, tipo));
  const token = tokenCasuale();
  const batch = writeBatch(db);

  const payload = {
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
    createdAt: serverTimestamp(),
  };

  batch.set(listingRef, payload);
  batch.set(doc(db, "guestListingSecrets", listingRef.id), {
    listingId: listingRef.id,
    token,
    deleted: false,
    createdAt: serverTimestamp(),
  });

  await batch.commit();
  await invalidaCacheAnnunci(
    [{ tipo, id: listingRef.id }],
    "nuovo annuncio ospite",
    token
  );

  // Ogni annuncio creato viene annunciato anche in chat.
  try {
    await addDoc(collection(db, "chatMessages"), {
      type: "listing",
      event: "new",
      text: riepilogoChat({ id: listingRef.id, ...payload }, tipo),
      listingId: listingRef.id,
      listingType: tipo,
      listingTitle: payload.title || "",
      senderId: "",
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.error("Messaggio in chat non creato", error);
  }

  const record = {
    id: listingRef.id,
    tipo,
    token,
    createdAt: Date.now(),
    title: payload.title,
  };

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

  const segretoRef = doc(db, "guestListingSecrets", record.id);

  // Il token segreto autorizza l'eliminazione nelle regole Firestore.
  await updateDoc(segretoRef, {
    deleted: true,
    deletedWith: record.token,
  });
  await deleteDoc(doc(db, record.tipo, record.id));

  try {
    await deleteDoc(segretoRef);
  } catch (error) {
    console.error("Segreto dell'annuncio ospite non rimosso", error);
  }

  scriviAnnunciOspite(
    leggiAnnunciOspite().filter((x) => x.id !== record.id)
  );

  // I messaggi in chat collegati all'annuncio vengono tolti dalla chat.
  await sincronizzaAnnuncioEliminato(record.id, record.tipo);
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
