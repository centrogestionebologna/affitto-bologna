import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";

import { auth, db } from "../firebase";
import PageContainer from "../components/PageContainer";
import MappaAdmin from "./MappaAdmin";
import useUtente from "../hooks/useUtente";
import { archiviaEdEliminaMessaggio } from "../services/chat";
import { eliminaAnnuncioConChat } from "../services/sincronia";
import {
  invalidaCacheAnnunci,
  svuotaCacheLocaleAnnunci,
} from "../services/annunciCache";
import { importaAnnunciExcel } from "../services/mappa";
import { dataOggi } from "../services/statistiche";
import {
  PROPERTIES,
  ROOMMATES,
  percorsoDettaglio,
  secondi,
} from "../utils/helpers";

const TABS = [
  ["panoramica", "📊 Panoramica"],
  ["impostazioni", "⚙️ Impostazioni"],
  ["ai", "🤖 AI"],
  ["utenti", "👤 Utenti"],
  ["annunci", "🏠 Annunci"],
  ["excel", "📥 Excel"],
  ["mappa", "🗺 Mappa"],
  ["segnalazioni", "🚩 Segnalazioni"],
  ["chat", "💬 Chat"],
  ["eliminati", "🗑 Eliminati"],
  ["comunicazioni", "📢 Comunicazioni"],
];

const CONTATORI = [
  ["users", "👤 Utenti"],
  ["properties", "🏠 Annunci casa"],
  ["roommateAds", "👥 Annunci coinquilini"],
  ["contactRequests", "📨 Richieste di contatto"],
  ["reports", "🚩 Segnalazioni"],
  ["chatMessages", "💬 Messaggi in chat"],
];

