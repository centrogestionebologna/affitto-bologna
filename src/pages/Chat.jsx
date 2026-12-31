import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  collection,
  deleteDoc,
  doc,
  endBefore,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from "firebase/firestore";

import { auth, db } from "../firebase";
import useUtente from "../hooks/useUtente";
import { registraAccesso } from "../services/statistiche";
import {
  archiviaEdEliminaMessaggio,
  inviaMessaggioASpotted,
} from "../services/chat";
import { pubblicaAnnuncioDaMessaggio } from "../services/sincronia";
import { inviaNotificaAdmin } from "../services/notificheAdmin";
import { SPOTTED_CHAT_URL } from "../utils/chatBridge";
import { ricordaAnnuncioOspiteLocale } from "../services/ospiti";
import {
  caricaAnnunci,
  segnaCacheDaRicaricare,
} from "../services/annunciCache";
import {
  ROOMMATES,
  corpoAnnuncioChat,
  etichettaAnnuncioChat,
  messaggioAnnuncio,
  nomePubblico,
  secondi,
  testoAnnuncioChat,
} from "../utils/helpers";
import { mascheraContatti, mascheraLink, trovaLink } from "../utils/contatti";
import { segnaChatLetta } from "../utils/chatLetta";
import { MenuNavigazione } from "../components/Navbar";
import ContattaChatModal from "../components/ContattaChatModal";
import AnnuncioPopup from "../components/AnnuncioPopup";

const COLORI = ["#1f7a8c", "#7b4fa3", "#2d7d46", "#b0356a", "#3a5fb0", "#a0701a"];

// Messaggi caricati all'apertura: il resto si chiede solo con il pulsante.
const MESSAGGI_CARICATI = 50;
const MESSAGGI_OSPITE = 30;
const MESSAGGI_PRECEDENTI = 50;
const MESSAGGI_PRECEDENTI_OSPITE = 30;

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

const autoreOspite = (messaggio) =>
  messaggio.guest === true || !messaggio.senderId;

function ContattoLink({ contatto }) {
  if (contatto.tipo === "telefono") {
    return (
      <a
        className="msg__contatto-link"
        href={`tel:${String(contatto.valore).replace(/[^\d+]/g, "")}`}
      >
        📞 {contatto.valore}
      </a>
    );
  }

  if (contatto.tipo === "email") {
    return (
      <a className="msg__contatto-link" href={`mailto:${contatto.valore}`}>
        ✉ {contatto.valore}
      </a>
    );
  }

  const handle = String(contatto.valore).replace(/^@/, "");

  return (
    <a
      className="msg__contatto-link"
      href={`https://instagram.com/${handle}`}
      target="_blank"
      rel="noreferrer"
    >
      📷 {contatto.valore}
    </a>
  );
}

