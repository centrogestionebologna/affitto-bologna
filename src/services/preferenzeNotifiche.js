import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";

import { auth, db } from "../firebase";
import { TIPOLOGIE } from "../utils/helpers";

// Preferenze per le notifiche push di chat e nuovi annunci.
// Un elenco vuoto (tipologie o zone) significa "tutto".
export const PREFERENZE_DEFAULT = {
  chat: true,
  annunci: true,
  case: true,
  coinquilini: true,
  tipologie: [],
  zone: [],
  intento: "tutti",
};

const INTENTI = ["tutti", "offro", "cerco"];

function normalizza(dati) {
  const sorgente = dati && typeof dati === "object" ? dati : {};
  const tipologie = Array.isArray(sorgente.tipologie)
    ? sorgente.tipologie.filter((t) => TIPOLOGIE.includes(t))
    : [];
  const zone = Array.isArray(sorgente.zone)
    ? sorgente.zone.filter((z) => typeof z === "string" && z.trim())
    : [];

  return {
    chat: sorgente.chat !== false,
    annunci: sorgente.annunci !== false,
    case: sorgente.case !== false,
    coinquilini: sorgente.coinquilini !== false,
    tipologie: tipologie.length >= TIPOLOGIE.length ? [] : tipologie,
    zone,
    intento: INTENTI.includes(sorgente.intento) ? sorgente.intento : "tutti",
  };
}

export async function caricaPreferenzeNotifiche() {
  const utente = auth.currentUser;
  if (!utente) return { ...PREFERENZE_DEFAULT };

  const snap = await getDoc(doc(db, "preferenzeNotifiche", utente.uid));
  return normalizza(snap.exists() ? snap.data() : {});
}

export async function salvaPreferenzeNotifiche(preferenze) {
  const utente = auth.currentUser;
  if (!utente) {
    throw new Error("Devi accedere per salvare le preferenze.");
  }

  const dati = normalizza(preferenze);

  await setDoc(
    doc(db, "preferenzeNotifiche", utente.uid),
    { ...dati, updatedAt: serverTimestamp() },
    { merge: true }
  );

  return dati;
}
