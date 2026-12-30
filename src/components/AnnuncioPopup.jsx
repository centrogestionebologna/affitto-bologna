import { lazy, Suspense, useEffect, useRef, useState } from "react";

// Il dettaglio arriva solo quando si apre un annuncio: alleggerisce le pagine.
const DettaglioAnnuncio = lazy(() => import("../pages/DettaglioAnnuncio"));

function PopupInterno({ tipo, id, chiudi }) {
  const [corrente, setCorrente] = useState({ tipo, id });
  const scorriRef = useRef(null);

  useEffect(() => {
    const suTasto = (evento) => {
      if (evento.key === "Escape") chiudi();
    };
    window.addEventListener("keydown", suTasto);
    return () => window.removeEventListener("keydown", suTasto);
  }, [chiudi]);

  const apriAnnuncio = (nuovoTipo, nuovoId) => {
    setCorrente({ tipo: nuovoTipo, id: nuovoId });
    if (scorriRef.current) scorriRef.current.scrollTop = 0;
  };

  return (
    <div
      className="annuncio-popup"
      role="dialog"
      aria-modal="true"
      aria-label="Dettaglio annuncio"
      onClick={chiudi}
    >
      <div
        className="annuncio-popup__contenuto"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="annuncio-popup__chiudi"
          onClick={chiudi}
          aria-label="Chiudi"
        >
          ✕
        </button>
        <div className="annuncio-popup__scorri" ref={scorriRef}>
          <Suspense
            fallback={<p className="caricamento">Caricamento annuncio...</p>}
          >
            <DettaglioAnnuncio
              tipo={corrente.tipo}
              id={corrente.id}
              dentroPopup
              onChiudi={chiudi}
              onApriAnnuncio={apriAnnuncio}
            />
          </Suspense>
        </div>
      </div>
    </div>
  );
}

// Il contenuto del dettaglio viene mostrato direttamente nel popup, senza
// iframe e senza ricaricare intestazione, chat e menu del sito.
export default function AnnuncioPopup({ tipo, id, aperto, chiudi }) {
  if (!aperto || !id) return null;

  return (
    <PopupInterno key={`${tipo}-${id}`} tipo={tipo} id={id} chiudi={chiudi} />
  );
}
