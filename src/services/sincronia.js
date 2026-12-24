import { auth } from "../firebase";

const WORKER_MAPPA =
  import.meta.env.VITE_MAPPA_WORKER_URL ||
  "https://affitto-bologna-mappa.centrogestionebologna.workers.dev";

async function chiamaWorker(percorso, body, { richiediAccesso = false } = {}) {
  const utente = auth.currentUser;

  if (richiediAccesso && !utente) {
    throw new Error("Devi accedere per questa operazione.");
  }

  const headers = { "Content-Type": "application/json" };

  if (utente) {
    try {
      headers.Authorization = `Bearer ${await utente.getIdToken()}`;
    } catch (error) {
      if (richiediAccesso) {
        throw new Error("Sessione non valida. Accedi di nuovo.", {
          cause: error,
        });
      }
    }
  }

  let risposta;
  try {
    risposta = await fetch(`${WORKER_MAPPA}${percorso}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  } catch (error) {
    throw new Error("Servizio non raggiungibile. Riprova tra poco.", {
      cause: error,
    });
  }

  let dati;
  try {
    dati = await risposta.json();
  } catch {
    dati = null;
  }

  if (!risposta.ok || !dati?.ok) {
    throw new Error(
      dati?.error || `Operazione non riuscita (${risposta.status}).`
    );
  }

  return dati;
}

// Chat -> sistema: chiede all'AI di riconoscere e pubblicare un annuncio.
export async function pubblicaAnnuncioDaMessaggio(messageId) {
  return chiamaWorker("/api/chat/pubblica", { messageId });
}

// Sistema -> chat: elimina l'annuncio e svuota i messaggi collegati.
export async function eliminaAnnuncioConChat(listingId, listingType) {
  return chiamaWorker(
    "/api/annunci/elimina",
    { listingId, listingType },
    { richiediAccesso: true }
  );
}

// Dopo un'eliminazione fatta dal client, sincronizza i messaggi collegati.
export async function sincronizzaAnnuncioEliminato(listingId, listingType) {
  try {
    return await chiamaWorker("/api/chat/sincronizza-eliminato", {
      listingId,
      listingType,
    });
  } catch (error) {
    console.warn("Sincronizzazione messaggi chat non riuscita:", error.message);
    return null;
  }
}