function useRaccolta(nome, massimo = 300) {
  const [dati, setDati] = useState([]);
  const [caricamento, setCaricamento] = useState(true);
  const [errore, setErrore] = useState("");

  useEffect(() => {
    let attivo = true;

    getDocs(query(collection(db, nome), limit(massimo)))
      .then((snap) => {
        if (!attivo) return;
        setDati(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        setErrore("");
      })
      .catch((error) => {
        console.error(error);
        if (attivo) setErrore("Impossibile caricare i dati.");
      })
      .finally(() => {
        if (attivo) setCaricamento(false);
      });

    return () => {
      attivo = false;
    };
  }, [nome, massimo]);

  return { dati, setDati, caricamento, errore };
}

function Stato({ caricamento, errore, children }) {
  if (caricamento) return <p className="caricamento">Caricamento...</p>;
  if (errore) return <p className="alert alert--errore">{errore}</p>;
  return children;
}

const nomeUtente = (u) =>
  u ? `${u.firstName || ""} ${u.lastName || ""}`.trim() || "Senza nome" : "Utente sconosciuto";

/* ---------- Panoramica ---------- */
const numero = (valore) => Number(valore || 0).toLocaleString("it-IT");

function Panoramica() {
  const [conteggi, setConteggi] = useState(null);
  const [accessi, setAccessi] = useState(null);
  const [errore, setErrore] = useState("");

  useEffect(() => {
    let attivo = true;

    Promise.all([
      ...CONTATORI.map(([nome]) =>
        getCountFromServer(collection(db, nome)).then((s) => s.data().count)
      ),
      getCountFromServer(
        query(collection(db, "chatMessages"), where("guest", "==", true))
      ).then((s) => s.data().count),
    ])
      .then((v) => {
        if (attivo) setConteggi(v);
        // Allinea il contatore pubblico degli iscritti mostrato nel login.
        setDoc(
          doc(db, "statistichePubbliche", "community"),
          { iscritti: v[0], updatedAt: serverTimestamp() },
          { merge: true }
        ).catch((error) =>
          console.error("Contatore iscritti non aggiornato", error)
        );
      })
      .catch((error) => {
        console.error(error);
        if (attivo) setErrore("Impossibile calcolare le statistiche.");
      });

    const oggi = dataOggi();

    getDocs(query(collection(db, "statsGiornaliere"), limit(400)))
      .then((snap) => {
        if (!attivo) return;

        let loginOggi = 0;
        let loginTotale = 0;
        let ospitiOggi = 0;
        let ospitiTotale = 0;

        snap.docs.forEach((documento) => {
          const dati = documento.data();
          const login = Number(dati.loginVisits) || 0;
          const ospiti = Number(dati.guestChatVisits) || 0;
          loginTotale += login;
          ospitiTotale += ospiti;
          if (documento.id === oggi) {
            loginOggi = login;
            ospitiOggi = ospiti;
          }
        });

        setAccessi({ loginOggi, loginTotale, ospitiOggi, ospitiTotale });
      })
      .catch((error) => {
        console.error(error);
        if (attivo) setAccessi({ errore: true });
      });

    return () => {
      attivo = false;
    };
  }, []);

  return (
    <Stato caricamento={!conteggi && !errore} errore={errore}>
      <h2 className="sezione__titolo">Statistiche generali</h2>
      <div className="admin-statistiche">
        {CONTATORI.map(([nome, etichetta], i) => (
          <div className="scheda stat" key={nome}>
            <strong>{conteggi?.[i]}</strong>
            <span>{etichetta}</span>
          </div>
        ))}
        <div className="scheda stat">
          <strong>{conteggi?.[CONTATORI.length]}</strong>
          <span>💬 Messaggi di ospiti in chat</span>
        </div>
      </div>

      <h2 className="sezione__titolo admin-statistiche__titolo">
        Accessi al sito
      </h2>

      {accessi?.errore ? (
        <p className="alert alert--errore">
          Statistiche di accesso non disponibili.
        </p>
      ) : (
        <div className="admin-statistiche">
          <div className="scheda stat">
            <strong>{accessi ? numero(accessi.loginOggi) : "…"}</strong>
            <span>👀 Visite pagina di accesso (oggi)</span>
            <small>Totale: {accessi ? numero(accessi.loginTotale) : "…"}</small>
          </div>
          <div className="scheda stat">
            <strong>{accessi ? numero(accessi.ospitiOggi) : "…"}</strong>
            <span>👤 Ospiti in chat (oggi)</span>
            <small>Totale: {accessi ? numero(accessi.ospitiTotale) : "…"}</small>
          </div>
        </div>
      )}

      <p className="tenue">
        Ogni visitatore conta una volta per sessione del browser. I dati sono
        salvati per giorno in Firestore.
      </p>
    </Stato>
  );
}

/* ---------- Impostazioni ---------- */
function Impostazioni() {
  const [imp, setImp] = useState({
    chatEnabled: true,
    chatWriteMode: "all",
    annunciInChat: true,
    avviso: "",
  });
  const [caricamento, setCaricamento] = useState(true);
  const [salvataggio, setSalvataggio] = useState(false);
  const [messaggio, setMessaggio] = useState("");
  const [errore, setErrore] = useState("");

  useEffect(() => {
    getDoc(doc(db, "settings", "community"))
      .then((snap) => {
        if (snap.exists()) setImp((p) => ({ ...p, ...snap.data() }));
      })
      .catch((error) => {
        console.error(error);
        setErrore("Impossibile caricare le impostazioni.");
      })
      .finally(() => setCaricamento(false));
  }, []);

  const salva = async () => {
    setSalvataggio(true);
    setMessaggio("");
    setErrore("");

    try {
      await setDoc(
        doc(db, "settings", "community"),
        { ...imp, updatedAt: serverTimestamp() },
        { merge: true }
      );
      setMessaggio("Impostazioni salvate.");
    } catch (error) {
      console.error(error);
      setErrore("Salvataggio non riuscito.");
    } finally {
      setSalvataggio(false);
    }
  };

  return (
    <Stato caricamento={caricamento} errore="">
      <div className="scheda">
        <h3>💬 Chat community</h3>

        <label className="check">
          <input
            type="checkbox"
            checked={imp.chatEnabled !== false}
            onChange={(e) => setImp((p) => ({ ...p, chatEnabled: e.target.checked }))}
          />
          Chat attiva (se disattivata, gli utenti non possono scrivere)
        </label>

        <div className="campo">
          <label htmlFor="imp-modo">Chi può scrivere</label>
          <select
            id="imp-modo"
            value={imp.chatWriteMode || "all"}
            onChange={(e) => setImp((p) => ({ ...p, chatWriteMode: e.target.value }))}
          >
            <option value="all">Tutti gli utenti</option>
            <option value="admin">Solo gli admin</option>
          </select>
        </div>

        <label className="check">
          <input
            type="checkbox"
            checked={imp.annunciInChat !== false}
            onChange={(e) => setImp((p) => ({ ...p, annunciInChat: e.target.checked }))}
          />
          Pubblica in chat i nuovi annunci e quelli riattivati
        </label>

        <div className="campo">
          <label htmlFor="imp-avviso">Avviso fissato in cima alla chat</label>
          <textarea
            id="imp-avviso"
            maxLength={300}
            value={imp.avviso || ""}
            onChange={(e) => setImp((p) => ({ ...p, avviso: e.target.value }))}
          />
        </div>

        {messaggio && <p className="alert alert--ok">{messaggio}</p>}
        {errore && <p className="alert alert--errore">{errore}</p>}

        <button type="button" className="btn btn--primario" onClick={salva} disabled={salvataggio}>
          {salvataggio ? "Salvataggio..." : "Salva impostazioni"}
        </button>
      </div>
    </Stato>
  );
}

/* ---------- Utenti ---------- */
function AIAdmin() {
  const WORKER_MAPPA =
    import.meta.env.VITE_MAPPA_WORKER_URL ||
    "https://affitto-bologna-mappa.centrogestionebologna.workers.dev";

  const [config, setConfig] = useState({
    autoFallback: true,
    gemini: { enabled: false, apiKey: "", model: "gemini-3.1-flash-lite" },
    groq: { enabled: false, apiKey: "", model: "openai/gpt-oss-120b" },
  });
  const [caricamento, setCaricamento] = useState(true);
  const [salvataggio, setSalvataggio] = useState(false);
  const [messaggio, setMessaggio] = useState("");
  const [errore, setErrore] = useState("");
  const [testGemini, setTestGemini] = useState("");
  const [testGroq, setTestGroq] = useState("");
  const [testInCorso, setTestInCorso] = useState("");

  useEffect(() => {
    getDoc(doc(db, "settings", "ai"))
      .then((snap) => {
        if (snap.exists()) {
          const dati = snap.data();
          setConfig((p) => ({
            ...p,
            autoFallback: dati.autoFallback !== false,
            gemini: {
              enabled: dati.gemini?.enabled === true,
              apiKey: dati.gemini?.apiKey || "",
              model: dati.gemini?.model || p.gemini.model,
            },
            groq: {
              enabled: dati.groq?.enabled === true,
              apiKey: dati.groq?.apiKey || "",
              model: dati.groq?.model || p.groq.model,
            },
          }));
        }
      })
      .catch((error) => {
        console.error(error);
        setErrore("Impossibile caricare le impostazioni AI.");
      })
      .finally(() => setCaricamento(false));
  }, []);

  const aggiorna = (provider, campo, valore) =>
    setConfig((p) => ({
      ...p,
      [provider]: { ...p[provider], [campo]: valore },
    }));

  const salva = async () => {
    setSalvataggio(true);
    setMessaggio("");
    setErrore("");
    try {
      await setDoc(
        doc(db, "settings", "ai"),
        {
          autoFallback: config.autoFallback,
          gemini: config.gemini,
          groq: config.groq,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      setMessaggio("Impostazioni AI salvate.");
    } catch (error) {
      console.error(error);
      setErrore("Salvataggio non riuscito.");
    } finally {
      setSalvataggio(false);
    }
  };

  const testa = async (provider) => {
    setTestInCorso(provider);
    const stato = provider === "gemini" ? setTestGemini : setTestGroq;
    stato("");
    try {
      const utente = auth.currentUser;
      if (!utente) throw new Error("Devi accedere come amministratore.");
      const token = await utente.getIdToken();
      const cfg = config[provider];
      const risposta = await fetch(`${WORKER_MAPPA}/api/ai/test`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          provider,
          apiKey: cfg.apiKey,
          model: cfg.model,
        }),
      });
      const dati = await risposta.json();
      if (risposta.ok && dati?.ok) {
        stato(`✅ Connessione riuscita (${dati.modello}).`);
      } else {
        stato(`❌ ${dati?.error || "Connessione non riuscita."}`);
      }
    } catch (error) {
      stato(`❌ ${error.message}`);
    } finally {
      setTestInCorso("");
    }
  };

  return (
    <Stato caricamento={caricamento} errore="">
      <div className="scheda">
        <h3>🤖 Provider AI</h3>
        <p className="tenue">
          Cloudflare Workers AI è sempre attivo come provider principale. Qui
          puoi collegare Google Gemini e Groq come provider di riserva: se il
          primo non funziona, il sistema passa automaticamente al successivo e,
          in ultima istanza, usa l'estrazione di riserva senza AI.
        </p>

        <label className="check">
          <input
            type="checkbox"
            checked={config.autoFallback}
            onChange={(e) =>
              setConfig((p) => ({ ...p, autoFallback: e.target.checked }))
            }
          />
          Risoluzione automatica dei problemi (fallback tra provider e parser di
          riserva)
        </label>

        <div className="blocco">
          <h4>Google Gemini</h4>
          <label className="check">
            <input
              type="checkbox"
              checked={config.gemini.enabled}
              onChange={(e) => aggiorna("gemini", "enabled", e.target.checked)}
            />
            Abilitato
          </label>
          <div className="campo">
            <label htmlFor="gemini-key">Chiave API</label>
            <input
              id="gemini-key"
              type="password"
              value={config.gemini.apiKey}
              onChange={(e) => aggiorna("gemini", "apiKey", e.target.value)}
              placeholder="AIza..."
            />
          </div>
          <div className="campo">
            <label htmlFor="gemini-model">Modello</label>
            <select
              id="gemini-model"
              value={config.gemini.model}
              onChange={(e) => aggiorna("gemini", "model", e.target.value)}
            >
              <option value="gemini-3.1-flash-lite">gemini-3.1-flash-lite</option>
              <option value="gemini-3.1-flash-lite-preview">gemini-3.1-flash-lite-preview</option>
              <option value="gemini-2.5-flash">gemini-2.5-flash</option>
            </select>
          </div>
          <div className="form-azioni">
            <button
              type="button"
              className="btn btn--sec"
              onClick={() => testa("gemini")}
              disabled={testInCorso === "gemini" || !config.gemini.apiKey}
            >
              {testInCorso === "gemini" ? "Test in corso..." : "Testa connessione"}
            </button>
          </div>
          {testGemini && <p className="tenue">{testGemini}</p>}
        </div>

        <div className="blocco">
          <h4>Groq</h4>
          <label className="check">
            <input
              type="checkbox"
              checked={config.groq.enabled}
              onChange={(e) => aggiorna("groq", "enabled", e.target.checked)}
            />
            Abilitato
          </label>
          <div className="campo">
            <label htmlFor="groq-key">Chiave API</label>
            <input
              id="groq-key"
              type="password"
              value={config.groq.apiKey}
              onChange={(e) => aggiorna("groq", "apiKey", e.target.value)}
              placeholder="gsk_..."
            />
          </div>
          <div className="campo">
            <label htmlFor="groq-model">Modello</label>
            <select
              id="groq-model"
              value={config.groq.model}
              onChange={(e) => aggiorna("groq", "model", e.target.value)}
            >
              <option value="openai/gpt-oss-120b">openai/gpt-oss-120b</option>
              <option value="openai/gpt-oss-20b">openai/gpt-oss-20b</option>
              <option value="qwen/qwen3.8-27b">qwen/qwen3.8-27b</option>
            </select>
          </div>
          <div className="form-azioni">
            <button
              type="button"
              className="btn btn--sec"
              onClick={() => testa("groq")}
              disabled={testInCorso === "groq" || !config.groq.apiKey}
            >
              {testInCorso === "groq" ? "Test in corso..." : "Testa connessione"}
            </button>
          </div>
          {testGroq && <p className="tenue">{testGroq}</p>}
        </div>

        {messaggio && <p className="alert alert--ok">{messaggio}</p>}
        {errore && <p className="alert alert--errore">{errore}</p>}

        <button
          type="button"
          className="btn btn--primario"
          onClick={salva}
          disabled={salvataggio}
        >
          {salvataggio ? "Salvataggio..." : "Salva impostazioni AI"}
        </button>
      </div>
    </Stato>
  );
}

