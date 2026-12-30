import { useEffect, useMemo, useState } from "react";
import { arrayUnion, doc, getDoc, updateDoc } from "firebase/firestore";

import { auth, db } from "../firebase";
import {
  ANNUNCI_PER_REEL,
  MASSIMO_SLIDE_REEL,
  caricaTuttiAnnunci,
  costruisciCaroselli,
  costruisciReels,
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
  const reels = useMemo(
    () => costruisciReels(annunci || [], usati),
    [annunci, usati]
  );
  const tutti = useMemo(() => [...caroselli, ...reels], [caroselli, reels]);

  useEffect(() => {
    let attivo = true;

    if (!tutti.length) return undefined;

    (async () => {
      try {
        for (const carosello of tutti) {
          for (let i = 0; i < carosello.slides.length; i += 1) {
            const slide = carosello.slides[i];
            const chiave = `${carosello.id}:${i}`;
            const immagine = await generaAnteprima(
              slide,
              slide.formato === "reel" ? 240 : 420
            );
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
  }, [tutti]);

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

  const listaImmagini = (lista) => (
    <div className="instagram__lista">
      {lista.map((carosello) => {
        const reel = carosello.formato === "reel";
        return (
          <div
            className={"scheda carosello" + (reel ? " carosello--reel" : "")}
            key={carosello.id}
          >
            <div className="carosello__testa">
              <div>
                <h3>{carosello.etichetta}</h3>
                <p className="tenue">
                  {carosello.totaleAnnunci} annunci · {carosello.slides.length}{" "}
                  {carosello.slides.length === 1 ? "immagine" : "immagini"}{" "}
                  {reel ? "verticali 1080×1920 px" : "1080×1080 px"}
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
                  : reel
                    ? "⬇ Scarica reel"
                    : "⬇ Scarica carosello"}
              </button>
            </div>

            <div className="carosello__slide-lista">
              {carosello.slides.map((slide, i) => {
                const chiave = `${carosello.id}:${i}`;
                return (
                  <figure
                    className={
                      "carosello__slide" +
                      (reel ? " carosello__slide--reel" : "")
                    }
                    key={chiave}
                  >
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
        );
      })}
    </div>
  );

  const nessuno = (parola) => (
    <p className="tenue">
      {usati.length > 0
        ? `Tutti gli annunci attivi sono già stati usati nei ${parola}.`
        : `Nessun annuncio attivo da trasformare in ${parola}.`}
    </p>
  );

  return (
    <div className="instagram">
      <p className="tenue instagram__nota">
        ℹ️ Gli annunci presenti nelle immagini scaricate (caroselli e reel)
        vengono segnati come usati e non compaiono più nelle immagini
        successive.
      </p>

      {usati.length > 0 && (
        <p className="tenue">
          🚫 {usati.length}{" "}
          {usati.length === 1
            ? "annuncio già usato escluso"
            : "annunci già usati esclusi"}.
        </p>
      )}

      {errore && <p className="alert alert--errore">{errore}</p>}

      <section className="instagram__sezione">
        <h2 className="sezione__titolo">🖼️ Caroselli · immagini quadrate</h2>
        {caroselli.length ? listaImmagini(caroselli) : nessuno("caroselli")}
      </section>

      <section className="instagram__sezione">
        <h2 className="sezione__titolo">🎬 Reel Instagram · immagini verticali</h2>
        <p className="tenue">
          Immagini verticali di 1080×1920 px, nel formato 9:16 dei reel
          Instagram. Ogni immagine contiene fino a {ANNUNCI_PER_REEL} annunci;
          ogni reel arriva a {MASSIMO_SLIDE_REEL} immagini.
        </p>
        {reels.length ? listaImmagini(reels) : nessuno("reel")}
      </section>
    </div>
  );
}

export default CaroselliInstagram;
