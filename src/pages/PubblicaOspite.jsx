import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import PageContainer from "../components/PageContainer";
import AnnuncioForm from "../components/AnnuncioForm";
import { PROPERTIES, ROOMMATES } from "../utils/helpers";
import {
  dimenticaAnnuncioOspite,
  eliminaAnnuncioOspite,
  leggiAnnunciOspite,
  tempoRimastoOspite,
} from "../services/ospiti";

const formattaTempo = (ms) => {
  const secondi = Math.ceil(ms / 1000);
  const minuti = Math.floor(secondi / 60);
  const resto = secondi % 60;
  return `${minuti}:${String(resto).padStart(2, "0")}`;
};

const nomeTipo = (tipo) =>
  tipo === ROOMMATES ? "👥 Coinquilini" : "🏠 Casa / Appartamento";

function PubblicaOspite() {
  // vista: "" | "scelta" | "casa" | "coinquilini" | "offro" | "cerco"
  const [vista, setVista] = useState("");
  const [annunci, setAnnunci] = useState(() => leggiAnnunciOspite());
  const [adesso, setAdesso] = useState(() => Date.now());
  const [feedback, setFeedback] = useState("");
  const [errore, setErrore] = useState("");
  const [inEliminazione, setInEliminazione] = useState("");

  useEffect(() => {
    const timer = window.setInterval(() => setAdesso(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!feedback) return undefined;
    const timer = window.setTimeout(() => setFeedback(""), 5000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  const chiudiForm = () => {
    setVista("");
    setErrore("");
  };

  const salvato = (_messaggio, record) => {
    setVista("");
    setAnnunci(leggiAnnunciOspite());
    setErrore("");
    setFeedback(
      "Annuncio pubblicato! Hai 10 minuti per eliminarlo da questo browser."
    );
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (!record?.id) return;
  };

  const elimina = async (record) => {
    if (!window.confirm("Eliminare definitivamente questo annuncio?")) return;

    setInEliminazione(record.id);
    setErrore("");
    setFeedback("");

    try {
      await eliminaAnnuncioOspite(record);
      setAnnunci(leggiAnnunciOspite());
      setFeedback("Annuncio eliminato.");
    } catch (error) {
      console.error(error);
      setErrore(
        error?.code === "permission-denied"
          ? "Tempo scaduto: non puoi più eliminare questo annuncio."
          : error.message || "Eliminazione non riuscita."
      );
      setAnnunci(leggiAnnunciOspite());
    } finally {
      setInEliminazione("");
    }
  };

  const togliDallaLista = (id) => {
    dimenticaAnnuncioOspite(id);
    setAnnunci(leggiAnnunciOspite());
  };

  return (
    <PageContainer>
      <h1 className="titolo-pagina">📋 Pubblica annuncio come ospite</h1>

      <div className="scheda">
        <p>
          Puoi pubblicare un annuncio <strong>senza account</strong>. Dopo la
          pubblicazione hai <strong>10 minuti</strong> per eliminarlo da questa
          pagina, usando lo stesso browser.
        </p>
        <p className="tenue">
          Per ricevere richieste di contatto nell'app serve un account
          registrato. Gli annunci degli ospiti sono visibili agli utenti
          registrati.
        </p>
      </div>

      {feedback && <p className="alert alert--ok">{feedback}</p>}
      {errore && <p className="alert alert--errore">{errore}</p>}

      {annunci.length > 0 && (
        <section className="sezione">
          <h2 className="sezione__titolo">🗂 I tuoi annunci da ospite</h2>

          {annunci.map((record) => {
            const rimasto = tempoRimastoOspite(record, adesso);
            const eliminabile = rimasto > 0;

            return (
              <div className="scheda admin-riga" key={record.id}>
                <div>
                  <strong>{record.title || "Annuncio"}</strong>
                  <br />
                  <small className="tenue">{nomeTipo(record.tipo)}</small>
                  <br />
                  {eliminabile ? (
                    <span className="badge badge--pending">
                      ⏳ Eliminabile ancora per {formattaTempo(rimasto)}
                    </span>
                  ) : (
                    <span className="badge">⌛ Tempo scaduto</span>
                  )}
                </div>

                <div className="form-azioni">
                  {eliminabile ? (
                    <button
                      type="button"
                      className="btn btn--pericolo btn--piccolo"
                      disabled={inEliminazione === record.id}
                      onClick={() => elimina(record)}
                    >
                      {inEliminazione === record.id
                        ? "Eliminazione..."
                        : "🗑 Elimina annuncio"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn--sec btn--piccolo"
                      onClick={() => togliDallaLista(record.id)}
                    >
                      Togli dalla lista
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {!vista && (
        <div className="form-azioni miei-annunci__azioni-principali">
          <button
            type="button"
            className="btn btn--primario"
            onClick={() => setVista("scelta")}
          >
            ➕ Nuovo annuncio
          </button>
          <Link to="/chat" className="btn btn--sec">
            💬 Vai alla chat come ospite
          </Link>
        </div>
      )}

      {vista === "scelta" && (
        <div className="scheda">
          <h3>Che tipo di annuncio vuoi pubblicare?</h3>
          <div className="form-azioni">
            <button
              type="button"
              className="btn btn--primario"
              onClick={() => setVista("casa")}
            >
              🏠 Casa / Appartamento
            </button>
            <button
              type="button"
              className="btn btn--primario"
              onClick={() => setVista("coinquilini")}
            >
              👥 Coinquilini
            </button>
            <button type="button" className="btn btn--sec" onClick={chiudiForm}>
              Annulla
            </button>
          </div>
        </div>
      )}

      {vista === "coinquilini" && (
        <div className="scheda">
          <h3>👥 Annuncio Coinquilini</h3>
          <div className="form-azioni">
            <button
              type="button"
              className="btn btn--primario"
              onClick={() => setVista("offro")}
            >
              📢 Offro posto letto
            </button>
            <button
              type="button"
              className="btn btn--primario"
              onClick={() => setVista("cerco")}
            >
              🔎 Cerco posto letto
            </button>
            <button type="button" className="btn btn--sec" onClick={chiudiForm}>
              Annulla
            </button>
          </div>
        </div>
      )}

      {vista === "casa" && (
        <AnnuncioForm
          key="ospite-casa"
          tipo={PROPERTIES}
          ospite
          onSaved={salvato}
          onCancel={chiudiForm}
        />
      )}

      {(vista === "offro" || vista === "cerco") && (
        <AnnuncioForm
          key={`ospite-${vista}`}
          tipo={ROOMMATES}
          roommateType={vista}
          ospite
          onSaved={salvato}
          onCancel={chiudiForm}
        />
      )}
    </PageContainer>
  );
}

export default PubblicaOspite;