function Utenti({ racc }) {
  const { dati, setDati, caricamento, errore } = racc;
  const [cerca, setCerca] = useState("");
  const io = auth.currentUser.uid;

  const aggiorna = async (u, campi) => {
    try {
      await updateDoc(doc(db, "users", u.id), campi);
      setDati((lista) => lista.map((x) => (x.id === u.id ? { ...x, ...campi } : x)));
    } catch (error) {
      console.error(error);
      alert("Operazione non riuscita.");
    }
  };

  const lista = dati
    .filter((u) => nomeUtente(u).toLowerCase().includes(cerca.toLowerCase()))
    .sort((a, b) => secondi(b.memberSince) - secondi(a.memberSince));

  return (
    <Stato caricamento={caricamento} errore={errore}>
      <input
        type="search"
        placeholder="🔍 Cerca utente per nome"
        value={cerca}
        onChange={(e) => setCerca(e.target.value)}
      />

      <p className="tenue">{lista.length} utenti</p>

      {lista.map((u) => (
        <div className="scheda admin-riga" key={u.id}>
          <div>
            <strong>{nomeUtente(u)}</strong>{" "}
            {u.role === "admin" && <span className="badge">🛡 Admin</span>}{" "}
            {u.verified && <span className="badge badge--approved">✅ Verificato</span>}{" "}
            {u.banned && <span className="badge badge--rejected">🚫 Sospeso</span>}{" "}
            {u.chatMuted && <span className="badge badge--pending">🔇 Silenziato</span>}
            <br />
            <small className="tenue">
              🚩 {u.reportsCount || 0} segnalazioni ·{" "}
              {u.occupation || "occupazione non indicata"}
              {u.onboardingCompleted ? "" : " · profilo da completare"}
            </small>
          </div>

          <div className="form-azioni">
            <button
              type="button"
              className="btn btn--sec btn--piccolo"
              onClick={() => aggiorna(u, { verified: !u.verified })}
            >
              {u.verified ? "Rimuovi verifica" : "✅ Verifica"}
            </button>

            <button
              type="button"
              className="btn btn--sec btn--piccolo"
              onClick={() => aggiorna(u, { chatMuted: !u.chatMuted })}
            >
              {u.chatMuted ? "🔊 Riattiva chat" : "🔇 Silenzia"}
            </button>

            {u.id !== io && (
              <>
                <button
                  type="button"
                  className="btn btn--sec btn--piccolo"
                  onClick={() =>
                    aggiorna(u, { role: u.role === "admin" ? "user" : "admin" })
                  }
                >
                  {u.role === "admin" ? "Togli admin" : "🛡 Rendi admin"}
                </button>

                <button
                  type="button"
                  className={"btn btn--piccolo " + (u.banned ? "btn--sec" : "btn--pericolo")}
                  onClick={() => aggiorna(u, { banned: !u.banned })}
                >
                  {u.banned ? "Riattiva account" : "🚫 Sospendi"}
                </button>
              </>
            )}
          </div>
        </div>
      ))}
    </Stato>
  );
}

