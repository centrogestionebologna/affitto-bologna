import {
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from "firebase/firestore";

import { db } from "../firebase";
import { PROPERTIES, ROOMMATES, generaPublicId } from "../utils/helpers";
import { estraiAnnuncioOspite } from "./mappa";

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
}

export function dimenticaAnnuncioOspite(id) {
  scriviAnnunciOspite(leggiAnnunciOspite().filter((x) => x.id !== id));
}

// Estrae con AI i dati di un annuncio da un messaggio scritto da un ospite
// in chat e lo pubblica tra gli annunci.
export async function pubblicaAnnuncioOspiteDaMessaggio(messageId) {
  const risultato = await estraiAnnuncioOspite(messageId);
  const d = risultato?.draft || {};

  if (d.listingType !== PROPERTIES && d.listingType !== ROOMMATES) {
    return null;
  }

  const prezzo = Number(d.monthlyPrice);
  if (!(prezzo > 0)) return null;

  const tipo = d.listingType;
  const cerco = tipo === ROOMMATES && d.roommateType === "cerco";
  const oggi = new Date().toISOString().slice(0, 10);
  const propertyType = d.propertyType || "Camera singola";

  const dati = {
    title: (d.title || "Annuncio da chat").slice(0, 100),
    description: (d.description || "Annuncio pubblicato in chat.").slice(0, 2000),
    monthlyPrice: prezzo,
    expensesExcluded: cerco ? false : d.expensesExcluded === true,
    expensesAmount:
      !cerco && d.expensesExcluded ? Number(d.expensesAmount || 0) : 0,
    deposit: cerco ? 0 : Number(d.deposit || 0),
    availableFrom: /^\d{4}-\d{2}-\d{2}$/.test(d.availableFrom || "")
      ? d.availableFrom
      : oggi,
    zone: d.zone || "Città Universitaria",
    subzone: (d.subzone || "").slice(0, 120),
    propertyType,
    genderPreference: d.genderPreference || "Indifferente",
    occupationPreference: d.occupationPreference || "Studenti e lavoratori",
    durationPreference: d.durationPreference || "Indifferente",
    petsAllowed: d.petsAllowed === true,
    smokersAllowed: d.smokersAllowed === true,
    photos: [],
  };

  if (tipo === ROOMMATES) {
    dati.roommateType = cerco ? "cerco" : "offro";
    if (cerco) {
      dati.propertyTypes = [propertyType];
      dati.selfInfo = {
        gender: "",
        occupation: "",
        smoker: false,
        pets: false,
      };
      dati.hiddenFields = ["gender", "occupation", "smoker", "pets"];
    }
  }

  return creaAnnuncioOspite(tipo, dati);
}
