import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { GoogleAuthProvider, signInWithPopup } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";

import { auth, db } from "../firebase";
import AnteprimaChat from "../components/AnteprimaChat";
import { preparaProfilo } from "../services/accesso";
import { registraAccesso } from "../services/statistiche";

function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const [caricamento, setCaricamento] = useState(false);
  const [errore, setErrore] = useState("");
  const [iscritti, setIscritti] = useState(null);

  // Conta chi arriva alla pagina di accesso (una volta per sessione).
  useEffect(() => {
    registraAccesso("login");
  }, []);

  // Numero di iscritti alla community (contatore pubblico).
  useEffect(() => {
    return onSnapshot(
      doc(db, "statistichePubbliche", "community"),
      (snap) => {
        const valore = snap.exists() ? Number(snap.data().iscritti) : NaN;
        setIscritti(Number.isFinite(valore) ? valore : null);
      },
      (error) => {
        console.error("Numero di iscritti non disponibile:", error);
        setIscritti(null);
      }
    );
  }, []);

  const loginGoogle = async () => {
    setCaricamento(true);
    setErrore("");

    try {
      const result = await signInWithPopup(auth, new GoogleAuthProvider());
      await preparaProfilo(result.user);

      // Se l'accesso è partito da un CONTATTA o da un link in chat,
      // torna alla chat per completare l'azione.
      if (
        location.state?.motivo === "contatto" ||
        location.state?.motivo === "link"
      ) {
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
      iscritti={iscritti}
      nota={
        location.state?.motivo === "contatto"
          ? "Per contattare questo utente devi accedere o registrarti."
          : location.state?.motivo === "link"
            ? "Per aprire il link devi accedere o registrarti."
            : ""
      }
    />
  );
}

export default Login;
