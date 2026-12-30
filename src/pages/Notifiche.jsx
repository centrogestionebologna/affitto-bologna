import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";

import { auth, db } from "../firebase";
import PageContainer from "../components/PageContainer";
import ComunicazioniServizio from "../components/ComunicazioniServizio";
import ImpostazioniNotifiche from "../components/ImpostazioniNotifiche";
import {
  salvaAnnuncioWorker,
  segnaCacheDaRicaricare,
} from "../services/annunciCache";
import { eliminaAnnuncioConChat } from "../services/sincronia";
import { inviaNotificaAdmin } from "../services/notificheAdmin";
import { percorsoDettaglio, secondi } from "../utils/helpers";

const ICONE = {
  contact: "📨",
  favorite: "❤️",
  edit: "✏️",
  service: "📢",
  renew: "⏳",
};

const iconaNotifica = (notifica) => {
  if (notifica.type === "decision") {
    if (notifica.decision === "rejected") return "❌";
    if (notifica.decision === "approved") return "✅";

    // Compatibilità con le vecchie notifiche,
    // create prima dell'aggiunta del campo "decision".
    const messaggio = String(notifica.message || "").toLowerCase();

    if (
      messaggio.includes("non è stata accettata") ||
      messaggio.includes("rifiutata")
    ) {
      return "❌";
    }

    return "✅";
  }

  return ICONE[notifica.type] || "🔔";
};

