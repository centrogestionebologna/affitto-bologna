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
import { caricaAnnunci } from "../services/annunciCache";
import { PROPERTIES, offertaSenzaPosizione } from "../utils/helpers";
import { tornaIndietro } from "../utils/navigazione";

function Contenitore({ dentroPopup, children }) {
  if (dentroPopup) {
    return <div className="annuncio-popup__dettaglio">{children}</div>;
  }
  return <PageContainer>{children}</PageContainer>;
}

// tipo: "properties" | "roommateAds"
// dentroPopup: mostra solo il contenuto del dettaglio, senza la cornice
// della pagina (usato dal popup degli annunci).
function DettaglioAnnuncio({
  tipo = PROPERTIES,
  id: idProp,
  dentroPopup = false,
  onChiudi,
  onApriAnnuncio,
}) {
  const { id: idPagina } = useParams();
  const id = idProp ?? idPagina;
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
    const utente = auth.currentUser;

    const carica = async () => {
      try {
        // L'annuncio arriva dalla cache del Worker: nessuna lettura Firestore
        // per gli ospiti e una sola lettura singola solo come ripiego.
        const cache = await caricaAnnunci();
        const lista = tipo === PROPERTIES ? cache.properties : cache.roommateAds;
        let dati = lista.find((a) => a.id === id) || null;

        if (!dati && utente) {
          const snap = await getDoc(doc(db, tipo, id));
          if (snap.exists()) dati = { id: snap.id, ...snap.data() };
        }

        if (!attivo) return;

        if (dati && offertaSenzaPosizione(dati)) {
          setAnnuncio(null);
          setErrore("Questo annuncio non indica una posizione.");
          return;
        }

        setErrore("");

        if (!dati) {
          setAnnuncio(null);
          return;
        }

        setAnnuncio(dati);

        if (utente) {
          try {
            const [proprietario, richiesta] = await Promise.all([
              dati.ownerId ? getDoc(doc(db, "users", dati.ownerId)) : Promise.resolve(null),
              getDoc(doc(db, "contactRequests", `${utente.uid}_${dati.id}`)),
            ]);
            if (!attivo) return;
            setSegnalazioni(proprietario?.data()?.reportsCount || 0);
            setApprovata(richiesta.exists() && richiesta.data().status === "approved");
          } catch (error) {
            console.error(error);
          }
        } else {
          setSegnalazioni(0);
          setApprovata(false);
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
      <Contenitore dentroPopup={dentroPopup}>
        <p className="caricamento">Caricamento annuncio...</p>
      </Contenitore>
    );
  }

  if (errore || !annuncio) {
    return (
      <Contenitore dentroPopup={dentroPopup}>
        {!dentroPopup && (
          <button
            type="button"
            className="btn btn--sec"
            onClick={() => tornaIndietro(navigate, paginaIndietro)}
          >
            ← Indietro
          </button>
        )}
        <div className="vuoto">
          <p>{errore || "Questo annuncio non esiste o è stato eliminato."}</p>
        </div>
      </Contenitore>
    );
  }

  const utente = auth.currentUser;
  const esterno = Boolean(annuncio.sourceUrl);
  const ospite = annuncio.guest === true || !annuncio.ownerId;
  const mio = Boolean(utente) && !ospite && !esterno && annuncio.ownerId === utente.uid;
  const haFoto = annuncio.photos?.length > 0;

  return (
    <Contenitore dentroPopup={dentroPopup}>
      {!dentroPopup && (
        <button
          type="button"
          className="btn btn--sec btn--piccolo"
          onClick={() => tornaIndietro(navigate, paginaIndietro)}
        >
          ← Indietro
        </button>
      )}

      <div className={"dettaglio" + (haFoto ? "" : " dettaglio--senza-foto")}>
        {haFoto && <PhotoGallery photos={annuncio.photos} alt={annuncio.title} />}

        <div className="dettaglio__corpo">
          <StatoRiga a={annuncio} tipo={tipo} />
          <h1 className="titolo-pagina">{annuncio.title}</h1>

          <ListingInfo a={annuncio} tipo={tipo} />

          {utente && !ospite && !esterno && (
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
              <Link
                to="/annunci"
                className="btn btn--primario"
                onClick={dentroPopup ? onChiudi : undefined}
              >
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

      {utente && !ospite && !esterno && (
        <Recensioni userId={annuncio.ownerId} puoiRecensire={approvata} />
      )}

      {tipo === PROPERTIES && (
        <Suggerimenti
          referenti={[annuncio]}
          esclusi={[annuncio.id]}
          onApri={
            dentroPopup && onApriAnnuncio
              ? (suggerito) => onApriAnnuncio(PROPERTIES, suggerito.id)
              : undefined
          }
        />
      )}
    </Contenitore>
  );
}

export default DettaglioAnnuncio;