function Chat() {
  const navigate = useNavigate();
  const { profilo, isAdmin } = useUtente();
  const utente = auth.currentUser;
  const uid = utente?.uid || "";

  const [messaggi, setMessaggi] = useState([]);
  const [messaggiFissati, setMessaggiFissati] = useState([]);
const [indiceFissato, setIndiceFissato] = useState(0);
  const [impostazioni, setImpostazioni] = useState({});
  const [testo, setTesto] = useState("");
  const [inviando, setInviando] = useState(false);
  const [errore, setErrore] = useState("");
  const [tastiera, setTastiera] = useState(false);
  const [contattiRivelati, setContattiRivelati] = useState({});
  const [richiesteContatto, setRichiesteContatto] = useState({});
  const [contattoInCorso, setContattoInCorso] = useState("");
  const [messaggioDaContattare, setMessaggioDaContattare] = useState(null);
  const [annuncioAperto, setAnnuncioAperto] = useState(null);
  const [avvisoNotifiche, setAvvisoNotifiche] = useState("");
  const [caricandoPrecedenti, setCaricandoPrecedenti] = useState(false);
  const [haPrecedenti, setHaPrecedenti] = useState(true);
  const [catalogo, setCatalogo] = useState([]);
  const [fissatoDaMostrare, setFissatoDaMostrare] = useState(null);

  const listaRef = useRef(null);
  const messaggiRef = useRef({});
  const finestraChatRef = useRef(new Set());
  const staInFondo = useRef(true);
  const inputFocus = useRef(false);
  const baseline = useRef(window.innerHeight);
  const aggiornaRef = useRef(null);

  // Blocca lo scroll della pagina e segue l'area visibile (tastiera)
  useEffect(() => {
    const root = document.documentElement;
    const vv = window.visualViewport;
    root.classList.add("chat-attiva");

    const aggiorna = () => {
      const h = vv ? vv.height : window.innerHeight;
      const t = vv ? vv.offsetTop : 0;
      if (!inputFocus.current) baseline.current = Math.max(h, window.innerHeight);
      root.style.setProperty("--vvh", `${h}px`);
      root.style.setProperty("--vvt", `${t}px`);
      setTastiera(inputFocus.current && h < baseline.current - 120);
    };

    aggiornaRef.current = aggiorna;
    aggiorna();

    vv?.addEventListener("resize", aggiorna);
    vv?.addEventListener("scroll", aggiorna);
    window.addEventListener("resize", aggiorna);

    return () => {
      root.classList.remove("chat-attiva");
      root.style.removeProperty("--vvh");
      root.style.removeProperty("--vvt");
      vv?.removeEventListener("resize", aggiorna);
      vv?.removeEventListener("scroll", aggiorna);
      window.removeEventListener("resize", aggiorna);
    };
  }, []);

  // Conta gli accessi in chat come ospite (una volta per sessione).
  useEffect(() => {
    if (!uid) registraAccesso("ospitiChat");
  }, [uid]);

  // Segna la chat come letta: il numero di messaggi non letti sparisce.
  useEffect(() => {
    if (uid) segnaChatLetta(uid);
  }, [uid, messaggi]);

  useEffect(() => {
    const limite = auth.currentUser ? MESSAGGI_CARICATI : MESSAGGI_OSPITE;
    const q = query(
      collection(db, "chatMessages"),
      orderBy("createdAt", "desc"),
      limit(limite)
    );

    return onSnapshot(
      q,
      (snap) => {
        const tutti = snap.docs.map((d) => ({
          id: d.id,
          ...d.data({ serverTimestamps: "estimate" }),
        }));
        const idsOra = new Set(tutti.map((m) => m.id));
        const spariti = new Set();
        finestraChatRef.current.forEach((id) => {
          if (!idsOra.has(id)) spariti.add(id);
        });
        finestraChatRef.current = idsOra;

        // I messaggi eliminati non compaiono più in chat.
        const nuovi = tutti.filter((m) => m.deleted !== true);

        // Unisce i nuovi messaggi a quelli già caricati: nessun buco
        // quando la finestra scorre o dopo "Carica messaggi precedenti".
        setMessaggi((precedenti) => {
          const mappa = new Map(
            precedenti
              .filter((m) => m.deleted !== true && !spariti.has(m.id))
              .map((m) => [m.id, m])
          );
          nuovi.forEach((m) => mappa.set(m.id, m));
          return [...mappa.values()].sort(
            (a, b) => secondi(a.createdAt) - secondi(b.createdAt)
          );
        });
        setErrore("");
      },
      (error) => {
        console.error(error);
        setErrore("Impossibile caricare la chat.");
      }
    );
  }, []);

  useEffect(() => {
    return onSnapshot(
      doc(db, "settings", "community"),
      (snap) => setImpostazioni(snap.exists() ? snap.data() : {}),
      () => setImpostazioni({})
    );
  }, []);

  // Serve a mostrare tipologia, zona, prezzo e cuore rosa/blu dei messaggi
  // che annunciano un annuncio, anche se il testo salvato è quello vecchio.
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

  // Stato delle richieste di contatto inviate dal lettore: serve a capire
  // quali contatti nascosti sono già sbloccati o in attesa di approvazione.
  useEffect(() => {
    const utenteCorrente = auth.currentUser;

    if (!utenteCorrente) return undefined;

    const q = query(
      collection(db, "contactRequests"),
      where("fromId", "==", utenteCorrente.uid)
    );

    return onSnapshot(
      q,
      (snap) => {
        const mappa = {};

        snap.docs.forEach((documento) => {
          const dati = documento.data();
          if (dati.listingType === "chat") {
            mappa[dati.listingId] = dati.status || "pending";
          }
        });

        setRichiesteContatto(mappa);
      },
      (error) => {
        console.error("Impossibile leggere le richieste di contatto:", error);
      }
    );
  }, []);

  useEffect(() => {
    const el = listaRef.current;
    if (el && staInFondo.current) el.scrollTop = el.scrollHeight;
  }, [messaggi]);

  // Quando si apre/chiude la tastiera resta visibile l'ultimo messaggio
  useEffect(() => {
    const el = listaRef.current;
    if (el && staInFondo.current) el.scrollTop = el.scrollHeight;
  }, [tastiera]);

  const onScroll = () => {
    const el = listaRef.current;
    staInFondo.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const chatChiusa = impostazioni.chatEnabled === false && !isAdmin;
  const soloAdmin = impostazioni.chatWriteMode === "admin" && !isAdmin;
  const silenziato = Boolean(profilo?.chatMuted);
  const puoScrivere =
    !chatChiusa && !soloAdmin && (utente ? !silenziato : true);

  const nomeMio = profilo
    ? nomePubblico(profilo.firstName, profilo.lastName)
    : utente
      ? "Utente"
      : "Ospite";

  const invia = async (e) => {
    e?.preventDefault();
    const t = testo.trim();
    if (!t || inviando) return;

    setInviando(true);
    setErrore("");
    staInFondo.current = true;

    const testoOriginale = testo;
    setTesto("");

    const { testo: testoMascherato, contatti, links } = mascheraContatti(t);
    const messaggioRef = doc(collection(db, "chatMessages"));
    const batch = writeBatch(db);

    batch.set(messaggioRef, {
      type: "user",
      text: testoMascherato,
      senderId: utente ? uid : "",
      senderName: utente ? nomeMio || "Utente" : "",
      senderRole: utente ? profilo?.role || "user" : "user",
      guest: !utente,
      hasContact: contatti.length > 0,
      hasLink: links.length > 0,
      createdAt: serverTimestamp(),
    });

    if (contatti.length > 0) {
      batch.set(doc(db, "chatContacts", messaggioRef.id), {
        messageId: messaggioRef.id,
        authorId: utente ? uid : "",
        authorIsGuest: !utente,
        contacts: contatti,
        createdAt: serverTimestamp(),
      });
    }

    if (links.length > 0) {
      batch.set(doc(db, "chatLinks", messaggioRef.id), {
        messageId: messaggioRef.id,
        authorId: utente ? uid : "",
        authorIsGuest: !utente,
        links,
        createdAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();

      if (utente) {
        inviaMessaggioASpotted(messaggioRef.id);
        inviaNotificaAdmin(
          "messaggioChat",
          `${nomeMio}: ${testoMascherato.slice(0, 140)}`,
          { url: "/chat" }
        );
      }

      // Ogni messaggio viene esaminato dall'AI: se è un annuncio viene
      // pubblicato tra gli annunci del sistema. L'invio non dipende da questo.
      pubblicaAnnuncioDaMessaggio(messaggioRef.id)
        .then(async (risultato) => {
          if (!risultato?.pubblicato) return;
          // Il Worker ha gia aggiornato la cache: allinea il browser al
          // prossimo caricamento di liste e mappa.
          await segnaCacheDaRicaricare([risultato.listingType]);
          if (risultato.guest && risultato.token) {
            ricordaAnnuncioOspiteLocale({
              id: risultato.listingId,
              tipo: risultato.listingType,
              token: risultato.token,
              title: risultato.listingTitle,
              createdAt: Date.now(),
            });
          }
        })
        .catch((error) => {
          console.warn(
            "Pubblicazione annuncio da chat non riuscita:",
            error.message
          );
        });
    } catch (error) {
      console.error(error);
      setTesto((valore) => valore || testoOriginale);
      setErrore(
        error.code === "permission-denied"
          ? "Non è possibile scrivere in chat in questo momento."
          : "Messaggio non inviato."
      );
    } finally {
      setInviando(false);
    }
  };

  const rivelaContatto = async (messaggio) => {
    if (contattiRivelati[messaggio.id] || contattoInCorso === messaggio.id) {
      return;
    }

    setContattoInCorso(messaggio.id);
    setErrore("");

    try {
      const snap = await getDoc(doc(db, "chatContacts", messaggio.id));

      if (!snap.exists()) {
        setErrore("Il contatto non è più disponibile.");
        return;
      }

      const contatti = Array.isArray(snap.data().contacts)
        ? snap.data().contacts.filter(
            (contatto) => contatto && contatto.tipo && contatto.valore
          )
        : [];

      setContattiRivelati((precedenti) => ({
        ...precedenti,
        [messaggio.id]: contatti,
      }));
    } catch (error) {
      console.error(error);
      setErrore(
        "Non hai ancora il permesso di vedere questo contatto: invia una richiesta e attendi l'approvazione."
      );
    } finally {
      setContattoInCorso("");
    }
  };

  const gestisciContatto = (messaggio) => {
    if (!utente) {
      navigate("/", { state: { motivo: "contatto" } });
      return;
    }

    const stato = richiesteContatto[`chat_${messaggio.id}`];

    if (
      messaggio.senderId === uid ||
      autoreOspite(messaggio) ||
      stato === "approved"
    ) {
      rivelaContatto(messaggio);
      return;
    }

    if (stato === "pending" || stato === "rejected") return;

    setMessaggioDaContattare(messaggio);
  };

  const apriLink = async (messaggio) => {
    if (!utente) {
      navigate("/", { state: { motivo: "link" } });
      return;
    }

    setErrore("");
    let links = trovaLink(messaggio.text || "");

    try {
      const snap = await getDoc(doc(db, "chatLinks", messaggio.id));
      if (snap.exists() && Array.isArray(snap.data().links)) {
        links = snap.data().links;
      }
    } catch (error) {
      console.error("Link non recuperato:", error);
    }

    const link = links[0];
    if (!link) {
      setErrore("Link non disponibile.");
      return;
    }

    const url = /^https?:\/\//i.test(link) ? link : `https://${link}`;
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const clicNotifiche = () => {
    if (!utente) {
      setAvvisoNotifiche(
        "Devi essere registrato per attivare le notifiche sulla chat."
      );
      return;
    }

    navigate("/notifiche");
  };

  const etichettaContatto = (messaggio) => {
    if (contattoInCorso === messaggio.id) return "Attendi...";

    const stato = richiesteContatto[`chat_${messaggio.id}`];

    if (stato === "pending") return "⏳ Richiesta inviata";
    if (stato === "rejected") return "❌ Richiesta non accettata";

    return "CONTATTA";
  };

const caricaPrecedenti = async () => {
  if (caricandoPrecedenti || !haPrecedenti) return;

  const piuVecchio = messaggi[0];
  const quando = piuVecchio?.createdAt;

  if (!quando || typeof quando.seconds !== "number") {
    setHaPrecedenti(false);
    return;
  }

  const limite = utente ? MESSAGGI_PRECEDENTI : MESSAGGI_PRECEDENTI_OSPITE;
  setCaricandoPrecedenti(true);
  setErrore("");

  try {
    const snap = await getDocs(
      query(
        collection(db, "chatMessages"),
        orderBy("createdAt", "desc"),
        endBefore(quando),
        limit(limite)
      )
    );

    const vecchi = snap.docs
      .map((d) => ({
        id: d.id,
        ...d.data({ serverTimestamps: "estimate" }),
      }))
      .filter((m) => m.deleted !== true);

    if (vecchi.length < limite) setHaPrecedenti(false);

    if (vecchi.length > 0) {
      const el = listaRef.current;
      const altezzaPrima = el ? el.scrollHeight : 0;

      setMessaggi((precedenti) => {
        const mappa = new Map(precedenti.map((m) => [m.id, m]));
        vecchi.forEach((m) => mappa.set(m.id, m));
        return [...mappa.values()].sort(
          (a, b) => secondi(a.createdAt) - secondi(b.createdAt)
        );
      });

      // Mantiene fermo il punto in cui si stava leggendo.
      window.requestAnimationFrame(() => {
        const lista = listaRef.current;
        if (lista && altezzaPrima) {
          lista.scrollTop += lista.scrollHeight - altezzaPrima;
        }
      });
    }
  } catch (error) {
    console.error(error);
    setErrore("Impossibile caricare i messaggi precedenti.");
  } finally {
    setCaricandoPrecedenti(false);
  }
};

const fissaMessaggio = async (messaggio) => {
  if (!isAdmin) return;

  try {
    const annuncioChat = messaggioAnnuncio(messaggio);
    await setDoc(doc(db, "chatPins", messaggio.id), {
      messageId: messaggio.id,
      type: messaggio.type || "user",
      text: annuncioChat
        ? testoAnnuncioChat(messaggio, catalogo)
        : messaggio.text || "",
      senderId: messaggio.senderId || "",
      senderName: annuncioChat
        ? "Annuncio"
        : autoreOspite(messaggio)
          ? "Ospite"
          : messaggio.senderName || "Utente",
      listingId: messaggio.listingId || null,
      listingType: messaggio.listingType || null,
      pinnedBy: uid,
      pinnedAt: serverTimestamp(),
    });

  } catch (error) {
    console.error(error);
    setErrore("Impossibile fissare il messaggio.");
  }
};

const rimuoviFissato = async (messageId) => {
  if (!isAdmin) return;

  try {
    await deleteDoc(doc(db, "chatPins", messageId));
  } catch (error) {
    console.error(error);
    setErrore("Impossibile rimuovere il messaggio fissato.");
  }
};

const messaggioGiaFissato = (messageId) =>
  messaggiFissati.some((fissato) => fissato.messageId === messageId);

const cambiaMessaggioFissato = (direzione) => {
  if (messaggiFissati.length <= 1) return;

  setIndiceFissato((indiceAttuale) => {
    return (
      indiceAttuale +
      direzione +
      messaggiFissati.length
    ) % messaggiFissati.length;
  });
};

const apriFissato = (fissato) => {
  const elemento = messaggiRef.current[fissato.messageId];

  if (elemento) {
    elemento.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });

    elemento.classList.add("chat__messaggio--evidenziato");

    window.setTimeout(() => {
      elemento.classList.remove("chat__messaggio--evidenziato");
    }, 1800);
    return;
  }

  // Il messaggio fissato non è tra quelli caricati (es. è fuori dagli ultimi
  // 30): mostriamo il contenuto completo salvato nel pin.
  setFissatoDaMostrare(fissato);
};

const elimina = async (messaggio) => {
  const id = messaggio.id;

  if (
    !window.confirm(
      "Eliminare questo messaggio? Verrà salvato nella lista dei messaggi eliminati, visibile solo agli amministratori."
    )
  ) {
    return;
  }

  try {
    await archiviaEdEliminaMessaggio(messaggio);

    if (isAdmin && messaggioGiaFissato(id)) {
      try {
        await deleteDoc(doc(db, "chatPins", id));
      } catch (pinError) {
        console.error(
          "Il messaggio è stato eliminato, ma non è stato possibile rimuovere il pin:",
          pinError
        );
      }
    }

  } catch (error) {
    console.error(error);
    setErrore("Impossibile eliminare il messaggio.");
  }
};

useEffect(() => {
  const q = auth.currentUser
    ? query(
        collection(db, "chatPins"),
        orderBy("pinnedAt", "desc"),
        limit(20)
      )
    : query(
        collection(db, "chatPins"),
        orderBy("pinnedAt", "desc"),
        limit(5)
      );

  return onSnapshot(
    q,
    (snap) => {
      const fissati = snap.docs.map((documento) => ({
        id: documento.id,
        ...documento.data({
          serverTimestamps: "estimate",
        }),
      }));

      setMessaggiFissati(fissati);

      setIndiceFissato((indiceAttuale) => {
        if (fissati.length === 0) return 0;
        return Math.min(indiceAttuale, fissati.length - 1);
      });
    },
    (error) => {
      console.error("Impossibile caricare i messaggi fissati:", error);
    }
  );
}, []);

  const dateMessaggi = messaggi.map((m) =>
    m.createdAt?.toDate ? m.createdAt.toDate() : new Date()
  );

  const fissatoMostrato = fissatoDaMostrare;
  const fissatoMostratoAnnuncio = Boolean(
    fissatoMostrato?.listingId && fissatoMostrato?.listingType
  );
  const testoFissatoMostrato = fissatoMostrato
    ? fissatoMostratoAnnuncio
      ? testoAnnuncioChat(
          {
            listingId: fissatoMostrato.listingId,
            listingType: fissatoMostrato.listingType,
            text: fissatoMostrato.text,
          },
          catalogo
        )
      : mascheraLink(fissatoMostrato.text || "") || "Messaggio fissato"
    : "";

  return (
    <section className={"chat" + (tastiera ? " chat--tastiera" : "")}>

      {impostazioni.avviso && (
        <p className="chat__avviso">📌 {impostazioni.avviso}</p>
      )}

      {!utente && (
        <div className="chat__ospite">
          <p className="chat__ospite-testo">
            <strong>
              {puoScrivere ? "Stai scrivendo" : "Stai leggendo"} come ospite.
            </strong>{" "}
            Il tuo nome non sarà visibile. Vedi gli ultimi 30 messaggi e dal
            menu puoi aprire Casa e Coinquilini.
          </p>
          <button
            type="button"
            className="chat__ospite-accedi"
            onClick={() => navigate("/")}
          >
            Accedi o registrati
          </button>
        </div>
      )}

{messaggiFissati.length > 0 && (
  <div className="chat-pin">
    <button
      type="button"
      className="chat-pin__contenuto"
      onClick={() => apriFissato(messaggiFissati[indiceFissato])}
      title="Vedi il messaggio fissato"
    >
      <span className="chat-pin__icona" aria-hidden="true">
        📌
      </span>

      <span className="chat-pin__testi">
        <strong className="chat-pin__autore">
          {messaggiFissati[indiceFissato].listingId
            ? "📢 Annuncio"
            : messaggiFissati[indiceFissato].senderName || "Utente"}
        </strong>

        <span className="chat-pin__anteprima">
          {messaggiFissati[indiceFissato].listingId
            ? testoAnnuncioChat(
                {
                  listingId: messaggiFissati[indiceFissato].listingId,
                  listingType: messaggiFissati[indiceFissato].listingType,
                  text: messaggiFissati[indiceFissato].text,
                },
                catalogo
              )
            : mascheraLink(messaggiFissati[indiceFissato].text || "") ||
              "Messaggio fissato"}
        </span>
      </span>
    </button>

    <div className="chat-pin__azioni">
      {messaggiFissati.length > 1 && (
        <>
          <button
            type="button"
            className="chat-pin__freccia"
            onClick={() => cambiaMessaggioFissato(-1)}
            aria-label="Messaggio fissato precedente"
          >
            ‹
          </button>

          <span className="chat-pin__contatore">
            {indiceFissato + 1}/{messaggiFissati.length}
          </span>

          <button
            type="button"
            className="chat-pin__freccia"
            onClick={() => cambiaMessaggioFissato(1)}
            aria-label="Messaggio fissato successivo"
          >
            ›
          </button>
        </>
      )}

      {isAdmin && (
        <button
          type="button"
          className="chat-pin__rimuovi"
          onClick={() =>
            rimuoviFissato(
              messaggiFissati[indiceFissato].messageId
            )
          }
          aria-label="Rimuovi messaggio fissato"
          title="Rimuovi messaggio fissato"
        >
          ✕
        </button>
      )}
    </div>
  </div>
)}


      <div className="chat__lista-wrap">
        <div className="chat__campanella-wrap">
          <button
            type="button"
            className="chat__campanella"
            onClick={clicNotifiche}
            aria-label="Notifiche della chat"
            title="Notifiche della chat"
          >
            🔔
          </button>
          {avvisoNotifiche && (
            <p className="chat__avviso-notifiche" role="status">
              {avvisoNotifiche}
            </p>
          )}
        </div>

        <div className="chat__lista" ref={listaRef} onScroll={onScroll}>
        {messaggi.length > 0 && (
          <div className="chat__precedenti">
            {haPrecedenti ? (
              <button
                type="button"
                className="btn btn--sec btn--piccolo"
                onClick={caricaPrecedenti}
                disabled={caricandoPrecedenti}
              >
                {caricandoPrecedenti
                  ? "Caricamento..."
                  : "⬆ Carica messaggi precedenti"}
              </button>
            ) : (
              <span className="tenue">Inizio della chat</span>
            )}
          </div>
        )}

        {errore && <p className="alert alert--errore">{errore}</p>}

        {messaggi.length === 0 && !errore && (
          <p className="chat__vuota">Nessun messaggio. Scrivi tu per primo!</p>
        )}

        {messaggi.map((m, indice) => {
          const data = dateMessaggi[indice];
          const precedente = dateMessaggi[indice - 1];
          const separatore =
            !precedente ||
            precedente.toDateString() !== data.toDateString() ? (
              <div className="chat__giorno" key={`g-${m.id}`}>
                {etichettaGiorno(data)}
              </div>
            ) : null;

          const puoEliminare = isAdmin || (Boolean(uid) && m.senderId === uid);

          if (messaggioAnnuncio(m)) {
            return (
              <div
  className="chat__riga-annuncio"
  key={m.id}
  ref={(elemento) => {
    if (elemento) {
      messaggiRef.current[m.id] = elemento;
    } else {
      delete messaggiRef.current[m.id];
    }
  }}
>
                {separatore}
                <div className="chat__annuncio">
                  <span className="chat__annuncio-tag">
                    {m.listingType === ROOMMATES ? "👥" : "🏠"}{" "}
                    {etichettaAnnuncioChat(m, catalogo)}
                    {m.event === "reactivated" ? " · Di nuovo disponibile" : ""}
                  </span>
                  <span className="chat__annuncio-testo" style={{ whiteSpace: "pre-line" }}>
                    {corpoAnnuncioChat(m, catalogo)}
                  </span>
                  <div className="chat__annuncio-azioni">
                    <button
                      type="button"
                      className="chat__annuncio-bottone"
                      onClick={() => {
                        if (!utente) {
                          navigate("/", { state: { motivo: "contatto" } });
                          return;
                        }
                        setAnnuncioAperto({
                          tipo: m.listingType,
                          id: m.listingId,
                        });
                      }}
                    >
                      📩 CONTATTA
                    </button>
                  </div>
                  <time>{ora(data)}</time>
                </div>
                {isAdmin && (
  <div className="chat__azioni-messaggio">
    <button
      type="button"
      className={
        "chat__pin-button" +
        (messaggioGiaFissato(m.id) ? " is-attivo" : "")
      }
      onClick={() =>
        messaggioGiaFissato(m.id)
          ? rimuoviFissato(m.id)
          : fissaMessaggio(m)
      }
      aria-label={
        messaggioGiaFissato(m.id)
          ? "Rimuovi messaggio fissato"
          : "Fissa messaggio"
      }
      title={
        messaggioGiaFissato(m.id)
          ? "Rimuovi il pin"
          : "Fissa il messaggio"
      }
    >
      📌
    </button>

    <button
      type="button"
      className="chat__elimina"
      onClick={() => elimina(m)}
      aria-label="Elimina messaggio"
      title="Elimina messaggio"
    >
      🗑
    </button>
  </div>
)}
              </div>
            );
          }

          const mio = Boolean(uid) && m.senderId === uid;
          const testoMessaggio = mascheraLink(m.text || "");
          const haLink =
            m.origin !== "spotted" &&
            (m.hasLink === true || trovaLink(m.text || "").length > 0);

          return (
<div
  className={"chat__riga" + (mio ? " chat__riga--mia" : "")}
  key={m.id}
  ref={(elemento) => {
    if (elemento) {
      messaggiRef.current[m.id] = elemento;
    } else {
      delete messaggiRef.current[m.id];
    }
  }}
>              {separatore}
              <div className={"msg" + (mio ? " msg--mio" : "")}>
                {!mio &&
                  (autoreOspite(m) ? (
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
                      {m.senderName || "Utente"}
                      {m.senderRole === "admin" && (
                        <span className="msg__admin">Admin</span>
                      )}
                    </span>
                  ))}
                {m.photo && (
                  <img
                    className="msg__foto"
                    src={m.photo}
                    alt="Foto condivisa"
                    loading="lazy"
                  />
                )}
                {(!m.photo || m.text !== "📷 Foto") && (
                  <span className="msg__testo">{testoMessaggio}</span>
                )}

                {m.origin === "spotted" && (
                  <span className="msg__contatto">
                    <a
                      className="msg__contatta"
                      href={SPOTTED_CHAT_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Apri la chat su Spotted Bologna"
                    >
                      CONTATTA
                    </a>
                  </span>
                )}

                {haLink && (
                  <span className="msg__contatto">
                    <button
                      type="button"
                      className="msg__contatta"
                      onClick={() => apriLink(m)}
                      title="Apri il link"
                    >
                      CONTATTA
                    </button>
                  </span>
                )}

                {m.hasContact && (
                  <span className="msg__contatto">
                    {contattiRivelati[m.id] ? (
                      contattiRivelati[m.id].map((contatto) => (
                        <ContattoLink
                          key={`${contatto.tipo}-${contatto.valore}`}
                          contatto={contatto}
                        />
                      ))
                    ) : (
                      <button
                        type="button"
                        className="msg__contatta"
                        onClick={() => gestisciContatto(m)}
                        disabled={
                          contattoInCorso === m.id ||
                          richiesteContatto[`chat_${m.id}`] === "pending" ||
                          richiesteContatto[`chat_${m.id}`] === "rejected"
                        }
                      >
                        {etichettaContatto(m)}
                      </button>
                    )}
                  </span>
                )}
               <span className="msg__ora">
  {ora(data)}

  {isAdmin && (
    <button
      type="button"
      className={
        "chat__pin-button chat__pin-button--inline" +
        (messaggioGiaFissato(m.id) ? " is-attivo" : "")
      }
      onClick={() =>
        messaggioGiaFissato(m.id)
          ? rimuoviFissato(m.id)
          : fissaMessaggio(m)
      }
      aria-label={
        messaggioGiaFissato(m.id)
          ? "Rimuovi messaggio fissato"
          : "Fissa messaggio"
      }
      title={
        messaggioGiaFissato(m.id)
          ? "Rimuovi il pin"
          : "Fissa il messaggio"
      }
    >
      📌
    </button>
  )}

  {puoEliminare && (
    <button
      type="button"
      className="chat__elimina chat__elimina--inline"
      onClick={() => elimina(m)}
      aria-label="Elimina messaggio"
      title="Elimina messaggio"
    >
      🗑
    </button>
  )}
</span>
              </div>
            </div>
          );
        })}
        </div>
      </div>

{puoScrivere ? (
  <form className="chat__input" onSubmit={invia}>
    <textarea
      rows={1}
      value={testo}
      maxLength={1000}
      placeholder={utente ? "Scrivi un messaggio" : "Scrivi come ospite"}
      aria-label={utente ? "Scrivi un messaggio" : "Scrivi come ospite"}
      onChange={(e) => setTesto(e.target.value)}
      onFocus={() => {
        inputFocus.current = true;
        aggiornaRef.current?.();
        window.scrollTo(0, 0);
      }}
      onBlur={() => {
        inputFocus.current = false;
        aggiornaRef.current?.();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          invia();
        }
      }}
    />

    <button
      type="submit"
      className="chat__invia"
      disabled={!testo.trim() || inviando}
      onMouseDown={(e) => e.preventDefault()}
      aria-label="Invia messaggio"
    >
      ➤
    </button>

    <MenuNavigazione className="menu-navigazione--chat" />
  </form>
) : (
  <div className="chat__input chat__input--bloccato">
    <p className="chat__nota">
      {silenziato
        ? "🔇 Sei stato silenziato dagli amministratori."
        : chatChiusa
        ? "🔒 La chat è temporaneamente chiusa."
        : "🔒 In questa chat possono scrivere solo gli amministratori."}
    </p>

    <MenuNavigazione className="menu-navigazione--chat" />
  </div>
)}

      {fissatoMostrato && (
        <div
          className="chat-pin-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Messaggio fissato"
          onClick={() => setFissatoDaMostrare(null)}
        >
          <div
            className="chat-pin-modal__box"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="chat-pin-modal__testa">
              <strong>📌 Messaggio fissato</strong>
              <button
                type="button"
                className="chat-pin-modal__chiudi"
                onClick={() => setFissatoDaMostrare(null)}
                aria-label="Chiudi"
              >
                ✕
              </button>
            </div>

            {!fissatoMostratoAnnuncio && (
              <span className="chat-pin-modal__autore">
                {fissatoMostrato.senderName || "Utente"}
              </span>
            )}

            <p className="chat-pin-modal__testo">{testoFissatoMostrato}</p>

            {fissatoMostratoAnnuncio && (
              <button
                type="button"
                className="btn btn--primario"
                onClick={() => {
                  setFissatoDaMostrare(null);
                  if (!utente) {
                    navigate("/", { state: { motivo: "contatto" } });
                    return;
                  }
                  setAnnuncioAperto({
                    tipo: fissatoMostrato.listingType,
                    id: fissatoMostrato.listingId,
                  });
                }}
              >
                📩 CONTATTA
              </button>
            )}

            <p className="chat-pin-modal__nota tenue">
              Questo messaggio è fuori dagli ultimi messaggi caricati nella
              chat.
            </p>
          </div>
        </div>
      )}

      <AnnuncioPopup
        tipo={annuncioAperto?.tipo}
        id={annuncioAperto?.id}
        aperto={Boolean(annuncioAperto)}
        chiudi={() => setAnnuncioAperto(null)}
      />

      {messaggioDaContattare && (
        <ContattaChatModal
          messaggio={messaggioDaContattare}
          chiudi={() => setMessaggioDaContattare(null)}
          inviata={() => {
            setRichiesteContatto((precedenti) => ({
              ...precedenti,
              [`chat_${messaggioDaContattare.id}`]: "pending",
            }));
          }}
        />
      )}
    </section>
  );
}

export default Chat;