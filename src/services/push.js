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
let ascoltoCambioSottoscrizione = false;

export function infoDispositivo() {
  const ua =
    typeof navigator !== "undefined" ? String(navigator.userAgent || "") : "";
  const ios =
    /iPad|iPhone|iPod/.test(ua) ||
    (typeof navigator !== "undefined" &&
      navigator.platform === "MacIntel" &&
      navigator.maxTouchPoints > 1);
  const android = /Android/i.test(ua);
  const installata =
    typeof window !== "undefined" &&
    (window.matchMedia?.("(display-mode: standalone)")?.matches === true ||
      window.navigator.standalone === true);

  return { ios, android, installata };
}

const supportoPush = () =>
  typeof window !== "undefined" &&
  window.isSecureContext !== false &&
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

function stessaChiave(sottoscrizione) {
  try {
    const attuale = sottoscrizione?.options?.applicationServerKey;
    if (!attuale) return true;
    const corrente = new Uint8Array(attuale);
    const attesa = chiaveServer();
    if (corrente.length !== attesa.length) return false;
    for (let i = 0; i < attesa.length; i += 1) {
      if (corrente[i] !== attesa[i]) return false;
    }
    return true;
  } catch {
    return true;
  }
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
  // Prova ad aggiornare il service worker senza bloccare l'attivazione.
  registrazione.update().catch(() => {});
  return registrazione;
}

async function sottoscrizioneEsistente() {
  const registrazione = await navigator.serviceWorker.getRegistration("/");
  return registrazione ? registrazione.pushManager.getSubscription() : null;
}

