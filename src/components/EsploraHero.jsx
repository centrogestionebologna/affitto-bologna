import { auth } from "../firebase";
import { PROPERTIES, ROOMMATES } from "../utils/helpers";

// Intestazione comune delle due sezioni pubbliche. I link per passare da
// "Case" a "Coinquilini" stanno nella barra in alto, accanto al nome del sito.
function EsploraHero({ tipo = PROPERTIES }) {
  const ospite = !auth.currentUser;
  const casa = tipo === PROPERTIES;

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
    </section>
  );
}

export default EsploraHero;
