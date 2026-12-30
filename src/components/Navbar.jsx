import { useEffect, useRef, useState } from "react";
import {
  Link,
  NavLink,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from "firebase/firestore";

import { auth, db } from "../firebase";
import useNotificheNonLette from "../hooks/useNotificheNonLette";
import useUtente from "../hooks/useUtente";
import { leggiChatLetta, segnaChatLetta } from "../utils/chatLetta";

const VOCI = [
  { to: "/chat", icona: "💬", label: "Chat" },
  { to: "/casa", icona: "🏠", label: "Casa" },
  { to: "/coinquilini", icona: "👥", label: "Coinquilini" },
  { to: "/annunci", icona: "📋", label: "I miei annunci" },
  { to: "/notifiche", icona: "🔔", label: "Notifiche" },
  { to: "/profilo", icona: "👤", label: "Profilo" },
];

// Menu ridotto per chi non ha un account.
const VOCI_OSPITE = [
  { to: "/casa", icona: "🏠", label: "Casa" },
  { to: "/coinquilini", icona: "👥", label: "Coinquilini" },
  { to: "/", icona: "🔑", label: "Accedi" },
];

// Messaggi in chat non ancora letti: conta i messaggi arrivati dopo l'ultima
// volta che l'utente ha aperto la chat in questo browser.
function useChatNonLetti(percorso) {
  const [nonLetti, setNonLetti] = useState(0);

  useEffect(() => {
    const utente = auth.currentUser;
    if (!utente || percorso === "/chat") return undefined;

    let ultimoLetto = leggiChatLetta(utente.uid);
    if (!ultimoLetto) {
      // Primo accesso: da ora contano solo i messaggi nuovi.
      ultimoLetto = Date.now();
      segnaChatLetta(utente.uid, ultimoLetto);
    }

    const q = query(
      collection(db, "chatMessages"),
      where("createdAt", ">", new Date(ultimoLetto)),
      orderBy("createdAt", "desc"),
      limit(30)
    );

    return onSnapshot(
      q,
      (snap) =>
        setNonLetti(
          snap.docs.filter((d) => {
            const m = d.data();
            return m.deleted !== true && m.senderId !== utente.uid;
          }).length
        ),
      (error) => {
        console.error("Impossibile leggere i messaggi non letti:", error);
        setNonLetti(0);
      }
    );
  }, [percorso]);

  return nonLetti;
}

export function MenuNavigazione({ className = "" }) {
  const { isAdmin } = useUtente();
  const nonLette = useNotificheNonLette();
  const [aperto, setAperto] = useState(false);
  const contenitoreRef = useRef(null);
  const utente = auth.currentUser;

  const voci = !utente
    ? VOCI_OSPITE
    : isAdmin
      ? [...VOCI, { to: "/admin", icona: "🛡", label: "Admin" }]
      : VOCI;

  useEffect(() => {
    if (!aperto) return undefined;

    const chiudiFuori = (event) => {
      if (
        contenitoreRef.current &&
        !contenitoreRef.current.contains(event.target)
      ) {
        setAperto(false);
      }
    };

    const chiudiConEsc = (event) => {
      if (event.key === "Escape") {
        setAperto(false);
      }
    };

    document.addEventListener("pointerdown", chiudiFuori);
    document.addEventListener("keydown", chiudiConEsc);

    return () => {
      document.removeEventListener("pointerdown", chiudiFuori);
      document.removeEventListener("keydown", chiudiConEsc);
    };
  }, [aperto]);

  return (
    <div
      ref={contenitoreRef}
      className={`menu-navigazione ${utente ? "" : "menu-navigazione--ospite"} ${className}`
        .replace(/\s+/g, " ")
        .trim()}
    >
      {aperto && (
        <nav
          className="menu-navigazione__pannello"
          aria-label="Navigazione principale"
        >
          {voci.map((voce) => (
            <NavLink
  key={voce.to}
  to={voce.to}
  className={({ isActive }) =>
    `menu-navigazione__voce${isActive ? " attiva" : ""}`
  }
  onClick={() => setAperto(false)}
>
  <span
    className="menu-navigazione__icona"
    aria-hidden="true"
  >
    {voce.icona}
  </span>

  <span className="menu-navigazione__etichetta">
    {voce.label}
  </span>

  {voce.to === "/notifiche" && nonLette > 0 && (
    <span
      className="menu-navigazione__contatore"
      aria-label={`${nonLette} notifiche non lette`}
    >
      {nonLette > 99 ? "99+" : nonLette}
    </span>
  )}
</NavLink>
          ))}
        </nav>
      )}

      <button
        type="button"
        className={`menu-navigazione__bottone${
          aperto ? " is-aperto" : ""
        }`}
        onClick={() => setAperto((valore) => !valore)}
        aria-label={
          aperto
            ? "Chiudi menu di navigazione"
            : "Apri menu di navigazione"
        }
        aria-expanded={aperto}
      >
        <span className="menu-navigazione__barre" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>

        {nonLette > 0 && (
          <span
            className="menu-navigazione__badge"
            aria-label={`${nonLette} notifiche non lette`}
          >
            {nonLette > 99 ? "99+" : nonLette}
          </span>
        )}
      </button>
    </div>
  );
}

function Navbar() {
  const location = useLocation();
  const navigate = useNavigate();
  const utente = auth.currentUser;
  const chatNonLetti = useChatNonLetti(location.pathname);

  // Nella chat la barra viene generata direttamente da Chat.jsx,
  // perché contiene anche il vero campo per inviare i messaggi.
  if (location.pathname === "/chat") {
    return null;
  }

  if (!utente) {
    // Per gli ospiti la barra in basso è la chat bloccata: porta all'accesso.
    return (
      <nav
        className="barra-chat-globale barra-chat-globale--ospite"
        aria-label="Chat per ospiti"
      >
        <Link
          to="/"
          state={{ motivo: "chat" }}
          className="barra-chat-globale__apri barra-chat-globale__apri--bloccata"
          aria-label="Accedi per scrivere in chat"
        >
          <span aria-hidden="true">🔒</span>
          <span>Accedi per scrivere in chat</span>
        </Link>
      </nav>
    );
  }

  return (
    <div className="barra-chat-globale">
      <button
        type="button"
        className="barra-chat-globale__apri"
        onClick={() => navigate("/chat")}
        aria-label={
          chatNonLetti
            ? `Apri la chat, ${chatNonLetti} messaggi non letti`
            : "Apri la chat"
        }
      >
        <span aria-hidden="true">💬</span>
        <span className="barra-chat-globale__etichetta">
          Clicca qui per scrivere nella chat
        </span>
        {chatNonLetti > 0 && (
          <span
            className="barra-chat-globale__badge"
            aria-label={`${chatNonLetti} messaggi non letti`}
          >
            {chatNonLetti > 99 ? "99+" : chatNonLetti}
          </span>
        )}
      </button>

      <MenuNavigazione />
    </div>
  );
}

export default Navbar;