/* ---------- Annunci ---------- */
function AnnunciAdmin({ utenti }) {
  const case_ = useRaccolta(PROPERTIES);
  const coinq = useRaccolta(ROOMMATES);

  const lista = [
    ...case_.dati.map((a) => ({ ...a, _tipo: PROPERTIES })),
    ...coinq.dati.map((a) => ({ ...a, _tipo: ROOMMATES })),
  ].sort((a, b) => secondi(b.createdAt) - secondi(a.createdAt));

  const aggiorna = async (a, campi) => {
    try {
      await updateDoc(doc(db, a._tipo, a.id), campi);
      await invalidaCacheAnnunci();
      const setter = a._tipo === PROPERTIES ? case_.setDati : coinq.setDati;
      setter((l) => l.map((x) => (x.id === a.id ? { ...x, ...campi } : x)));
    } catch (error) {
      console.error(error);
      alert("Operazione non riuscita.");
    }
  };

  const elimina = async (a) => {
    if (!window.confirm(`Eliminare definitivamente "${a.title}"?`)) return;
    try {
      await eliminaAnnuncioConChat(a.id, a._tipo);
      svuotaCacheLocaleAnnunci();
      const setter = a._tipo === PROPERTIES ? case_.setDati : coinq.setDati;
      setter((l) => l.filter((x) => x.id !== a.id));
    } catch (error) {
      console.error(error);
      alert("Eliminazione non riuscita.");
    }
  };

  return (
    <Stato
      caricamento={case_.caricamento || coinq.caricamento}
      errore={case_.errore || coinq.errore}
    >
      <p className="tenue">{lista.length} annunci</p>

      {lista.map((a) => (
        <div className="scheda admin-riga" key={`${a._tipo}-${a.id}`}>
          <div>
            <strong>{a.title}</strong>{" "}
            <span className="badge">
              {a._tipo === ROOMMATES
                ? a.roommateType === "cerco"
                  ? "🔎 Cerco posto letto"
                  : "📢 Offro posto letto"
                : a.roommateType === "cerco"
                  ? "🔎 Cerco casa"
                  : "📢 Offro casa"}
            </span>
            <br />
            <small className="tenue">
              ID #{a.publicId} · di{" "}
              {a.source === "excel"
                ? "📥 Excel"
                : a.guest
                  ? "Ospite"
                  : nomeUtente(utenti[a.ownerId])}{" "}
              ·{" "}
              <span className={a.status === "active" ? "stato stato--attivo" : "stato stato--off"}>
                {a.status === "active" ? "ATTIVO" : "NON DISPONIBILE"}
              </span>
              {a.verified ? " · ✅ verificato" : ""}
            </small>
            <br />
            <Link to={percorsoDettaglio(a._tipo, a.id)}>Apri annuncio</Link>
          </div>

          <div className="form-azioni">
            <button
              type="button"
              className="btn btn--sec btn--piccolo"
              onClick={() => aggiorna(a, { verified: !a.verified })}
            >
              {a.verified ? "Rimuovi verifica" : "✅ Verifica"}
            </button>
            <button
              type="button"
              className="btn btn--sec btn--piccolo"
              onClick={() =>
                aggiorna(a, { status: a.status === "active" ? "inactive" : "active" })
              }
            >
              {a.status === "active" ? "🔴 Sospendi" : "🟢 Riattiva"}
            </button>
            <button
              type="button"
              className="btn btn--pericolo btn--piccolo"
              onClick={() => elimina(a)}
            >
              🗑 Elimina
            </button>
          </div>
        </div>
      ))}
    </Stato>
  );
}

