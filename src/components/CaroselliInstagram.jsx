import { useEffect, useMemo, useState } from "react";
import { arrayUnion, doc, getDoc, updateDoc } from "firebase/firestore";

import { auth, db } from "../firebase";
import {
  caricaTuttiAnnunci,
  costruisciCaroselli,
  esportaSlidePng,
  generaAnteprima,
  nomeFileSlide,
} from "../services/instagram";

const ATTESA_DOWNLOAD_MS = 250;
const PREFISSO_USATI = "affitto_instagram_usati_";

function leggiUsatiLocali(uid) {
  try {
    const salvati = JSON.parse(
      localStorage.getItem(PREFISSO_USATI + (uid || "locale")) || "[]"
    );
    return Array.isArray(salvati)
      ? salvati.filter((x) => typeof x === "string")
      : [];
  } catch {
    return [];
  }
}

function salvaUsatiLocali(uid, chiavi) {
  try {
    localStorage.setItem(
      PREFISSO_USATI + (uid || "locale"),
      JSON.stringify(chiavi)
    );
  } catch {
    // Se lo spazio locale non è disponibile, restano salvati su Firestore.
  }
}

function scaricaBlob(blob, nome) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = nome;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// Caroselli Instagram pronti da scaricare. Se non riceve gli annunci,
// li carica da solo (usato nella dashboard admin).
function CaroselliInstagram({ annunci: annunciProp }) {
  const [annunciCaricati, setAnnunciCaricati] = useState(null);
  const [errore, setErrore] = useState("");
  const [anteprime, setAnteprime] = useState({});
  const [inDownload, setInDownload] = useState("");
  const [usati, setUsati] = useState([]);
  const [usatiCaricati, setUsatiCaricati] = useState(false);

  const annunci = annunciProp || annunciCaricati;
  const caricamento = !annunci || !usatiCaricati;

  useEffect(() => {
    if (annunciProp) return undefined;

    let attivo = true;

    caricaTuttiAnnunci()
      .then((lista) => {
        if (!attivo) return;
        setAnnunciCaricati(lista);
        setErrore("");
      })
      .catch((error) => {
        console.error(error);
        if (attivo) setErrore("Impossibile caricare gli annunci per i caroselli.");
      });

    return () => {
      attivo = false;
    };
  }, [annunciProp]);

  // Gli annunci già usati sono salvati sul profilo (per ritrovarli anche
  // da un altro dispositivo) e in locale come copia veloce.
  useEffect(() => {
    let attivo = true;
    const utente = auth.currentUser;

    if (!utente) {
      setUsatiCaricati(true);
      return undefined;
    }

    const locali = leggiUsatiLocali(utente.uid);
    setUsati(locali);

    (async () => {
      try {
        const snap = await getDoc(doc(db, "users", utente.uid));
        const remoti =
          snap.exists() && Array.isArray(snap.data().instagramUsati)
            ? snap.data().instagramUsati.filter((x) => typeof x === "string")
            : [];
        const uniti = [...new Set([...locali, ...remoti])];
        salvaUsatiLocali(utente.uid, uniti);
        if (attivo) setUsati(uniti);
      } catch (error) {
        console.warn("Annunci già usati non letti da Firestore:", error);
      } finally {
        if (attivo) setUsatiCaricati(true);
      }
    })();

    return () => {
      attivo = false;
    };
  }, []);

  const segnaUsati = async (chiavi) => {
    const pulite = chiavi.filter(Boolean);
    if (!pulite.length) return;

    const nuove = [...new Set([...usati, ...pulite])];
    setUsati(nuove);

    const utente = auth.currentUser;
    if (!utente) return;

    salvaUsatiLocali(utente.uid, nuove);
    try {
      await updateDoc(doc(db, "users", utente.uid), {
        instagramUsati: arrayUnion(...pulite),
      });
    } catch (error) {
      console.warn("Annunci già usati non salvati su Firestore:", error);
    }
  };

  const caroselli = useMemo(
    () => costruisciCaroselli(annunci || [], usati),
    [annunci, usati]
  );

  useEffect(() => {
    let attivo = true;

    if (!caroselli.length) return undefined;

    (async () => {
      try {
        for (const carosello of caroselli) {
          for (let i = 0; i < carosello.slides.length; i += 1) {
            const chiave = `${carosello.id}:${i}`;
            const immagine = await generaAnteprima(carosello.slides[i]);
            if (!attivo) return;
            setAnteprime((precedenti) => ({ ...precedenti, [chiave]: immagine }));
          }
        }
      } catch (error) {
        console.error(error);
      }
    })();

    return () => {
      attivo = false;
    };
  }, [caroselli]);

  const scarica = async (carosello, indici) => {
    if (inDownload) return;
    setInDownload(carosello.id);
    const usatiDaSegnare = [];

    try {
      for (const i of indici) {
        const slide = carosello.slides[i];
        if (!slide) continue;
        const blob = await esportaSlidePng(slide);
        if (!blob) continue;

        scaricaBlob(blob, nomeFileSlide(carosello, i));
        for (const annuncio of slide.annunci || []) {
          if (annuncio.chiave) usatiDaSegnare.push(annuncio.chiave);
        }
        await new Promise((r) => setTimeout(r, ATTESA_DOWNLOAD_MS));
      }

      if (usatiDaSegnare.length) await segnaUsati(usatiDaSegnare);
      setErrore("");
    } catch (error) {
      console.error(error);
      setErrore("Download non riuscito. Riprova.");
    } finally {
      setInDownload("");
    }
  };

  if (caricamento) return <p className="caricamento">Caricamento annunci...</p>;

  return (
    <div className="instagram">
      <p className="tenue instagram__nota">
        ℹ️ Gli annunci presenti nei caroselli scaricati vengono segnati come
        usati e non compaiono più nei caroselli successivi.
      </p>

      {usati.length > 0 && (
        <p className="tenue">
          🚫 {usati.length}{" "}
          {usati.length === 1 ? "annuncio già usato escluso" : "annunci già usati esclusi"}.
        </p>
      )}

      {errore && <p className="alert alert--errore">{errore}</p>}

      {!caroselli.length && (
        <p className="tenue">
          {usati.length > 0
            ? "Tutti gli annunci attivi sono già stati usati nei caroselli."
            : "Nessun annuncio attivo da trasformare in caroselli."}
        </p>
      )}

      {caroselli.map((carosello) => (
        <div className="scheda carosello" key={carosello.id}>
          <div className="carosello__testa">
            <div>
              <h3>{carosello.etichetta}</h3>
              <p className="tenue">
                {carosello.totaleAnnunci} annunci · {carosello.slides.length}{" "}
                immagini 1080×1080 px
              </p>
            </div>
            <button
              type="button"
              className="btn btn--primario btn--piccolo"
              onClick={() =>
                scarica(
                  carosello,
                  carosello.slides.map((_, i) => i)
                )
              }
              disabled={Boolean(inDownload)}
            >
              {inDownload === carosello.id
                ? "Download in corso..."
                : "⬇ Scarica carosello"}
            </button>
          </div>

          <div className="carosello__slide-lista">
            {carosello.slides.map((slide, i) => {
              const chiave = `${carosello.id}:${i}`;
              return (
                <figure className="carosello__slide" key={chiave}>
                  {anteprime[chiave] ? (
                    <img
                      src={anteprime[chiave]}
                      alt={`${carosello.etichetta}, immagine ${i + 1}`}
                    />
                  ) : (
                    <div className="carosello__slide-vuota">…</div>
                  )}
                  <figcaption>
                    <span>
                      {i + 1}/{carosello.slides.length}
                    </span>
                    <button
                      type="button"
                      className="btn btn--sec btn--piccolo"
                      onClick={() => scarica(carosello, [i])}
                      disabled={Boolean(inDownload)}
                    >
                      ⬇ PNG
                    </button>
                  </figcaption>
                </figure>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

export default CaroselliInstagram;
