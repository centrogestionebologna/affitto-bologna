import { useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes } from "react-router-dom";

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
import AccessoRichiesto from "./components/AccessoRichiesto";
import AreaSocial from "./pages/AreaSocial";

import Caricamento from "./components/Caricamento";
import Navbar from "./components/Navbar";
import useUtente from "./hooks/useUtente";
import { esci, sincronizzaNotifichePush } from "./services/push";
import { PROPERTIES, ROOMMATES } from "./utils/helpers";

const TEST_LOGIN = import.meta.env.VITE_TEST_LOGIN === "true";

// Accesso personalizzato per la gestione social: questa email vede solo
// la pagina con tutti gli annunci e i caroselli Instagram.
const EMAIL_SOCIAL = ["muse@gmail.com"];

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
          <img src="/logo.png" alt="" className="brand__logo" />
          <span>Affitto Bologna</span>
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

// Pagina pubblica per gli ospiti: barra in alto con il nome del sito,
// Casa e Coinquilini; barra in basso con la chat bloccata.
function PaginaPubblica({ children }) {
  return (
    <>
      <header className="topbar">
        <Link to="/" className="brand">
          <img src="/logo.png" alt="" className="brand__logo" />
          <span>Affitto Bologna</span>
        </Link>
        <nav className="topbar__nav" aria-label="Sezioni pubbliche">
          <NavLink
            to="/casa"
            className={({ isActive }) =>
              "topbar__voce" + (isActive ? " is-attiva" : "")
            }
          >
            <span className="topbar__voce-icona" aria-hidden="true">
              🏠
            </span>{" "}
            Case
          </NavLink>
          <NavLink
            to="/coinquilini"
            className={({ isActive }) =>
              "topbar__voce" + (isActive ? " is-attiva" : "")
            }
          >
            <span className="topbar__voce-icona" aria-hidden="true">
              👥
            </span>{" "}
            Coinquilini
          </NavLink>
        </nav>
        <div className="topbar__destra">
          <Link
            to="/preferiti"
            className="topbar__icona"
            aria-label="Preferiti: serve un account"
            title="Preferiti: serve un account"
          >
            ❤️
          </Link>
          <Link
            to="/notifiche"
            className="topbar__icona"
            aria-label="Notifiche: serve un account"
            title="Notifiche: serve un account"
          >
            🔔
          </Link>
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

// Area pubblica: gli ospiti possono vedere casa e coinquilini, poi vengono
// invitati a registrarsi per contattare, salvare e usare la chat.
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
          <PaginaPubblica>
            <AccessoRichiesto tipo="chat" variante="pagina" />
          </PaginaPubblica>
        }
      />
      <Route
        path="/notifiche"
        element={
          <PaginaPubblica>
            <AccessoRichiesto tipo="notifiche" variante="pagina" />
          </PaginaPubblica>
        }
      />
      <Route
        path="/preferiti"
        element={
          <PaginaPubblica>
            <AccessoRichiesto tipo="preferiti" variante="pagina" />
          </PaginaPubblica>
        }
      />
      <Route
        path="/profilo"
        element={
          <PaginaPubblica>
            <AccessoRichiesto tipo="generico" variante="pagina" />
          </PaginaPubblica>
        }
      />
      <Route
        path="/annunci"
        element={
          <PaginaPubblica>
            <AccessoRichiesto tipo="generico" variante="pagina" />
          </PaginaPubblica>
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
        EMAIL_SOCIAL.includes((user.email || "").toLowerCase()) ? (
          <AreaSocial key={user.uid} />
        ) : (
          <AppAutenticata key={user.uid} />
        )
      ) : (
        <AppPubblica />
      )}
    </BrowserRouter>
  );
}

export default App;