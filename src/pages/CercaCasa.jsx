import { useEffect, useMemo, useState } from "react";

import { caricaAnnunciTipo } from "../services/annunciCache";
import PageContainer from "../components/PageContainer";
import EsploraHero from "../components/EsploraHero";
import Filtri from "../components/Filtri";
import ListingCard from "../components/ListingCard.jsx";
import AzioniAnnuncio from "../components/AzioniAnnuncio";
import MappaAnnunci from "../components/MappaAnnunci";
import Suggerimenti from "../components/Suggerimenti";
import useFavorites from "../hooks/useFavorites";
import {
  FILTRI_INIZIALI,
  PROPERTIES,
  filtraEOrdina,
  intentoAnnuncio,
  offertaSenzaPosizione,
} from "../utils/helpers";

// La lista mostra pochi annunci alla volta; la mappa li riceve sempre tutti.
const ANNUNCI_PER_PAGINA = 12;
const ANNUNCI_SUCCESSIVI = 12;

function CercaCasa() {
  const [annunci, setAnnunci] = useState([]);
  const [caricamento, setCaricamento] = useState(true);
  const [errore, setErrore] = useState("");
  const [tab, setTab] = useState("offro");
  const [filtri, setFiltri] = useState({ ...FILTRI_INIZIALI });
  const [quanti, setQuanti] = useState(ANNUNCI_PER_PAGINA);

  const { favIds, toggle } = useFavorites();

  useEffect(() => {
    const carica = async () => {
      try {
        const lista = await caricaAnnunciTipo(PROPERTIES);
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

  const aggiornaFiltri = (valore) => {
    setFiltri(valore);
    setQuanti(ANNUNCI_PER_PAGINA);
  };

  const risultati = useMemo(
    () =>
      filtraEOrdina(
        annunci.filter((a) => intentoAnnuncio(a) === tab),
        filtri
      ),
    [annunci, tab, filtri]
  );

  const mostrati = risultati.slice(0, quanti);

  // Riferimenti per i suggerimenti: preferiti + criteri di ricerca attivi
  const riferimenti = [
    ...annunci.filter((a) => favIds.has(a.id)),
    ...(filtri.zona || filtri.prezzoMax || filtri.genere || filtri.occupazione
      ? [
          {
            zone: filtri.zona,
            monthlyPrice: Number(filtri.prezzoMax) || 0,
            genderPreference: filtri.genere,
            occupationPreference: filtri.occupazione,
          },
        ]
      : []),
  ];

  return (
    <PageContainer>
      <EsploraHero tipo={PROPERTIES} numeroAnnunci={annunci.length} />

      <div className="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "offro"}
          className={"tab" + (tab === "offro" ? " is-attiva" : "")}
          onClick={() => {
            setTab("offro");
            setQuanti(ANNUNCI_PER_PAGINA);
          }}
        >
          📢 Case offerte
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "cerco"}
          className={"tab" + (tab === "cerco" ? " is-attiva" : "")}
          onClick={() => {
            setTab("cerco");
            setQuanti(ANNUNCI_PER_PAGINA);
          }}
        >
          🔎 Cercano casa
        </button>
      </div>

      {!caricamento && !errore && (
        <MappaAnnunci annunci={risultati} tipo={PROPERTIES} />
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
          <p>
            {annunci.length === 0
              ? "Nessun annuncio disponibile."
              : "Nessun annuncio trovato in questa sezione."}
          </p>
          {annunci.length > 0 && (
            <button
              type="button"
              className="btn btn--sec"
              onClick={() => aggiornaFiltri({ ...FILTRI_INIZIALI })}
            >
              Azzera filtri
            </button>
          )}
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
              <ListingCard key={a.id} annuncio={a} tipo={PROPERTIES}>
                <AzioniAnnuncio
                  annuncio={a}
                  tipo={PROPERTIES}
                  salvato={favIds.has(a.id)}
                  onToggleSalva={() => toggle(a, PROPERTIES)}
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

      {!caricamento && (
        <Suggerimenti
          referenti={riferimenti}
          catalogo={annunci.filter((a) => intentoAnnuncio(a) === tab)}
          esclusi={risultati.map((a) => a.id)}
        />
      )}
    </PageContainer>
  );
}

export default CercaCasa;