/* ---------- Import Excel ---------- */
const FOGLIO_EXCEL_URL =
  "https://docs.google.com/spreadsheets/d/1fNhTLU6x6qS8ts8GwhZZLNxOFusxG0xC/edit";

const dataOra = (valore) => {
  if (!valore) return "";
  const d = valore?.toDate ? valore.toDate() : new Date(valore);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("it-IT");
};

function ExcelAdmin() {
  const [stato, setStato] = useState(null);
  const [annunci, setAnnunci] = useState([]);
  const [caricamento, setCaricamento] = useState(true);
  const [errore, setErrore] = useState("");
  const [inCorso, setInCorso] = useState(false);
  const [feedback, setFeedback] = useState("");

  const caricaAnnunci = async () => {
    const [caseSnap, coinqSnap] = await Promise.all([
      getDocs(query(collection(db, PROPERTIES), where("source", "==", "excel"))),
      getDocs(query(collection(db, ROOMMATES), where("source", "==", "excel"))),
    ]);

    return [
      ...caseSnap.docs.map((d) => ({ id: d.id, _tipo: PROPERTIES, ...d.data() })),
      ...coinqSnap.docs.map((d) => ({ id: d.id, _tipo: ROOMMATES, ...d.data() })),
    ].sort((a, b) => secondi(b.updatedAt) - secondi(a.updatedAt));
  };

  useEffect(() => {
    let attivo = true;

    Promise.all([getDoc(doc(db, "excelImport", "stato")), caricaAnnunci()])
      .then(([snapStato, lista]) => {
        if (!attivo) return;
        setStato(snapStato.exists() ? snapStato.data() : null);
        setAnnunci(lista);
        setErrore("");
      })
      .catch((error) => {
        console.error(error);
        if (attivo) setErrore("Impossibile caricare i dati dell'import Excel.");
      })
      .finally(() => {
        if (attivo) setCaricamento(false);
      });

    return () => {
      attivo = false;
    };
  }, []);

  const controllaOra = async () => {
    setInCorso(true);
    setErrore("");
    setFeedback("");

    try {
      const dati = await importaAnnunciExcel();
      // Il Worker ha già invalidato la sua cache a fine import.
      svuotaCacheLocaleAnnunci();
      setStato(dati?.stato || null);
      setAnnunci(await caricaAnnunci());
      setFeedback("Controllo del foglio Excel completato.");
    } catch (error) {
      console.error(error);
      setErrore(error.message || "Controllo non riuscito.");
    } finally {
      setInCorso(false);
    }
  };

  return (
    <Stato caricamento={caricamento} errore="">
      {errore && <p className="alert alert--errore">{errore}</p>}

      <div className="scheda">
        <h3>📥 Annunci dal foglio Excel</h3>
        <p className="tenue">
          Ogni mattina alle 7 il sistema controlla automaticamente il foglio
          Google: pubblica i nuovi annunci trovati con l&apos;AI e aggiorna
          quelli già presenti.
        </p>
        <p>
          <a href={FOGLIO_EXCEL_URL} target="_blank" rel="noreferrer">
            Apri il foglio Excel di riferimento
          </a>
        </p>

        {stato ? (
          <>
            <p>
              Ultimo controllo: <strong>{dataOra(stato.lastRunAt)}</strong> ·{" "}
              {stato.esito === "errore" ? "non riuscito" : "completato"}
            </p>

            {stato.esito === "errore" ? (
              <p className="alert alert--errore">
                {stato.errore || "Import non riuscito."}
              </p>
            ) : (
              <p className="tenue">
                Righe nel foglio: {stato.righe} · nuovi: {stato.creati} ·
                aggiornati: {stato.aggiornati} · invariati: {stato.invariati} ·
                duplicati: {stato.duplicati || 0} · saltati: {stato.saltati} ·
                annunci Excel pubblicati: {stato.totaleExcel}
                {stato.modello ? ` · modello AI: ${stato.modello}` : ""}
              </p>
            )}

            {Array.isArray(stato.problemi) && stato.problemi.length > 0 && (
              <details>
                <summary>
                  Righe non pubblicate ({stato.problemi.length})
                </summary>
                <ul>
                  {stato.problemi.map((p) => (
                    <li key={p.n}>
                      Riga {p.n}: {p.titolo || "annuncio"} — {p.motivo}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        ) : (
          <p className="tenue">Nessun controllo eseguito finora.</p>
        )}

        {feedback && <p className="alert alert--ok">{feedback}</p>}

        <div className="form-azioni">
          <button
            type="button"
            className="btn btn--primario"
            onClick={controllaOra}
            disabled={inCorso}
          >
            {inCorso ? "Controllo in corso..." : "🔄 Controlla ora"}
          </button>
        </div>
      </div>

      <h2 className="sezione__titolo">
        Annunci importati ({annunci.length})
      </h2>

      {annunci.length === 0 && (
        <p className="tenue">Nessun annuncio importato dal foglio Excel.</p>
      )}

      {annunci.map((a) => (
        <div className="scheda admin-riga" key={`${a._tipo}-${a.id}`}>
          <div>
            <strong>{a.title}</strong>{" "}
            <span className="badge">
              {a._tipo === ROOMMATES ? "👥 Coinquilini" : "🏠 Casa"}
            </span>{" "}
            <span
              className={
                a.status === "active" ? "stato stato--attivo" : "stato stato--off"
              }
            >
              {a.status === "active" ? "ATTIVO" : "NON DISPONIBILE"}
            </span>
            <br />
            <small className="tenue">
              € {a.monthlyPrice}/mese · 📍{" "}
              {a.zone || a.subzone || "senza posizione"} · dal{" "}
              {a.availableFrom}
              {a.updatedAt ? ` · aggiornato ${dataOra(a.updatedAt)}` : ""}
            </small>
            <br />
            <Link to={percorsoDettaglio(a._tipo, a.id)}>Apri annuncio</Link>
            {a.sourceUrl && (
              <>
                {" · "}
                <a href={a.sourceUrl} target="_blank" rel="noreferrer">
                  Post originale
                </a>
              </>
            )}
          </div>
        </div>
      ))}
    </Stato>
  );
}

/* ---------- Segnalazioni ---------- */
function Segnalazioni({ utenti }) {
  const { dati, setDati, caricamento, errore } = useRaccolta("reports");
  const [soloAperte, setSoloAperte] = useState(true);

  const lista = dati
    .filter((r) => !soloAperte || (r.status || "open") === "open")
    .sort((a, b) => secondi(b.createdAt) - secondi(a.createdAt));

  const segna = async (r, status) => {
    try {
      await updateDoc(doc(db, "reports", r.id), { status });
      setDati((l) => l.map((x) => (x.id === r.id ? { ...x, status } : x)));
    } catch (error) {
      console.error(error);
      alert("Operazione non riuscita.");
    }
  };

  const eliminaReport = async (r) => {
    try {
      await deleteDoc(doc(db, "reports", r.id));
      setDati((l) => l.filter((x) => x.id !== r.id));
    } catch (error) {
      console.error(error);
      alert("Operazione non riuscita.");
    }
  };

  const sospendiAnnuncio = async (r) => {
    try {
      await updateDoc(doc(db, r.listingType, r.listingId), { status: "inactive" });
      await invalidaCacheAnnunci();
      await segna(r, "resolved");
      alert("Annuncio sospeso e segnalazione chiusa.");
    } catch (error) {
      console.error(error);
      alert("Annuncio non trovato o operazione non riuscita.");
    }
  };

  const eliminaAnnuncio = async (r) => {
    if (!window.confirm("Eliminare definitivamente l'annuncio segnalato?")) return;
    try {
      await eliminaAnnuncioConChat(r.listingId, r.listingType);
      svuotaCacheLocaleAnnunci();
      await segna(r, "resolved");
      alert("Annuncio eliminato e segnalazione chiusa.");
    } catch (error) {
      console.error(error);
      alert("Operazione non riuscita.");
    }
  };

  return (
    <Stato caricamento={caricamento} errore={errore}>
      <label className="check">
        <input
          type="checkbox"
          checked={soloAperte}
          onChange={(e) => setSoloAperte(e.target.checked)}
        />
        Mostra solo le segnalazioni aperte
      </label>

      {lista.length === 0 && <p className="tenue">Nessuna segnalazione.</p>}

      {lista.map((r) => (
        <div className="scheda" key={r.id}>
          <div className="admin-riga">
            <div>
              <strong>🚩 {r.reason}</strong>{" "}
              <span
                className={
                  "badge " + ((r.status || "open") === "open" ? "badge--pending" : "badge--approved")
                }
              >
                {(r.status || "open") === "open" ? "Aperta" : "Risolta"}
              </span>
              <br />
              <small className="tenue">
                Annuncio: {r.listingTitle || r.listingId} · segnalato da{" "}
                {nomeUtente(utenti[r.reporterId])} · proprietario{" "}
                {nomeUtente(utenti[r.ownerId])}
              </small>
              {r.details && <p className="richiesta__intro">“{r.details}”</p>}
              <Link to={percorsoDettaglio(r.listingType, r.listingId)}>Apri annuncio</Link>
            </div>
          </div>

          <div className="form-azioni">
            {(r.status || "open") === "open" ? (
              <button type="button" className="btn btn--primario btn--piccolo" onClick={() => segna(r, "resolved")}>
                ✔ Segna risolta
              </button>
            ) : (
              <button type="button" className="btn btn--sec btn--piccolo" onClick={() => segna(r, "open")}>
                Riapri
              </button>
            )}
            <button type="button" className="btn btn--sec btn--piccolo" onClick={() => sospendiAnnuncio(r)}>
              🔴 Sospendi annuncio
            </button>
            <button type="button" className="btn btn--pericolo btn--piccolo" onClick={() => eliminaAnnuncio(r)}>
              🗑 Elimina annuncio
            </button>
            <button type="button" className="btn btn--sec btn--piccolo" onClick={() => eliminaReport(r)}>
              Elimina segnalazione
            </button>
          </div>
        </div>
      ))}
    </Stato>
  );
}

/* ---------- Chat ---------- */
function ChatAdmin({ utenti }) {
  const { dati, setDati, caricamento, errore } = useRaccolta("chatMessages", 100);

  const lista = [...dati].sort((a, b) => secondi(b.createdAt) - secondi(a.createdAt));

  const elimina = async (m) => {
    if (
      !window.confirm(
        "Eliminare questo messaggio? Verrà salvato nella lista dei messaggi eliminati."
      )
    ) {
      return;
    }

    const collegato = Boolean(m.listingId) && (m.listingType === PROPERTIES || m.listingType === ROOMMATES);

    try {
      await archiviaEdEliminaMessaggio(m);
      if (collegato) {
        setDati((l) =>
          l.map((x) =>
            x.id === m.id
              ? {
                  ...x,
                  deleted: true,
                  text: "questo messaggio è stato eliminato",
                  hasContact: false,
                  hasLink: false,
                }
              : x
          )
        );
      } else {
        setDati((l) => l.filter((x) => x.id !== m.id));
      }
    } catch (error) {
      console.error(error);
      alert("Eliminazione non riuscita.");
    }
  };

  return (
    <Stato caricamento={caricamento} errore={errore}>
      <p className="tenue">Ultimi {lista.length} messaggi</p>

      {lista.map((m) => (
        <div className="scheda admin-riga" key={m.id}>
          <div>
            <small className="tenue">
              {m.type === "listing"
                ? "🏠 Messaggio di servizio"
                : m.guest || !m.senderId
                  ? "Ospite"
                  : nomeUtente(utenti[m.senderId])}
              {m.createdAt?.toDate ? ` · ${m.createdAt.toDate().toLocaleString("it-IT")}` : ""}
            </small>
            <br />
            {m.text}
          </div>
          {m.deleted !== true && (
            <button type="button" className="btn btn--pericolo btn--piccolo" onClick={() => elimina(m)}>
              🗑 Elimina
            </button>
          )}
        </div>
      ))}
    </Stato>
  );
}

/* ---------- Messaggi eliminati ---------- */
function Eliminati({ utenti }) {
  const { dati, setDati, caricamento, errore } = useRaccolta("deletedMessages", 200);

  const lista = [...dati].sort(
    (a, b) => secondi(b.deletedAt) - secondi(a.deletedAt)
  );

  const eliminaDefinitivamente = async (m) => {
    if (!window.confirm("Eliminare definitivamente questo messaggio dall'archivio?")) {
      return;
    }
    try {
      await deleteDoc(doc(db, "deletedMessages", m.id));
      setDati((l) => l.filter((x) => x.id !== m.id));
    } catch (error) {
      console.error(error);
      alert("Operazione non riuscita.");
    }
  };

  return (
    <Stato caricamento={caricamento} errore={errore}>
      <p className="tenue">
        Archivio dei messaggi eliminati dalla chat. Questa lista è visibile solo
        agli amministratori. Totale: {lista.length}.
      </p>

      {lista.length === 0 && (
        <p className="tenue">Nessun messaggio eliminato.</p>
      )}

      {lista.map((m) => (
        <div className="scheda admin-riga" key={m.id}>
          <div>
            <small className="tenue">
              {m.type === "listing"
                ? "🏠 Messaggio di servizio"
                : m.guest
                  ? "👤 Ospite"
                  : `👤 ${m.senderName || nomeUtente(utenti[m.senderId])}`}
              {m.originalCreatedAt?.toDate
                ? ` · scritto il ${m.originalCreatedAt.toDate().toLocaleString("it-IT")}`
                : ""}
              <br />
              🗑 Eliminato da{" "}
              {m.deletedBy === auth.currentUser.uid
                ? "te"
                : m.deletedBy === "sistema"
                  ? "Sistema"
                  : nomeUtente(utenti[m.deletedBy])}
              {m.deletedAt?.toDate
                ? ` · ${m.deletedAt.toDate().toLocaleString("it-IT")}`
                : ""}
            </small>
            <br />
            {m.text || "(messaggio vuoto)"}
          </div>
          <button
            type="button"
            className="btn btn--pericolo btn--piccolo"
            onClick={() => eliminaDefinitivamente(m)}
          >
            🗑 Elimina
          </button>
        </div>
      ))}
    </Stato>
  );
}

/* ---------- Comunicazioni di servizio ---------- */
function ComunicazioniAdmin({ utenti }) {
  const { dati, setDati, caricamento, errore } = useRaccolta("comunicazioniServizio", 100);
  const [titolo, setTitolo] = useState("");
  const [testo, setTesto] = useState("");
  const [invio, setInvio] = useState(false);
  const [messaggio, setMessaggio] = useState("");
  const [erroreInvio, setErroreInvio] = useState("");

  const lista = [...dati].sort(
    (a, b) => secondi(b.createdAt) - secondi(a.createdAt)
  );

  const pubblica = async (e) => {
    e.preventDefault();
    const titoloPulito = titolo.trim();
    const testoPulito = testo.trim();

    if (!titoloPulito) return setErroreInvio("Inserisci il titolo.");
    if (!testoPulito) return setErroreInvio("Inserisci il testo della comunicazione.");

    setInvio(true);
    setErroreInvio("");
    setMessaggio("");

    try {
      const ref = await addDoc(collection(db, "comunicazioniServizio"), {
        title: titoloPulito,
        text: testoPulito,
        active: true,
        createdBy: auth.currentUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const destinatari = Object.keys(utenti).filter(
        (uid) => uid !== auth.currentUser.uid
      );
      let inviate = 0;
      let fallite = 0;

      for (let i = 0; i < destinatari.length; i += 400) {
        const gruppo = destinatari.slice(i, i + 400);
        const batch = writeBatch(db);

        gruppo.forEach((uid) => {
          batch.set(doc(collection(db, "notifications")), {
            userId: uid,
            type: "service",
            message: `${titoloPulito}: ${testoPulito}`.slice(0, 900),
            listingId: null,
            listingType: null,
            decision: null,
            read: false,
            createdAt: serverTimestamp(),
          });
        });

        try {
          await batch.commit();
          inviate += gruppo.length;
        } catch (error) {
          console.error("Notifiche comunicazione non inviate:", error);
          fallite += gruppo.length;
        }
      }

      setDati((l) => [
        {
          id: ref.id,
          title: titoloPulito,
          text: testoPulito,
          active: true,
          createdAt: Timestamp.now(),
        },
        ...l,
      ]);
      setTitolo("");
      setTesto("");
      setMessaggio(
        inviate > 0
          ? `Comunicazione pubblicata. Notifica inviata a ${inviate} utenti${
              fallite ? ` (${fallite} non riuscite)` : ""
            }.`
          : "Comunicazione pubblicata."
      );
    } catch (error) {
      console.error(error);
      setErroreInvio("Pubblicazione non riuscita.");
    } finally {
      setInvio(false);
    }
  };

  const cambiaVisibile = async (c) => {
    try {
      const nuovo = c.active === false;
      await updateDoc(doc(db, "comunicazioniServizio", c.id), {
        active: nuovo,
        updatedAt: serverTimestamp(),
      });
      setDati((l) =>
        l.map((x) => (x.id === c.id ? { ...x, active: nuovo } : x))
      );
    } catch (error) {
      console.error(error);
      alert("Operazione non riuscita.");
    }
  };

  const eliminaComunicazione = async (c) => {
    if (!window.confirm("Eliminare questa comunicazione?")) return;
    try {
      await deleteDoc(doc(db, "comunicazioniServizio", c.id));
      setDati((l) => l.filter((x) => x.id !== c.id));
    } catch (error) {
      console.error(error);
      alert("Operazione non riuscita.");
    }
  };

  return (
    <Stato caricamento={caricamento} errore={errore}>
      <form className="scheda" onSubmit={pubblica} noValidate>
        <h3>📢 Nuova comunicazione di servizio</h3>
        <p className="tenue">
          La comunicazione appare nella Home e in Notifiche. Ogni utente
          registrato riceve anche una notifica nell&apos;app.
        </p>

        <div className="campo">
          <label htmlFor="com-titolo">Titolo</label>
          <input
            id="com-titolo"
            type="text"
            maxLength={100}
            value={titolo}
            onChange={(e) => setTitolo(e.target.value)}
          />
        </div>

        <div className="campo">
          <label htmlFor="com-testo">Testo</label>
          <textarea
            id="com-testo"
            maxLength={1000}
            rows={3}
            value={testo}
            onChange={(e) => setTesto(e.target.value)}
          />
        </div>

        {erroreInvio && <p className="alert alert--errore">{erroreInvio}</p>}
        {messaggio && <p className="alert alert--ok">{messaggio}</p>}

        <button
          type="submit"
          className="btn btn--primario"
          disabled={invio}
        >
          {invio ? "Pubblicazione..." : "📢 Pubblica comunicazione"}
        </button>
      </form>

      <h2 className="sezione__titolo">Comunicazioni pubblicate</h2>
      {lista.length === 0 && (
        <p className="tenue">Nessuna comunicazione pubblicata.</p>
      )}

      {lista.map((c) => (
        <div className="scheda admin-riga" key={c.id}>
          <div>
            <strong>📢 {c.title}</strong>{" "}
            <span
              className={
                "badge " + (c.active === false ? "badge--rejected" : "badge--approved")
              }
            >
              {c.active === false ? "Nascosta" : "Attiva"}
            </span>
            <p className="comunicazione__testo">{c.text}</p>
            <small className="tenue">
              {c.createdAt?.toDate
                ? c.createdAt.toDate().toLocaleString("it-IT")
                : ""}
            </small>
          </div>
          <div className="form-azioni">
            <button
              type="button"
              className="btn btn--sec btn--piccolo"
              onClick={() => cambiaVisibile(c)}
            >
              {c.active === false ? "👁 Mostra" : "🙈 Nascondi"}
            </button>
            <button
              type="button"
              className="btn btn--pericolo btn--piccolo"
              onClick={() => eliminaComunicazione(c)}
            >
              🗑 Elimina
            </button>
          </div>
        </div>
      ))}
    </Stato>
  );
}

/* ---------- Pagina ---------- */
function AdminDashboard() {
  const { isAdmin, caricamento } = useUtente();
  const [tab, setTab] = useState("panoramica");
  const utentiRacc = useRaccolta("users", 500);

  const utenti = Object.fromEntries(utentiRacc.dati.map((u) => [u.id, u]));

  if (caricamento) {
    return (
      <PageContainer>
        <p className="caricamento">Caricamento...</p>
      </PageContainer>
    );
  }

  if (!isAdmin) {
    return (
      <PageContainer>
        <div className="vuoto">
          <p>🔒 Area riservata agli amministratori.</p>
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <h1 className="titolo-pagina">🛡 Dashboard community</h1>

      <div className="tabs tabs--scroll" role="tablist">
        {TABS.map(([chiave, etichetta]) => (
          <button
            type="button"
            key={chiave}
            role="tab"
            aria-selected={tab === chiave}
            className={"tab" + (tab === chiave ? " is-attiva" : "")}
            onClick={() => setTab(chiave)}
          >
            {etichetta}
          </button>
        ))}
      </div>

      {tab === "panoramica" && <Panoramica />}
      {tab === "impostazioni" && <Impostazioni />}
      {tab === "ai" && <AIAdmin />}
      {tab === "utenti" && <Utenti racc={utentiRacc} />}
      {tab === "annunci" && <AnnunciAdmin utenti={utenti} />}
      {tab === "excel" && <ExcelAdmin />}
      {tab === "mappa" && <MappaAdmin />}
      {tab === "segnalazioni" && <Segnalazioni utenti={utenti} />}
      {tab === "chat" && <ChatAdmin utenti={utenti} />}
      {tab === "eliminati" && <Eliminati utenti={utenti} />}
      {tab === "comunicazioni" && <ComunicazioniAdmin utenti={utenti} />}
    </PageContainer>
  );
}

export default AdminDashboard;