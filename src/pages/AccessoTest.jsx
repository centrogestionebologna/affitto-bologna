import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { signInWithEmailAndPassword } from "firebase/auth";

import { auth } from "../firebase";
import { preparaProfilo } from "../services/accesso";

const TEST_LOGIN = import.meta.env.VITE_TEST_LOGIN === "true";

const ERRORI = {
  "auth/invalid-credential": "Email o password non corretti.",
  "auth/invalid-email": "Indirizzo email non valido.",
  "auth/user-disabled": "Questo account è stato disabilitato.",
  "auth/too-many-requests": "Troppi tentativi. Riprova tra qualche minuto.",
  "auth/operation-not-allowed": "Accesso con email non attivo.",
};

// Pagina interna per i profili di prova.
// Esiste solo se il build è fatto con VITE_TEST_LOGIN=true.
function AccessoTest() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [caricamento, setCaricamento] = useState(false);
  const [errore, setErrore] = useState("");

  if (!TEST_LOGIN) {
    return <Navigate to="/" replace />;
  }

  const invia = async (e) => {
    e.preventDefault();

    if (!email.trim() || !password) {
      setErrore("Inserisci email e password.");
      return;
    }

    setCaricamento(true);
    setErrore("");

    try {
      const result = await signInWithEmailAndPassword(
        auth,
        email.trim().toLowerCase(),
        password
      );
      await preparaProfilo(result.user);
      navigate("/", { replace: true });
    } catch (error) {
      console.error(error);
      setErrore(ERRORI[error.code] || "Accesso non riuscito. Riprova.");
      setCaricamento(false);
    }
  };

  return (
    <div className="accesso-test">
      <div className="accesso-test__box">
        <img
          className="accesso-test__logo"
          src="/icons/icon-192.png"
          alt="Affitto Bologna"
          width="96"
          height="96"
        />
        <h1>Accesso di test</h1>
        <p className="tenue">
          Pagina interna per i profili di prova. Non è collegata dalla pagina
          pubblica di accesso.
        </p>

        <form className="accesso-test__form" onSubmit={invia}>
          <div className="campo">
            <label htmlFor="test-email">Email</label>
            <input
              id="test-email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="campo">
            <label htmlFor="test-password">Password</label>
            <input
              id="test-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          {errore && <p className="alert alert--errore">{errore}</p>}

          <button
            type="submit"
            className="btn btn--primario btn--blocco"
            disabled={caricamento}
          >
            {caricamento ? "Accesso in corso..." : "Accedi"}
          </button>
        </form>

        <p className="accesso-test__ritorno">
          <Link to="/">← Torna all'accesso normale</Link>
        </p>
      </div>
    </div>
  );
}

export default AccessoTest;
