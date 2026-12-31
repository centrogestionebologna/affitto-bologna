import {
  addDoc,
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  increment,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";

import { auth, db } from "../firebase";
import { inviaNotificaPush } from "./push";
import { inviaNotificaAdmin } from "./notificheAdmin";
import { inviaMessaggioASpotted } from "./chat";
import {
  abbreviaNomeCompleto,
  nomePubblico,
  riepilogoChat,
} from "../utils/helpers";

export const nomeCorrente = () => {
  const displayName = auth.currentUser?.displayName;

  if (displayName) {
    return abbreviaNomeCompleto(displayName);
  }

  return "Utente";
};

// Notifiche di base per tutti gli utenti. Le notifiche admin (type "admin")
// si creano solo con inviaNotificaAdmin e hanno un centro separato.
const TIPI_NOTIFICHE_BASE = new Set([
  "contact",
  "favorite",
  "edit",
  "decision",
]);

// Una notifica fallita non deve mai bloccare l'azione principale
export async function creaNotifica({
  userId,
  type,
  message,
  listingId = null,
  listingType = null,
  decision = null,
}) {
  if (!userId || userId === auth.currentUser.uid) return;
  if (!TIPI_NOTIFICHE_BASE.has(type)) {
    console.warn(`Tipo di notifica base non valido: ${type}`);
    return;
  }

  try {
await addDoc(collection(db, "notifications"), {
  userId,
  type,
  message,
  listingId,
  listingType,
  decision,
  read: false,
  createdAt: serverTimestamp(),
});

    // La notifica push parte in sottofondo: se fallisce, la notifica
    // nell'app resta comunque creata.
    inviaNotificaPush({
      userId,
      type,
      message,
      listingId,
      listingType,
      decision,
    });
  } catch (error) {
    console.error("Notifica non creata", error);
  }
}

// Avvisa chi ha salvato l'annuncio nei preferiti che è stato modificato
export async function notificaModificaAnnuncio(listingId, tipo, titolo) {
  try {
    const snap = await getDocs(
      query(
        collection(db, "favorites"),
        where("listingId", "==", listingId),
        where("ownerId", "==", auth.currentUser.uid)
      )
    );

    await Promise.all(
      snap.docs.map((d) =>
        creaNotifica({
          userId: d.data().userId,
          type: "edit",
          message: `L'annuncio "${titolo}" che hai salvato è stato modificato`,
          listingId,
          listingType: tipo,
        })
      )
    );
  } catch (error) {
    console.error("Notifiche di modifica non inviate", error);
  }
}

// Messaggio di servizio nella chat: evento = "new" | "reactivated".
// Ogni annuncio creato o riattivato viene sempre annunciato in chat.
export async function pubblicaInChat(annuncio, tipo, evento) {
  try {
    // Messaggio del sistema: in chat non compare il nome di chi pubblica.
    const messaggio = await addDoc(collection(db, "chatMessages"), {
      type: "listing",
      event: evento,
      text: riepilogoChat(annuncio, tipo),
      listingId: annuncio.id,
      listingType: tipo,
      listingTitle: annuncio.title || "",
      senderId: auth.currentUser.uid,
      createdAt: serverTimestamp(),
    });
    if (messaggio?.id) inviaMessaggioASpotted(messaggio.id);
  } catch (error) {
    console.error("Messaggio in chat non creato", error);
  }
}

export async function inviaRichiestaContatto(annuncio, tipo, intro) {
  const utente = auth.currentUser;

  const [profilo, contatti] = await Promise.all([
    getDoc(doc(db, "users", utente.uid)),
    getDoc(doc(db, "userContacts", utente.uid)),
  ]);

const datiProfilo = profilo.data() || {};
const c = contatti.data() || {};

const nome = nomePubblico(
  datiProfilo.firstName,
  datiProfilo.lastName
);

await setDoc(doc(db, "contactRequests", `${utente.uid}_${annuncio.id}`), {
  fromId: utente.uid,
  fromName: nome,
  fromFirstName: datiProfilo.firstName || "",
  fromLastInitial: datiProfilo.lastName
    ? datiProfilo.lastName.charAt(0).toUpperCase()
    : "",
  fromPhone: c.phone || "",
  fromEmail: c.email || utente.email || "",
  intro,
  toId: annuncio.ownerId,
  listingId: annuncio.id,
  listingType: tipo,
  listingTitle: annuncio.title || "",
  status: "pending",
  createdAt: serverTimestamp(),
});

  await creaNotifica({
    userId: annuncio.ownerId,
    type: "contact",
    message: `${nome} vuole contattarti per "${annuncio.title}": approva o rifiuta la richiesta`,
    listingId: annuncio.id,
    listingType: tipo,
  });

  inviaNotificaAdmin(
    "richiestaContatto",
    `${nome} vuole contattare per "${annuncio.title}"`,
    { listingId: annuncio.id, listingType: tipo }
  );
}

// Richiesta di contatto nata da un messaggio in chat: il contatto nascosto
// si sblocca quando l'autore del messaggio approva la richiesta.
export async function inviaRichiestaContattoChat(messaggio, intro) {
  const utente = auth.currentUser;

  if (!utente) {
    throw new Error("Devi accedere per inviare una richiesta di contatto.");
  }

  if (!messaggio?.senderId) {
    throw new Error("Questo utente non può ricevere richieste di contatto.");
  }

  const [profilo, contatti] = await Promise.all([
    getDoc(doc(db, "users", utente.uid)),
    getDoc(doc(db, "userContacts", utente.uid)),
  ]);

  const datiProfilo = profilo.data() || {};
  const c = contatti.data() || {};

  const nome = nomePubblico(datiProfilo.firstName, datiProfilo.lastName);
  const listingId = `chat_${messaggio.id}`;
  const anteprima = String(messaggio.text || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);

  await setDoc(doc(db, "contactRequests", `${utente.uid}_${listingId}`), {
    fromId: utente.uid,
    fromName: nome,
    fromFirstName: datiProfilo.firstName || "",
    fromLastInitial: datiProfilo.lastName
      ? datiProfilo.lastName.charAt(0).toUpperCase()
      : "",
    fromPhone: c.phone || "",
    fromEmail: c.email || utente.email || "",
    intro,
    toId: messaggio.senderId,
    listingId,
    listingType: "chat",
    listingTitle: anteprima ? `Messaggio in chat: ${anteprima}` : "Messaggio in chat",
    chatMessageId: messaggio.id,
    status: "pending",
    createdAt: serverTimestamp(),
  });

  await creaNotifica({
    userId: messaggio.senderId,
    type: "contact",
    message: `${nome} vuole contattarti per un messaggio in chat: approva o rifiuta la richiesta`,
    listingId,
    listingType: "chat",
  });

  inviaNotificaAdmin(
    "richiestaContatto",
    `${nome} vuole contattare un utente della chat`,
    { url: "/chat" }
  );
}

// Il proprietario approva o rifiuta; il richiedente riceve sempre una notifica
export async function decidiRichiesta(richiesta, approva) {
  await updateDoc(doc(db, "contactRequests", richiesta.id), {
    status: approva ? "approved" : "rejected",
    decidedAt: serverTimestamp(),
  });

  const inChat = richiesta.listingType === "chat";

  const messaggio = approva
    ? inChat
      ? "La tua richiesta di contatto in chat è stata approvata: ora puoi leggere il contatto nascosto."
      : `La tua richiesta per "${richiesta.listingTitle}" è stata approvata: il proprietario ha ricevuto il tuo contatto`
    : inChat
      ? "La tua richiesta di contatto in chat non è stata accettata"
      : `La tua richiesta per "${richiesta.listingTitle}" non è stata accettata`;

await creaNotifica({
  userId: richiesta.fromId,
  type: "decision",
  decision: approva ? "approved" : "rejected",
  message: messaggio,
  listingId: richiesta.listingId,
  listingType: richiesta.listingType,
});
}

export async function inviaSegnalazione(annuncio, tipo, motivo, dettagli) {
  const utente = auth.currentUser;
  const batch = writeBatch(db);

  batch.set(doc(db, "reports", `${utente.uid}_${annuncio.id}`), {
    reporterId: utente.uid,
    listingId: annuncio.id,
    listingType: tipo,
    listingTitle: annuncio.title || "",
    ownerId: annuncio.ownerId,
    reason: motivo,
    details: dettagli,
    status: "open",
    createdAt: serverTimestamp(),
  });

  if (annuncio.ownerId) {
    batch.update(doc(db, "users", annuncio.ownerId), {
      reportsCount: increment(1),
    });
  }

  await batch.commit();

  inviaNotificaAdmin(
    "segnalazione",
    `${nomeCorrente()} ha segnalato "${annuncio.title}": ${motivo}`,
    { listingId: annuncio.id, listingType: tipo }
  );
}

// Dati pubblici nel documento users, telefono ed email in userContacts (privati)
export async function salvaProfilo(dati) {
  const utente = auth.currentUser;
  const ref = doc(db, "users", utente.uid);
  const { phone, email, ...pubblici } = dati;
  const snap = await getDoc(ref);

if (snap.exists()) {
  await updateDoc(ref, {
    ...pubblici,
    birthDate: deleteField(),
    gender: deleteField(),
    occupation: deleteField(),
    studyOrWork: deleteField(),
    bio: deleteField(),
  });
} else {
    await setDoc(ref, {
      ...pubblici,
      role: "user",
      verified: false,
      reportsCount: 0,
      likes: 0,
      dislikes: 0,
      banned: false,
      chatMuted: false,
      onboardingCompleted: false,
      memberSince: serverTimestamp(),
    });
  }

  await setDoc(
    doc(db, "userContacts", utente.uid),
    { phone: phone || "", email: utente.email || email || "" },
    { merge: true }
  );
}

export async function completaOnboarding() {
  await updateDoc(doc(db, "users", auth.currentUser.uid), {
    onboardingCompleted: true,
    disclaimerAccepted: true,
    disclaimerAcceptedAt: serverTimestamp(),
  });
}