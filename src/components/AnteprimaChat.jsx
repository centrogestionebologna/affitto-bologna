import { useEffect, useRef, useState } from "react";
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
} from "firebase/firestore";

import { auth, db } from "../firebase";
import { caricaAnnunci } from "../services/annunciCache";
import {
  corpoAnnuncioChat,
  etichettaAnnuncioChat,
  messaggioAnnuncio,
  testoAnnuncioChat,
} from "../utils/helpers";
import { SPOTTED_CHAT_URL } from "../utils/chatBridge";

const COLORI = ["#1f7a8c", "#7b4fa3", "#2d7d46", "#b0356a", "#3a5fb0", "#a0701a"];

const coloreNome = (uid = "") => {
  let h = 0;
  for (let i = 0; i < uid.length; i += 1) h = (h * 31 + uid.charCodeAt(i)) >>> 0;
  return COLORI[h % COLORI.length];
};

const ora = (d) =>
  d.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });

function etichettaGiorno(d) {
  const oggi = new Date();
  const ieri = new Date();
  ieri.setDate(oggi.getDate() - 1);
  if (d.toDateString() === oggi.toDateString()) return "Oggi";
  if (d.toDateString() === ieri.toDateString()) return "Ieri";
  return d.toLocaleDateString("it-IT", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

// Messaggi di esempio, usati solo se la chat reale non è leggibile o è vuota
const ADESSO = new Date();
const DEMO = [
  {
    id: "demo-1",
    type: "user",
    text: "Ciao a tutti! C'è ancora la stanza in zona Bolognina?",
    senderName: "Giulia R.",
    senderId: "demo-1",
    data: ADESSO,
  },
  {
    id: "demo-2",
    type: "listing",
    event: "new",
    listingType: "properties",
    text: "🏠 Offerta casa: Camera singola 🩷 Solo ragazze\n📍 Irnerio • Via Irnerio\n💶 € 450/mese (spese incluse)",
    data: ADESSO,
  },
  {
    id: "demo-3",
    type: "user",
    text: "Sì, è libera da novembre. Ti scrivo in privato!",
    senderName: "Marco T.",
    senderId: "demo-2",
    data: ADESSO,
  },
  {
    id: "demo-4",
    type: "listing",
    event: "reactivated",
    listingType: "roommateAds",
    text: "🔎 Ricerca posto coinquilino/a 🩵 Solo ragazzi\n📍 Murri\n💶 Budget: € 400/mese",
    data: ADESSO,
  },
];

function leggiMessaggio(documento) {
  const x = documento.data({ serverTimestamps: "estimate" });
  return {
    id: documento.id,
    type: x.type || "user",
    text: x.text || "",
    senderName: x.senderName || "Utente",
    senderId: x.senderId || "",
    guest: x.guest === true || !x.senderId,
    senderRole: x.senderRole || "user",
    event: x.event || "new",
    listingId: x.listingId || "",
    listingType: x.listingType || "properties",
    listingTitle: x.listingTitle || "",
    origin: x.origin || "",
    photo: x.photo || "",
    deleted: x.deleted === true,
    data: x.createdAt?.toDate ? x.createdAt.toDate() : new Date(),
  };
}

function AnteprimaChat({
  onAccedi,
  onAccediEmail,
  onOspite,
  caricamento = false,
  errore = "",
  nota = "",
  iscritti = null,
}) {
  const [messaggi, setMessaggi] = useState(null);
  const [fissati, setFissati] = useState([]);
  const [logoOk, setLogoOk] = useState(true);
  const [catalogo, setCatalogo] = useState([]);
  const [mostraEmail, setMostraEmail] = useState(false);
  const [registrati, setRegistrati] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [erroreLocale, setErroreLocale] = useState("");

  const listaRef = useRef(null);

  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, []);

  useEffect(() => {
    // La chat è solo per gli utenti registrati: agli ospiti l'anteprima
    // mostra soltanto messaggi di esempio.
    if (!auth.currentUser) return undefined;

    const annullaMessaggi = onSnapshot(
      query(
        collection(db, "chatMessages"),
        orderBy("createdAt", "desc"),
        limit(12)
      ),
      (snap) =>
        setMessaggi(
          snap.docs
            .map(leggiMessaggio)
            .filter((m) => !m.deleted)
            .reverse()
        ),
      (error) => {
        console.error("Anteprima chat non disponibile:", error);
        setMessaggi([]);
      }
    );

    const annullaFissati = onSnapshot(
      query(
        collection(db, "chatPins"),
        orderBy("pinnedAt", "desc"),
        limit(5)
      ),
      (snap) =>
        setFissati(
          snap.docs.map((d) => ({
            id: d.id,
            senderName: d.data().senderName || "Utente",
            text: d.data().text || "Messaggio fissato",
            listingId: d.data().listingId || "",
            listingType: d.data().listingType || "",
          }))
        ),
      (error) => console.error("Messaggi fissati non disponibili:", error)
    );

    return () => {
      annullaMessaggi();
      annullaFissati();
    };
  }, []);

  useEffect(() => {
    let attivo = true;
    caricaAnnunci()
      .then((dati) => {
        if (attivo) setCatalogo([...dati.properties, ...dati.roommateAds]);
      })
      .catch(() => {});
    return () => {
      attivo = false;
    };
  }, []);

  useEffect(() => {
    const el = listaRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messaggi]);

  const inviaEmail = async (e) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setErroreLocale("Inserisci email e password.");
      return;
    }
    setErroreLocale("");
    if (onAccediEmail) {
      await onAccediEmail(email.trim().toLowerCase(), password, registrati);
    }
  };

  const lista = messaggi && messaggi.length > 0 ? messaggi : DEMO;
  const fissato = fissati[0];
  const fissatoAnnuncio = Boolean(fissato?.listingId && fissato?.listingType);
  const testoFissato = fissato
    ? fissatoAnnuncio
      ? testoAnnuncioChat(
          {
            listingId: fissato.listingId,
            listingType: fissato.listingType,
            listingTitle: "",
            text: fissato.text,
          },
          catalogo
        )
      : fissato.text
    : "";

  return (
    <div className="anteprima">
      <header className="topbar">
        <span className="brand">
          <img src="/logo.png" alt="" className="brand__logo" />
          <span>Affitto Bologna</span>
        </span>
      </header>

      <div className="anteprima__chat">
        <div className="anteprima__contenuto" aria-hidden="true">
          {fissato && (
            <div className="chat-pin">
              <div className="chat-pin__contenuto">
                <span className="chat-pin__icona">📌</span>
                <span className="chat-pin__testi">
                  <strong className="chat-pin__autore">
                    {fissatoAnnuncio ? "📢 Annuncio" : fissato.senderName}
                  </strong>
                  <span className="chat-pin__anteprima">{testoFissato}</span>
                </span>
              </div>
            </div>
          )}

          <div className="chat__lista" ref={listaRef}>
            {lista.map((m, indice) => {
              const precedente = lista[indice - 1];
              const separatore =
                !precedente ||
                precedente.data.toDateString() !== m.data.toDateString() ? (
                  <div className="chat__giorno" key={`g-${m.id}`}>
                    {etichettaGiorno(m.data)}
                  </div>
                ) : null;

              if (messaggioAnnuncio(m)) {
                return (
                  <div className="chat__riga-annuncio" key={m.id}>
                    {separatore}
                    <div className="chat__annuncio">
                      <span className="chat__annuncio-tag">
                        {m.listingType === "roommateAds" ? "👥" : "🏠"}{" "}
                        {etichettaAnnuncioChat(m, catalogo)}
                        {m.event === "reactivated"
                          ? " · Di nuovo disponibile"
                          : ""}
                      </span>
                      <span className="chat__annuncio-testo" style={{ whiteSpace: "pre-line" }}>
                        {corpoAnnuncioChat(m, catalogo)}
                      </span>
                      <time>{ora(m.data)}</time>
                    </div>
                  </div>
                );
              }

              return (
                <div className="chat__riga" key={m.id}>
                  {separatore}
                  <div className="msg">
                    {m.guest ? (
                      <span className="msg__ospite">Ospite</span>
                    ) : (
                      <span
                        className={
                          "msg__nome" +
                          (m.senderRole === "admin" ? " msg__nome--admin" : "")
                        }
                        style={
                          m.senderRole === "admin"
                            ? undefined
                            : { color: coloreNome(m.senderId) }
                        }
                      >
                        {m.senderName}
                        {m.senderRole === "admin" && (
                          <span className="msg__admin">Admin</span>
                        )}
                      </span>
                    )}
                    {m.photo && (
                      <img
                        className="msg__foto"
                        src={m.photo}
                        alt="Foto condivisa"
                        loading="lazy"
                      />
                    )}
                    {(!m.photo || m.text !== "📷 Foto") && (
                      <span className="msg__testo">{m.text}</span>
                    )}
                    {m.origin === "spotted" && (
                      <a
                        className="msg__contatta"
                        href={SPOTTED_CHAT_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        CONTATTA
                      </a>
                    )}
                    <span className="msg__ora">{ora(m.data)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="anteprima__velo" />

        <section className="gruppo-sheet" aria-label="Accesso alla community">
          <div className="gruppo-sheet__intestazione">
            <div className="gruppo-sheet__logo">
              {logoOk ? (
                <img
                  src="/logo.png"
                  alt="Affitto Bologna"
                  onError={() => setLogoOk(false)}
                />
              ) : (
                <span aria-hidden="true">🏠</span>
              )}
            </div>

            <div className="gruppo-sheet__testi">
              <h2 className="gruppo-sheet__titolo">AFFITTO BOLOGNA</h2>
              <p className="gruppo-sheet__sotto">
                Community di studenti e lavoratori · Bologna
              </p>
            </div>
          </div>

          <p className="gruppo-sheet__info">
            Accedi per contattare, salvare i preferiti, pubblicare annunci e
            usare la chat. Come ospite puoi vedere case e coinquilini.
          </p>

          {typeof iscritti === "number" && (
            <p className="gruppo-sheet__iscritti">
              👥 {iscritti.toLocaleString("it-IT")}{" "}
              {iscritti === 1 ? "iscritto" : "iscritti"} alla community
            </p>
          )}

          {nota && (
            <p className="gruppo-sheet__nota gruppo-sheet__nota--evidenza" role="status">
              {nota}
            </p>
          )}

          {errore && (
            <p className="gruppo-sheet__errore" role="alert">
              {errore}
            </p>
          )}

          {!mostraEmail ? (
            <>
              <button
                type="button"
                className="gruppo-sheet__bottone"
                onClick={onAccedi}
                disabled={caricamento}
              >
                {caricamento ? "Accesso in corso..." : "Accedi con Google"}
              </button>

              <button
                type="button"
                className="gruppo-sheet__bottone gruppo-sheet__bottone--secondario"
                onClick={() => {
                  setMostraEmail(true);
                  setErroreLocale("");
                }}
                disabled={caricamento}
              >
                ✉ Accedi con email
              </button>
            </>
          ) : (
            <form className="gruppo-sheet__email" onSubmit={inviaEmail}>
              <label htmlFor="login-email">Email</label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nome@esempio.it"
              />

              <label htmlFor="login-password">Password</label>
              <input
                id="login-password"
                type="password"
                autoComplete={registrati ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={registrati ? "Almeno 6 caratteri" : "La tua password"}
              />

              {erroreLocale && (
                <p className="gruppo-sheet__errore" role="alert">
                  {erroreLocale}
                </p>
              )}

              <button
                type="submit"
                className="gruppo-sheet__bottone"
                disabled={caricamento}
              >
                {caricamento
                  ? "Accesso in corso..."
                  : registrati
                    ? "Crea account con email"
                    : "Accedi con email"}
              </button>

              <div className="gruppo-sheet__riga-link">
                <button
                  type="button"
                  className="gruppo-sheet__link"
                  onClick={() => {
                    setRegistrati((valore) => !valore);
                    setErroreLocale("");
                  }}
                >
                  {registrati
                    ? "Hai già un account? Accedi"
                    : "Non hai un account? Registrati"}
                </button>
                <button
                  type="button"
                  className="gruppo-sheet__link"
                  onClick={() => {
                    setMostraEmail(false);
                    setErroreLocale("");
                  }}
                >
                  ← Tutte le opzioni
                </button>
              </div>
            </form>
          )}

          {errore && !mostraEmail && (
            <p className="gruppo-sheet__errore" role="alert">
              {errore}
            </p>
          )}

          {onOspite && (
            <div className="gruppo-sheet__ospite">
              <p className="gruppo-sheet__ospite-titolo">
                <span aria-hidden="true">👀</span> Esplora senza account
              </p>
              <div className="gruppo-sheet__scelte">
                <button
                  type="button"
                  className="gruppo-sheet__scelta gruppo-sheet__scelta--casa"
                  onClick={() => onOspite("/casa")}
                  disabled={caricamento}
                >
                  <span className="gruppo-sheet__scelta-icona" aria-hidden="true">
                    🏠
                  </span>
                  <span className="gruppo-sheet__scelta-testi">
                    <strong>Case e appartamenti</strong>
                    <small>Appartamenti, camere singole e doppie</small>
                  </span>
                  <span className="gruppo-sheet__scelta-freccia" aria-hidden="true">
                    →
                  </span>
                </button>

                <button
                  type="button"
                  className="gruppo-sheet__scelta gruppo-sheet__scelta--coinq"
                  onClick={() => onOspite("/coinquilini")}
                  disabled={caricamento}
                >
                  <span className="gruppo-sheet__scelta-icona" aria-hidden="true">
                    👥
                  </span>
                  <span className="gruppo-sheet__scelta-testi">
                    <strong>Coinquilini e posti letto</strong>
                    <small>Posti letto e chi cerca compagni di casa</small>
                  </span>
                  <span className="gruppo-sheet__scelta-freccia" aria-hidden="true">
                    →
                  </span>
                </button>
              </div>
              <p className="gruppo-sheet__nota">
                Puoi vedere entrambe le sezioni. Per contattare, salvare i
                preferiti e scrivere in chat serve un account.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default AnteprimaChat;