import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
} from "firebase/firestore";

import { auth, db } from "../firebase";
import { eliminaAnnuncioConChat } from "./sincronia";

const PUSH_URL = "https://affitto-bologna-push.centrogestionebologna.workers.dev";

// Copia subito su Spotted il messaggio appena scritto in chat.
export async function inviaMessaggioASpotted(messageId) {
  const utente = auth.currentUser;
  if (!utente) return false;

  try {
    const idToken = await utente.getIdToken();
    const risposta = await fetch(`${PUSH_URL}/bridge/invia-spotted`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ messageId }),
    });
    return risposta.ok;
  } catch (error) {
    console.warn("Messaggio non inoltrato a Spotted Bologna:", error.message);
    return false;
  }
}

// Copia il messaggio nella lista dei messaggi eliminati (visibile solo agli
// admin) e poi lo toglie dalla chat. Se il messaggio è collegato a un annuncio,
// elimina anche l'annuncio e toglie dalla chat i messaggi collegati.
export async function archiviaEdEliminaMessaggio(messaggio) {
  const utente = auth.currentUser;

  if (!utente) {
    throw new Error("Devi accedere per eliminare un messaggio.");
  }

  const collegatoAdAnnuncio =
    Boolean(messaggio.listingId) &&
    (messaggio.listingType === "properties" ||
      messaggio.listingType === "roommateAds");

  if (collegatoAdAnnuncio) {
    await eliminaAnnuncioConChat(messaggio.listingId, messaggio.listingType);
    return;
  }

  await addDoc(collection(db, "deletedMessages"), {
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
    originalCreatedAt: messaggio.createdAt || null,
    deletedAt: serverTimestamp(),
    deletedBy: utente.uid,
  });

  await deleteDoc(doc(db, "chatMessages", messaggio.id));

  if (messaggio.hasContact) {
    try {
      await deleteDoc(doc(db, "chatContacts", messaggio.id));
    } catch (error) {
      console.error(
        "Il messaggio è stato eliminato, ma il contatto nascosto non è stato rimosso:",
        error
      );
    }
  }
}
