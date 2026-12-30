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
import { percorsoDettaglio, secondi } from "../utils/helpers";

const ICONE = {
  contact: "📨",
  favorite: "❤️",
  edit: "✏️",
  service: "📢",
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
            {notifiche.map((n) => (
              <li className="notifica-riga" key={n.id}>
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
            ))}
          </ul>
        </>
      )}
    </PageContainer>
  );
}

export default Notifiche;
