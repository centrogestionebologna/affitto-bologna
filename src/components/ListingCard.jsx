import { useState } from "react";

import {
  PROPERTIES,
  ROOMMATES,
  chiSono,
  percorsoDettaglio,
  testoGenere,
  totaleMensile,
} from "../utils/helpers";

export function StatoRiga({ a, tipo }) {
  const attivo = a.status === "active";

  return (
    <div className="stato-riga">
      <strong className={attivo ? "stato stato--attivo" : "stato stato--off"}>
        {attivo ? "ATTIVO" : "NON DISPONIBILE"}
        {" | "}
        ID #{a.publicId}
        {a.verified && " | ✅ Verificato"}
        {a.guest && " | 👤 Ospite"}
      </strong>

      {tipo === ROOMMATES && (
        <span className="badge">
          {a.roommateType === "cerco" ? "🔎 Cerco posto letto" : "📢 Offro posto letto"}
        </span>
      )}

      {tipo === PROPERTIES && (
        <span className="badge">
          {a.roommateType === "cerco" ? "🔎 Cerco casa" : "📢 Offro casa"}
        </span>
      )}
    </div>
  );
}

// anteprima = true: solo tipologia, costi, posizione, genere (usata nelle card)
export function ListingInfo({ a, tipo, anteprima = false }) {
  const cerco =
    (tipo === ROOMMATES || tipo === PROPERTIES) &&
    a.roommateType === "cerco";
  const tipologie = a.propertyTypes?.length
    ? a.propertyTypes.join(", ")
    : a.propertyType;
  const nuovoCerco = cerco && Boolean(a.selfInfo);
  const righeChiSono = cerco ? chiSono(a) : [];

  const speseQuantificate = Number(a.expensesAmount) > 0;
  const prezzo = cerco ? (
    <p className="info__prezzo">
      <strong>Budget: € {a.monthlyPrice}/mese</strong>
    </p>
  ) : a.expensesExcluded === true ? (
    <p className="info__prezzo">
      € {a.monthlyPrice}/mese
      {speseQuantificate ? (
        <>
          {" "}+ € {a.expensesAmount} spese{" → "}
          <strong>Totale: € {totaleMensile(a)}/mese</strong>
        </>
      ) : (
        <> + spese escluse</>
      )}
    </p>
  ) : a.expensesExcluded === false ? (
    <p className="info__prezzo">
      <strong>€ {a.monthlyPrice}/mese (spese incluse)</strong>
    </p>
  ) : (
    <p className="info__prezzo">
      <strong>€ {a.monthlyPrice}/mese</strong>
    </p>
  );

  const posizione = (
    <p>
      📍 {a.zone || a.subzone || "Posizione non indicata"}
      {a.subzone && a.zone ? ` • ${a.subzone}` : ""}
    </p>
  );

  const genereTesto = testoGenere(a.genderPreference);
  const genere = genereTesto ? <p>{genereTesto}</p> : null;

  const dataTesto = a.availableFrom
    ? `${cerco ? "Cerco da" : "Disponibile dal"} ${a.availableFrom}`
    : "";
  const durataTesto = a.durationPreference
    ? a.durationPreference === "Indifferente"
      ? "Durata indifferente"
      : a.durationPreference
    : "";
  const quando = [dataTesto, durataTesto].filter(Boolean).join(" • ");

  const deposito = a.deposit > 0 && <p>🔒 Deposito cauzionale: € {a.deposit}</p>;

  if (anteprima) {
    return (
      <div className="info info--anteprima">
        <p>
          🏠 {cerco ? "Cerco" : "Tipologia"}: {tipologie}
        </p>
        {prezzo}
        {a.contactInApp && (
          <p className="info__contatto-app">💬 Contattabile in app</p>
        )}
        {deposito}
        {posizione}
        {genere}
      </div>
    );
  }

  return (
    <div className="info">
      <p>
        🏠 {cerco ? "Cerco" : "Tipologia"}: {tipologie}
      </p>

      <p className="info__desc">{a.description}</p>

      {prezzo}

      {a.contactInApp && (
        <p className="info__contatto-app">💬 Contattabile in app</p>
      )}

      {deposito}

      {quando && <p>📅 {quando}</p>}

      {posizione}

      {a.sourceUrl && (
        <p>
          🔗 Annuncio originale{a.sourceName ? `: ${a.sourceName}` : ""}
        </p>
      )}

      {genere}

      {nuovoCerco ? (
        righeChiSono.length > 0 && <p>🙋 Chi sono: {righeChiSono.join(" • ")}</p>
      ) : (
        <>
          {["Solo studenti", "Solo lavoratori", "Studenti e lavoratori"].includes(
            a.occupationPreference
          ) && (
            <p>
              {a.occupationPreference === "Solo studenti" && <>🎓 Solo studenti</>}
              {a.occupationPreference === "Solo lavoratori" && <>💼 Solo lavoratori</>}
              {a.occupationPreference === "Studenti e lavoratori" && (
                <>🎓💼 Studenti e lavoratori</>
              )}
            </p>
          )}

          {typeof a.petsAllowed === "boolean" && (
            <p>{a.petsAllowed ? "🐶 Animali ammessi" : "🚫 Animali non ammessi"}</p>
          )}

          {typeof a.smokersAllowed === "boolean" && (
            <p>{a.smokersAllowed ? "🚬 Fumatori ammessi" : "🚭 Non fumatori"}</p>
          )}
        </>
      )}
    </div>
  );
}

// children = pulsanti azione. Il click sulla card apre il dettaglio.
function ListingCard({ annuncio: a, tipo, compatta = false, children }) {
  const [aperto, setAperto] = useState(false);
  const apri = () => setAperto(true);
  const foto = a.photos?.[0];

  return (
    <>
    <article
      className={"card" + (compatta ? " card--compatta" : "")}
      onClick={apri}
      role="link"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target === e.currentTarget) apri();
      }}
    >
      <div className="card__riga">
        {foto && (
          <div className="card__foto">
            <img src={foto} alt={a.title} loading="lazy" />
            {a.photos.length > 1 && (
              <span className="card__conteggio">📷 {a.photos.length}</span>
            )}
          </div>
        )}

        <div className="card__corpo">
          {!compatta && <StatoRiga a={a} tipo={tipo} />}
          <h3 className="card__titolo">{a.title}</h3>
          <ListingInfo a={a} tipo={tipo} anteprima />
        </div>
      </div>

      {children && (
        <div className="card__azioni" onClick={(e) => e.stopPropagation()}>
          {children}
        </div>
      )}
    </article>

    {aperto && (
      <div
        className="annuncio-popup"
        role="dialog"
        aria-modal="true"
        onClick={() => setAperto(false)}
      >
        <div
          className="annuncio-popup__contenuto"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="annuncio-popup__chiudi"
            onClick={() => setAperto(false)}
            aria-label="Chiudi"
          >
            ✕
          </button>
          <iframe
            title={a.title || "Annuncio"}
            src={percorsoDettaglio(tipo, a.id)}
            className="annuncio-popup__iframe"
          />
        </div>
      </div>
    )}
    </>
  );
}

export default ListingCard;