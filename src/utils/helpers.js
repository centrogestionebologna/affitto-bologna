import { viaAnnuncio } from "./vieBologna";

// Zone della mappa pubblica: sono le 25 zone di prossimità ufficiali del
// Comune di Bologna. Ognuna ha il proprio poligono (zonePoligoni.json),
// un colore e il centro usato per distribuire i pin degli annunci.
export const ZONE_MAPPA = [
  { nome: "Barca", centro: [44.496, 11.2925], colore: "#2563eb" },
  { nome: "Bertalia - Noce", centro: [44.5325, 11.3241], colore: "#ea580c" },
  { nome: "Beverara", centro: [44.5204, 11.3318], colore: "#16a34a" },
  { nome: "Birra - Bargellino - Lavino", centro: [44.534, 11.2667], colore: "#9333ea" },
  { nome: "Bolognina", centro: [44.5139, 11.3458], colore: "#e11d48" },
  { nome: "Borgo Panigale", centro: [44.5108, 11.2602], colore: "#0891b2" },
  { nome: "Casteldebole - Pontelungo", centro: [44.5068, 11.2837], colore: "#92400e" },
  { nome: "Cirenaica - Massarenti - Scandellara", centro: [44.4959, 11.3769], colore: "#7c3aed" },
  { nome: "Corticella - Dozza", centro: [44.5365, 11.3658], colore: "#db2777" },
  { nome: "Croce Del Biacco - Roveri", centro: [44.4958, 11.4094], colore: "#0d9488" },
  { nome: "Fossolo - Due Madonne", centro: [44.4825, 11.3939], colore: "#d97706" },
  { nome: "Galvani", centro: [44.489, 11.3487], colore: "#dc2626" },
  { nome: "Irnerio", centro: [44.4984, 11.3507], colore: "#0284c7" },
  { nome: "Lungo Savena", centro: [44.4606, 11.3792], colore: "#eab308" },
  { nome: "Malpighi", centro: [44.4935, 11.3357], colore: "#c026d3" },
  { nome: "Marconi", centro: [44.5013, 11.3377], colore: "#4f46e5" },
  { nome: "Murri", centro: [44.4802, 11.3646], colore: "#15803d" },
  { nome: "Osservanza - Paderno", centro: [44.4528, 11.3246], colore: "#b45309" },
  { nome: "Pontevecchio - Mazzini", centro: [44.4746, 11.3864], colore: "#1d4ed8" },
  { nome: "Saffi", centro: [44.5041, 11.3205], colore: "#a21caf" },
  { nome: "San Donato Nuovo", centro: [44.5211, 11.4014], colore: "#ca8a04" },
  { nome: "San Donato Vecchio", centro: [44.509, 11.3679], colore: "#f97316" },
  { nome: "Santa Viola", centro: [44.5086, 11.3013], colore: "#be123c" },
  { nome: "Saragozza - San Luca", centro: [44.473, 11.3045], colore: "#6d28d9" },
  { nome: "Via Toscana - S. Ruffillo - Monte Donato", centro: [44.4604, 11.3611], colore: "#3f6212" },
  // Comuni della provincia coperti dalla mappa.
  { nome: "San Pietro in Casale", centro: [44.7167, 11.4000], colore: "#0e7490", comune: true },
  { nome: "Cento", centro: [44.7270, 11.2870], colore: "#b45309", comune: true },
  { nome: "San Giovanni in Persiceto", centro: [44.6380, 11.1850], colore: "#7e22ce", comune: true },
  { nome: "Castelfranco Emilia", centro: [44.5950, 11.0520], colore: "#15803d", comune: true },
  { nome: "Vignola", centro: [44.4810, 11.0050], colore: "#be123c", comune: true },
  { nome: "Sasso Marconi", centro: [44.4000, 11.2470], colore: "#1d4ed8", comune: true },
  { nome: "Pianoro", centro: [44.3830, 11.3330], colore: "#a16207", comune: true },
  { nome: "Castel San Pietro Terme", centro: [44.4000, 11.5850], colore: "#0f766e", comune: true },
  { nome: "Medicina", centro: [44.4780, 11.6380], colore: "#c2410c", comune: true },
  { nome: "Molinella", centro: [44.6170, 11.6670], colore: "#4d7c0f", comune: true },
];

