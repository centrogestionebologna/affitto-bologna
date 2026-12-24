import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
} from "firebase/firestore";

import { auth, db } from "../firebase";
import { eliminaAnnuncioConChat } from "./sincronia";

// Copia il messaggio nella lista dei messaggi eliminati (visibile solo agli
// admin) e poi lo toglie dalla chat. Se il messaggio è collegato a un annuncio,
// elimina anche l'annuncio e lascia in chat il segnaposto di eliminazione.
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
