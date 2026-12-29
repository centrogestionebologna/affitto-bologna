import { useState } from "react";

import { auth } from "../firebase";
import PhotoUploader from "./PhotoUploader";
import SelettoreZone from "./SelettoreZone";
import {
  notificaModificaAnnuncio,
  pubblicaInChat,
} from "../services/annunci";
import { creaAnnuncioOspite } from "../services/ospiti";
import { inviaNotificaAdmin } from "../services/notificheAdmin";
import { salvaAnnuncioWorker, segnaCacheDaRicaricare } from "../services/annunciCache";
import {
  DURATE,
  GENERE_PERSONA,
  GENERI,
  OCCUPAZIONE_PERSONA,
  OCCUPAZIONI,
  ROOMMATES,
  TIPOLOGIE,
} from "../utils/helpers";

const VUOTO = {
  title: "",
  description: "",
  monthlyPrice: "",
  expensesExcluded: false,
  expensesAmount: "",
  deposit: "",
  caparra: "",
  availableFrom: "",
  zones: [],
  subzone: "",
  propertyType: "Camera singola",
  genderPreference: "Indifferente",
  occupationPreference: "Studenti e lavoratori",
  durationPreference: "Indifferente",
  petsAllowed: false,
  smokersAllowed: false,
  contactInApp: false,
};

const OCC_PREFERENZA = {
  Studente: "Solo studenti",
  Lavoratore: "Solo lavoratori",
  "Studente lavoratore": "Studenti e lavoratori",
};

function daIniziale(a) {
  if (!a) return VUOTO;
  return {
    ...VUOTO,
    title: a.title || "",
    description: a.description || "",
    monthlyPrice: a.monthlyPrice ?? "",
    expensesExcluded: !!a.expensesExcluded,
    expensesAmount: a.expensesAmount || "",
    deposit: a.deposit || "",
    caparra: a.caparra || "",
    availableFrom: a.availableFrom || "",
    zones: Array.isArray(a.zones) && a.zones.length
      ? a.zones
      : a.zone
        ? [a.zone]
        : [],
    subzone: a.subzone || "",
    propertyType: a.propertyType || VUOTO.propertyType,
    genderPreference: a.genderPreference || VUOTO.genderPreference,
    occupationPreference: a.occupationPreference || VUOTO.occupationPreference,
    durationPreference: a.durationPreference || VUOTO.durationPreference,
    petsAllowed: !!a.petsAllowed,
    smokersAllowed: !!a.smokersAllowed,
    contactInApp: !!a.contactInApp,
  };
}

function Domanda({ titolo, nascosto, onNascondi, children }) {
  return (
    <div className="domanda">
      <div className="domanda__titolo">{titolo}</div>
      <div className="chips">{children}</div>
      <label className="check domanda__nascondi">
        <input
          type="checkbox"
          checked={nascosto}
          onChange={(e) => onNascondi(e.target.checked)}
        />
        🙈 Non mostrare nell'annuncio
      </label>
    </div>
  );
}

