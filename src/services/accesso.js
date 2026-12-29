import {
  doc,
  getDoc,
  increment,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";

import { db } from "../firebase";
import { inviaNotificaAdmin } from "./notificheAdmin";

// Crea il profilo la prima volta che un account accede.
export async function preparaProfilo(user) {
  const userRef = doc(db, "users", user.uid);
  const userSnap = await getDoc(userRef);

  if (!userSnap.exists()) {
    await setDoc(userRef, {
      firstName: user.displayName?.split(" ")[0] || "",
      lastName: user.displayName?.split(" ").slice(1).join(" ") || "",
      role: "user",
      accountType: "homeSeeker",
      verified: false,
      reportsCount: 0,
      likes: 0,
      dislikes: 0,
      banned: false,
      chatMuted: false,
      onboardingCompleted: false,
      memberSince: serverTimestamp(),
    });

    await setDoc(
      doc(db, "userContacts", user.uid),
      { phone: "", email: user.email || "" },
      { merge: true }
    );

    // Aggiorna il contatore pubblico degli iscritti.
    try {
      await setDoc(
        doc(db, "statistichePubbliche", "community"),
        { iscritti: increment(1), updatedAt: serverTimestamp() },
        { merge: true }
      );
    } catch (error) {
      console.error("Contatore iscritti non aggiornato", error);
    }

    // Avvisa gli admin del nuovo iscritto.
    const nome = user.displayName || user.email || "senza nome";
    inviaNotificaAdmin("nuovoIscritto", `Nuovo iscritto: ${nome}`);
  }
}
