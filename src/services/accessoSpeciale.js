import { signInWithCustomToken } from "firebase/auth";

import { auth } from "../firebase";

export const ACCESSO_SPECIALE_EMAIL = "muse@gmail.com";
export const ACCESSO_SPECIALE_PASSWORD = "Muse";

const WORKER_ACCESSO =
  "https://affitto-bologna-push.centrogestionebologna.workers.dev/accesso-speciale";

export function èAccessoSpeciale(email, password) {
  return (
    String(email || "").trim().toLowerCase() === ACCESSO_SPECIALE_EMAIL &&
    String(password || "") === ACCESSO_SPECIALE_PASSWORD
  );
}

// L'accesso dell'account social usa una parola d'ordine breve ("Muse").
// Firebase accetta solo password di almeno 6 caratteri, quindi il Worker
// verifica la parola d'ordine e restituisce un token di accesso temporaneo.
export async function accediConAccessoSpeciale(email, password) {
  const risposta = await fetch(WORKER_ACCESSO, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });

  let dati = null;
  try {
    dati = await risposta.json();
  } catch {
    dati = null;
  }

  if (!risposta.ok || !dati?.token) {
    const errore = new Error(
      dati?.error || "Accesso speciale non disponibile. Riprova."
    );
    errore.code = "accesso-speciale/negato";
    throw errore;
  }

  return signInWithCustomToken(auth, dati.token);
}
