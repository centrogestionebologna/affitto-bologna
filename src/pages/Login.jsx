import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { GoogleAuthProvider, signInWithPopup } from "firebase/auth";
import { doc, getDoc, setDoc, serverTimestamp } from "firebase/firestore";

import { auth, db } from "../firebase";
import AnteprimaChat from "../components/AnteprimaChat";

function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const [caricamento, setCaricamento] = useState(false);
  const [errore, setErrore] = useState("");

  const loginGoogle = async () => {
    setCaricamento(true);
    setErrore("");

    try {
      const result = await signInWithPopup(auth, new GoogleAuthProvider());
      const user = result.user;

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
      }

      // Se l'accesso è partito da un CONTATTA in chat, torna alla chat:
      // l'utente potrà inviare la richiesta di contatto da lì.
      if (location.state?.motivo === "contatto") {
        navigate("/chat", { replace: true });
      }
    } catch (error) {
      console.error(error);
      if (error.code !== "auth/popup-closed-by-user") {
        setErrore("Accesso non riuscito: " + error.message);
      }
      setCaricamento(false);
    }
  };

  return (
    <AnteprimaChat
      onAccedi={loginGoogle}
      onOspite={() => navigate("/chat")}
      caricamento={caricamento}
      errore={errore}
      nota={
        location.state?.motivo === "contatto"
          ? "Per contattare questo utente devi accedere o registrarti."
          : ""
      }
    />
  );
}

export default Login;