import {
  addDoc,
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
} from "firebase/firestore";

import { auth, db } from "../firebase";
import { percorsoDettaglio } from "../utils/helpers";
import { inviaNotificaPush } from "./push";

// Tipi di eventi del sito notificati agli admin. Ogni admin può spegnere
// o accendere ciascun tipo dalla dashboard.
export const TIPI_NOTIFICHE_ADMIN = [
  {
    chiave: "nuovoIscritto",
    icona: "👤",
    etichetta: "Nuovi iscritti",
    descrizione: "Un utente si registra alla community.",
  },
  {
    chiave: "nuovoAnnuncio",
    icona: "🏠",
    etichetta: "Nuovi annunci",
    descrizione: "Un annuncio viene pubblicato.",
  },
  {
    chiave: "annuncioModificato",
    icona: "✏️",
    etichetta: "Annunci modificati",
    descrizione: "Un annuncio viene modificato.",
  },
  {
    chiave: "annuncioEliminato",
    icona: "🗑",
    etichetta: "Annunci eliminati",
    descrizione: "Un annuncio viene eliminato.",
  },
  {
    chiave: "preferito",
    icona: "❤️",
    etichetta: "Preferiti",
    descrizione: "Un utente salva un annuncio nei preferiti.",
  },
  {
    chiave: "richiestaContatto",
    icona: "📨",
    etichetta: "Richieste di contatto",
    descrizione: "Un utente chiede di contattare un annuncio o un utente.",
  },
  {
    chiave: "segnalazione",
    icona: "🚩",
    etichetta: "Segnalazioni",
    descrizione: "Un annuncio viene segnalato.",
  },
  {
    chiave: "recensione",
    icona: "⭐",
    etichetta: "Recensioni",
    descrizione: "Un utente lascia una recensione.",
  },
  {
    chiave: "messaggioChat",
    icona: "💬",
    etichetta: "Messaggi in chat",
    descrizione: "Un utente scrive in chat.",
  },
];

export function tipoNotificaAdmin(chiave) {
  return TIPI_NOTIFICHE_ADMIN.find((tipo) => tipo.chiave === chiave) || null;
}

export function preferenzaAttivaAdmin(profilo, chiave) {
  return profilo?.notificheAdmin?.[chiave] !== false;
}

// Salva gli interruttori del singolo admin nel suo profilo.
export async function salvaPreferenzeAdmin(uid, valori) {
  await setDoc(
    doc(db, "users", uid),
    { notificheAdmin: valori },
    { merge: true }
  );
}

// Avvisa tutti gli admin (tranne chi ha fatto l'azione) che è successo
// qualcosa sul sito. Ogni admin riceve una notifica nel centro notifiche
// e la sua push, solo se l'interruttore di quel tipo è acceso.
export async function inviaNotificaAdmin(chiave, messaggio, opzioni = {}) {
  try {
    const attore = auth.currentUser;
    const tipo = tipoNotificaAdmin(chiave);
    if (!attore || !tipo) return;

    const testo = String(messaggio || "").trim().slice(0, 500);
    if (!testo) return;

    const snap = await getDocs(
      query(collection(db, "users"), where("role", "==", "admin"))
    );

    const url =
      opzioni.url ||
      (opzioni.listingId && opzioni.listingType
        ? percorsoDettaglio(opzioni.listingType, opzioni.listingId)
        : "/admin");

    await Promise.all(
      snap.docs.map(async (documento) => {
        const admin = documento.data();
        // Le notifiche admin vanno solo agli account con ruolo admin attivo.
        if (admin.role !== "admin" || documento.id === attore.uid || admin.banned) return;
        if (!preferenzaAttivaAdmin(admin, chiave)) return;

        await addDoc(collection(db, "notifications"), {
          userId: documento.id,
          type: "admin",
          adminTipo: chiave,
          message: testo,
          listingId: opzioni.listingId || null,
          listingType: opzioni.listingType || null,
          decision: null,
          read: false,
          createdAt: serverTimestamp(),
        });

        await inviaNotificaPush({
          userId: documento.id,
          titolo: `${tipo.icona} ${tipo.etichetta}`,
          message: testo,
          url,
          tag: `admin-${chiave}`,
        });
      })
    );
  } catch (error) {
    console.error("Notifica admin non inviata", error);
  }
}
