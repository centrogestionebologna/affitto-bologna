import { useState } from "react";
import { createPortal } from "react-dom";

import { inviaRichiestaContattoChat } from "../services/annunci";

function ContattaChatModal({ messaggio, chiudi, inviata }) {
  const [intro, setIntro] = useState("");
  const [invio, setInvio] = useState(false);
  const [errore, setErrore] = useState("");

  const invia = async (e) => {
    e.preventDefault();
    const testo = intro.trim();

    if (testo.length < 20) {
      return setErrore("Scrivi almeno 20 caratteri per presentarti.");
    }

    setInvio(true);
    setErrore("");

    try {
      await inviaRichiestaContattoChat(messaggio, testo);
      inviata();
      chiudi();
    } catch (error) {
      console.error(error);
      setErrore(
        error?.message || "Richiesta non inviata, riprova."
      );
      setInvio(false);
    }
  };

  return createPortal(
    <div className="modal" role="dialog" aria-modal="true" onClick={chiudi}>
      <div className="modal__box" onClick={(e) => e.stopPropagation()}>
        <form onSubmit={invia}>
          <h3>📨 Richiesta di contatto</h3>
          <p className="tenue">
            Questo messaggio contiene un contatto nascosto. Presentati a chi lo
            ha scritto: se approva la richiesta, potrai vederlo e riceverà i tuoi
            recapiti.
          </p>

          <div className="campo">
            <label htmlFor="intro-contatto-chat">Il tuo messaggio</label>
            <textarea
              id="intro-contatto-chat"
              value={intro}
              maxLength={600}
              placeholder="Ciao! Sono... studio/lavoro a... ti scrivo per..."
              onChange={(e) => setIntro(e.target.value)}
            />
          </div>

          {errore && <p className="alert alert--errore">{errore}</p>}

          <div className="form-azioni">
            <button type="submit" className="btn btn--primario" disabled={invio}>
              {invio ? "Invio..." : "Invia richiesta"}
            </button>
            <button type="button" className="btn btn--sec" onClick={chiudi}>
              Annulla
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}

export default ContattaChatModal;
