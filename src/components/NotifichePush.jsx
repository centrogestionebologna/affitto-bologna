import { useEffect, useState } from "react";

import {
  attivaNotifichePush,
  disattivaNotifichePush,
  statoNotifichePush,
} from "../services/push";

function NotifichePush() {
  const [stato, setStato] = useState({
    caricamento: true,
    supportata: false,
    permesso: "",
    attivo: false,
  });
  const [occupato, setOccupato] = useState(false);
  const [errore, setErrore] = useState("");
  const [messaggio, setMessaggio] = useState("");

  const aggiorna = async () => {
    const risultato = await statoNotifichePush();
    setStato({ caricamento: false, ...risultato });
  };

  useEffect(() => {
    let annullato = false;

    statoNotifichePush().then((risultato) => {
      if (!annullato) setStato({ caricamento: false, ...risultato });
    });

    return () => {
      annullato = true;
    };
  }, []);

  const attiva = async () => {
    setErrore("");
    setMessaggio("");
    setOccupato(true);

    try {
      await attivaNotifichePush();
      await aggiorna();
      setMessaggio("Notifiche push attivate su questo dispositivo.");
    } catch (error) {
      console.error(error);
      setErrore(error.message || "Attivazione non riuscita, riprova.");
      await aggiorna();
    } finally {
      setOccupato(false);
    }
  };

  const disattiva = async () => {
    setErrore("");
    setMessaggio("");
    setOccupato(true);

    try {
      await disattivaNotifichePush();
      await aggiorna();
      setMessaggio("Notifiche push disattivate su questo dispositivo.");
    } catch (error) {
      console.error(error);
      setErrore("Disattivazione non riuscita, riprova.");
    } finally {
      setOccupato(false);
    }
  };

  return (
    <div className="scheda">
      <h2>🔔 Notifiche push</h2>

      {stato.caricamento ? (
        <p className="caricamento">Verifica...</p>
      ) : !stato.supportata ? (
        <p className="tenue">
          Questo browser non supporta le notifiche push. Su iPhone, aggiungi il
          sito alla schermata Home per riceverle.
        </p>
      ) : (
        <>
          <p className="tenue">
            Ricevi un avviso sul dispositivo quando arriva una nuova notifica:
            richieste di contatto, risposte e modifiche agli annunci salvati.
          </p>

          {stato.permesso === "denied" && (
            <p className="alert alert--errore">
              Le notifiche sono bloccate dal browser. Sbloccale dalle
              impostazioni del sito e ricarica la pagina.
            </p>
          )}

          {stato.attivo ? (
            <>
              <p className="alert alert--ok">
                ✅ Notifiche push attive su questo dispositivo.
              </p>
              <button
                type="button"
                className="btn btn--sec"
                onClick={disattiva}
                disabled={occupato}
              >
                {occupato ? "Attendere..." : "Disattiva notifiche push"}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn--primario"
              onClick={attiva}
              disabled={occupato || stato.permesso === "denied"}
            >
              {occupato ? "Attendere..." : "Attiva notifiche push"}
            </button>
          )}

          {errore && <p className="alert alert--errore">{errore}</p>}
          {messaggio && <p className="alert alert--ok">{messaggio}</p>}
        </>
      )}
    </div>
  );
}

export default NotifichePush;
