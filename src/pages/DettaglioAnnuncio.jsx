import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { doc, getDoc } from "firebase/firestore";

import { auth, db } from "../firebase";
import PageContainer from "../components/PageContainer";
import PhotoGallery from "../components/PhotoGallery";
import { ListingInfo, StatoRiga } from "../components/ListingCard";
import AzioniAnnuncio from "../components/AzioniAnnuncio";
import Suggerimenti from "../components/Suggerimenti";
import Recensioni, { ValutazioneSintetica } from "../components/Recensioni";
import MappaAnnunci from "../components/MappaAnnunci";
import useFavorites from "../hooks/useFavorites";
import { PROPERTIES } from "../utils/helpers";
import { tornaIndietro } from "../utils/navigazione";

// tipo: "properties" | "roommateAds"
function DettaglioAnnuncio({ tipo = PROPERTIES }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const { favIds, toggle } = useFavorites();

  const [annuncio, setAnnuncio] = useState(null);
  const [segnalazioni, setSegnalazioni] = useState(0);
  const [approvata, setApprovata] = useState(false);
  const [caricatiPer, setCaricatiPer] = useState(null);
  const [errore, setErrore] = useState("");
  const caricamento = caricatiPer !== id;
  const paginaIndietro = tipo === PROPERTIES ? "/casa" : "/coinquilini";

  useEffect(() => {
    let attivo = true;

    const carica = async () => {
      try {
        const snap = await getDoc(doc(db, tipo, id));

        if (!attivo) return;

        setErrore("");

        if (!snap.exists()) {
          setAnnuncio(null);
          return;
        }

        const dati = { id: snap.id, ...snap.data() };
        setAnnuncio(dati);

        try {
          const [proprietario, richiesta] = await Promise.all([
            dati.ownerId ? getDoc(doc(db, "users", dati.ownerId)) : Promise.resolve(null),
            getDoc(doc(db, "contactRequests", `${auth.currentUser.uid}_${dati.id}`)),
          ]);
          if (!attivo) return;
          setSegnalazioni(proprietario?.data()?.reportsCount || 0);
          setApprovata(richiesta.exists() && richiesta.data().status === "approved");
        } catch (error) {
          console.error(error);
        }
      } catch (error) {
        console.error(error);
        if (attivo) {
          setAnnuncio(null);
          setErrore("Impossibile caricare l'annuncio.");
        }
      } finally {
        if (attivo) setCaricatiPer(id);
      }
    };

    carica();

    return () => {
      attivo = false;
    };
  }, [id, tipo]);

  if (caricamento) {
    return (
      <PageContainer>
        <p className="caricamento">Caricamento annuncio...</p>
      </PageContainer>
    );
  }

  if (errore || !annuncio) {
    return (
      <PageContainer>
        <button
          type="button"
          className="btn btn--sec"
          onClick={() => tornaIndietro(navigate, paginaIndietro)}
        >
          ← Indietro
        </button>
        <div className="vuoto">
          <p>{errore || "Questo annuncio non esiste o è stato eliminato."}</p>
        </div>
      </PageContainer>
    );
  }

  const esterno = Boolean(annuncio.sourceUrl);
  const ospite = annuncio.guest === true || !annuncio.ownerId;
  const mio = !ospite && !esterno && annuncio.ownerId === auth.currentUser.uid;
  const haFoto = annuncio.photos?.length > 0;

  return (
    <PageContainer>
      <button
        type="button"
        className="btn btn--sec btn--piccolo"
        onClick={() => tornaIndietro(navigate, paginaIndietro)}
      >
        ← Indietro
      </button>

      <div className={"dettaglio" + (haFoto ? "" : " dettaglio--senza-foto")}>
        {haFoto && <PhotoGallery photos={annuncio.photos} alt={annuncio.title} />}

        <div className="dettaglio__corpo">
          <StatoRiga a={annuncio} tipo={tipo} />
          <h1 className="titolo-pagina">{annuncio.title}</h1>

          <ListingInfo a={annuncio} tipo={tipo} />

          {!ospite && !esterno && (
            <div className="scheda proprietario">
              <h3>Affidabilità di chi pubblica</h3>
              <p>
                🚩 Segnalazioni ricevute: <strong>{segnalazioni}</strong>
              </p>
              <p>
                <ValutazioneSintetica userId={annuncio.ownerId} />
              </p>
            </div>
          )}

          <div className="card__azioni">
            {mio ? (
              <Link to="/annunci" className="btn btn--primario">
                ✏ Gestisci il tuo annuncio
              </Link>
            ) : (
              <AzioniAnnuncio
                annuncio={annuncio}
                tipo={tipo}
                salvato={favIds.has(annuncio.id)}
                onToggleSalva={() => toggle(annuncio, tipo)}
              />
            )}
          </div>
        </div>
      </div>

      <MappaAnnunci annunci={[annuncio]} tipo={tipo} singolo />

      {!ospite && !esterno && (
        <Recensioni userId={annuncio.ownerId} puoiRecensire={approvata} />
      )}

      {tipo === PROPERTIES && (
        <Suggerimenti referenti={[annuncio]} esclusi={[annuncio.id]} />
      )}
    </PageContainer>
  );
}

export default DettaglioAnnuncio;