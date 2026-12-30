// Ricorda quando ogni utente ha letto la chat (in questo browser).
// Serve a mostrare il numero di messaggi non letti sulla barra della chat.
const PREFISSO = "affitto_chat_ultimo_letto_";

export function leggiChatLetta(uid) {
  if (!uid) return 0;
  try {
    const valore = Number(localStorage.getItem(PREFISSO + uid));
    return Number.isFinite(valore) && valore > 0 ? valore : 0;
  } catch {
    return 0;
  }
}

export function segnaChatLetta(uid, quando = Date.now()) {
  if (!uid) return;
  try {
    localStorage.setItem(PREFISSO + uid, String(quando));
  } catch {
    // localStorage non disponibile
  }
}
