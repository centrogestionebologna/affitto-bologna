import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { GoogleAuthProvider, signInWithPopup } from "firebase/auth";

import { auth } from "../firebase";
import AnteprimaChat from "../components/AnteprimaChat";
import { preparaProfilo } from "../services/accesso";
import { registraAccesso } from "../services/statistiche";

function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const [caricamento, setCaricamento] = useState(false);
  const [errore, setErrore] = useState("");

  // Conta chi arriva alla pagina di accesso (una volta per sessione).
  useEffect(() => {
    registraAccesso("login");
  }, []);

  const loginGoogle = async () => {
    setCaricamento(true);
    setErrore("");

    try {
      const result = await signInWithPopup(auth, new GoogleAuthProvider());
      await preparaProfilo(result.user);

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
      onPubblica={() => navigate("/pubblica")}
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
