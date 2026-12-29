import { Link } from "react-router-dom";

import PageContainer from "../components/PageContainer";
import ComunicazioniServizio from "../components/ComunicazioniServizio";
import { esci } from "../services/push";
import { auth } from "../firebase";

function Home() {
  const nome = (auth.currentUser?.displayName || "").trim().split(" ")[0];

  return (
    <PageContainer className="pagina--home">
      <section className="home-hero">
        <span className="home-hero__occhiello">🏡 La tua community a Bologna</span>
        <h1 className="home-hero__titolo">
          {nome ? `Ciao ${nome}, ` : ""}trova il tuo prossimo posto a Bologna.
        </h1>
        <p className="home-hero__sotto">
          Case, stanze e coinquilini verificati dalla community. Esplora,
          salva i preferiti e contatta chi pubblica.
        </p>

        <div className="home-hero__azioni">
          <Link to="/annunci" className="btn btn--primario">
            ➕ Pubblica annuncio
          </Link>
          <Link to="/preferiti" className="btn btn--chiaro">
            ❤️ I miei preferiti
          </Link>
        </div>
      </section>

      <section className="home-hub" aria-label="Esplora le sezioni">
        <Link to="/casa" className="home-hub__card home-hub__card--casa">
          <span className="home-hub__icona" aria-hidden="true">
            🏠
          </span>
          <span className="home-hub__testi">
            <span className="home-hub__occhiello">Sezione casa</span>
            <strong>Case e appartamenti</strong>
            <small>
              Appartamenti interi, camere singole e doppie: offerte e ricerche.
            </small>
          </span>
          <span className="home-hub__link">Esplora →</span>
        </Link>

        <Link to="/coinquilini" className="home-hub__card home-hub__card--coinq">
          <span className="home-hub__icona" aria-hidden="true">
            👥
          </span>
          <span className="home-hub__testi">
            <span className="home-hub__occhiello">Sezione coinquilini</span>
            <strong>Coinquilini e posti letto</strong>
            <small>
              Posti letto offerti, stanze condivise e chi cerca compagni.
            </small>
          </span>
          <span className="home-hub__link">Esplora →</span>
        </Link>
      </section>

      <ComunicazioniServizio />

      <div className="home-footer">
        <button type="button" className="btn btn--sec btn--piccolo" onClick={() => esci()}>
          Logout
        </button>
      </div>
    </PageContainer>
  );
}

export default Home;
