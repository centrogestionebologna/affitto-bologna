import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";

import PageContainer from "./PageContainer";

const CONTENUTI = {
  contatto: {
    icona: "📨",
    titolo: "Contatta chi pubblica",
    testo:
      "Per inviare una richiesta di contatto serve un account. È gratuito e basta un'email.",
  },
  salva: {
    icona: "❤️",
    titolo: "Salva questo annuncio",
    testo:
      "Con un account gratuito puoi salvare gli annunci e ritrovarli nella pagina dei preferiti.",
  },
  preferiti: {
    icona: "❤️",
    titolo: "I tuoi preferiti",
    testo:
      "Per salvare gli annunci e ritrovarli qui serve un account gratuito.",
  },
  notifiche: {
    icona: "🔔",
    titolo: "Le tue notifiche",
    testo:
      "Per vedere il centro notifiche e ricevere avvisi push serve un account gratuito.",
  },
  chat: {
    icona: "💬",
    titolo: "Scrivi in chat",
    testo: "Per scrivere nella chat della community serve un account gratuito.",
  },
  generico: {
    icona: "🔒",
    titolo: "Funzione per utenti registrati",
    testo: "Questa funzione è riservata a chi ha un account gratuito.",
  },
};

function Contenuto({ tipo, variante, onChiudi }) {
  const navigate = useNavigate();
  const location = useLocation();
  const contenuto = CONTENUTI[tipo] || CONTENUTI.generico;
  const ritorno = location.pathname + location.search;

  const vaiAllAccesso = () => {
    onChiudi?.();
    navigate("/", { state: { motivo: tipo, ritorno } });
  };

  return (
    <div
      className={
        "accesso-gate" +
        (variante === "pagina" ? " accesso-gate--pagina" : "")
      }
    >
      <div className="accesso-gate__icona" aria-hidden="true">
        {contenuto.icona}
      </div>
      <h2 className="accesso-gate__titolo">{contenuto.titolo}</h2>
      <p className="accesso-gate__testo">{contenuto.testo}</p>

      <ul className="accesso-gate__vantaggi">
        <li>❤️ Salvare gli annunci</li>
        <li>🔔 Ricevere notifiche</li>
        <li>💬 Scrivere in chat</li>
        <li>📨 Contattare chi pubblica</li>
      </ul>

      <p className="accesso-gate__gratis">
        ✅ Account gratuito, senza carta di credito
      </p>

      <div className="accesso-gate__bottoni">
        <button type="button" className="btn btn--primario" onClick={vaiAllAccesso}>
          Accedi o registrati
        </button>
        {onChiudi ? (
          <button type="button" className="btn btn--sec" onClick={onChiudi}>
            Continua come ospite
          </button>
        ) : (
          <button
            type="button"
            className="btn btn--sec"
            onClick={() => navigate("/casa")}
          >
            Torna agli annunci
          </button>
        )}
      </div>
    </div>
  );
}

// variante "modale": finestra sopra la pagina, si chiude con "Continua come ospite".
// variante "pagina": contenuto completo per chi apre un indirizzo riservato.
function AccessoRichiesto({ tipo = "generico", variante = "modale", onChiudi }) {
  if (variante === "pagina") {
    return (
      <PageContainer>
        <div className="scheda accesso-gate-scheda">
          <Contenuto tipo={tipo} variante="pagina" />
        </div>
      </PageContainer>
    );
  }

  return createPortal(
    <div
      className="modal accesso-gate-modale"
      role="dialog"
      aria-modal="true"
      aria-label="Funzione per utenti registrati"
      onClick={onChiudi}
    >
      <div
        className="modal__box accesso-gate-modale__box"
        onClick={(e) => e.stopPropagation()}
      >
        <Contenuto tipo={tipo} variante="modale" onChiudi={onChiudi} />
      </div>
    </div>,
    document.body
  );
}

export default AccessoRichiesto;
