// Istruzioni e controlli per far funzionare le notifiche su Android,
// iPhone/iPad e computer.

function GuidaNotifiche({ stato }) {
  const dispositivo = stato?.dispositivo || {};
  const ios = dispositivo.ios === true;
  const android = dispositivo.android === true;

  if (stato?.motivo === "ios-installa") {
    return (
      <div className="guida-notifiche guida-notifiche--install">
        <p>
          <strong>📲 Su iPhone e iPad le notifiche funzionano solo con l'app installata.</strong>
        </p>
        <ol>
          <li>Apri questo sito con <strong>Safari</strong>.</li>
          <li>Tocca <strong>Condividi</strong> (il quadrato con la freccia in alto).</li>
          <li>Scegli <strong>Aggiungi alla schermata Home</strong>.</li>
          <li>Apri <strong>Affitto Bologna</strong> dall&apos;icona sulla schermata Home.</li>
          <li>Accedi, vai su <strong>Notifiche</strong> e tocca <strong>Attiva notifiche push</strong>.</li>
        </ol>
        <p className="tenue">
          Serve iOS 16.4 o successivo. Se usi Safari senza installare l&apos;app, Apple
          non permette le notifiche push.
        </p>
      </div>
    );
  }

  if (stato?.motivo === "configurazione") {
    return (
      <p className="alert alert--errore">
        Le notifiche push non sono configurate sul sito. Avvisa un amministratore.
      </p>
    );
  }

  if (stato?.motivo === "https") {
    return (
      <p className="alert alert--errore">
        Apri il sito con una connessione sicura (https://…) per attivare le notifiche.
      </p>
    );
  }

  if (!stato?.supportata) {
    return (
      <div className="guida-notifiche">
        <p>
          <strong>Questo browser non supporta le notifiche push.</strong>
        </p>
        {ios ? (
          <p>
            Aggiorna iPhone o iPad ad <strong>iOS 16.4</strong> o successivo, aggiungi
            il sito alla schermata Home e aprirlo dall&apos;icona.
          </p>
        ) : (
          <p>
            Prova ad aggiornare il browser o a usare <strong>Chrome</strong>,{" "}
            <strong>Firefox</strong> o <strong>Safari</strong>. Su Android controlla
            anche che il browser non sia in modalità risparmio dati.
          </p>
        )}
      </div>
    );
  }

  if (stato.permesso === "denied") {
    return (
      <div className="guida-notifiche guida-notifiche--errore">
        <p>
          <strong>🔕 Le notifiche sono bloccate.</strong>
        </p>
        {ios ? (
          <ol>
            <li>Apri <strong>Impostazioni</strong> dell&apos;iPhone o iPad.</li>
            <li>Tocca <strong>Notifiche</strong> → <strong>Affitto Bologna</strong>.</li>
            <li>Attiva <strong>Consenti notifiche</strong> (e anche i suoni).</li>
            <li>Chiudi e riapri l&apos;app dalla schermata Home, poi ricarica.</li>
          </ol>
        ) : android ? (
          <ol>
            <li>Tocca il <strong>lucchetto</strong> (o l&apos;icona delle impostazioni) accanto all&apos;indirizzo del sito.</li>
            <li>Tocca <strong>Autorizzazioni</strong> o <strong>Impostazioni sito</strong> → <strong>Notifiche</strong>.</li>
            <li>Scegli <strong>Consenti</strong> e ricarica la pagina.</li>
            <li>
              Se non lo trovi: Impostazioni del telefono → <strong>App</strong> →{" "}
              <strong>Chrome</strong> (o il browser che usi) → <strong>Notifiche</strong> → attivale.
            </li>
          </ol>
        ) : (
          <ol>
            <li>Tocca il <strong>lucchetto</strong> accanto all&apos;indirizzo del sito.</li>
            <li>Tocca <strong>Autorizzazioni</strong> o <strong>Impostazioni sito</strong> → <strong>Notifiche</strong>.</li>
            <li>Scegli <strong>Consenti</strong> e ricarica la pagina.</li>
          </ol>
        )}
      </div>
    );
  }

  return (
    <details className="guida-notifiche__dettagli">
      <summary>🔎 Non ricevi le notifiche? Controlla qui</summary>
      <ol>
        <li>
          La notifica di prova può arrivare <strong>entro un minuto</strong>. Se non arriva,
          aspetta un minuto e riprova.
        </li>
        {ios && (
          <li>
            Controlla <strong>Impostazioni</strong> → <strong>Notifiche</strong> →{" "}
            <strong>Affitto Bologna</strong>: &quot;Consenti notifiche&quot; e i suoni devono
            essere attivi. Apri sempre l&apos;app dall&apos;icona sulla schermata Home.
          </li>
        )}
        {android && (
          <li>
            Controlla <strong>Impostazioni</strong> del telefono → <strong>App</strong> →{" "}
            <strong>Chrome</strong> (o il browser che usi) → <strong>Notifiche</strong>:
            devono essere attive. Se hai installato Affitto Bologna come app, controlla
            anche le notifiche di Chrome.
          </li>
        )}
        {android && (
          <li>
            Su alcuni Android il <strong>risparmio batteria</strong> blocca le notifiche in
            background: imposta Chrome (o l&apos;app) su &quot;Nessuna restrizione&quot; o
            &quot;Non ottimizzare&quot;.
          </li>
        )}
        <li>
          Disattiva la modalità <strong>Non disturbare</strong> e controlla che il volume
          delle notifiche non sia al minimo.
        </li>
        <li>
          Le notifiche vanno attivate su <strong>ogni dispositivo</strong>: se hai cambiato
          telefono o browser, tocca &quot;Attiva notifiche push&quot; anche lì.
        </li>
        <li>
          Se ancora non arrivano, tocca <strong>Disattiva notifiche push</strong>, poi di
          nuovo <strong>Attiva notifiche push</strong>, e invia una nuova notifica di prova.
        </li>
        <li>
          Le notifiche arrivano anche se il sito è chiuso, ma il telefono deve avere
          internet e non deve bloccare il browser in background.
        </li>
      </ol>
    </details>
  );
}

export default GuidaNotifiche;
