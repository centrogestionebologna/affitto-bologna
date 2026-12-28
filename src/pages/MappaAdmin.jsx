import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from "firebase/firestore";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

import { auth, db } from "../firebase";
import {
  estraiAnnuncioDaTesto,
  geocodificaIndirizzo,
} from "../services/mappa";
import { pubblicaInChat } from "../services/annunci";
import { invalidaCacheAnnunci } from "../services/annunciCache";
import {
  DURATE,
  GENERI,
  OCCUPAZIONI,
  PROPERTIES,
  ROOMMATES,
  TIPOLOGIE,
  ZONE,
  classeBordoGenere,
  generaPublicId,
  percorsoDettaglio,
  secondi,
  totaleMensile,
  zoneAnnuncio,
} from "../utils/helpers";

const BOLOGNA = [44.4949, 11.3426];

const DRAFT_VUOTO = {
  listingType: PROPERTIES,
  roommateType: "offro",
  title: "",
  description: "",
  address: "",
  zone: "",
  subzone: "",
  monthlyPrice: "",
  expensesExcluded: false,
  expensesAmount: "",
  deposit: "",
  caparra: "",
  availableFrom: "",
  propertyType: TIPOLOGIE[0],
  genderPreference: "Indifferente",
  occupationPreference: "Studenti e lavoratori",
  durationPreference: "Indifferente",
  petsAllowed: false,
  smokersAllowed: false,
  contactInApp: false,
  notes: "",
};

function etichettaTipo(a) {
  if (a._tipo === ROOMMATES) {
    return a.roommateType === "cerco"
      ? "👥 Cerco posto letto"
      : "👥 Offro posto letto";
  }
  return a.roommateType === "cerco" ? "🔎 Cerco casa" : "📢 Offro casa";
}

function prezzoAnnuncio(a) {
  if (a.roommateType === "cerco") {
    return `Budget € ${a.monthlyPrice || 0}/mese`;
  }
  return `€ ${totaleMensile(a)}/mese`;
}

