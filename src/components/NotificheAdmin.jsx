import { useEffect, useState } from "react";
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  where,
  writeBatch,
} from "firebase/firestore";

import { auth, db } from "../firebase";
import useUtente from "../hooks/useUtente";
import {
  TIPI_NOTIFICHE_ADMIN,
  salvaPreferenzeAdmin,
  tipoNotificaAdmin,
} from "../services/notificheAdmin";
import { secondi } from "../utils/helpers";

function NotificheAdmin() {
  const { profilo, isAdmin } = useUtente();
  const [prefsLocali, setPrefsLocali] = useState(null);
  const [salvataggio, setSalvataggio] = useState("");
  const [messaggio, setMessaggio] = useState("");
  const [errore, setErrore] = useState("");
  const [notifiche, setNotifiche] = useState([]);
  const [caricamento, setCaricamento] = useState(true);

  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid || !isAdmin) return undefined;

    const q = query(
      collection(db, "notifications"),
      where("userId", "==", uid)
    );

    return onSnapshot(
      q,
      (snap) => {
        const lista = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((n) => n.type === "admin")
          .sort((a, b) => secondi(b.createdAt) - secondi(a.createdAt));
        setNotifiche(lista);
        setCaricamento(false);
      },
      (error) => {
        console.error(error);
        setCaricamento(false);
      }
    );
  }, [isAdmin]);

  const salvate = profilo?.notificheAdmin || {};
  const prefs =
    prefsLocali ||
    Object.fromEntries(
      TIPI_NOTIFICHE_ADMIN.map((tipo) => [tipo.chiave, salvate[tipo.chiave] !== false])
    );

  const cambia = async (chiave) => {
    if (!isAdmin || !auth.currentUser) return;
    setMessaggio("");
    setErrore("");
    setSalvataggio(chiave);

    const nuovo = { ...prefs, [chiave]: !prefs[chiave] };
    setPrefsLocali(nuovo);

    try {
      await salvaPreferenzeAdmin(auth.currentUser.uid, nuovo);
      setMessaggio(
        nuovo[chiave]
          ? "Notifica attivata."
          : "Notifica disattivata."
      );
    } catch (error) {
      console.error(error);
      setPrefsLocali(prefs);
      setErrore("Salvataggio non riuscito, riprova.");
    } finally {
      setSalvataggio("");
    }
  };

  const eliminaNotifica = async (id) => {
    try {
      await deleteDoc(doc(db, "notifications", id));
    } catch (error) {
      console.error(error);
      alert("Eliminazione non riuscita, riprova.");
    }
  };

  const eliminaTutte = async () => {
    if (!notifiche.length) return;
    if (!window.confirm("Eliminare tutte le notifiche admin ricevute?")) return;

    try {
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

  if (!isAdmin) return null;

  return (
    <div className="notifiche-admin">
      <h2 className="sezione__titolo">🛡 Centro notifiche admin</h2>
      <p className="tenue">
        Solo per gli amministratori. Scegli per quali eventi del sito vuoi
        ricevere una notifica riservata agli admin. Se spegni un tipo, non
        ricevi più né la notifica in questo centro né la push sul dispositivo.
        Gli utenti normali ricevono solo le notifiche di base e non vedono
        queste impostazioni.
      </p>

      <div className="scheda notifiche-admin__interruttori">
        {TIPI_NOTIFICHE_ADMIN.map((tipo) => (
          <div className="notifiche-admin__riga" key={tipo.chiave}>
            <div className="notifiche-admin__testo">
              <strong>
                {tipo.icona} {tipo.etichetta}
              </strong>
              <small className="tenue">{tipo.descrizione}</small>
            </div>
            <label
              className="interruttore"
              aria-label={`${tipo.etichetta}: ${
                prefs[tipo.chiave] ? "attiva" : "disattiva"
              }`}
            >
              <input
                type="checkbox"
                checked={Boolean(prefs[tipo.chiave])}
                onChange={() => cambia(tipo.chiave)}
                disabled={salvataggio === tipo.chiave}
              />
              <span className="interruttore__slider" aria-hidden="true" />
            </label>
          </div>
        ))}
      </div>

      {errore && <p className="alert alert--errore">{errore}</p>}
      {messaggio && <p className="alert alert--ok">{messaggio}</p>}

      <div className="notifiche-admin__testa-lista">
        <h2 className="sezione__titolo">📥 Ultime notifiche admin ricevute</h2>
        {notifiche.length > 0 && (
          <button
            type="button"
            className="btn btn--pericolo btn--piccolo"
            onClick={eliminaTutte}
          >
            🗑 Elimina tutte
          </button>
        )}
      </div>
      {caricamento ? (
        <p className="caricamento">Caricamento notifiche...</p>
      ) : notifiche.length === 0 ? (
        <p className="tenue">Nessuna notifica ricevuta per ora.</p>
      ) : (
        <div className="notifiche-admin__lista">
          {notifiche.slice(0, 50).map((n) => {
            const tipo = tipoNotificaAdmin(n.adminTipo);
            return (
              <div className="scheda notifiche-admin__voce" key={n.id}>
                <span className="notifica__icona">{tipo?.icona || "🛡"}</span>
                <div>
                  <strong>{tipo?.etichetta || "Evento"}</strong>
                  <p className="notifiche-admin__messaggio">{n.message}</p>
                  {n.createdAt?.toDate && (
                    <small className="tenue">
                      {n.createdAt.toDate().toLocaleString("it-IT", {
                        dateStyle: "short",
                        timeStyle: "short",
                      })}
                    </small>
                  )}
                </div>
                <button
                  type="button"
                  className="notifica__elimina notifiche-admin__elimina"
                  onClick={() => eliminaNotifica(n.id)}
                  aria-label="Elimina notifica"
                  title="Elimina notifica"
                >
                  🗑
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default NotificheAdmin;
