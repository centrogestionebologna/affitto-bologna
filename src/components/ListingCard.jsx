import { useState } from "react";

import AnnuncioPopup from "./AnnuncioPopup";

import {
  PROPERTIES,
  ROOMMATES,
  chiCercaDaPreferenze,
  chiSono,
  dataLeggibile,
  testoGenere,
  testoOpzione,
  testoPreferenzaGenere,
  totaleMensile,
  zoneAnnuncio,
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
  // Per chi cerca:
  // - se c'è il profilo "Chi sono" (annuncio scritto dal sito), mostra
  //   quel profilo e a parte la preferenza sui coinquilini;
  // - se manca (annunci importati), genere e occupazione descrivono
  //   la persona che cerca e vanno mostrati come "Chi cerca".
  const haProfiloChiSono =
    cerco && Boolean(a.selfInfo?.gender || a.selfInfo?.occupation);
  const righeChiCerca = cerco
    ? haProfiloChiSono
      ? chiSono(a)
      : chiCercaDaPreferenze(a)
    : [];
  const preferenzaGenereCerco =
    cerco && haProfiloChiSono
      ? testoPreferenzaGenere(a.genderPreference)
      : "";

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

  const zone = zoneAnnuncio(a).join(" • ");
  const posizione = (
    <p>
      📍 {zone || a.subzone || "Posizione non indicata"}
      {a.subzone && zone ? ` • ${a.subzone}` : ""}
    </p>
  );

  const genereTesto = cerco ? "" : testoGenere(a.genderPreference);
  const genere = genereTesto ? <p>{genereTesto}</p> : null;

  const dataTesto = a.availableFrom
    ? `${cerco ? "Cerco da" : "Disponibile dal"} ${dataLeggibile(a.availableFrom)}`
    : "";
  const durataTesto = testoOpzione(a.durationPreference);
  const quando = [dataTesto, durataTesto].filter(Boolean).join(" • ");

  const occupazioneTesto = testoOpzione(a.occupationPreference);
  const occupationPreferenceVisibile =
    occupazioneTesto === "Solo studenti" ? (
      <>🎓 Solo studenti</>
    ) : occupazioneTesto === "Solo lavoratori" ? (
      <>💼 Solo lavoratori</>
    ) : occupazioneTesto === "Studenti e lavoratori" ? (
      <>🎓💼 Studenti e lavoratori</>
    ) : (
      ""
    );

  const deposito = a.deposit > 0 && <p>🔒 Deposito cauzionale: € {a.deposit}</p>;
  const caparra =
    a.caparra > 0 && (
      <p>
        🤝 {cerco ? "Caparra disponibile" : "Caparra"}: € {a.caparra}
      </p>
    );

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
        {caparra}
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

      <p className="info__desc">
        {a.description}{" "}
        <span className="info__attendibilita">
          Verifica sempre l&apos;attendibilità dell&apos;annuncio e della
          persona contattata. Affitto Bologna non si assume alcuna
          responsabilità.
        </span>
      </p>

      {prezzo}

      {a.contactInApp && (
        <p className="info__contatto-app">💬 Contattabile in app</p>
      )}

      {deposito}

      {caparra}

      {quando && <p>📅 {quando}</p>}

      {posizione}

      {genere}

      {cerco ? (
        <>
          {righeChiCerca.length > 0 && (
            <p>🙋 Chi cerca: {righeChiCerca.join(" • ")}</p>
          )}

          {preferenzaGenereCerco && (
            <p>
              👥 {tipo === ROOMMATES ? "Coinquilini preferiti" : "Preferenza di genere"}:{" "}
              {preferenzaGenereCerco}
            </p>
          )}
        </>
      ) : (
        <>
          {occupationPreferenceVisibile && (
            <p>{occupationPreferenceVisibile}</p>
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
// onApri (facoltativo) sostituisce l'apertura del popup, per esempio dentro
// un altro popup.
function ListingCard({ annuncio: a, tipo, compatta = false, children, onApri }) {
  const [aperto, setAperto] = useState(false);
  const apri = () => (onApri ? onApri(a) : setAperto(true));
  const foto = a.foto || a.photos?.[0] || "";
  const fotoN = Number(a.fotoN) || a.photos?.length || 0;

  return (
    <>
    <article
      className={
        "card" +
        (compatta ? " card--compatta" : "") +
        (tipo === ROOMMATES ? " card--coinq" : " card--casa")
      }
      onClick={apri}
      role="link"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target === e.currentTarget) apri();
      }}
    >
      <div className="card__riga">
        <div className={"card__foto" + (foto ? "" : " card__foto--vuota")}>
          {foto ? (
            <img src={foto} alt={a.title} loading="lazy" />
          ) : (
            <span className="card__foto-icona" aria-hidden="true">
              {tipo === ROOMMATES ? "🛏️" : "🏡"}
            </span>
          )}
          {fotoN > 1 && (
            <span className="card__conteggio">📷 {fotoN}</span>
          )}
        </div>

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

    {!onApri && (
      <AnnuncioPopup
        tipo={tipo}
        id={a.id}
        aperto={aperto}
        chiudi={() => setAperto(false)}
      />
    )}
    </>
  );
}

export default ListingCard;