import { useEffect, useMemo, useState } from "react";

import { caricaAnnunciTipo } from "../services/annunciCache";
import PageContainer from "../components/PageContainer";
import EsploraHero from "../components/EsploraHero";
import Filtri from "../components/Filtri.jsx";
import ListingCard from "../components/ListingCard.jsx";
import AzioniAnnuncio from "../components/AzioniAnnuncio.jsx";
import MappaAnnunci from "../components/MappaAnnunci";
import useFavorites from "../hooks/useFavorites";
import {
  FILTRI_INIZIALI,
  ROOMMATES,
  filtraEOrdina,
  offertaSenzaPosizione,
} from "../utils/helpers";
import {
  azzeraUltimaRicerca,
  descriviRicerca,
  leggiUltimaRicerca,
  salvaUltimaRicerca,
} from "../utils/ultimaRicerca";

// La lista mostra pochi annunci alla volta; la mappa li riceve sempre tutti.
const ANNUNCI_PER_PAGINA = 12;
const ANNUNCI_SUCCESSIVI = 12;
const SEZIONE = "coinquilini";

function CercaCoinquilini() {
  const [annunci, setAnnunci] = useState([]);
  const [caricamento, setCaricamento] = useState(true);
  const [errore, setErrore] = useState("");
  const [salvata] = useState(() => leggiUltimaRicerca(SEZIONE));
  const [tab, setTab] = useState(salvata?.tab || "offro");
  const [filtri, setFiltri] = useState(() => ({
    ...FILTRI_INIZIALI,
    ...(salvata?.filtri || {}),
  }));
  const [ripristinata, setRipristinata] = useState(Boolean(salvata));
  const [quanti, setQuanti] = useState(ANNUNCI_PER_PAGINA);

  const { favIds, toggle } = useFavorites();

  useEffect(() => {
    const carica = async () => {
      try {
        const lista = await caricaAnnunciTipo(ROOMMATES);
        setAnnunci(
          lista.filter(
            (a) => a.status === "active" && !offertaSenzaPosizione(a)
          )
        );
      } catch (error) {
        console.error(error);
        setErrore("Impossibile caricare gli annunci. Riprova tra poco.");
      } finally {
        setCaricamento(false);
      }
    };

    carica();
  }, []);

  // Ricorda l'ultima ricerca fatta in questa sezione.
  useEffect(() => {
    if (caricamento) return;
    salvaUltimaRicerca(SEZIONE, { tab, filtri });
  }, [tab, filtri, caricamento]);

  const aggiornaFiltri = (valore) => {
    setFiltri(valore);
    setQuanti(ANNUNCI_PER_PAGINA);
    setRipristinata(false);
  };

  const azzeraRicerca = () => {
    setTab("offro");
    setFiltri({ ...FILTRI_INIZIALI });
    setQuanti(ANNUNCI_PER_PAGINA);
    setRipristinata(false);
    azzeraUltimaRicerca(SEZIONE);
  };

  const descrizioneRicerca = ripristinata
    ? descriviRicerca(tab, filtri, { casa: false })
    : "";

  const risultati = useMemo(
    () => filtraEOrdina(annunci.filter((a) => a.roommateType === tab), filtri),
    [annunci, tab, filtri]
  );

  const mostrati = risultati.slice(0, quanti);

  return (
    <PageContainer>
      <EsploraHero tipo={ROOMMATES} />

      {ripristinata && (
        <div className="ricerca-ripristinata" role="status">
          <span className="ricerca-ripristinata__testo">
            🔄 Ultima ricerca ripristinata
            {descrizioneRicerca ? `: ${descrizioneRicerca}` : ""}
          </span>
          <button
            type="button"
            className="btn btn--sec btn--piccolo"
            onClick={azzeraRicerca}
          >
            ✖ Azzera ricerca
          </button>
        </div>
      )}

      <div className="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "offro"}
          className={"tab" + (tab === "offro" ? " is-attiva" : "")}
          onClick={() => {
            setTab("offro");
            setQuanti(ANNUNCI_PER_PAGINA);
            setRipristinata(false);
          }}
        >
          📢 Posti letto offerti
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "cerco"}
          className={"tab" + (tab === "cerco" ? " is-attiva" : "")}
          onClick={() => {
            setTab("cerco");
            setQuanti(ANNUNCI_PER_PAGINA);
            setRipristinata(false);
          }}
        >
          🔎 Cercano posto letto
        </button>
      </div>

      {!caricamento && !errore && (
        <MappaAnnunci annunci={risultati} tipo={ROOMMATES} />
      )}

      <Filtri
        filtri={filtri}
        setFiltri={aggiornaFiltri}
        mostraDeposito={tab === "offro"}
      />

      {caricamento ? (
        <p className="caricamento">Caricamento annunci...</p>
      ) : errore ? (
        <p className="alert alert--errore">{errore}</p>
      ) : risultati.length === 0 ? (
        <div className="vuoto">
          <p>Nessun annuncio trovato in questa sezione.</p>
        </div>
      ) : (
        <>
          <p className="tenue">
            {mostrati.length < risultati.length
              ? `Mostrati ${mostrati.length} di ${risultati.length} annunci`
              : `${risultati.length} ${risultati.length === 1 ? "annuncio" : "annunci"}`}
          </p>

          <div className="griglia-annunci">
            {mostrati.map((a) => (
              <ListingCard key={a.id} annuncio={a} tipo={ROOMMATES}>
                <AzioniAnnuncio
                  annuncio={a}
                  tipo={ROOMMATES}
                  salvato={favIds.has(a.id)}
                  onToggleSalva={() => toggle(a, ROOMMATES)}
                />
              </ListingCard>
            ))}
          </div>

          {mostrati.length < risultati.length && (
            <div className="griglia-annunci__altro">
              <button
                type="button"
                className="btn btn--sec"
                onClick={() => setQuanti((q) => q + ANNUNCI_SUCCESSIVI)}
              >
                Mostra altri{" "}
                {Math.min(ANNUNCI_SUCCESSIVI, risultati.length - mostrati.length)}{" "}
                annunci
              </button>
            </div>
          )}
        </>
      )}
    </PageContainer>
  );
}

export default CercaCoinquilini;