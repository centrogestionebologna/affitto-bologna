import { useEffect, useRef, useState } from "react";
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
} from "firebase/firestore";

import { db } from "../firebase";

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
    text: "🏠 Camera singola 🩷 Solo ragazze\n📍 Irnerio • Via Irnerio\n💶 € 450/mese (spese incluse)",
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
    text: "🏠 Cerco posto letto 🩵 Solo ragazzi\n📍 Murri\n💶 Budget: € 400/mese",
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
    listingType: x.listingType || "properties",
    deleted: x.deleted === true,
    data: x.createdAt?.toDate ? x.createdAt.toDate() : new Date(),
  };
}

function AnteprimaChat({
  onAccedi,
  onOspite,
  caricamento = false,
  errore = "",
  nota = "",
  iscritti = null,
}) {
  const [messaggi, setMessaggi] = useState(null);
  const [fissati, setFissati] = useState([]);
  const [logoOk, setLogoOk] = useState(true);

  const listaRef = useRef(null);

  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, []);

  useEffect(() => {
    const annullaMessaggi = onSnapshot(
      query(
        collection(db, "chatMessages"),
        orderBy("createdAt", "desc"),
        limit(30)
      ),
      (snap) => setMessaggi(snap.docs.map(leggiMessaggio).reverse()),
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
    const el = listaRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messaggi]);

  const lista = messaggi && messaggi.length > 0 ? messaggi : DEMO;

  return (
    <div className="anteprima">
      <header className="topbar">
        <span className="brand">Affitto Bologna</span>
      </header>

      <div className="anteprima__chat">
        <div className="anteprima__contenuto" aria-hidden="true">
          {fissati.length > 0 && (
            <div className="chat-pin">
              <div className="chat-pin__contenuto">
                <span className="chat-pin__icona">📌</span>
                <span className="chat-pin__testi">
                  <strong className="chat-pin__autore">
                    {fissati[0].senderName}
                  </strong>
                  <span className="chat-pin__anteprima">{fissati[0].text}</span>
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

              if (m.deleted) {
                return (
                  <div className="chat__riga" key={m.id}>
                    {separatore}
                    <div className="msg msg--eliminato">
                      <span className="msg__testo msg__testo--eliminato">
                        questo messaggio è stato eliminato
                      </span>
                      <span className="msg__ora">{ora(m.data)}</span>
                    </div>
                  </div>
                );
              }

              if (m.type === "listing") {
                return (
                  <div className="chat__riga-annuncio" key={m.id}>
                    {separatore}
                    <div className="chat__annuncio">
                      <span className="chat__annuncio-tag">
                        {m.listingType === "roommateAds" ? "👥" : "🏠"}{" "}
                        {m.event === "reactivated"
                          ? "Di nuovo disponibile"
                          : "Nuovo annuncio"}
                      </span>
                      <span className="chat__annuncio-testo" style={{ whiteSpace: "pre-line" }}>
                        {m.text}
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
                    <span className="msg__testo">{m.text}</span>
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
            Accedi per leggere tutta la chat, cercare casa e coinquilini e
            pubblicare i tuoi annunci.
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

          <button
            type="button"
            className="gruppo-sheet__bottone"
            onClick={onAccedi}
            disabled={caricamento}
          >
            {caricamento ? "Accesso in corso..." : "Accedi o registrati con Google"}
          </button>

          {onOspite && (
            <button
              type="button"
              className="gruppo-sheet__bottone gruppo-sheet__bottone--ospite"
              onClick={onOspite}
              disabled={caricamento}
            >
              Entra in chat come ospite
            </button>
          )}

          <p className="gruppo-sheet__nota">
            Come ospite puoi leggere e scrivere, ma il tuo nome non sarà
            visibile.
          </p>
        </section>
      </div>
    </div>
  );
}

export default AnteprimaChat;