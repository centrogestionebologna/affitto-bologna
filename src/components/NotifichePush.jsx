import { useEffect, useState } from "react";

import {
  attivaNotifichePush,
  disattivaNotifichePush,
  inviaNotificaProva,
  statoNotifichePush,
} from "../services/push";
import GuidaNotifiche from "./GuidaNotifiche";

function NotifichePush() {
  const [stato, setStato] = useState({
    caricamento: true,
    supportata: false,
    permesso: "",
    attivo: false,
  });
  const [occupato, setOccupato] = useState("");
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
    setOccupato("attiva");

    try {
      await attivaNotifichePush();
      await aggiorna();
      setMessaggio("Notifiche push attivate su questo dispositivo.");
    } catch (error) {
      console.error(error);
      setErrore(error.message || "Attivazione non riuscita, riprova.");
      await aggiorna();
    } finally {
      setOccupato("");
    }
  };

  const disattiva = async () => {
    setErrore("");
    setMessaggio("");
    setOccupato("disattiva");

    try {
      await disattivaNotifichePush();
      await aggiorna();
      setMessaggio("Notifiche push disattivate su questo dispositivo.");
    } catch (error) {
      console.error(error);
      setErrore("Disattivazione non riuscita, riprova.");
    } finally {
      setOccupato("");
    }
  };

  const prova = async () => {
    setErrore("");
    setMessaggio("");
    setOccupato("prova");

    try {
      await inviaNotificaProva();
      setMessaggio(
        "Notifica di prova in coda: arriva su questo dispositivo entro un minuto."
      );
    } catch (error) {
      console.error(error);
      setErrore(error.message || "Invio non riuscito, riprova.");
    } finally {
      setOccupato("");
    }
  };

  return (
    <div className="scheda">
      <h2>🔔 Notifiche push</h2>

      {stato.caricamento ? (
        <p className="caricamento">Verifica...</p>
      ) : !stato.supportata ? (
        <GuidaNotifiche stato={stato} />
      ) : (
        <>
          <p className="tenue">
            Ricevi un avviso sul dispositivo quando arriva una nuova notifica:
            richieste di contatto, risposte e modifiche agli annunci salvati.
          </p>

          <GuidaNotifiche stato={stato} />

          <div className="impostazioni-notifiche__bottoni">
            {stato.attivo ? (
              <>
                <p className="alert alert--ok">
                  ✅ Notifiche push attive su questo dispositivo.
                </p>
                <button
                  type="button"
                  className="btn btn--sec"
                  onClick={prova}
                  disabled={Boolean(occupato)}
                >
                  {occupato === "prova" ? "Invio..." : "🔔 Invia notifica di prova"}
                </button>
                <button
                  type="button"
                  className="btn btn--sec"
                  onClick={disattiva}
                  disabled={Boolean(occupato)}
                >
                  {occupato === "disattiva"
                    ? "Attendere..."
                    : "Disattiva notifiche push"}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn--primario"
                onClick={attiva}
                disabled={Boolean(occupato) || stato.permesso === "denied"}
              >
                {occupato === "attiva"
                  ? "Attendere..."
                  : stato.daRinnovare
                    ? "Rinnova notifiche push"
                    : "Attiva notifiche push"}
              </button>
            )}
          </div>

          {errore && <p className="alert alert--errore">{errore}</p>}
          {messaggio && <p className="alert alert--ok">{messaggio}</p>}
        </>
      )}
    </div>
  );
}

export default NotifichePush;
