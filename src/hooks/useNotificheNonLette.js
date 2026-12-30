import { useEffect, useState } from "react";
import {
  collection,
  onSnapshot,
  query,
  where,
} from "firebase/firestore";

import { auth, db } from "../firebase";

// Numero di notifiche di base non lette dell'utente collegato.
// Le notifiche admin sono escluse: vivono solo nel centro admin.
export default function useNotificheNonLette() {
  const [nonLette, setNonLette] = useState(0);

  useEffect(() => {
    const utente = auth.currentUser;

    if (!utente) return undefined;

    const q = query(
      collection(db, "notifications"),
      where("userId", "==", utente.uid),
      where("read", "==", false)
    );

    return onSnapshot(
      q,
      (snap) =>
        setNonLette(snap.docs.filter((d) => d.data().type !== "admin").length),
      (error) => {
        console.error("Impossibile leggere le notifiche:", error);
        setNonLette(0);
      }
    );
  }, []);

  return nonLette;
}
