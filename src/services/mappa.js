import { auth } from "../firebase";

const WORKER_MAPPA =
  import.meta.env.VITE_MAPPA_WORKER_URL ||
  "https://affitto-bologna-mappa.centrogestionebologna.workers.dev";

async function chiamaWorker(percorso, body) {
  const utente = auth.currentUser;

  if (!utente) {
    throw new Error("Devi accedere come amministratore.");
  }

  const token = await utente.getIdToken();

  let risposta;
  try {
    risposta = await fetch(`${WORKER_MAPPA}${percorso}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });
  } catch (error) {
    throw new Error("Servizio mappa non raggiungibile. Riprova tra poco.", {
      cause: error,
    });
  }

  let dati;
  try {
    dati = await risposta.json();
  } catch {
    throw new Error("Risposta non valida dal servizio mappa.");
  }

  if (!risposta.ok || !dati?.ok) {
    throw new Error(
      dati?.error || `Errore del servizio mappa (${risposta.status}).`
    );
  }

  return dati;
}

export async function estraiAnnuncioDaTesto(testo) {
  return chiamaWorker("/api/estrai", { testo });
}

// Estrazione AI di un messaggio pubblicato da un ospite in chat.
export async function estraiAnnuncioOspite(messageId) {
  let risposta;
  try {
    risposta = await fetch(`${WORKER_MAPPA}/api/estrai-ospite`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messageId }),
    });
  } catch (error) {
    throw new Error("Servizio mappa non raggiungibile. Riprova tra poco.", {
      cause: error,
    });
  }

  let dati;
  try {
    dati = await risposta.json();
  } catch {
    throw new Error("Risposta non valida dal servizio mappa.");
  }

  if (!risposta.ok || !dati?.ok) {
    throw new Error(
      dati?.error || `Errore del servizio mappa (${risposta.status}).`
    );
  }

  return dati;
}

export async function geocodificaIndirizzo(address, zone = "") {
  return chiamaWorker("/api/geocode", { address, zone });
}

// Posizione pubblica di una via con civico (usata dalla mappa annunci).
export async function posizioneCivico(indirizzo) {
  let risposta;
  try {
    risposta = await fetch(`${WORKER_MAPPA}/api/posizione-civico`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ indirizzo }),
    });
  } catch (error) {
    throw new Error("Servizio mappa non raggiungibile.", { cause: error });
  }

  let dati;
  try {
    dati = await risposta.json();
  } catch {
    throw new Error("Risposta non valida dal servizio mappa.");
  }

  if (!risposta.ok || !dati?.ok) {
    throw new Error(
      dati?.error || `Errore del servizio mappa (${risposta.status}).`
    );
  }

  return { lat: Number(dati.lat), lng: Number(dati.lng) };
}

// Controllo manuale del foglio Excel (di solito parte da solo alle 7).
export async function importaAnnunciExcel() {
  return chiamaWorker("/api/excel/importa", {});
}
