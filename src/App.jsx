import { useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { BrowserRouter, Link, Navigate, Route, Routes } from "react-router-dom";

import { auth } from "./firebase";

import Login from "./pages/Login";
import Onboarding from "./pages/Onboarding";
import Home from "./pages/Home";
import CercaCasa from "./pages/CercaCasa";
import CercaCoinquilini from "./pages/CercaCoinquilini";
import DettaglioAnnuncio from "./pages/DettaglioAnnuncio";
import MieiAnnunci from "./pages/MieiAnnunci";
import Profilo from "./pages/Profilo";
import ProfiloPubblico from "./pages/ProfiloPubblico";
import Preferiti from "./pages/Preferiti";
import Notifiche from "./pages/Notifiche";
import Chat from "./pages/Chat";
import AdminDashboard from "./pages/AdminDashboard";
import AccessoTest from "./pages/AccessoTest";

import Caricamento from "./components/Caricamento";
import Navbar from "./components/Navbar";
import useUtente from "./hooks/useUtente";
import { esci, sincronizzaNotifichePush } from "./services/push";
import { PROPERTIES, ROOMMATES } from "./utils/helpers";

const TEST_LOGIN = import.meta.env.VITE_TEST_LOGIN === "true";

function AppAutenticata() {
  const { profilo, contatti, caricamento } = useUtente();

  if (caricamento) {
    return <Caricamento />;
  }

  if (profilo?.banned) {
    return (
      <div className="login">
        <div className="login__box">
          <h1>Account sospeso</h1>
          <p>
            Il tuo account è stato sospeso dagli amministratori della community.
          </p>
          <button type="button" className="btn btn--sec btn--blocco" onClick={() => esci()}>
            Esci
          </button>
        </div>
      </div>
    );
  }

  if (!profilo?.onboardingCompleted) {
    return <Onboarding profilo={profilo} contatti={contatti} />;
  }

  return (
    <>
      <header className="topbar">
        <Link to="/" className="brand">
          Affitto Bologna
        </Link>
      </header>

      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/casa" element={<CercaCasa />} />
        <Route path="/coinquilini" element={<CercaCoinquilini />} />
        <Route path="/chat" element={<Chat />} />
        <Route path="/annunci" element={<MieiAnnunci />} />
        <Route path="/profilo" element={<Profilo />} />
        <Route path="/utente/:id" element={<ProfiloPubblico />} />
        <Route path="/preferiti" element={<Preferiti />} />
        <Route path="/notifiche" element={<Notifiche />} />
        <Route path="/admin" element={<AdminDashboard />} />
        <Route
          path="/annuncio/:id"
          element={<DettaglioAnnuncio tipo={PROPERTIES} />}
        />
        <Route
          path="/coinquilino/:id"
          element={<DettaglioAnnuncio tipo={ROOMMATES} />}
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>

      <Navbar />
    </>
  );
}

// Pagina pubblica per gli ospiti: barra in alto con il nome del sito e
// barra in basso con il menu (Chat, Casa, Coinquilini, Accedi).
function PaginaPubblica({ children }) {
  return (
    <>
      <header className="topbar">
        <Link to="/" className="brand">
          Affitto Bologna
        </Link>
        <div className="topbar__destra">
          <Link to="/" className="topbar__accesso">
            Accedi
          </Link>
        </div>
      </header>
      {children}
      <Navbar />
    </>
  );
}

// Area pubblica: gli ospiti possono vedere casa, coinquilini e chat,
// poi vengono invitati a registrarsi per contattare e vedere i link.
function AppPubblica() {
  return (
    <Routes>
      <Route path="/" element={<Login />} />
      <Route path="/casa" element={<PaginaPubblica><CercaCasa /></PaginaPubblica>} />
      <Route
        path="/coinquilini"
        element={<PaginaPubblica><CercaCoinquilini /></PaginaPubblica>}
      />
      <Route
        path="/annuncio/:id"
        element={<PaginaPubblica><DettaglioAnnuncio tipo={PROPERTIES} /></PaginaPubblica>}
      />
      <Route
        path="/coinquilino/:id"
        element={<PaginaPubblica><DettaglioAnnuncio tipo={ROOMMATES} /></PaginaPubblica>}
      />
      <Route
        path="/chat"
        element={
          <>
            <header className="topbar">
              <Link to="/" className="brand">
                Affitto Bologna
              </Link>
              <div className="topbar__destra">
                <Link to="/" className="topbar__accesso">
                  Accedi
                </Link>
              </div>
            </header>
            <Chat />
          </>
        }
      />
      {/* Pagina di accesso ai profili di prova: esiste solo con
          VITE_TEST_LOGIN=true al momento del build. */}
      {TEST_LOGIN && <Route path="/accesso-test" element={<AccessoTest />} />}
      {/* Ogni altra rotta mostra l'accesso: dopo il login si torna
          esattamente alla pagina richiesta. */}
      <Route path="*" element={<Login />} />
    </Routes>
  );
}

function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setLoading(false);

      if (currentUser) {
        // Ricollega l'eventuale sottoscrizione push già presente nel browser.
        sincronizzaNotifichePush(currentUser.uid);
      }
    });

    return () => unsubscribe();
  }, []);

  return (
    <BrowserRouter>
      {loading ? (
        <Caricamento />
      ) : user ? (
        <AppAutenticata key={user.uid} />
      ) : (
        <AppPubblica />
      )}
    </BrowserRouter>
  );
}

export default App;