export const ZONE = ZONE_MAPPA.map((z) => z.nome);

export const TIPOLOGIE = [
  "Camera singola",
  "Camera singola con bagno privato",
  "Camera doppia",
  "Camera doppia con bagno privato",
  "Intero appartamento",
];

export const GENERI = [
  "Solo ragazze",
  "Preferibilmente ragazze",
  "Indifferente",
  "Preferibilmente ragazzi",
  "Solo ragazzi",
];

export function sessoGenere(valore) {
  const testo = String(valore || "").toLowerCase();
  if (/(?:solo|preferibilmente|preferenza)\s*(?:ragazze|donne|femmine)/.test(testo)) {
    return "femmina";
  }
  if (/(?:solo|preferibilmente|preferenza)\s*(?:ragazzi|uomini|maschi)/.test(testo)) {
    return "maschio";
  }
  return "";
}

export const classeBordoGenere = (valore) => {
  const sesso = sessoGenere(valore);
  if (sesso === "femmina") return "mappa-pin--femmine";
  if (sesso === "maschio") return "mappa-pin--maschi";
  return "";
};

export function testoGenere(valore) {
  if (!valore) return "";
  const sesso = sessoGenere(valore);
  const cuore = sesso === "femmina" ? "🩷" : sesso === "maschio" ? "🩵" : "🤍";
  return `${cuore} Genere: ${valore}`;
}

export const OCCUPAZIONI = [
  "Solo studenti",
  "Solo lavoratori",
  "Studenti e lavoratori",
];

export const DURATE = [
  "Solo breve termine",
  "Preferenza breve termine",
  "Indifferente",
  "Preferenza lungo termine",
  "Solo lungo termine",
];

export const MOTIVI_SEGNALAZIONE = [
  "Spam",
  "Truffa",
  "Informazioni false",
  "Contenuto offensivo",
];

export const MAX_FOTO = 5;

// Nomi delle collezioni Firestore (usati anche come "tipo" di annuncio)
export const PROPERTIES = "properties";
export const ROOMMATES = "roommateAds";

export const percorsoDettaglio = (tipo, id) =>
  tipo === ROOMMATES
    ? `/coinquilino/${id}`
    : tipo === "chat"
      ? "/chat"
      : `/annuncio/${id}`;

export const intentoAnnuncio = (a) =>
  a?.roommateType === "cerco" ? "cerco" : "offro";

export const generaPublicId = () =>
  Math.floor(1000 + Math.random() * 9000);

export const secondi = (ts) => ts?.seconds ?? 0;

export const totaleMensile = (a) =>
  Number(a.monthlyPrice || 0) +
  (a.expensesExcluded ? Number(a.expensesAmount || 0) : 0);

export const FILTRI_INIZIALI = {
  testo: "",
  zona: "",
  genere: "",
  occupazione: "",
  prezzoMax: "",
  tipologia: "",
  animali: false,
  fumatori: false,
  disponibileEntro: "",
  depositoMax: "",
  ordine: "recenti",
};

