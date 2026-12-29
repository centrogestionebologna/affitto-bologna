import { Link } from "react-router-dom";

import { auth } from "../firebase";
import { PROPERTIES, ROOMMATES } from "../utils/helpers";

// Intestazione comune delle due sezioni pubbliche: rende subito chiaro che
// esistono sia "Case" sia "Coinquilini" e permette di passare dall'una
// all'altra con un tocco.
function EsploraHero({ tipo = PROPERTIES, numeroAnnunci = 0 }) {
  const ospite = !auth.currentUser;
  const casa = tipo === PROPERTIES;
  const altra = casa ? ROOMMATES : PROPERTIES;

  return (
    <section
      className={
        "esplora-hero " + (casa ? "esplora-hero--casa" : "esplora-hero--coinq")
      }
    >
      <div className="esplora-hero__testa">
        <span className="esplora-hero__occhiello">
          {ospite ? "👀 Stai esplorando come ospite" : "✨ Esplora Bologna"}
        </span>
        <h1 className="esplora-hero__titolo">
          {casa ? "Case e appartamenti" : "Coinquilini e posti letto"}
        </h1>
        <p className="esplora-hero__sotto">
          {casa
            ? "Appartamenti interi, camere singole e doppie in affitto o in cerca."
            : "Posti letto offerti e persone che cercano compagni di casa."}
        </p>
      </div>

      <nav className="esplora-hero__scelte" aria-label="Scegli la sezione">
        <Link
          to="/casa"
          className={
            "esplora-hero__scelta esplora-hero__scelta--casa" +
            (casa ? " is-attiva" : "")
          }
          aria-current={casa ? "page" : undefined}
        >
          <span className="esplora-hero__icona" aria-hidden="true">
            🏠
          </span>
          <span className="esplora-hero__testi">
            <strong>Case e appartamenti</strong>
            <small>
              {casa && numeroAnnunci > 0
                ? `${numeroAnnunci} annunci · appartamenti e stanze`
                : "Appartamenti e stanze"}
            </small>
          </span>
          <span className="esplora-hero__freccia" aria-hidden="true">
            {casa ? "●" : "→"}
          </span>
        </Link>

        <Link
          to="/coinquilini"
          className={
            "esplora-hero__scelta esplora-hero__scelta--coinq" +
            (!casa ? " is-attiva" : "")
          }
          aria-current={!casa ? "page" : undefined}
        >
          <span className="esplora-hero__icona" aria-hidden="true">
            👥
          </span>
          <span className="esplora-hero__testi">
            <strong>Coinquilini e posti letto</strong>
            <small>
              {!casa && numeroAnnunci > 0
                ? `${numeroAnnunci} annunci · posti letto e compagni`
                : "Posti letto e chi cerca coinquilini"}
            </small>
          </span>
          <span className="esplora-hero__freccia" aria-hidden="true">
            {!casa ? "●" : "→"}
          </span>
        </Link>
      </nav>

      {ospite && (
        <p className="esplora-hero__ospite">
          <span>Stai vedendo gli annunci senza accedere.</span>
          <Link to="/" className="esplora-hero__accedi">
            Accedi per contattare →
          </Link>
        </p>
      )}
    </section>
  );
}

export default EsploraHero;