function dataBreve(ts) {
  return ts?.toDate
    ? ts.toDate().toLocaleString("it-IT", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
}

function MappaAdmin() {
  const [annunci, setAnnunci] = useState([]);
  const [posizioni, setPosizioni] = useState({});
  const [messaggi, setMessaggi] = useState([]);
  const [caricamento, setCaricamento] = useState(true);
  const [errore, setErrore] = useState("");
  const [feedback, setFeedback] = useState("");

  // Editor posizione di un annuncio esistente
  const [posiziona, setPosiziona] = useState(null);
  const [posForm, setPosForm] = useState({
    address: "",
    zone: "",
    lat: "",
    lng: "",
    displayName: "",
  });
  const [posErrore, setPosErrore] = useState("");
  const [posInCerca, setPosInCerca] = useState(false);
  const [posInSalva, setPosInSalva] = useState(false);

  // Estrazione AI da messaggio in chat
  const [testoChat, setTestoChat] = useState("");
  const [inEstrai, setInEstrai] = useState(false);
  const [erroreAI, setErroreAI] = useState("");
  const [draft, setDraft] = useState(null);
  const [geocodeDraft, setGeocodeDraft] = useState(null);
  const [geoInCerca, setGeoInCerca] = useState(false);
  const [erroreDraft, setErroreDraft] = useState("");
  const [salvandoAnnuncio, setSalvandoAnnuncio] = useState(false);

  const mappaDivRef = useRef(null);
  const mappaRef = useRef(null);
  const gruppoMarkerRef = useRef(null);

  const scaricaDati = useCallback(async () => {
    const [caseSnap, coinqSnap, posSnap, chatSnap] = await Promise.all([
      getDocs(query(collection(db, PROPERTIES), limit(500))),
      getDocs(query(collection(db, ROOMMATES), limit(500))),
      getDocs(query(collection(db, "listingLocations"), limit(1000))),
      getDocs(
        query(
          collection(db, "chatMessages"),
          orderBy("createdAt", "desc"),
          limit(60)
        )
      ),
    ]);

    const case_ = caseSnap.docs.map((d) => ({
      id: d.id,
      _tipo: PROPERTIES,
      ...d.data(),
    }));
    const coinq = coinqSnap.docs.map((d) => ({
      id: d.id,
      _tipo: ROOMMATES,
      ...d.data(),
    }));

    const mappaPosizioni = {};
    posSnap.docs.forEach((d) => {
      const dati = { id: d.id, ...d.data() };
      mappaPosizioni[dati.listingId || d.id] = dati;
    });

    return {
      annunci: [...case_, ...coinq],
      posizioni: mappaPosizioni,
      messaggi: chatSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((m) => m.type !== "listing" && m.text),
    };
  }, []);

  const applicaDati = useCallback((dati) => {
    setAnnunci(dati.annunci);
    setPosizioni(dati.posizioni);
    setMessaggi(dati.messaggi);
    setErrore("");
  }, []);

  useEffect(() => {
    let attivo = true;

    scaricaDati()
      .then((dati) => {
        if (!attivo) return;
        setAnnunci(dati.annunci);
        setPosizioni(dati.posizioni);
        setMessaggi(dati.messaggi);
        setErrore("");
      })
      .catch((error) => {
        console.error(error);
        if (attivo) setErrore("Impossibile caricare i dati della mappa.");
      })
      .finally(() => {
        if (attivo) setCaricamento(false);
      });

    return () => {
      attivo = false;
    };
  }, [scaricaDati]);

  useEffect(() => {
    if (!feedback) return undefined;
    const timer = window.setTimeout(() => setFeedback(""), 6000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  // Inizializza Leaflet quando il contenitore è visibile (dopo il caricamento)
  useEffect(() => {
    if (caricamento) return undefined;

    const div = mappaDivRef.current;
    if (!div) return undefined;

    const mappa = L.map(div, {
      center: BOLOGNA,
      zoom: 13,
      zoomControl: true,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
    }).addTo(mappa);

    const gruppo = L.layerGroup().addTo(mappa);
    mappaRef.current = mappa;
    gruppoMarkerRef.current = gruppo;

    const timer = window.setTimeout(() => mappa.invalidateSize(), 150);

    return () => {
      window.clearTimeout(timer);
      mappa.remove();
      mappaRef.current = null;
      gruppoMarkerRef.current = null;
    };
  }, [caricamento]);

  // Aggiorna i marker sulla mappa
  useEffect(() => {
    const gruppo = gruppoMarkerRef.current;
    if (!gruppo) return;

    gruppo.clearLayers();

    annunci.forEach((a) => {
      const loc = posizioni[a.id];
      const lat = Number(loc?.lat);
      const lng = Number(loc?.lng);

      if (!loc || !Number.isFinite(lat) || !Number.isFinite(lng)) return;

      const classiPin = [
        "mappa-pin",
        a._tipo === ROOMMATES ? "mappa-pin--coinq" : "mappa-pin--casa",
        classeBordoGenere(a.genderPreference),
      ]
        .filter(Boolean)
        .join(" ");

      const icona = L.divIcon({
        className: "mappa-pin-wrap",
        html: `<span class="${classiPin}">${a._tipo === ROOMMATES ? "👥" : "🏠"}</span>`,
        iconSize: [36, 36],
        iconAnchor: [18, 18],
        popupAnchor: [0, -18],
      });

      const popup = document.createElement("div");
      popup.className = "mappa-popup";

      const titolo = document.createElement("strong");
      titolo.textContent = a.title || "Annuncio";

      const prezzo = document.createElement("span");
      prezzo.textContent = prezzoAnnuncio(a);

      const indirizzo = document.createElement("span");
      indirizzo.textContent = `📍 ${loc.address || loc.displayName || ""}`;

      const link = document.createElement("a");
      link.href = percorsoDettaglio(a._tipo, a.id);
      link.target = "_blank";
      link.rel = "noreferrer";
      link.textContent = "Apri annuncio";

      popup.append(titolo, prezzo, indirizzo, link);

      L.marker([lat, lng], { icon: icona })
        .bindPopup(popup)
        .addTo(gruppo);
    });
  }, [annunci, posizioni]);

  const centraAnnunci = () => {
    const mappa = mappaRef.current;
    if (!mappa) return;

    const punti = annunci
      .map((a) => posizioni[a.id])
      .filter((loc) => loc && Number.isFinite(Number(loc.lat)) && Number.isFinite(Number(loc.lng)))
      .map((loc) => [Number(loc.lat), Number(loc.lng)]);

    if (punti.length === 0) {
      mappa.setView(BOLOGNA, 13);
      return;
    }

    mappa.fitBounds(L.latLngBounds(punti), { padding: [30, 30], maxZoom: 16 });
  };

  // --- Posiziona un annuncio esistente ---
  const apriPosiziona = (annuncio, tipo) => {
    const loc = posizioni[annuncio.id];
    setPosiziona({ annuncio, tipo });
    setPosErrore("");
    setPosForm({
      address: loc?.address || annuncio.subzone || "",
      zone: loc?.zone || annuncio.zone || "",
      lat: loc?.lat ?? "",
      lng: loc?.lng ?? "",
      displayName: loc?.displayName || "",
    });
  };

  const aggiornaPosForm = (chiave, valore) => {
    setPosForm((p) => ({
      ...p,
      [chiave]: valore,
      // Se cambia indirizzo o zona, le coordinate trovate prima non valgono più.
      ...(chiave === "address" || chiave === "zone"
        ? { lat: "", lng: "", displayName: "" }
        : {}),
    }));
  };

  const cercaPosizione = async () => {
    if (!posForm.address.trim()) {
      setPosErrore("Inserisci la via e il numero civico.");
      return;
    }

    setPosInCerca(true);
    setPosErrore("");

    try {
      const geo = await geocodificaIndirizzo(posForm.address.trim(), posForm.zone);
      setPosForm((p) => ({
        ...p,
        lat: geo.lat,
        lng: geo.lng,
        displayName: geo.displayName,
      }));
      mappaRef.current?.flyTo([geo.lat, geo.lng], 16);
    } catch (error) {
      console.error(error);
      setPosErrore(error.message || "Indirizzo non trovato.");
    } finally {
      setPosInCerca(false);
    }
  };

  const salvaPosizione = async () => {
    if (!posiziona) return;

    const lat = Number(posForm.lat);
    const lng = Number(posForm.lng);

    if (!posForm.address.trim()) {
      setPosErrore("Inserisci la via e il numero civico.");
      return;
    }

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      setPosErrore("Premi «Cerca sulla mappa» per trovare le coordinate.");
      return;
    }

    setPosInSalva(true);
    setPosErrore("");

    try {
      const listingId = posiziona.annuncio.id;
      const datiPosizione = {
        listingId,
        listingType: posiziona.tipo,
        address: posForm.address.trim(),
        zone: posForm.zone,
        lat,
        lng,
        displayName:
          posForm.displayName ||
          `${posForm.address.trim()}${posForm.zone ? `, ${posForm.zone}` : ""}, Bologna`,
        updatedAt: serverTimestamp(),
        updatedBy: auth.currentUser.uid,
      };

      await setDoc(doc(db, "listingLocations", listingId), datiPosizione, {
        merge: true,
      });

      setPosizioni((p) => ({
        ...p,
        [listingId]: { id: listingId, ...datiPosizione },
      }));
      mappaRef.current?.flyTo([lat, lng], 16);
      setFeedback(`Posizione salvata per «${posiziona.annuncio.title}».`);
      setPosiziona(null);
    } catch (error) {
      console.error(error);
      setPosErrore(
        error.code === "permission-denied"
          ? "Permesso negato: solo gli admin possono salvare la posizione."
          : "Salvataggio non riuscito. Riprova."
      );
    } finally {
      setPosInSalva(false);
    }
  };

  const rimuoviPosizione = async (annuncio) => {
    if (!window.confirm(`Rimuovere «${annuncio.title}» dalla mappa?`)) return;

    try {
      await deleteDoc(doc(db, "listingLocations", annuncio.id));
      setPosizioni((p) => {
        const copia = { ...p };
        delete copia[annuncio.id];
        return copia;
      });
      setFeedback(`«${annuncio.title}» rimosso dalla mappa.`);
    } catch (error) {
      console.error(error);
      setFeedback("Rimozione non riuscita.");
    }
  };

  // --- Estrazione AI da messaggio chat ---
  const estrai = async (testoDaUsare) => {
    const testo = String(testoDaUsare ?? testoChat).trim();

    if (!testo) {
      setErroreAI("Scegli un messaggio dalla chat o scrivi il testo.");
      return;
    }

    setInEstrai(true);
    setErroreAI("");
    setErroreDraft("");
    setFeedback("");

    try {
      const risultato = await estraiAnnuncioDaTesto(testo);
      const d = risultato.draft || {};

      if (!d.listingType) {
        setDraft(null);
        setGeocodeDraft(null);
        setErroreAI(
          d.notes ||
            "Il messaggio non sembra contenere un annuncio immobiliare."
        );
        return;
      }

      setDraft({
        listingType: d.listingType,
        roommateType: d.roommateType || "offro",
        title: d.title || "",
        description: d.description || "",
        address: d.address || "",
        zone: d.zone || "",
        subzone: d.subzone || "",
        monthlyPrice: d.monthlyPrice ? String(d.monthlyPrice) : "",
        expensesExcluded: !!d.expensesExcluded,
        expensesAmount: d.expensesAmount ? String(d.expensesAmount) : "",
        deposit: d.deposit ? String(d.deposit) : "",
        caparra: d.caparra ? String(d.caparra) : "",
        availableFrom: d.availableFrom || "",
        propertyType: d.propertyType || TIPOLOGIE[0],
        genderPreference: d.genderPreference || "Indifferente",
        occupationPreference:
          d.occupationPreference || "Studenti e lavoratori",
        durationPreference: d.durationPreference || "Indifferente",
        petsAllowed: !!d.petsAllowed,
        smokersAllowed: !!d.smokersAllowed,
        contactInApp: !!d.contactInApp,
        notes: d.notes || "",
      });
      setGeocodeDraft(risultato.geocode || null);

      if (risultato.geocode?.lat && risultato.geocode?.lng) {
        mappaRef.current?.flyTo(
          [risultato.geocode.lat, risultato.geocode.lng],
          15
        );
        setFeedback(
          `Dati estratti con AI (${risultato.modello || "modello AI"}). Controlla i campi prima di creare l'annuncio.`
        );
      } else {
        setFeedback(
          "Dati estratti con AI. Controlla i campi e cerca l'indirizzo sulla mappa."
        );
      }
    } catch (error) {
      console.error(error);
      setErroreAI(error.message || "Estrazione AI non riuscita.");
    } finally {
      setInEstrai(false);
    }
  };

  const usaMessaggio = (m) => {
    setTestoChat(m.text || "");
    setErroreAI("");
  };

  const aggiornaDraft = (chiave, valore) => {
    setDraft((p) => {
      if (!p) return p;
      const nuovo = { ...p, [chiave]: valore };

      if (
        chiave === "listingType" &&
        !["offro", "cerco"].includes(nuovo.roommateType)
      ) {
        nuovo.roommateType = "offro";
      }

      return nuovo;
    });

    if (chiave === "address" || chiave === "zone") {
      setGeocodeDraft(null);
    }
  };

  const cercaIndirizzoDraft = async () => {
    if (!draft) return;

    if (!draft.address.trim()) {
      setErroreDraft("Inserisci la via e il numero civico.");
      return;
    }

    setGeoInCerca(true);
    setErroreDraft("");

    try {
      const geo = await geocodificaIndirizzo(draft.address.trim(), draft.zone);
      setGeocodeDraft(geo);
      mappaRef.current?.flyTo([geo.lat, geo.lng], 16);
    } catch (error) {
      console.error(error);
      setGeocodeDraft(null);
      setErroreDraft(error.message || "Indirizzo non trovato.");
    } finally {
      setGeoInCerca(false);
    }
  };

  const creaAnnuncio = async (e) => {
    e.preventDefault();
    if (!draft || salvandoAnnuncio) return;

    setErroreDraft("");

    if (!draft.title.trim()) {
      setErroreDraft("Inserisci il titolo dell'annuncio.");
      return;
    }

    if (!draft.description.trim()) {
      setErroreDraft("Inserisci una descrizione.");
      return;
    }

    if (!(Number(draft.monthlyPrice) > 0)) {
      setErroreDraft("Inserisci il canone o il budget mensile.");
      return;
    }

    if (!draft.zone) {
      setErroreDraft("Seleziona una zona.");
      return;
    }

    const cerco = draft.roommateType === "cerco";

    if (!cerco && draft.expensesExcluded && !(Number(draft.expensesAmount) > 0)) {
      setErroreDraft("Inserisci l'importo delle spese.");
      return;
    }

    if (!draft.availableFrom) {
      setErroreDraft("Inserisci la prima disponibilità.");
      return;
    }

    if (!draft.address.trim()) {
      setErroreDraft("Inserisci la via e il numero civico.");
      return;
    }

    const lat = Number(geocodeDraft?.lat);
    const lng = Number(geocodeDraft?.lng);

    if (!geocodeDraft || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      setErroreDraft(
        "Premi «Cerca sulla mappa» e conferma l'indirizzo prima di creare l'annuncio."
      );
      return;
    }

    setSalvandoAnnuncio(true);

    try {
      const tipo = draft.listingType;
      const tipoCoinquilino = cerco ? "cerco" : draft.roommateType || "offro";
      const dati = {
        title: draft.title.trim(),
        description: draft.description.trim(),
        monthlyPrice: Number(draft.monthlyPrice),
        expensesExcluded: cerco ? false : !!draft.expensesExcluded,
        expensesAmount:
          !cerco && draft.expensesExcluded
            ? Number(draft.expensesAmount || 0)
            : 0,
        deposit: cerco ? 0 : Number(draft.deposit || 0),
        caparra: Number(draft.caparra || 0),
        availableFrom: draft.availableFrom,
        zone: draft.zone,
        zones: [draft.zone],
        subzone: draft.subzone.trim(),
        propertyType: draft.propertyType,
        genderPreference: draft.genderPreference,
        occupationPreference: draft.occupationPreference,
        durationPreference: draft.durationPreference,
        petsAllowed: !!draft.petsAllowed,
        smokersAllowed: !!draft.smokersAllowed,
        contactInApp: !!draft.contactInApp,
        photos: [],
      };

      dati.roommateType = tipoCoinquilino;
      if (cerco) {
        dati.propertyTypes = [draft.propertyType];
        dati.selfInfo = {
          gender: "",
          occupation: "",
          smoker: false,
          pets: false,
        };
        dati.hiddenFields = ["gender", "occupation", "smoker", "pets"];
      }

      const listingRef = doc(collection(db, tipo));
      const batch = writeBatch(db);

      batch.set(listingRef, {
        ...dati,
        ownerId: auth.currentUser.uid,
        publicId: generaPublicId(),
        status: "active",
        verified: false,
        reportsCount: 0,
        likes: 0,
        dislikes: 0,
        createdAt: serverTimestamp(),
      });

      batch.set(doc(db, "listingLocations", listingRef.id), {
        listingId: listingRef.id,
        listingType: tipo,
        address: draft.address.trim(),
        zone: draft.zone,
        lat,
        lng,
        displayName:
          geocodeDraft.displayName ||
          `${draft.address.trim()}, ${draft.zone}, Bologna`,
        createdAt: serverTimestamp(),
        createdBy: auth.currentUser.uid,
      });

      await batch.commit();
      await invalidaCacheAnnunci(
        [{ tipo, id: listingRef.id }],
        "nuovo annuncio mappa"
      );

      // Ogni annuncio creato viene annunciato anche in chat.
      await pubblicaInChat({ id: listingRef.id, ...dati }, tipo, "new");
      applicaDati(await scaricaDati());

      setDraft(null);
      setTestoChat("");
      setGeocodeDraft(null);
      setFeedback(
        `Annuncio «${dati.title}» creato e inserito sulla mappa.`
      );
      mappaRef.current?.flyTo([lat, lng], 16);
    } catch (error) {
      console.error(error);
      setErroreDraft(
        error.code === "permission-denied"
          ? "Permesso negato: solo gli admin possono creare annunci dalla mappa."
          : error.message || "Creazione non riuscita. Riprova."
      );
    } finally {
      setSalvandoAnnuncio(false);
    }
  };

  const annunciOrdinati = [...annunci].sort(
    (a, b) => secondi(b.createdAt) - secondi(a.createdAt)
  );
  const cercoDraft = draft?.roommateType === "cerco";

  if (caricamento) {
    return <p className="caricamento">Caricamento mappa...</p>;
  }

  return (
    <div className="mappa-admin">
      <h2 className="sezione__titolo">🗺 Mappa annunci</h2>
      <p className="tenue">
        Area riservata agli amministratori. Indirizzi e coordinate sono salvati
        in una raccolta privata e non sono visibili agli utenti.
      </p>

      {errore && <p className="alert alert--errore">{errore}</p>}
      {feedback && <p className="alert alert--ok">{feedback}</p>}

      <div className="mappa-admin__azioni">
        <button
          type="button"
          className="btn btn--sec btn--piccolo"
          onClick={centraAnnunci}
        >
          🎯 Centra annunci
        </button>
        <button
          type="button"
          className="btn btn--sec btn--piccolo"
          onClick={() =>
            scaricaDati()
              .then(applicaDati)
              .catch((error) => {
                console.error(error);
                setErrore("Ricarica non riuscita.");
              })
          }
        >
          🔄 Ricarica
        </button>
        <span className="tenue mappa-admin__conteggio">
          {annunci.filter((a) => posizioni[a.id]).length} di {annunci.length}{" "}
          annunci sulla mappa
        </span>
      </div>

      <div className="mappa-admin__canvas" ref={mappaDivRef} />

      {/* --- Estrazione AI da chat --- */}
      <section className="scheda mappa-admin__sezione">
        <h3>🤖 Crea annuncio da un messaggio in chat</h3>
        <p className="tenue">
          L&apos;AI estrae via, prezzo, zona, tipo e altri dati dal messaggio.
          Controlla sempre i dati prima di creare l&apos;annuncio.
        </p>

        <div className="campo">
          <label htmlFor="mappa-testo-chat">
            Messaggio da cui estrarre l&apos;annuncio
          </label>
          <textarea
            id="mappa-testo-chat"
            rows={3}
            maxLength={3000}
            value={testoChat}
            placeholder="Incolla qui il messaggio della chat oppure scegli un messaggio recente qui sotto."
            onChange={(e) => setTestoChat(e.target.value)}
          />
        </div>

        <div className="form-azioni">
          <button
            type="button"
            className="btn btn--primario"
            onClick={() => estrai()}
            disabled={inEstrai || !testoChat.trim()}
          >
            {inEstrai ? "Estrazione in corso..." : "🤖 Estrai dati con AI"}
          </button>
          <button
            type="button"
            className="btn btn--sec"
            onClick={() => {
              setDraft({ ...DRAFT_VUOTO });
              setGeocodeDraft(null);
              setErroreAI("");
              setErroreDraft("");
            }}
            disabled={inEstrai}
          >
            ✍️ Compila manualmente
          </button>
        </div>

        {erroreAI && <p className="alert alert--errore">{erroreAI}</p>}

        <h4 className="mappa-admin__sottotitolo">
          Messaggi recenti in chat ({messaggi.length})
        </h4>
        {messaggi.length === 0 ? (
          <p className="tenue">Nessun messaggio recente in chat.</p>
        ) : (
          <div className="mappa-admin__chat-lista">
            {messaggi.map((m) => (
              <div className="mappa-admin__chat-riga" key={m.id}>
                <div>
                  <small className="tenue">
                    {m.guest || !m.senderId
                      ? "👤 Ospite"
                      : `👤 ${m.senderName || "Utente"}`}
                    {m.createdAt?.toDate ? ` · ${dataBreve(m.createdAt)}` : ""}
                  </small>
                  <p>{m.text}</p>
                </div>
                <div className="form-azioni">
                  <button
                    type="button"
                    className="btn btn--sec btn--piccolo"
                    onClick={() => usaMessaggio(m)}
                  >
                    Usa
                  </button>
                  <button
                    type="button"
                    className="btn btn--primario btn--piccolo"
                    disabled={inEstrai}
                    onClick={() => {
                      setTestoChat(m.text || "");
                      estrai(m.text);
                    }}
                  >
                    🤖 Estrai
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* --- Form annuncio da AI --- */}
      {draft && (
        <form
          className="scheda mappa-admin__sezione"
          onSubmit={creaAnnuncio}
          noValidate
        >
          <h3>📝 Dati annuncio da confermare</h3>

          {draft.notes && (
            <p className="alert alert--ok">ℹ️ Nota AI: {draft.notes}</p>
          )}

          <div className="griglia-campi">
            <div className="campo">
              <label htmlFor="map-tipo">Tipo annuncio</label>
              <select
                id="map-tipo"
                value={draft.listingType}
                onChange={(e) => aggiornaDraft("listingType", e.target.value)}
              >
                <option value={PROPERTIES}>🏠 Casa / Appartamento</option>
                <option value={ROOMMATES}>👥 Coinquilini</option>
              </select>
            </div>

            <div className="campo">
              <label htmlFor="map-roommate-tipo">
                {draft.listingType === ROOMMATES
                  ? "Tipo coinquilini"
                  : "Tipo casa"}
              </label>
              <select
                id="map-roommate-tipo"
                value={draft.roommateType}
                onChange={(e) =>
                  aggiornaDraft("roommateType", e.target.value)
                }
              >
                <option value="offro">
                  {draft.listingType === ROOMMATES
                    ? "📢 Offro posto letto"
                    : "📢 Offro casa"}
                </option>
                <option value="cerco">
                  {draft.listingType === ROOMMATES
                    ? "🔎 Cerco posto letto"
                    : "🔎 Cerco casa"}
                </option>
              </select>
            </div>

            <div className="campo">
              <label htmlFor="map-property-type">Tipologia alloggio</label>
              <select
                id="map-property-type"
                value={draft.propertyType}
                onChange={(e) =>
                  aggiornaDraft("propertyType", e.target.value)
                }
              >
                {TIPOLOGIE.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="campo">
            <label htmlFor="map-title">Titolo annuncio</label>
            <input
              id="map-title"
              type="text"
              maxLength={100}
              value={draft.title}
              onChange={(e) => aggiornaDraft("title", e.target.value)}
            />
          </div>

          <div className="campo">
            <label htmlFor="map-description">Descrizione</label>
            <textarea
              id="map-description"
              rows={3}
              value={draft.description}
              onChange={(e) => aggiornaDraft("description", e.target.value)}
            />
          </div>

          <div className="blocco">
            <h4>📍 Indirizzo e posizione sulla mappa</h4>

            <div className="griglia-campi">
              <div className="campo">
                <label htmlFor="map-address">Via e numero civico</label>
                <input
                  id="map-address"
                  type="text"
                  maxLength={180}
                  placeholder="Es. Via Zamboni 32"
                  value={draft.address}
                  onChange={(e) => aggiornaDraft("address", e.target.value)}
                />
              </div>

              <div className="campo">
                <label htmlFor="map-zone">Zona</label>
                <select
                  id="map-zone"
                  value={draft.zone}
                  onChange={(e) => aggiornaDraft("zone", e.target.value)}
                >
                  <option value="">Seleziona zona</option>
                  {ZONE.map((z) => (
                    <option key={z}>{z}</option>
                  ))}
                </select>
              </div>

              <div className="campo">
                <label htmlFor="map-subzone">Sottozona</label>
                <input
                  id="map-subzone"
                  type="text"
                  placeholder="Es. Via Zamboni"
                  value={draft.subzone}
                  onChange={(e) => aggiornaDraft("subzone", e.target.value)}
                />
              </div>
            </div>

            <div className="form-azioni">
              <button
                type="button"
                className="btn btn--sec"
                onClick={cercaIndirizzoDraft}
                disabled={geoInCerca || !draft.address.trim()}
              >
                {geoInCerca
                  ? "Ricerca indirizzo..."
                  : "🔍 Cerca sulla mappa"}
              </button>
            </div>

            {geocodeDraft && (
              <p className="alert alert--ok">
                📍 Trovato: {geocodeDraft.displayName} (lat{" "}
                {Number(geocodeDraft.lat).toFixed(5)}, lng{" "}
                {Number(geocodeDraft.lng).toFixed(5)})
              </p>
            )}

            {erroreDraft && (
              <p className="alert alert--errore">{erroreDraft}</p>
            )}
          </div>

          <div className="blocco">
            <h4>💶 Prezzo</h4>

            <div className="griglia-campi">
              <div className="campo">
                <label htmlFor="map-price">
                  {cercoDraft ? "Budget mensile massimo (€)" : "Canone mensile (€)"}
                </label>
                <input
                  id="map-price"
                  type="number"
                  min="0"
                  value={draft.monthlyPrice}
                  onChange={(e) =>
                    aggiornaDraft("monthlyPrice", e.target.value)
                  }
                />
              </div>

              {!cercoDraft && (
                <div className="campo">
                  <label htmlFor="map-deposit">Deposito cauzionale (€)</label>
                  <input
                    id="map-deposit"
                    type="number"
                    min="0"
                    value={draft.deposit}
                    onChange={(e) => aggiornaDraft("deposit", e.target.value)}
                  />
                </div>
              )}

              <div className="campo">
                <label htmlFor="map-caparra">
                  {cercoDraft ? "Caparra disponibile (€, facoltativa)" : "Caparra (€, facoltativa)"}
                </label>
                <input
                  id="map-caparra"
                  type="number"
                  min="0"
                  value={draft.caparra}
                  onChange={(e) => aggiornaDraft("caparra", e.target.value)}
                />
              </div>

              <div className="campo">
                <label htmlFor="map-date">
                  {cercoDraft ? "Cerco a partire dal" : "Prima disponibilità"}
                </label>
                <input
                  id="map-date"
                  type="date"
                  value={draft.availableFrom}
                  onChange={(e) =>
                    aggiornaDraft("availableFrom", e.target.value)
                  }
                />
              </div>
            </div>

            {!cercoDraft && (
              <>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={draft.expensesExcluded}
                    onChange={(e) =>
                      aggiornaDraft("expensesExcluded", e.target.checked)
                    }
                  />
                  Spese NON incluse
                </label>

                {draft.expensesExcluded && (
                  <div className="campo">
                    <label htmlFor="map-expenses">
                      Importo spese (€/mese)
                    </label>
                    <input
                      id="map-expenses"
                      type="number"
                      min="0"
                      value={draft.expensesAmount}
                      onChange={(e) =>
                        aggiornaDraft("expensesAmount", e.target.value)
                      }
                    />
                  </div>
                )}
              </>
            )}
          </div>

          <div className="blocco">
            <h4>⚙️ Preferenze</h4>
            <div className="griglia-campi">
              <div className="campo">
                <label htmlFor="map-gender">Genere</label>
                <select
                  id="map-gender"
                  value={draft.genderPreference}
                  onChange={(e) =>
                    aggiornaDraft("genderPreference", e.target.value)
                  }
                >
                  {GENERI.map((g) => (
                    <option key={g}>{g}</option>
                  ))}
                </select>
              </div>

              <div className="campo">
                <label htmlFor="map-occupation">Occupazione</label>
                <select
                  id="map-occupation"
                  value={draft.occupationPreference}
                  onChange={(e) =>
                    aggiornaDraft("occupationPreference", e.target.value)
                  }
                >
                  {OCCUPAZIONI.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              </div>

              <div className="campo">
                <label htmlFor="map-duration">Durata</label>
                <select
                  id="map-duration"
                  value={draft.durationPreference}
                  onChange={(e) =>
                    aggiornaDraft("durationPreference", e.target.value)
                  }
                >
                  {DURATE.map((d) => (
                    <option key={d}>{d}</option>
                  ))}
                </select>
              </div>
            </div>

            <label className="check">
              <input
                type="checkbox"
                checked={draft.petsAllowed}
                onChange={(e) =>
                  aggiornaDraft("petsAllowed", e.target.checked)
                }
              />
              🐶 Animali ammessi
            </label>

            <label className="check">
              <input
                type="checkbox"
                checked={draft.smokersAllowed}
                onChange={(e) =>
                  aggiornaDraft("smokersAllowed", e.target.checked)
                }
              />
              🚬 Fumatori ammessi
            </label>

            <label className="check">
              <input
                type="checkbox"
                checked={draft.contactInApp}
                onChange={(e) =>
                  aggiornaDraft("contactInApp", e.target.checked)
                }
              />
              💬 Contattabile in app
            </label>
          </div>

          <div className="form-azioni">
            <button
              type="submit"
              className="btn btn--primario"
              disabled={salvandoAnnuncio || geoInCerca}
            >
              {salvandoAnnuncio
                ? "Creazione..."
                : "✅ Crea annuncio sulla mappa"}
            </button>
            <button
              type="button"
              className="btn btn--sec"
              onClick={() => {
                setDraft(null);
                setGeocodeDraft(null);
                setErroreDraft("");
              }}
            >
              ❌ Annulla
            </button>
          </div>
        </form>
      )}

      {/* --- Annunci e posizioni --- */}
      <section className="mappa-admin__sezione">
        <h3>🏠 Annunci ({annunciOrdinati.length})</h3>

        {annunciOrdinati.length === 0 && (
          <p className="tenue">Nessun annuncio presente.</p>
        )}

        {annunciOrdinati.map((a) => {
          const loc = posizioni[a.id];
          return (
            <div className="scheda admin-riga" key={`${a._tipo}-${a.id}`}>
              <div>
                <strong>{a.title}</strong>{" "}
                <span className="badge">{etichettaTipo(a)}</span>{" "}
                {loc && (
                  <span className="badge badge--approved">📍 Sulla mappa</span>
                )}
                <br />
                <small className="tenue">
                  {prezzoAnnuncio(a)} ·{" "}
                  {zoneAnnuncio(a).join(" • ") || "Zona non indicata"}
                  {a.guest ? " · 👤 Ospite" : ""}
                </small>
                {loc && (
                  <p className="tenue mappa-admin__indirizzo">
                    📍 {loc.address || loc.displayName}
                  </p>
                )}
              </div>

              <div className="form-azioni">
                <a
                  className="btn btn--sec btn--piccolo"
                  href={percorsoDettaglio(a._tipo, a.id)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Apri
                </a>
                <button
                  type="button"
                  className="btn btn--sec btn--piccolo"
                  onClick={() => apriPosiziona(a, a._tipo)}
                >
                  {loc ? "✏️ Cambia posizione" : "📍 Posiziona sulla mappa"}
                </button>
                {loc && (
                  <button
                    type="button"
                    className="btn btn--pericolo btn--piccolo"
                    onClick={() => rimuoviPosizione(a)}
                  >
                    🗑 Rimuovi
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </section>

      {/* --- Modale posizione --- */}
      {posiziona &&
        createPortal(
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            onClick={() => setPosiziona(null)}
          >
            <div className="modal__box" onClick={(e) => e.stopPropagation()}>
              <h3>📍 Posizione sulla mappa</h3>
              <p className="tenue">{posiziona.annuncio.title}</p>

              <div className="campo">
                <label htmlFor="pos-address">Via e numero civico</label>
                <input
                  id="pos-address"
                  type="text"
                  maxLength={180}
                  placeholder="Es. Via Zamboni 32"
                  value={posForm.address}
                  onChange={(e) =>
                    aggiornaPosForm("address", e.target.value)
                  }
                />
              </div>

              <div className="campo">
                <label htmlFor="pos-zone">Zona</label>
                <select
                  id="pos-zone"
                  value={posForm.zone}
                  onChange={(e) => aggiornaPosForm("zone", e.target.value)}
                >
                  <option value="">Seleziona zona</option>
                  {ZONE.map((z) => (
                    <option key={z}>{z}</option>
                  ))}
                </select>
              </div>

              <div className="form-azioni">
                <button
                  type="button"
                  className="btn btn--sec"
                  onClick={cercaPosizione}
                  disabled={posInCerca || !posForm.address.trim()}
                >
                  {posInCerca
                    ? "Ricerca indirizzo..."
                    : "🔍 Cerca sulla mappa"}
                </button>
              </div>

              {posForm.displayName && (
                <p className="alert alert--ok">📍 {posForm.displayName}</p>
              )}

              <div className="griglia-campi">
                <div className="campo">
                  <label htmlFor="pos-lat">Latitudine</label>
                  <input
                    id="pos-lat"
                    type="number"
                    step="any"
                    value={posForm.lat}
                    onChange={(e) =>
                      setPosForm((p) => ({ ...p, lat: e.target.value }))
                    }
                  />
                </div>
                <div className="campo">
                  <label htmlFor="pos-lng">Longitudine</label>
                  <input
                    id="pos-lng"
                    type="number"
                    step="any"
                    value={posForm.lng}
                    onChange={(e) =>
                      setPosForm((p) => ({ ...p, lng: e.target.value }))
                    }
                  />
                </div>
              </div>

              {posErrore && <p className="alert alert--errore">{posErrore}</p>}

              <div className="form-azioni">
                <button
                  type="button"
                  className="btn btn--primario"
                  onClick={salvaPosizione}
                  disabled={posInSalva}
                >
                  {posInSalva ? "Salvataggio..." : "💾 Salva posizione"}
                </button>
                <button
                  type="button"
                  className="btn btn--sec"
                  onClick={() => setPosiziona(null)}
                >
                  Annulla
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

export default MappaAdmin;