const normalizza = (s) =>
  String(s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

export function filtraEOrdina(lista, f) {
  const parole = normalizza(f.testo).trim().split(/\s+/).filter(Boolean);

  const risultato = lista.filter((a) => {
    if (parole.length) {
      const testo = [a.title, a.description, a.zone, a.subzone]
        .map(normalizza)
        .join(" ");
      if (!parole.every((p) => testo.includes(p))) return false;
    }
    if (f.zona && a.zone !== f.zona) return false;
    if (f.genere && a.genderPreference !== f.genere) return false;
    if (f.occupazione && a.occupationPreference !== f.occupazione)
      return false;
    if (f.prezzoMax !== "" && Number(a.monthlyPrice) > Number(f.prezzoMax))
      return false;
    if (f.tipologia) {
      const tipologie = a.propertyTypes?.length
        ? a.propertyTypes
        : [a.propertyType];
      if (!tipologie.includes(f.tipologia)) return false;
    }
    if (f.animali && !a.petsAllowed) return false;
    if (f.fumatori && !a.smokersAllowed) return false;
    if (
      f.disponibileEntro &&
      a.availableFrom &&
      a.availableFrom > f.disponibileEntro
    )
      return false;
    if (f.depositoMax !== "" && Number(a.deposit || 0) > Number(f.depositoMax))
      return false;
    return true;
  });

  const ordinati = [...risultato];
  switch (f.ordine) {
    case "vecchi":
      ordinati.sort((a, b) => secondi(a.createdAt) - secondi(b.createdAt));
      break;
    case "prezzo-asc":
      ordinati.sort((a, b) => a.monthlyPrice - b.monthlyPrice);
      break;
    case "prezzo-desc":
      ordinati.sort((a, b) => b.monthlyPrice - a.monthlyPrice);
      break;
    default:
      ordinati.sort((a, b) => secondi(b.createdAt) - secondi(a.createdAt));
  }
  return ordinati;
}

// Punteggio di somiglianza tra un annuncio e uno o più annunci di riferimento
export function punteggioSuggerimento(candidato, riferimenti) {
  if (!riferimenti.length) return 0;
  return Math.max(
    ...riferimenti.map((r) => {
      let s = 0;
      if (r.zone && candidato.zone === r.zone) s += 3;
      const prezzo = Number(r.monthlyPrice) || 0;
      if (
        prezzo > 0 &&
        Math.abs(Number(candidato.monthlyPrice) - prezzo) / prezzo <= 0.25
      )
        s += 2;
      if (r.genderPreference && candidato.genderPreference === r.genderPreference)
        s += 1;
      if (
        r.occupationPreference &&
        candidato.occupationPreference === r.occupationPreference
      )
        s += 1;
      return s;
    })
  );
}

export const GENERE_PERSONA = ["Ragazza", "Ragazzo", "Altro"];

export const OCCUPAZIONE_PERSONA = [
  "Studente",
  "Lavoratore",
  "Studente lavoratore",
];

// Riga "Chi sono" di un annuncio "cerco posto letto", senza i campi nascosti
export function chiSono(a) {
  const s = a.selfInfo;
  if (!s) return [];
  const nascosti = a.hiddenFields || [];
  const righe = [];

  if (s.gender && !nascosti.includes("gender")) {
    righe.push(
      { Ragazza: "🩷 Ragazza", Ragazzo: "💙 Ragazzo", Altro: "🤍 Altro" }[
        s.gender
      ] || s.gender
    );
  }
  if (s.occupation && !nascosti.includes("occupation")) {
    righe.push(
      {
        Studente: "🎓 Studente",
        Lavoratore: "💼 Lavoratore",
        "Studente lavoratore": "🎓💼 Studente lavoratore",
      }[s.occupation] || s.occupation
    );
  }
  if (!nascosti.includes("smoker")) {
    righe.push(s.smoker ? "🚬 Fumatore" : "🚭 Non fumatore");
  }
  if (!nascosti.includes("pets")) {
    righe.push(s.pets ? "🐶 Ho animali" : "🚫 Nessun animale");
  }
  return righe;
}

// Testo sintetico per i messaggi di servizio nella chat
export function riepilogoChat(a, tipo) {
  const cerco =
    (tipo === ROOMMATES || tipo === PROPERTIES) && a.roommateType === "cerco";
  const tipologia =
    a.propertyTypes?.length > 1
      ? `${a.propertyTypes.length} tipologie`
      : a.propertyType;
  const cosa = cerco
    ? tipo === ROOMMATES
      ? "Cerco posto letto"
      : "Cerco casa"
    : tipologia;

  const preferenza = String(a.genderPreference || "").trim();
  const soloGenere = /^solo\b/i.test(preferenza);
  const sesso = sessoGenere(preferenza);
  const genereEmoji = sesso === "femmina" ? "🩷" : sesso === "maschio" ? "🩵" : "";
  const rigaTipologia =
    soloGenere && genereEmoji ? `${cosa} ${genereEmoji} ${preferenza}` : cosa;

  const datiVia = viaAnnuncio(a);
  const rigaZona = [a.zone || a.subzone, datiVia.via].filter(Boolean).join(" • ");

  let rigaPrezzo;
  if (cerco) {
    rigaPrezzo = `Budget: € ${a.monthlyPrice}/mese`;
  } else if (a.expensesExcluded === true) {
    const spese = Number(a.expensesAmount) > 0 ? ` + € ${a.expensesAmount} spese` : " + spese escluse";
    rigaPrezzo = `€ ${a.monthlyPrice}/mese${spese}`;
  } else if (a.expensesExcluded === false) {
    rigaPrezzo = `€ ${a.monthlyPrice}/mese (spese incluse)`;
  } else {
    rigaPrezzo = `€ ${a.monthlyPrice}/mese`;
  }

  return [`🏠 ${rigaTipologia}`, `📍 ${rigaZona || "Zona non indicata"}`, `💶 ${rigaPrezzo}`]
    .filter(Boolean)
    .join("\n");
}

// Testo da mostrare nei messaggi della chat che annunciano un annuncio.
// Per i messaggi automatici vecchi (testo semplice) prova a usare i dati
// dell'annuncio nella cache e, in mancanza, riordina il testo con le emoji.
export function testoAnnuncioChat(messaggio, catalogo = []) {
  const tipo =
    messaggio?.listingType === ROOMMATES ? ROOMMATES : PROPERTIES;

  if (messaggio?.listingId) {
    const annuncio = catalogo.find((a) => a.id === messaggio.listingId);
    if (annuncio) return riepilogoChat(annuncio, tipo);
  }

  const testo = String(messaggio?.text || "").trim();
  if (!testo) return "🏠 Annuncio";
  if (testo.includes("\n")) return testo;

  const pezzi = testo
    .split(/\s+—\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (pezzi.length >= 2) {
    const prezzo = pezzi.find((p) => /€/.test(p)) || pezzi[1];
    const posizione = pezzi.find((p, i) => i > 0 && !/€/.test(p)) || "";
    const prima = pezzi[0].replace(/\s+[–—-]\s+.*$/, "");
    return [
      `🏠 ${prima}`,
      `📍 ${posizione || "Zona non indicata"}`,
      `💶 ${prezzo}`,
    ].join("\n");
  }

  return `🏠 ${testo}`;
}

export function messaggioAnnuncio(messaggio) {
  return (
    messaggio?.type === "listing" ||
    (Boolean(messaggio?.listingId) &&
      (messaggio?.listingType === PROPERTIES ||
        messaggio?.listingType === ROOMMATES))
  );
}

// Restituisce "Nome C." partendo da nome e cognome separati.
// Il cognome completo non viene mostrato agli utenti.
export function nomePubblico(firstName = "", lastName = "") {
  const nome = String(firstName).trim();
  const cognome = String(lastName).trim();

  if (!nome) return "Utente";
  if (!cognome) return nome;

  return `${nome} ${cognome.charAt(0).toUpperCase()}.`;
}

// Compatibilità con i vecchi dati nei quali nome e cognome
// erano salvati insieme in una singola stringa.
export function abbreviaNomeCompleto(nomeCompleto = "") {
  const parti = String(nomeCompleto)
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (parti.length === 0) return "Utente";
  if (parti.length === 1) return parti[0];

  const nome = parti[0];
  const inizialeCognome = parti[parti.length - 1].charAt(0).toUpperCase();

  return `${nome} ${inizialeCognome}.`;
}