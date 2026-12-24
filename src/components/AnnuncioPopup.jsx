import { percorsoDettaglio } from "../utils/helpers";

export default function AnnuncioPopup({ tipo, id, aperto, chiudi }) {
  if (!aperto || !id) return null;

  return (
    <div
      className="annuncio-popup"
      role="dialog"
      aria-modal="true"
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
        <iframe
          title="Annuncio"
          src={percorsoDettaglio(tipo, id)}
          className="annuncio-popup__iframe"
        />
      </div>
    </div>
  );
}
