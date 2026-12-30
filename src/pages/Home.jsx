import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import PageContainer from "../components/PageContainer";
import ComunicazioniServizio from "../components/ComunicazioniServizio";
import ListingCard from "../components/ListingCard";
import useNotificheNonLette from "../hooks/useNotificheNonLette";
import { esci } from "../services/push";
import { caricaAnnunci } from "../services/annunciCache";
import { auth } from "../firebase";
import {
  PROPERTIES,
  ROOMMATES,
  offertaSenzaPosizione,
  secondi,
} from "../utils/helpers";

const ULTIMI_ANNUNCI = 6;

function Home() {
  const nome = (auth.currentUser?.displayName || "").trim().split(" ")[0];
  const nonLette = useNotificheNonLette();

  const [ultimi, setUltimi] = useState([]);
  const [caricamentoAnnunci, setCaricamentoAnnunci] = useState(true);

  useEffect(() => {
    let attivo = true;

    caricaAnnunci()
      .then((dati) => {
        if (!attivo) return;

        const tutti = [
          ...(dati.properties || []).map((a) => ({ a, tipo: PROPERTIES })),
          ...(dati.roommateAds || []).map((a) => ({ a, tipo: ROOMMATES })),
        ]
          .filter(
            ({ a }) =>
              a.status === "active" && !offertaSenzaPosizione(a)
          )
          .sort(
            (x, y) => secondi(y.a.createdAt) - secondi(x.a.createdAt)
          )
          .slice(0, ULTIMI_ANNUNCI);

        setUltimi(tutti);
      })
      .catch((error) => console.error(error))
      .finally(() => {
        if (attivo) setCaricamentoAnnunci(false);
      });

    return () => {
      attivo = false;
    };
  }, []);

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

      {nonLette > 0 && (
        <Link to="/notifiche" className="home-avvisi">
          <span className="home-avvisi__icona" aria-hidden="true">
            🔔
          </span>
          <span className="home-avvisi__testo">
            <strong>
              {nonLette === 1
                ? "Hai 1 notifica non letta"
                : `Hai ${nonLette} notifiche non lette`}
            </strong>
            <small>Tocca per leggerle</small>
          </span>
          <span className="home-avvisi__freccia" aria-hidden="true">
            →
          </span>
        </Link>
      )}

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

      <section className="sezione home-ultimi">
        <div className="home-ultimi__testa">
          <h2 className="sezione__titolo">🆕 Ultimi annunci</h2>
          <div className="home-ultimi__scelte">
            <Link to="/casa" className="home-ultimi__scelta">
              🏠 Case
            </Link>
            <Link to="/coinquilini" className="home-ultimi__scelta">
              👥 Coinquilini
            </Link>
          </div>
        </div>

        {caricamentoAnnunci ? (
          <p className="caricamento">Caricamento annunci...</p>
        ) : ultimi.length === 0 ? (
          <p className="tenue">Nessun annuncio disponibile per ora.</p>
        ) : (
          <div className="griglia-annunci">
            {ultimi.map(({ a, tipo }) => (
              <ListingCard key={`${tipo}-${a.id}`} annuncio={a} tipo={tipo} />
            ))}
          </div>
        )}

        {!caricamentoAnnunci && ultimi.length > 0 && (
          <div className="home-ultimi__tutte">
            <Link to="/casa" className="btn btn--sec btn--piccolo">
              Vedi tutte le case
            </Link>
            <Link to="/coinquilini" className="btn btn--sec btn--piccolo">
              Vedi tutti i coinquilini
            </Link>
          </div>
        )}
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