function Notifiche() {
  const navigate = useNavigate();
  const [notifiche, setNotifiche] = useState([]);
  const [caricamento, setCaricamento] = useState(true);
  const [errore, setErrore] = useState("");
  const [esito, setEsito] = useState("");
  const [occupata, setOccupata] = useState("");

  useEffect(() => {
    const q = query(
      collection(db, "notifications"),
      where("userId", "==", auth.currentUser.uid)
    );

    return onSnapshot(
      q,
      (snap) => {
        // Il centro notifiche utente mostra solo le notifiche di base.
        // Le notifiche admin vivono solo nel centro notifiche della dashboard.
        setNotifiche(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .filter((n) => n.type !== "admin")
            .sort((a, b) => secondi(b.createdAt) - secondi(a.createdAt))
        );
        setErrore("");
        setCaricamento(false);
      },
      (error) => {
        console.error(error);
        setErrore("Impossibile caricare le notifiche.");
        setCaricamento(false);
      }
    );
  }, []);

  useEffect(() => {
    if (!esito) return undefined;
    const t = setTimeout(() => setEsito(""), 5000);
    return () => clearTimeout(t);
  }, [esito]);

  const apri = async (n) => {
    if (!n.read) {
      try {
        await updateDoc(doc(db, "notifications", n.id), { read: true });
      } catch (error) {
        console.error(error);
      }
    }
    if (n.type === "contact") {
      navigate("/annunci");
    } else if (n.type === "renew") {
      navigate("/annunci");
    } else if (n.listingId && n.listingType) {
      navigate(percorsoDettaglio(n.listingType, n.listingId));
    }
  };

  const segnaTutte = async () => {
    const nonLette = notifiche.filter((n) => !n.read);
    if (!nonLette.length) return;

    try {
      const batch = writeBatch(db);
      nonLette.forEach((n) =>
        batch.update(doc(db, "notifications", n.id), { read: true })
      );
      await batch.commit();
    } catch (error) {
      console.error(error);
      alert("Operazione non riuscita, riprova.");
    }
  };

  const elimina = async (n) => {
    try {
      await deleteDoc(doc(db, "notifications", n.id));
    } catch (error) {
      console.error(error);
      alert("Eliminazione non riuscita, riprova.");
    }
  };

  const eliminaTutte = async () => {
    if (!notifiche.length) return;
    if (!window.confirm("Eliminare tutte le notifiche ricevute?")) return;

    try {
      // Un invio alla volta: Firestore accetta al massimo 500 scritture.
      for (let i = 0; i < notifiche.length; i += 400) {
        const batch = writeBatch(db);
        notifiche
          .slice(i, i + 400)
          .forEach((n) => batch.delete(doc(db, "notifications", n.id)));
        await batch.commit();
      }
    } catch (error) {
      console.error(error);
      alert("Operazione non riuscita, riprova.");
    }
  };

  // Promemoria annuncio: il proprietario conferma che è ancora disponibile.
  const confermaDisponibile = async (n) => {
    setOccupata(n.id);
    setEsito("");
    try {
      await salvaAnnuncioWorker({
        tipo: n.listingType,
        id: n.listingId,
        campi: {
          ultimaConfermaAt: new Date().toISOString(),
          promemoriaInviatoAt: null,
        },
      });
      await segnaCacheDaRicaricare([n.listingType]);
      await updateDoc(doc(db, "notifications", n.id), { read: true });
      setEsito("Grazie! L'annuncio resta online e ti ricontrolleremo più avanti.");
    } catch (error) {
      console.error(error);
      const testo = String(error?.message || "");
      if (/non trovato/i.test(testo)) {
        await deleteDoc(doc(db, "notifications", n.id)).catch(() => {});
        setEsito("L'annuncio non esiste più: promemoria rimosso.");
      } else {
        setEsito("Operazione non riuscita, riprova.");
      }
    } finally {
      setOccupata("");
    }
  };

  // Promemoria annuncio: il proprietario elimina l'annuncio non più valido.
  const eliminaDaPromemoria = async (n) => {
    if (!window.confirm("Eliminare questo annuncio? Non sarà più visibile nel sito.")) {
      return;
    }
    setOccupata(n.id);
    setEsito("");
    try {
      await eliminaAnnuncioConChat(n.listingId, n.listingType);
      await segnaCacheDaRicaricare([n.listingType]);
      inviaNotificaAdmin(
        "annuncioEliminato",
        `Annuncio eliminato: ${n.message || n.listingId}`
      );
      await deleteDoc(doc(db, "notifications", n.id));
      setEsito("Annuncio eliminato.");
    } catch (error) {
      console.error(error);
      setEsito("Eliminazione non riuscita, riprova.");
    } finally {
      setOccupata("");
    }
  };

  const nonLette = notifiche.filter((n) => !n.read).length;

  return (
    <PageContainer>
      <h1 className="titolo-pagina">🔔 Notifiche</h1>
      <p className="tenue">
        Notifiche di base del tuo account: chat, annunci, richieste di
        contatto, preferiti, modifiche e comunicazioni di servizio.
      </p>

      <ImpostazioniNotifiche />

      <ComunicazioniServizio />

      {esito && <p className="alert alert--ok">{esito}</p>}

      {caricamento ? (
        <p className="caricamento">Caricamento notifiche...</p>
      ) : errore ? (
        <p className="alert alert--errore">{errore}</p>
      ) : notifiche.length === 0 ? (
        <div className="vuoto">
          <p>Nessuna notifica per ora.</p>
        </div>
      ) : (
        <>
          <div className="notifiche__azioni">
            <button
              type="button"
              className="btn btn--sec btn--piccolo"
              onClick={segnaTutte}
              disabled={!nonLette}
            >
              ✔ Segna tutte come lette
            </button>
            <button
              type="button"
              className="btn btn--pericolo btn--piccolo"
              onClick={eliminaTutte}
            >
              🗑 Elimina tutte
            </button>
          </div>

          <ul className="notifiche">
            {notifiche.map((n) => {
              const promemoria =
                n.type === "renew" && n.listingId && n.listingType;

              return (
                <li
                  className={
                    "notifica-riga" + (promemoria ? " notifica-riga--promemoria" : "")
                  }
                  key={n.id}
                >
                  <div className="notifica-riga__contenuto">
                    <button
                      type="button"
                      className={"notifica" + (n.read ? "" : " notifica--nuova")}
                      onClick={() => apri(n)}
                    >
                      <span className="notifica__icona">{iconaNotifica(n)}</span>
                      <span className="notifica__testo">
                        {n.message}
                        {n.createdAt?.toDate && (
                          <small className="tenue">
                            {n.createdAt.toDate().toLocaleString("it-IT", {
                              dateStyle: "short",
                              timeStyle: "short",
                            })}
                          </small>
                        )}
                      </span>
                    </button>

                    {promemoria && (
                      <div className="notifica__azioni-promemoria">
                        <button
                          type="button"
                          className="btn btn--primario btn--piccolo"
                          disabled={occupata === n.id}
                          onClick={() => confermaDisponibile(n)}
                        >
                          ✅ Ancora disponibile
                        </button>
                        <button
                          type="button"
                          className="btn btn--pericolo btn--piccolo"
                          disabled={occupata === n.id}
                          onClick={() => eliminaDaPromemoria(n)}
                        >
                          🗑 Elimina annuncio
                        </button>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    className="notifica__elimina"
                    onClick={() => elimina(n)}
                    aria-label="Elimina notifica"
                    title="Elimina notifica"
                  >
                    🗑
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </PageContainer>
  );
}

export default Notifiche;
