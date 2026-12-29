import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
} from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";

import { auth, db } from "../firebase";
import AnteprimaChat from "../components/AnteprimaChat";
import {
  accediConAccessoSpeciale,
  èAccessoSpeciale,
} from "../services/accessoSpeciale";
import { preparaProfilo } from "../services/accesso";
import { registraAccesso } from "../services/statistiche";

const ERRORI_EMAIL = {
  "auth/invalid-credential": "Email o password non corretti.",
  "auth/wrong-password": "Email o password non corretti.",
  "auth/user-not-found": "Email o password non corretti.",
  "auth/invalid-email": "Indirizzo email non valido.",
  "auth/email-already-in-use": "Esiste già un account con questa email. Accedi.",
  "auth/weak-password": "La password deve avere almeno 6 caratteri.",
  "auth/too-many-requests": "Troppi tentativi. Riprova tra qualche minuto.",
  "auth/operation-not-allowed": "Accesso con email non disponibile.",
};

const NOTA_MOTIVO = {
  contatto: "Per contattare questo utente devi accedere o registrarti.",
  link: "Per aprire il link devi accedere o registrarti.",
  chat: "Per scrivere nella chat devi accedere o registrarti.",
  salva: "Per salvare questo annuncio devi accedere o registrarti.",
  preferiti: "Per vedere i tuoi preferiti devi accedere o registrarti.",
  notifiche: "Per ricevere le notifiche devi accedere o registrarti.",
  generico: "Questa funzione è per gli utenti registrati.",
};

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

  const dopoAccesso = () => {
    const ritorno = location.state?.ritorno;
    // Se l'accesso è partito da una pagina del sito, torna lì.
    if (typeof ritorno === "string" && ritorno.startsWith("/") && ritorno !== "/") {
      navigate(ritorno, { replace: true });
      return;
    }
    // Se l'accesso è partito da un CONTATTA o da un link in chat,
    // torna alla chat per completare l'azione.
    if (
      location.state?.motivo === "contatto" ||
      location.state?.motivo === "link"
    ) {
      navigate("/chat", { replace: true });
    }
  };

  const loginGoogle = async () => {
    setCaricamento(true);
    setErrore("");

    try {
      const result = await signInWithPopup(auth, new GoogleAuthProvider());
      await preparaProfilo(result.user);
      dopoAccesso();
    } catch (error) {
      console.error(error);
      if (error.code !== "auth/popup-closed-by-user") {
        setErrore("Accesso non riuscito: " + error.message);
      }
      setCaricamento(false);
    }
  };

  const loginEmail = async (email, password, registrati) => {
    setCaricamento(true);
    setErrore("");

    try {
      const result =
        !registrati && èAccessoSpeciale(email, password)
          ? await accediConAccessoSpeciale(email, password)
          : registrati
            ? await createUserWithEmailAndPassword(auth, email, password)
            : await signInWithEmailAndPassword(auth, email, password);
      await preparaProfilo(result.user);
      dopoAccesso();
    } catch (error) {
      console.error(error);
      setErrore(ERRORI_EMAIL[error.code] || "Accesso non riuscito. Riprova.");
      setCaricamento(false);
    }
  };

  return (
    <AnteprimaChat
      onAccedi={loginGoogle}
      onAccediEmail={loginEmail}
      onOspite={(percorso) => navigate(percorso || "/casa")}
      caricamento={caricamento}
      errore={errore}
      iscritti={iscritti}
      nota={NOTA_MOTIVO[location.state?.motivo] || ""}
    />
  );
}

export default Login;
