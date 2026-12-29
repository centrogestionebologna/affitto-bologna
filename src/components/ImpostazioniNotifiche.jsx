import { useEffect, useState } from "react";

import {
  attivaNotifichePush,
  disattivaNotifichePush,
  inviaNotificaProva,
  statoNotifichePush,
} from "../services/push";
import {
  caricaPreferenzeNotifiche,
  salvaPreferenzeNotifiche,
} from "../services/preferenzeNotifiche";
import { TIPOLOGIE, ZONE } from "../utils/helpers";
import GuidaNotifiche from "./GuidaNotifiche";

const ZONE_BOLOGNA = ZONE.slice(0, 25);

function ImpostazioniNotifiche() {
  const [stato, setStato] = useState({
    caricamento: true,
    supportata: false,
    permesso: "",
    attivo: false,
  });
  const [occupato, setOccupato] = useState("");
  const [errore, setErrore] = useState("");
  const [messaggio, setMessaggio] = useState("");

  const [prefs, setPrefs] = useState({
    chat: true,
    annunci: true,
    case: true,
    coinquilini: true,
    tipologie: [],
    zone: [],
    intento: "tutti",
  });
  const [caricamentoPrefs, setCaricamentoPrefs] = useState(true);
  const [salvataggioPrefs, setSalvataggioPrefs] = useState(false);
  const [msgPrefs, setMsgPrefs] = useState("");
  const [errPrefs, setErrPrefs] = useState("");

  const aggiornaStato = async () => {
    const risultato = await statoNotifichePush();
    setStato({ caricamento: false, ...risultato });
  };

  useEffect(() => {
    let annullato = false;

    statoNotifichePush().then((risultato) => {
      if (!annullato) setStato({ caricamento: false, ...risultato });
    });

    caricaPreferenzeNotifiche()
      .then((preferenze) => {
        if (!annullato) setPrefs(preferenze);
      })
      .catch((error) => {
        console.error(error);
        if (!annullato) setErrPrefs("Impossibile caricare le preferenze.");
      })
      .finally(() => {
        if (!annullato) setCaricamentoPrefs(false);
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
      await aggiornaStato();
      setMessaggio("Notifiche push attivate su questo dispositivo.");
    } catch (error) {
      console.error(error);
      setErrore(error.message || "Attivazione non riuscita, riprova.");
      await aggiornaStato();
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
      await aggiornaStato();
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

  const cambia = (campo, valore) =>
    setPrefs((p) => ({ ...p, [campo]: valore }));

  // "Tutte" equivale a elenco vuoto: nessun filtro.
  const tutteTipologie = prefs.tipologie.length === 0;
  const tutteZone = prefs.zone.length === 0;

  const toggleTutteTipologie = (attive) =>
    cambia("tipologie", attive ? [] : [...TIPOLOGIE]);

  const toggleTipologia = (tipologia) => {
    const attuali = tutteTipologie ? [...TIPOLOGIE] : prefs.tipologie;
    const nuovo = attuali.includes(tipologia)
      ? attuali.filter((t) => t !== tipologia)
      : [...attuali, tipologia];
    // Tieni sempre almeno una tipologia selezionata.
    if (nuovo.length === 0) return;
    cambia("tipologie", nuovo.length >= TIPOLOGIE.length ? [] : nuovo);
  };

  const toggleTutteZone = (attive) => cambia("zone", attive ? [] : [...ZONE]);

  const toggleZona = (zona) => {
    const attuali = tutteZone ? [...ZONE] : prefs.zone;
    const nuovo = attuali.includes(zona)
      ? attuali.filter((z) => z !== zona)
      : [...attuali, zona];
    if (nuovo.length === 0) return;
    cambia("zone", nuovo.length >= ZONE.length ? [] : nuovo);
  };

  const salva = async () => {
    setMsgPrefs("");
    setErrPrefs("");
    setSalvataggioPrefs(true);
    try {
      const dati = await salvaPreferenzeNotifiche(prefs);
      setPrefs(dati);
      setMsgPrefs("Preferenze salvate.");
    } catch (error) {
      console.error(error);
      setErrPrefs("Salvataggio non riuscito, riprova.");
    } finally {
      setSalvataggioPrefs(false);
    }
  };

  return (
    <div className="scheda impostazioni-notifiche">
      <h2>🔔 Notifiche push di base</h2>

      {stato.caricamento ? (
        <p className="caricamento">Verifica...</p>
      ) : !stato.supportata ? (
        <GuidaNotifiche stato={stato} />
      ) : (
        <>
          <p className="tenue">
            Ricevi un avviso sul dispositivo per ogni messaggio in chat
            (annunci compresi) e per ogni notifica di base del tuo account.
            Le notifiche riservate agli amministratori sono separate e non
            compaiono qui.
          </p>

          <GuidaNotifiche stato={stato} />

          <div className="impostazioni-notifiche__bottoni">
            {stato.attivo ? (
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

            {stato.attivo && (
              <button
                type="button"
                className="btn btn--sec"
                onClick={prova}
                disabled={Boolean(occupato)}
              >
                {occupato === "prova"
                  ? "Invio..."
                  : "🔔 Invia notifica di prova"}
              </button>
            )}
          </div>

          {stato.attivo && (
            <p className="alert alert--ok">
              ✅ Notifiche push attive su questo dispositivo.
            </p>
          )}
          {errore && <p className="alert alert--errore">{errore}</p>}
          {messaggio && <p className="alert alert--ok">{messaggio}</p>}
        </>
      )}

      <div className="impostazioni-notifiche__prefs">
        <h3>⚙️ Preferenze notifiche push</h3>
        <p className="tenue">
          Scegli quali notifiche push di base ricevere. Le preferenze valgono
          per i messaggi in chat e per gli annunci pubblicati in chat. Le
          notifiche su richieste di contatto, preferiti e comunicazioni ti
          arrivano sempre. Le notifiche admin sono solo per gli
          amministratori e si impostano nella dashboard admin.
        </p>

        {caricamentoPrefs ? (
          <p className="caricamento">Caricamento preferenze...</p>
        ) : (
          <>
            <label className="check">
              <input
                type="checkbox"
                checked={prefs.chat}
                onChange={(e) => cambia("chat", e.target.checked)}
              />
              💬 Messaggi in chat
            </label>

            <label className="check">
              <input
                type="checkbox"
                checked={prefs.annunci}
                onChange={(e) => cambia("annunci", e.target.checked)}
              />
              🏠 Nuovi annunci pubblicati in chat
            </label>

            {prefs.annunci && (
              <div className="pref-gruppo">
                <p className="pref-gruppo__titolo">Tipo di annuncio</p>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={prefs.case}
                    onChange={(e) => cambia("case", e.target.checked)}
                  />
                  🏠 Case
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={prefs.coinquilini}
                    onChange={(e) => cambia("coinquilini", e.target.checked)}
                  />
                  👥 Coinquilini (posti letto)
                </label>

                <div className="campo">
                  <label htmlFor="pref-intento">Tipo di annuncio</label>
                  <select
                    id="pref-intento"
                    value={prefs.intento}
                    onChange={(e) => cambia("intento", e.target.value)}
                  >
                    <option value="tutti">Offro e cerco</option>
                    <option value="offro">Solo offerte (offro)</option>
                    <option value="cerco">Solo ricerche (cerco)</option>
                  </select>
                </div>

                <p className="pref-gruppo__titolo">Tipologie di annuncio</p>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={tutteTipologie}
                    onChange={(e) => toggleTutteTipologie(e.target.checked)}
                  />
                  Tutte le tipologie
                </label>
                {!tutteTipologie && (
                  <div className="pref-check-griglia">
                    {TIPOLOGIE.map((tipologia) => (
                      <label className="check" key={tipologia}>
                        <input
                          type="checkbox"
                          checked={prefs.tipologie.includes(tipologia)}
                          onChange={() => toggleTipologia(tipologia)}
                        />
                        {tipologia}
                      </label>
                    ))}
                  </div>
                )}

                <details className="pref-zone">
                  <summary>
                    📍 Zone preferite{" "}
                    {tutteZone
                      ? "(tutte)"
                      : `(${prefs.zone.length} selezionate)`}
                  </summary>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={tutteZone}
                      onChange={(e) => toggleTutteZone(e.target.checked)}
                    />
                    Tutte le zone
                  </label>
                  {!tutteZone && (
                    <>
                      <div className="pref-zone__scorciatoie">
                        <button
                          type="button"
                          className="btn btn--sec btn--piccolo"
                          onClick={() => cambia("zone", [...ZONE_BOLOGNA])}
                        >
                          Solo Bologna città
                        </button>
                        <button
                          type="button"
                          className="btn btn--sec btn--piccolo"
                          onClick={() => cambia("zone", [...ZONE])}
                        >
                          Tutte
                        </button>
                      </div>
                      <div className="pref-check-griglia pref-check-griglia--zone">
                        {ZONE.map((zona) => (
                          <label className="check" key={zona}>
                            <input
                              type="checkbox"
                              checked={prefs.zone.includes(zona)}
                              onChange={() => toggleZona(zona)}
                            />
                            {zona}
                          </label>
                        ))}
                      </div>
                    </>
                  )}
                </details>
              </div>
            )}

            {errPrefs && (
              <p className="alert alert--errore">{errPrefs}</p>
            )}
            {msgPrefs && <p className="alert alert--ok">{msgPrefs}</p>}

            <button
              type="button"
              className="btn btn--primario"
              onClick={salva}
              disabled={salvataggioPrefs}
            >
              {salvataggioPrefs ? "Salvataggio..." : "Salva preferenze"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export default ImpostazioniNotifiche;
