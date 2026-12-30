import { useEffect, useState } from "react";

import CaroselliInstagram from "../components/CaroselliInstagram";
import { caricaTuttiAnnunci } from "../services/instagram";
import { esci } from "../services/push";
import {
  PROPERTIES,
  ROOMMATES,
  dataLeggibile,
  secondi,
  testoGenere,
  zoneAnnuncio,
} from "../utils/helpers";

function datiRiga(a) {
  const cerco = a.roommateType === "cerco";
  const tipologia =
    (Array.isArray(a.propertyTypes) && a.propertyTypes.length
      ? a.propertyTypes.join(" · ")
      : a.propertyType) || "Annuncio";
  const zone = zoneAnnuncio(a).join(" · ") || a.subzone || "Bologna";
  const genere = testoGenere(a.genderPreference).replace(/^[^\p{L}]+/u, "");

  return {
    titolo: a.title || tipologia,
    tipologia,
    intento:
      a._tipo === ROOMMATES
        ? cerco
          ? "Cerco posto letto"
          : "Offro posto letto"
        : cerco
          ? "Cerco casa"
          : "Offro casa",
    cerco,
    zone,
    genere,
    prezzo: Number(a.monthlyPrice || 0).toLocaleString("it-IT"),
    dal: a.availableFrom ? dataLeggibile(a.availableFrom) : "",
    descrizione: String(a.description || "").trim(),
  };
}

function SchedaAnnuncio({ annuncio }) {
  const d = datiRiga(annuncio);

  return (
    <article className="scheda social-annuncio">
      <div className="social-annuncio__testa">
        <h3>{d.titolo}</h3>
        <span
          className={
            "badge social-annuncio__badge" +
            (d.cerco ? " social-annuncio__badge--cerco" : "")
          }
        >
          {d.intento}
        </span>
      </div>

      <p className="social-annuncio__dettagli">
        <strong>{d.tipologia}</strong>
        {" · "}
        <strong>€ {d.prezzo}/mese</strong>
        {d.dal ? ` · dal ${d.dal}` : ""}
      </p>
      <p className="tenue">
        Zona: {d.zone}
        {d.genere ? ` · ${d.genere}` : ""}
      </p>
      {d.descrizione && (
        <p className="social-annuncio__descrizione">{d.descrizione}</p>
      )}
    </article>
  );
}

function SezioneAnnunci({ titolo, annunci }) {
  return (
    <section>
      <h2 className="sezione__titolo">
        {titolo} ({annunci.length})
      </h2>
      {annunci.length === 0 ? (
        <p className="tenue">Nessun annuncio attivo.</p>
      ) : (
        <div className="social-annunci">
          {annunci.map((a) => (
            <SchedaAnnuncio annuncio={a} key={`${a._tipo}-${a.id}`} />
          ))}
        </div>
      )}
    </section>
  );
}

// Unica pagina visibile all'accesso social: tutti gli annunci del sito
// e i caroselli Instagram pronti da scaricare.
function AreaSocial() {
  const [annunci, setAnnunci] = useState([]);
  const [caricamento, setCaricamento] = useState(true);
  const [errore, setErrore] = useState("");

  useEffect(() => {
    let attivo = true;

    caricaTuttiAnnunci()
      .then((lista) => {
        if (!attivo) return;
        setAnnunci(lista);
        setErrore("");
      })
      .catch((error) => {
        console.error(error);
        if (attivo) setErrore("Impossibile caricare gli annunci.");
      })
      .finally(() => {
        if (attivo) setCaricamento(false);
      });

    return () => {
      attivo = false;
    };
  }, []);

  const attivi = annunci
    .filter((a) => a.status === "active")
    .sort((a, b) => secondi(b.createdAt) - secondi(a.createdAt));
  const case_ = attivi.filter((a) => a._tipo === PROPERTIES);
  const coinq = attivi.filter((a) => a._tipo === ROOMMATES);

  return (
    <div className="social-pagina">
      <header className="social-header">
        <div className="social-header__marchio">
          <img src="/logo.png" alt="Affitto Bologna" />
          <div>
            <strong>Affitto Bologna</strong>
            <small>Area social · annunci e caroselli Instagram</small>
          </div>
        </div>
        <button type="button" className="btn btn--sec btn--piccolo" onClick={() => esci()}>
          Esci
        </button>
      </header>

      <main className="social-contenuto">
        {errore && <p className="alert alert--errore">{errore}</p>}

        <section>
          <h1 className="titolo-pagina">📸 Caroselli e reel Instagram pronti</h1>
          <p className="tenue">
            Immagini quadrate di 1080×1080 px per i post e immagini verticali
            di 1080×1920 px (formato 9:16) per i reel Instagram. Solo annunci:
            al massimo 10 immagini per carosello, 6 annunci per immagine nei
            reel. Gli annunci già usati non vengono più inseriti.
          </p>
          {caricamento ? (
            <p className="caricamento">Caricamento annunci...</p>
          ) : (
            <CaroselliInstagram annunci={annunci} />
          )}
        </section>

        {!caricamento && (
          <>
            <SezioneAnnunci titolo="🏠 Case" annunci={case_} />
            <SezioneAnnunci titolo="👥 Coinquilini" annunci={coinq} />
          </>
        )}
      </main>
    </div>
  );
}

export default AreaSocial;