async function salvaDispositivo(uid, sottoscrizione) {
  const dati =
    typeof sottoscrizione?.toJSON === "function"
      ? sottoscrizione.toJSON()
      : sottoscrizione || {};
  const endpoint = dati.endpoint || "";
  const p256dh = dati.keys?.p256dh;
  const authKey = dati.keys?.auth;

  if (!endpoint || !p256dh || !authKey) {
    throw new Error("Sottoscrizione push non valida. Disattiva e riattiva le notifiche.");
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
  const dispositivo = infoDispositivo();

  if (!VAPID_PUBLIC_KEY) {
    return {
      supportata: false,
      motivo: "configurazione",
      permesso: "unsupported",
      attivo: false,
      dispositivo,
    };
  }

  if (typeof window !== "undefined" && window.isSecureContext === false) {
    return {
      supportata: false,
      motivo: "https",
      permesso: "unsupported",
      attivo: false,
      dispositivo,
    };
  }

  // Su iPhone e iPad le notifiche push funzionano solo se il sito è
  // installato nella schermata Home e aperto da lì.
  if (dispositivo.ios && !dispositivo.installata) {
    return {
      supportata: false,
      motivo: "ios-installa",
      permesso: "unsupported",
      attivo: false,
      dispositivo,
    };
  }

  if (!supportoPush()) {
    return {
      supportata: false,
      motivo: "browser",
      permesso: "unsupported",
      attivo: false,
      dispositivo,
    };
  }

  const permesso = Notification.permission;
  let attivo = false;
  let daRinnovare = false;

  try {
    const sottoscrizione = await sottoscrizioneEsistente();
    if (sottoscrizione) {
      if (!stessaChiave(sottoscrizione)) {
        // Sottoscrizione creata con una chiave vecchia: va rifatta.
        daRinnovare = true;
      } else {
        attivo = permesso === "granted";
      }
    }
  } catch (error) {
    console.error("Stato push non letto", error);
  }

  return { supportata: true, permesso, attivo, daRinnovare, dispositivo };
}

// Il service worker avvisa quando il browser rinnova la sottoscrizione push:
// salviamo subito il nuovo indirizzo per l'utente collegato.
function ascoltaCambioSottoscrizione() {
  if (
    ascoltoCambioSottoscrizione ||
    typeof navigator === "undefined" ||
    !("serviceWorker" in navigator)
  ) {
    return;
  }
  ascoltoCambioSottoscrizione = true;

  navigator.serviceWorker.addEventListener("message", (event) => {
    const dati = event.data;
    if (dati?.type !== "push-subscription-changed" || !dati.subscription) return;

    const utente = auth.currentUser;
    if (!utente) return;

    salvaDispositivo(utente.uid, dati.subscription).catch((error) => {
      console.error("Nuova sottoscrizione push non salvata", error);
    });
  });
}

export async function attivaNotifichePush() {
  const dispositivo = infoDispositivo();

  if (dispositivo.ios && !dispositivo.installata) {
    throw new Error(
      "Su iPhone e iPad devi prima aggiungere il sito alla schermata Home e aprirlo dall'icona. Tocca Condividi → Aggiungi alla schermata Home."
    );
  }

  if (!supportoPush()) {
    throw new Error(
      "Questo browser non supporta le notifiche push. Prova con Chrome, Firefox o Safari aggiornato (su iPhone serve iOS 16.4 o successivo)."
    );
  }

  if (!auth.currentUser) {
    throw new Error("Devi accedere per attivare le notifiche push.");
  }

  ascoltaCambioSottoscrizione();

  let permesso = Notification.permission;
  if (permesso !== "granted") {
    permesso = await Notification.requestPermission();
  }

  if (permesso !== "granted") {
    throw new Error(
      dispositivo.ios
        ? "Permesso non concesso. Tocca Consenti quando il telefono chiede il permesso per le notifiche."
        : "Permesso non concesso. Per attivare le notifiche, abilita i permessi nelle impostazioni del sito o del browser."
    );
  }

  const registrazione = await registraServiceWorker();
  let sottoscrizione = await registrazione.pushManager.getSubscription();

  // Se la sottoscrizione è stata creata con una chiave diversa (per esempio
  // dopo un aggiornamento del sito), la rifacciamo da zero.
  if (sottoscrizione && !stessaChiave(sottoscrizione)) {
    try {
      await sottoscrizione.unsubscribe();
    } catch (error) {
      console.error("Vecchia sottoscrizione push non rimossa", error);
    }
    sottoscrizione = null;
  }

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
  ascoltaCambioSottoscrizione();
  if (Notification.permission !== "granted") return;

  try {
    const sottoscrizione = await sottoscrizioneEsistente();
    if (sottoscrizione && stessaChiave(sottoscrizione)) {
      await salvaDispositivo(uid, sottoscrizione);
    }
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
  favorite: "❤️ Annuncio tra i preferiti",
  edit: "✏️ Annuncio modificato",
  service: "📢 Comunicazione di servizio",
};

// Tag delle notifiche: con lo stesso tag la nuova notifica sostituisce
// quella vecchia dello stesso annuncio o tipo, senza riempire il telefono.
const TAG_NOTIFICHE = {
  contact: "contatto",
  favorite: "preferiti",
  edit: "modifica",
  decision: "decisione",
  service: "servizio",
  renew: "rinnovo",
};

function tagNotifica(notifica) {
  const base = String(notifica.tag || TAG_NOTIFICHE[notifica.type] || "").trim();
  if (!base) return "";

  const suffisso = notifica.listingId
    ? `-${String(notifica.listingId).replace(/[^A-Za-z0-9]/g, "").slice(0, 16)}`
    : "";

  return `${base}${suffisso}`.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
}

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

// Invia una notifica di prova a questo dispositivo: il Worker la consegna
// entro un minuto. Serve per verificare che le notifiche push funzionino.
export async function inviaNotificaProva() {
  const utente = auth.currentUser;

  if (!utente) {
    throw new Error("Devi accedere per inviare una notifica di prova.");
  }

  if (!supportoPush() || Notification.permission !== "granted") {
    throw new Error("Prima attiva le notifiche push su questo dispositivo.");
  }

  const sottoscrizione = await sottoscrizioneEsistente().catch(() => null);
  if (!sottoscrizione) {
    throw new Error("Prima attiva le notifiche push su questo dispositivo.");
  }

  await addDoc(collection(db, "pushJobs"), {
    userId: utente.uid,
    title: "🔔 Notifica di prova",
    body: "Le notifiche push di Affitto Bologna funzionano! Riceverai qui i nuovi messaggi in chat e gli annunci.",
    url: "/notifiche",
    tag: "test",
    createdAt: serverTimestamp(),
  });
}

// Mette in coda una notifica push: il Worker la invia entro un minuto.
// Un errore qui non deve mai bloccare l'azione principale.
export async function inviaNotificaPush(notifica) {
  if (!notifica?.userId) return;

  try {
    const tag = tagNotifica(notifica);
    await addDoc(collection(db, "pushJobs"), {
      userId: notifica.userId,
      title: String(notifica.titolo || titoloNotifica(notifica)).slice(0, 120),
      body: String(notifica.message || "").slice(0, 300),
      url: String(notifica.url || urlNotifica(notifica)).slice(0, 200),
      ...(tag ? { tag } : {}),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.error("Notifica push non messa in coda", error);
  }
}
