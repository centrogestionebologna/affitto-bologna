import { doc, increment, serverTimestamp, setDoc } from "firebase/firestore";

import { db } from "../firebase";

// Contatori giornalieri in Firestore: statsGiornaliere/{AAAA-MM-GG}
const CAMPI = {
  login: "loginVisits",
  ospitiChat: "guestChatVisits",
};

const CHIAVI_SESSIONE = {
  login: "affitto_stat_login",
  ospitiChat: "affitto_stat_ospiti_chat",
};

export function dataOggi() {
  const d = new Date();
  const mese = String(d.getMonth() + 1).padStart(2, "0");
  const giorno = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mese}-${giorno}`;
}

// Registra una visita una sola volta per sessione del browser.
// Un errore non deve mai bloccare la pagina.
export async function registraAccesso(tipo) {
  const campo = CAMPI[tipo];
  if (!campo) return;

  const chiave = CHIAVI_SESSIONE[tipo];
  try {
    if (sessionStorage.getItem(chiave)) return;
    sessionStorage.setItem(chiave, "1");
  } catch {
    // sessione non disponibile: registra comunque
  }

  try {
    await setDoc(
      doc(db, "statsGiornaliere", dataOggi()),
      {
        [campo]: increment(1),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    console.error("Statistica non registrata", error);
  }
}