function Chip({ attivo, onClick, children }) {
  return (
    <button
      type="button"
      className={"chip" + (attivo ? " attivo" : "")}
      aria-pressed={attivo}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

// tipo: "properties" | "roommateAds". roommateType: "offro" | "cerco"
function AnnuncioForm({ tipo, roommateType, iniziale, ospite = false, onSaved, onCancel }) {
  const modifica = Boolean(iniziale);
  const tipoCoinquilino = iniziale?.roommateType || roommateType || "offro";
  const cerco = tipoCoinquilino === "cerco";

  const [f, setF] = useState(() => daIniziale(iniziale));
  const [photos, setPhotos] = useState(() => iniziale?.photos || []);
  const [tipologie, setTipologie] = useState(() =>
    iniziale?.propertyTypes?.length
      ? iniziale.propertyTypes
      : iniziale?.propertyType && cerco
      ? [iniziale.propertyType]
      : []
  );
  const [chi, setChi] = useState(() => ({
    gender: iniziale?.selfInfo?.gender || "",
    occupation: iniziale?.selfInfo?.occupation || "",
    smoker: !!iniziale?.selfInfo?.smoker,
    pets: !!iniziale?.selfInfo?.pets,
  }));
  const [nascosti, setNascosti] = useState(() => iniziale?.hiddenFields || []);
  const [caricandoFoto, setCaricandoFoto] = useState(false);
  const [invio, setInvio] = useState(false);
  const [errore, setErrore] = useState("");

  const campo = (k) => ({
    value: f[k],
    onChange: (e) => setF((p) => ({ ...p, [k]: e.target.value })),
  });
  const check = (k) => ({
    checked: f[k],
    onChange: (e) => setF((p) => ({ ...p, [k]: e.target.checked })),
  });

  const nascondi = (nome, valore) =>
    setNascosti((p) =>
      valore ? [...new Set([...p, nome])] : p.filter((x) => x !== nome)
    );

  const cambiaTipologia = (t) =>
    setTipologie((p) => (p.includes(t) ? p.filter((x) => x !== t) : [...p, t]));

  const cambiaZona = (zona) =>
    setF((p) => ({
      ...p,
      zones: p.zones.includes(zona)
        ? p.zones.filter((x) => x !== zona)
        : [...p.zones, zona],
    }));

  const salva = async (e) => {
    e.preventDefault();
    setErrore("");

    if (!f.title.trim()) return setErrore("Inserisci il titolo dell'annuncio.");
    if (!f.description.trim()) return setErrore("Inserisci una descrizione.");
    if (!(Number(f.monthlyPrice) > 0))
      return setErrore(cerco ? "Inserisci il budget mensile." : "Inserisci il canone mensile.");
    if (!cerco && f.expensesExcluded && !(Number(f.expensesAmount) > 0))
      return setErrore("Inserisci l'importo delle spese.");
    if (f.zones.length === 0) return setErrore("Seleziona almeno una zona sulla mappa.");
    if (cerco && tipologie.length === 0)
      return setErrore("Seleziona almeno una tipologia di alloggio cercata.");
    if (cerco && !chi.gender) return setErrore("Indica se sei una ragazza o un ragazzo.");
    if (cerco && !chi.occupation) return setErrore("Indica se sei studente o lavoratore.");
    if (!f.availableFrom) return setErrore("Inserisci la prima disponibilità.");
    if (caricandoFoto) return setErrore("Attendi la fine del caricamento delle foto.");

    const dati = {
      title: f.title.trim(),
      description: f.description.trim(),
      monthlyPrice: Number(f.monthlyPrice),
      expensesExcluded: cerco ? false : f.expensesExcluded,
      expensesAmount:
        !cerco && f.expensesExcluded ? Number(f.expensesAmount) : 0,
      deposit: cerco ? 0 : Number(f.deposit || 0),
      caparra: Number(f.caparra || 0),
      availableFrom: f.availableFrom,
      zone: f.zones[0],
      zones: f.zones,
      subzone: f.subzone.trim(),
      propertyType: cerco ? tipologie.join(", ") : f.propertyType,
      genderPreference: f.genderPreference,
      occupationPreference: f.occupationPreference,
      durationPreference: f.durationPreference,
      petsAllowed: f.petsAllowed,
      smokersAllowed: f.smokersAllowed,
      photos,
      contactInApp: ospite ? false : !!f.contactInApp,
      roommateType: tipoCoinquilino,
    };

    if (cerco) {
      dati.propertyTypes = tipologie;
      dati.selfInfo = chi;
      dati.hiddenFields = nascosti;
      // Campi usati dai filtri: se nascosti non rivelano nulla
      dati.occupationPreference = nascosti.includes("occupation")
        ? "Studenti e lavoratori"
        : OCC_PREFERENZA[chi.occupation];
      dati.petsAllowed = chi.pets && !nascosti.includes("pets");
      dati.smokersAllowed = chi.smoker && !nascosti.includes("smoker");
    }

    setInvio(true);

    try {
      if (ospite) {
        const record = await creaAnnuncioOspite(tipo, dati);
        onSaved("Annuncio pubblicato!", record);
      } else if (modifica) {
        await salvaAnnuncioWorker({ tipo, id: iniziale.id, dati });
        await segnaCacheDaRicaricare([tipo]);
        await notificaModificaAnnuncio(iniziale.id, tipo, dati.title);
        inviaNotificaAdmin(
          "annuncioModificato",
          `Annuncio modificato: "${dati.title}"`,
          { listingId: iniziale.id, listingType: tipo }
        );
        onSaved("Annuncio aggiornato!");
      } else {
        const salvato = await salvaAnnuncioWorker({ tipo, dati });
        const nuovoId = salvato.id;

        await segnaCacheDaRicaricare([tipo]);
        await pubblicaInChat(
          {
            id: nuovoId,
            ...dati,
          },
          tipo,
          "new"
        );
        inviaNotificaAdmin(
          "nuovoAnnuncio",
          `Nuovo annuncio: "${dati.title}" (${tipo === ROOMMATES ? "Coinquilini" : "Casa"})`,
          { listingId: nuovoId, listingType: tipo }
        );
        onSaved("Annuncio pubblicato!");
      }
    } catch (error) {
      console.error(error);
      setErrore("Errore nel salvataggio: " + error.message);
      setInvio(false);
    }
  };

  const titoloForm = modifica
    ? "✏️ Modifica annuncio"
    : tipo === ROOMMATES
      ? cerco
        ? "🔎 Cerco posto letto"
        : "📢 Offro posto letto"
      : cerco
        ? "🔎 Cerco casa"
        : "📢 Offro casa";

  return (
    <form
      className={"scheda form-annuncio" + (modifica ? " scheda--modifica" : "")}
      onSubmit={salva}
      noValidate
    >
      <h3>{titoloForm}</h3>

      {ospite && (
        <p className="alert alert--ok">
          👤 Stai pubblicando come ospite. Potrai eliminare l&apos;annuncio
          entro 10 minuti da questo browser.
        </p>
      )}

      <div className="campo">
        <label htmlFor="a-titolo">Titolo annuncio</label>
        <input id="a-titolo" type="text" {...campo("title")} maxLength={100} />
      </div>

      <div className="campo">
        <label htmlFor="a-desc">
          {cerco ? "Presentati e racconta cosa cerchi" : "Descrizione"}
        </label>
        <textarea id="a-desc" {...campo("description")} />
      </div>

      <div className="blocco">
        <h4>Prezzo</h4>

        <div className="campo">
          <label htmlFor="a-prezzo">
            {cerco ? "Budget mensile massimo (€)" : "Canone mensile (€)"}
          </label>
          <input id="a-prezzo" type="number" min="0" {...campo("monthlyPrice")} />
        </div>

        {!cerco && (
          <>
            <label className="check">
              <input type="checkbox" {...check("expensesExcluded")} />
              Spese NON incluse
            </label>

            {f.expensesExcluded && (
              <div className="campo">
                <label htmlFor="a-spese">Importo spese (€/mese)</label>
                <input id="a-spese" type="number" min="0" {...campo("expensesAmount")} />
              </div>
            )}

            <div className="campo">
              <label htmlFor="a-deposito">Deposito cauzionale (€)</label>
              <input id="a-deposito" type="number" min="0" {...campo("deposit")} />
            </div>
          </>
        )}

        <div className="campo">
          <label htmlFor="a-caparra">
            {cerco ? "Caparra disponibile (€, facoltativa)" : "Caparra (€, facoltativa)"}
          </label>
          <input id="a-caparra" type="number" min="0" {...campo("caparra")} />
        </div>
      </div>

      <div className="blocco">
        <h4>{cerco ? "Cosa cerco" : "Dove e quando"}</h4>

        <div className="campo">
          <label>
            {cerco ? "Zone preferite" : "Zone"} (scegline anche più di una)
          </label>
          <SelettoreZone selezionate={f.zones} onCambia={cambiaZona} />
          {f.zones.length > 0 && (
            <div className="chips selettore-zone__scelte">
              {f.zones.map((z) => (
                <Chip key={z} attivo onClick={() => cambiaZona(z)}>
                  ✓ {z} ✕
                </Chip>
              ))}
            </div>
          )}
        </div>

        <div className="griglia-campi">
          <div className="campo">
            <label htmlFor="a-sottozona">Sottozona</label>
            <input
              id="a-sottozona"
              type="text"
              placeholder="Es. Via Zamboni"
              {...campo("subzone")}
            />
          </div>

          {!cerco && (
            <div className="campo">
              <label htmlFor="a-tipologia">Tipologia alloggio</label>
              <select id="a-tipologia" {...campo("propertyType")}>
                {TIPOLOGIE.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </div>
          )}

          <div className="campo">
            <label htmlFor="a-data">
              {cerco ? "Cerco a partire dal" : "Prima disponibilità"}
            </label>
            <input id="a-data" type="date" {...campo("availableFrom")} />
          </div>
        </div>

        {cerco && (
          <div className="campo">
            <label>Tipologie di alloggio che mi vanno bene (scegline più di una)</label>
            <div className="chips">
              {TIPOLOGIE.map((t) => (
                <Chip
                  key={t}
                  attivo={tipologie.includes(t)}
                  onClick={() => cambiaTipologia(t)}
                >
                  {tipologie.includes(t) ? "✓ " : ""}
                  {t}
                </Chip>
              ))}
            </div>
          </div>
        )}
      </div>

      {cerco && (
        <div className="blocco">
          <h4>🙋 Chi sono</h4>
          <p className="tenue">
            Queste informazioni riguardano te e aiutano chi offre
            l&apos;alloggio. Per ognuna puoi scegliere di non mostrarla
            nell&apos;annuncio.
          </p>

          <Domanda
            titolo="Sei una ragazza o un ragazzo?"
            nascosto={nascosti.includes("gender")}
            onNascondi={(v) => nascondi("gender", v)}
          >
            {GENERE_PERSONA.map((g) => (
              <Chip
                key={g}
                attivo={chi.gender === g}
                onClick={() => setChi((p) => ({ ...p, gender: g }))}
              >
                {g}
              </Chip>
            ))}
          </Domanda>

          <Domanda
            titolo="Sei studente o lavoratore?"
            nascosto={nascosti.includes("occupation")}
            onNascondi={(v) => nascondi("occupation", v)}
          >
            {OCCUPAZIONE_PERSONA.map((o) => (
              <Chip
                key={o}
                attivo={chi.occupation === o}
                onClick={() => setChi((p) => ({ ...p, occupation: o }))}
              >
                {o}
              </Chip>
            ))}
          </Domanda>

          <Domanda
            titolo="Sei fumatore/fumatrice?"
            nascosto={nascosti.includes("smoker")}
            onNascondi={(v) => nascondi("smoker", v)}
          >
            <Chip attivo={chi.smoker} onClick={() => setChi((p) => ({ ...p, smoker: true }))}>
              Sì, fumo
            </Chip>
            <Chip attivo={!chi.smoker} onClick={() => setChi((p) => ({ ...p, smoker: false }))}>
              No, non fumo
            </Chip>
          </Domanda>

          <Domanda
            titolo="Hai animali con te?"
            nascosto={nascosti.includes("pets")}
            onNascondi={(v) => nascondi("pets", v)}
          >
            <Chip attivo={chi.pets} onClick={() => setChi((p) => ({ ...p, pets: true }))}>
              Sì, ho animali
            </Chip>
            <Chip attivo={!chi.pets} onClick={() => setChi((p) => ({ ...p, pets: false }))}>
              No, nessun animale
            </Chip>
          </Domanda>
        </div>
      )}

      <div className="blocco">
        <h4>
          {tipo === ROOMMATES && cerco
            ? "Preferenze sui coinquilini"
            : "Preferenze"}
        </h4>

        <div className="griglia-campi">
          <div className="campo">
            <label htmlFor="a-genere">
              {cerco
                ? tipo === ROOMMATES
                  ? "Coinquilini preferiti"
                  : "Preferenza di genere"
                : "Genere richiesto"}
            </label>
            <select id="a-genere" {...campo("genderPreference")}>
              {GENERI.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </div>

          {!cerco && (
            <div className="campo">
              <label htmlFor="a-occ">Occupazione preferita</label>
              <select id="a-occ" {...campo("occupationPreference")}>
                {OCCUPAZIONI.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            </div>
          )}

          <div className="campo">
            <label htmlFor="a-durata">Durata permanenza</label>
            <select id="a-durata" {...campo("durationPreference")}>
              {DURATE.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </div>
        </div>

        {!cerco && (
          <>
            <label className="check">
              <input type="checkbox" {...check("petsAllowed")} />
              🐶 Animali ammessi
            </label>

            <label className="check">
              <input type="checkbox" {...check("smokersAllowed")} />
              🚬 Fumatori ammessi
            </label>
          </>
        )}
      </div>

      {!ospite && (
        <div className="blocco">
          <h4>💬 Come vuoi essere contattato?</h4>

          <label className="check">
            <input
              type="checkbox"
              checked={!!f.contactInApp}
              onChange={(e) =>
                setF((p) => ({ ...p, contactInApp: e.target.checked }))
              }
            />
            Voglio essere contattato in app, senza pubblicare telefono o email
          </label>

          <p className="tenue">
            L&apos;annuncio mostra il badge «💬 Contattabile in app». Chi è
            interessato usa il pulsante «Contatta» e tu ricevi la richiesta in
            «I miei annunci».
          </p>
        </div>
      )}

      <div className="blocco">
        <h4>Foto (facoltative)</h4>
        <PhotoUploader
          photos={photos}
          setPhotos={setPhotos}
          onBusy={setCaricandoFoto}
        />
      </div>

      {errore && <p className="alert alert--errore">{errore}</p>}

      <div className="form-azioni">
        <button
          type="submit"
          className="btn btn--primario"
          disabled={invio || caricandoFoto}
        >
          {invio ? "Salvataggio..." : modifica ? "💾 Salva modifiche" : "Pubblica"}
        </button>

        <button type="button" className="btn btn--sec" onClick={onCancel}>
          ❌ Annulla
        </button>
      </div>
    </form>
  );
}

export default AnnuncioForm;