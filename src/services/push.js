import { signOut } from "firebase/auth";
import {
  addDoc,
  collection,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";

import { auth, db } from "../firebase";
import { percorsoDettaglio } from "../utils/helpers";

const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY || "";
const SW_URL = "/push-sw.js";
const DEVICE_KEY = "affitto_push_device";

const supportoPush = () =>
  typeof window !== "undefined" &&
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window &&
  Boolean(VAPID_PUBLIC_KEY);

function chiaveServer() {
  const padding = "=".repeat((4 - (VAPID_PUBLIC_KEY.length % 4)) % 4);
  const base64 = (VAPID_PUBLIC_KEY + padding).replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function dispositivoCorrente() {
  let id = localStorage.getItem(DEVICE_KEY);

  if (!id) {
    id =
      typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(DEVICE_KEY, id);
  }

  return id;
}

async function registraServiceWorker() {
  const registrazione = await navigator.serviceWorker.register(SW_URL, { scope: "/" });
  await navigator.serviceWorker.ready;
  return registrazione;
}

async function sottoscrizioneEsistente() {
  const registrazione = await navigator.serviceWorker.getRegistration("/");
  return registrazione ? registrazione.pushManager.getSubscription() : null;
}

async function salvaDispositivo(uid, sottoscrizione) {
  const dati = sottoscrizione.toJSON ? sottoscrizione.toJSON() : {};
  const endpoint = dati.endpoint || sottoscrizione.endpoint;
  const p256dh = dati.keys?.p256dh;
  const authKey = dati.keys?.auth;

  if (!endpoint || !p256dh || !authKey) {
    throw new Error("Sottoscrizione push non valida.");
  }

  const ref = doc(db, "pushSubscriptions", uid);
  const snap = await getDoc(ref);
  const devices = { ...(snap.exists() ? snap.data().devices || {} : {}) };

  devices[dispositivoCorrente()] = {
    endpoint,
    keys: { p256dh, auth: authKey },
    userAgent: String(navigator.userAgent || "").slice(0, 200),
  };

  await setDoc(ref, { devices, updatedAt: serverTimestamp() }, { merge: true });
}

async function rimuoviDispositivo(uid) {
  if (!uid) return;

  try {
    const ref = doc(db, "pushSubscriptions", uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;

    const devices = { ...(snap.data().devices || {}) };
    const id = dispositivoCorrente();
    if (!devices[id]) return;

    delete devices[id];
    await setDoc(ref, { devices, updatedAt: serverTimestamp() }, { merge: true });
  } catch (error) {
    console.error("Dispositivo push non rimosso", error);
  }
}

export async function statoNotifichePush() {
  if (!supportoPush()) {
    return { supportata: false, permesso: "unsupported", attivo: false };
  }

  let attivo = false;
  try {
    attivo = Boolean(await sottoscrizioneEsistente());
  } catch (error) {
    console.error("Stato push non letto", error);
  }

  return { supportata: true, permesso: Notification.permission, attivo };
}

export async function attivaNotifichePush() {
  if (!supportoPush()) {
    throw new Error("Questo browser non supporta le notifiche push.");
  }

  if (!auth.currentUser) {
    throw new Error("Devi accedere per attivare le notifiche push.");
  }

  const permesso = await Notification.requestPermission();
  if (permesso !== "granted") {
    throw new Error(
      "Permesso non concesso. Per attivare le notifiche, abilita i permessi nelle impostazioni del browser."
    );
  }

  const registrazione = await registraServiceWorker();
  let sottoscrizione = await registrazione.pushManager.getSubscription();

  if (!sottoscrizione) {
    sottoscrizione = await registrazione.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: chiaveServer(),
    });
  }

  await salvaDispositivo(auth.currentUser.uid, sottoscrizione);
  return true;
}

export async function disattivaNotifichePush() {
  if (!supportoPush()) return;

  try {
    const sottoscrizione = await sottoscrizioneEsistente();
    if (sottoscrizione) await sottoscrizione.unsubscribe();
  } catch (error) {
    console.error("Disiscrizione push non riuscita", error);
  }

  await rimuoviDispositivo(auth.currentUser?.uid);
}

// Se il permesso è già concesso e il browser ha una sottoscrizione,
// la ricollega all'utente che ha appena fatto accesso.
export async function sincronizzaNotifichePush(uid) {
  if (!uid || !supportoPush()) return;
  if (Notification.permission !== "granted") return;

  try {
    const sottoscrizione = await sottoscrizioneEsistente();
    if (sottoscrizione) await salvaDispositivo(uid, sottoscrizione);
  } catch (error) {
    console.error("Sincronizzazione push non riuscita", error);
  }
}

// Logout: toglie questo dispositivo dalle notifiche e scollega l'account.
export async function esci() {
  const uid = auth.currentUser?.uid;

  if (uid) {
    if (supportoPush() && Notification.permission === "granted") {
      try {
        const sottoscrizione = await sottoscrizioneEsistente();
        if (sottoscrizione) await sottoscrizione.unsubscribe();
      } catch (error) {
        console.error("Disiscrizione push non riuscita", error);
      }
    }
    await rimuoviDispositivo(uid);
  }

  await signOut(auth);
}

const TITOLI = {
  contact: "📨 Nuova richiesta di contatto",
  edit: "✏️ Annuncio modificato",
  service: "📢 Comunicazione di servizio",
};

function titoloNotifica({ type, decision, message }) {
  if (type === "decision") {
    if (decision === "rejected") return "❌ Richiesta rifiutata";
    if (decision === "approved") return "✅ Richiesta approvata";

    const testo = String(message || "").toLowerCase();
    if (testo.includes("non è stata accettata") || testo.includes("rifiutata")) {
      return "❌ Richiesta rifiutata";
    }
    return "✅ Richiesta approvata";
  }

  return TITOLI[type] || "🔔 Nuova notifica";
}

function urlNotifica({ type, listingId, listingType }) {
  if (type === "contact") return "/annunci";
  if (listingId && listingType) return percorsoDettaglio(listingType, listingId);
  return "/notifiche";
}

// Mette in coda una notifica push: il Worker la invia entro un minuto.
// Un errore qui non deve mai bloccare l'azione principale.
export async function inviaNotificaPush(notifica) {
  if (!notifica?.userId) return;

  try {
    await addDoc(collection(db, "pushJobs"), {
      userId: notifica.userId,
      title: titoloNotifica(notifica),
      body: String(notifica.message || "").slice(0, 300),
      url: urlNotifica(notifica),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.error("Notifica push non messa in coda", error);
  }
}
