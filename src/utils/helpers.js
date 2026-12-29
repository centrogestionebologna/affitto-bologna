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
  // Comuni della provincia coperti dalla mappa: tutti i comuni della
  // Città metropolitana di Bologna, più Castelfranco Emilia e Vignola.
  { nome: "Alto Reno Terme", centro: [44.1239, 10.9372], colore: "#decb45", comune: true },
  { nome: "Anzola dell'Emilia", centro: [44.5467, 11.1933], colore: "#ba2174", comune: true },
  { nome: "Argelato", centro: [44.6416, 11.3478], colore: "#53d926", comune: true },
  { nome: "Baricella", centro: [44.6759, 11.5828], colore: "#21ba81", comune: true },
  { nome: "Bentivoglio", centro: [44.6358, 11.4172], colore: "#bede45", comune: true },
  { nome: "Borgo Tossignano", centro: [44.2757, 11.5898], colore: "#1c5c9c", comune: true },
  { nome: "Budrio", centro: [44.5379, 11.5355], colore: "#26d935", comune: true },
  { nome: "Calderara di Reno", centro: [44.5631, 11.2717], colore: "#21bab4", comune: true },
  { nome: "Camugnano", centro: [44.1705, 11.0888], colore: "#d926ac", comune: true },
  { nome: "Casalecchio di Reno", centro: [44.4760, 11.2757], colore: "#8bde45", comune: true },
  { nome: "Casalfiumanese", centro: [44.2969, 11.6240], colore: "#1c319c", comune: true },
  { nome: "Castel Guelfo di Bologna", centro: [44.4311, 11.6774], colore: "#26d971", comune: true },
  { nome: "Castel Maggiore", centro: [44.5757, 11.3648], colore: "#b245de", comune: true },
  { nome: "Castel San Pietro Terme", centro: [44.4000, 11.5850], colore: "#0f766e", comune: true },
  { nome: "Castel d'Aiano", centro: [44.2759, 10.9994], colore: "#9c9c1c", comune: true },
  { nome: "Castel del Rio", centro: [44.2143, 11.5041], colore: "#57de45", comune: true },
  { nome: "Castel di Casio", centro: [44.1630, 11.0358], colore: "#ba6821", comune: true },
  { nome: "Castelfranco Emilia", centro: [44.5950, 11.0520], colore: "#15803d", comune: true },
  { nome: "Castello d'Argile", centro: [44.6813, 11.2962], colore: "#26d9ad", comune: true },
  { nome: "Castenaso", centro: [44.5089, 11.4698], colore: "#de45d7", comune: true },
  { nome: "Castiglione dei Pepoli", centro: [44.1414, 11.1541], colore: "#719c1c", comune: true },
  { nome: "Cento", centro: [44.7270, 11.2870], colore: "#b45309", comune: true },
  { nome: "Crevalcore", centro: [44.7206, 11.1498], colore: "#215aba", comune: true },
  { nome: "Dozza", centro: [44.3594, 11.6289], colore: "#45de65", comune: true },
  { nome: "Fontanelice", centro: [44.2601, 11.5597], colore: "#5c1c9c", comune: true },
  { nome: "Gaggio Montano", centro: [44.1970, 10.9329], colore: "#ba9b21", comune: true },
  { nome: "Galliera", centro: [44.7492, 11.4265], colore: "#26c9d9", comune: true },
  { nome: "Granarolo dell'Emilia", centro: [44.5532, 11.4432], colore: "#de45a4", comune: true },
  { nome: "Grizzana Morandi", centro: [44.2574, 11.1529], colore: "#469c1c", comune: true },
  { nome: "Imola", centro: [44.3535, 11.7141], colore: "#2126ba", comune: true },
  { nome: "Lizzano in Belvedere", centro: [44.1618, 10.8940], colore: "#d95426", comune: true },
  { nome: "Loiano", centro: [44.2683, 11.3234], colore: "#45de99", comune: true },
  { nome: "Malalbergo", centro: [44.7187, 11.5322], colore: "#871c9c", comune: true },
  { nome: "Marzabotto", centro: [44.3410, 11.2048], colore: "#a6ba21", comune: true },
  { nome: "Medicina", centro: [44.4780, 11.6380], colore: "#c2410c", comune: true },
  { nome: "Minerbio", centro: [44.6242, 11.4907], colore: "#268dd9", comune: true },
  { nome: "Molinella", centro: [44.6170, 11.6670], colore: "#4d7c0f", comune: true },
  { nome: "Monghidoro", centro: [44.2199, 11.3187], colore: "#de4570", comune: true },
  { nome: "Monte San Pietro", centro: [44.4284, 11.1511], colore: "#1c9c1c", comune: true },
  { nome: "Monterenzio", centro: [44.3269, 11.4061], colore: "#4f21ba", comune: true },
  { nome: "Monzuno", centro: [44.2793, 11.2664], colore: "#d99026", comune: true },
  { nome: "Mordano", centro: [44.3974, 11.8109], colore: "#45decc", comune: true },
  { nome: "Ozzano dell'Emilia", centro: [44.4450, 11.4761], colore: "#9c1c86", comune: true },
  { nome: "Pianoro", centro: [44.3830, 11.3330], colore: "#a16207", comune: true },
  { nome: "Pieve di Cento", centro: [44.7132, 11.3066], colore: "#73ba21", comune: true },
  { nome: "Sala Bolognese", centro: [44.6296, 11.2727], colore: "#de4c45", comune: true },
  { nome: "San Benedetto Val di Sambro", centro: [44.2153, 11.2329], colore: "#d9cb26", comune: true },
  { nome: "San Giorgio di Piano", centro: [44.6468, 11.3754], colore: "#45bdde", comune: true },
  { nome: "San Giovanni in Persiceto", centro: [44.6380, 11.1850], colore: "#7e22ce", comune: true },
  { nome: "San Lazzaro di Savena", centro: [44.4716, 11.4049], colore: "#9c1c5b", comune: true },
  { nome: "San Pietro in Casale", centro: [44.7167, 11.4000], colore: "#0e7490", comune: true },
  { nome: "Sant'Agata Bolognese", centro: [44.6637, 11.1333], colore: "#40ba21", comune: true },
  { nome: "Sasso Marconi", centro: [44.4000, 11.2470], colore: "#1d4ed8", comune: true },
  { nome: "Valsamoggia", centro: [44.4398, 11.0593], colore: "#3726d9", comune: true },
  { nome: "Vergato", centro: [44.2827, 11.1073], colore: "#de7f45", comune: true },
  { nome: "Vignola", centro: [44.4810, 11.0050], colore: "#be123c", comune: true },
  { nome: "Zola Predosa", centro: [44.4897, 11.2183], colore: "#abd926", comune: true },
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

// Valore da mostrare nell'annuncio: vuoto se manca o se è "Indifferente".
export function testoOpzione(valore) {
  const testo = String(valore || "").trim();
  if (!testo || /^indifferente$/i.test(testo)) return "";
  return testo;
}

export function testoGenere(valore) {
  const testo = testoOpzione(valore);
  if (!testo) return "";
  const sesso = sessoGenere(testo);
  const cuore = sesso === "femmina" ? "🩷" : sesso === "maschio" ? "🩵" : "🤍";
  return `${cuore} Genere: ${testo}`;
}

// Preferenza di genere senza l'etichetta "Genere", per gli annunci cerco.
export function testoPreferenzaGenere(valore) {
  const testo = testoOpzione(valore);
  if (!testo) return "";
  const sesso = sessoGenere(testo);
  const cuore = sesso === "femmina" ? "🩷" : sesso === "maschio" ? "🩵" : "🤍";
  return `${cuore} ${testo}`;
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

// Zone di un annuncio: può averne più di una (zones), oppure una sola (zone).
export const zoneAnnuncio = (a) => {
  if (Array.isArray(a?.zones) && a.zones.length) {
    return a.zones.filter(Boolean);
  }
  return a?.zone ? [a.zone] : [];
};

// Posizione di un annuncio: almeno una zona oppure una sottozona/via.
export const haPosizione = (a) =>
  zoneAnnuncio(a).length > 0 || Boolean(String(a?.subzone || "").trim());

// Le offerte (posto letto o casa) senza posizione non vengono considerate.
export const offertaSenzaPosizione = (a) =>
  intentoAnnuncio(a) === "offro" && !haPosizione(a);

export const generaPublicId = () =>
  Math.floor(1000 + Math.random() * 9000);

export const secondi = (ts) => ts?.seconds ?? 0;

// Data AAAA-MM-GG dal documento, scritta come GG/MM/AAAA per la lettura.
export const dataLeggibile = (iso) => {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || "");
};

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
      const testo = [
        a.title,
        a.description,
        ...zoneAnnuncio(a),
        a.subzone,
      ]
        .map(normalizza)
        .join(" ");
      if (!parole.every((p) => testo.includes(p))) return false;
    }
    if (f.zona && !zoneAnnuncio(a).includes(f.zona)) return false;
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
      const zoneCandidato = zoneAnnuncio(candidato);
      if (zoneAnnuncio(r).some((z) => zoneCandidato.includes(z))) s += 3;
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

// Dati su chi cerca, per gli annunci "cerco" importati che non hanno
// il profilo "Chi sono" (es. genere e occupazione scritti nella riga Excel).
export function chiCercaDaPreferenze(a) {
  const righe = [];

  const genere =
    {
      "Solo ragazze": "🩷 Ragazza",
      "Preferibilmente ragazze": "🩷 Ragazza",
      "Solo ragazzi": "💙 Ragazzo",
      "Preferibilmente ragazzi": "💙 Ragazzo",
    }[a.genderPreference] || "";
  if (genere) righe.push(genere);

  const occupazione =
    {
      "Solo studenti": "🎓 Studente/studentessa",
      "Solo lavoratori": "💼 Lavoratore/lavoratrice",
      "Studenti e lavoratori": "🎓💼 Studente o lavoratore",
    }[a.occupationPreference] || "";
  if (occupazione) righe.push(occupazione);

  return righe;
}

// Riga "Chi sono" di un annuncio "cerco", senza i campi nascosti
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
  const casa = tipo === PROPERTIES;
  const cerco =
    (tipo === ROOMMATES || tipo === PROPERTIES) && a.roommateType === "cerco";
  const tipologia =
    a.propertyTypes?.length > 0
      ? a.propertyTypes.join(", ")
      : a.propertyType;
  const categoria = cerco
    ? casa
      ? "Ricerca casa"
      : "Ricerca posto coinquilino/a"
    : casa
      ? "Offerta casa"
      : "Offerta posto coinquilino/a";
  const icona = cerco ? "🔎" : casa ? "🏠" : "👥";
  const cosa = tipologia ? `${categoria}: ${tipologia}` : categoria;

  const preferenza = String(a.genderPreference || "").trim();
  const soloGenere = /^solo\b/i.test(preferenza);
  const sesso = sessoGenere(preferenza);
  const genereEmoji = sesso === "femmina" ? "🩷" : sesso === "maschio" ? "🩵" : "";
  const rigaTipologia =
    soloGenere && genereEmoji ? `${cosa} ${genereEmoji} ${preferenza}` : cosa;

  const datiVia = viaAnnuncio(a);
  const zonaTesto = zoneAnnuncio(a).join(" • ");
  const rigaZona = [zonaTesto || a.subzone, datiVia.via].filter(Boolean).join(" • ");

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

  const rigaCaparra =
    Number(a.caparra) > 0
      ? `🤝 ${cerco ? "Caparra disponibile" : "Caparra"}: € ${a.caparra}`
      : "";

  return [
    `${icona} ${rigaTipologia}`,
    `📍 ${rigaZona || "Zona non indicata"}`,
    `💶 ${rigaPrezzo}`,
    rigaCaparra,
  ]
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
  const casa = tipo === PROPERTIES;
  if (!testo) return casa ? "🏠 Offerta casa" : "👥 Offerta posto coinquilino/a";
  if (testo.includes("\n")) return testo;

  const pezzi = testo
    .split(/\s+—\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (pezzi.length >= 2) {
    const prezzo = pezzi.find((p) => /€/.test(p)) || pezzi[1];
    const posizione = pezzi.find((p, i) => i > 0 && !/€/.test(p)) || "";
    const prima = pezzi[0].replace(/\s+[–—-]\s+.*$/, "");
    const t = prima.toLowerCase();
    const posto = /posto|coinquilin/.test(t);
    let icona = casa ? "🏠" : "👥";
    let titolo;
    if (/^(?:cerco|ricerca)/.test(t)) {
      icona = "🔎";
      titolo = posto ? "Ricerca posto coinquilino/a" : "Ricerca casa";
    } else if (/^(?:offro|offerta)/.test(t)) {
      titolo = posto ? "Offerta posto coinquilino/a" : "Offerta casa";
    } else {
      titolo = `${
        casa ? "Offerta casa" : "Offerta posto coinquilino/a"
      }: ${prima}`;
    }
    return [
      `${icona} ${titolo}`,
      `📍 ${posizione || "Zona non indicata"}`,
      `💶 ${prezzo}`,
    ].join("\n");
  }

  return `${casa ? "🏠" : "👥"} ${testo}`;
}

// Corpo del messaggio annuncio per la scheda in chat: l'etichetta in alto
// (es. "Offerta posto coinquilini") mostra già la categoria, quindi la prima
// riga del testo non deve ripeterla. Restano tipologia, zona e prezzo.
export function corpoAnnuncioChat(messaggio, catalogo = []) {
  const testo = testoAnnuncioChat(messaggio, catalogo);

  const righe = testo
    .split("\n")
    .map((riga, indice) => {
      if (indice !== 0) return riga;

      // Toglie l'icona iniziale (emoji o simboli).
      const pulita = riga.replace(/^[^\p{L}\p{N}€]+/u, "").trim();
      const conTipologia = pulita.match(
        /^(?:Offerta|Ricerca)\s+(?:casa|posto[^:]*)\s*:\s*(.*)$/i
      );
      if (conTipologia) return conTipologia[1].trim();

      if (/^(?:Offerta|Ricerca)\s+(?:casa|posto(?:\s+coinquilino\/a)?)\s*$/i.test(pulita)) {
        return "";
      }

      return pulita;
    })
    .filter((riga, indice) => !(indice === 0 && riga === ""));

  return righe.join("\n");
}

// Etichetta chiara per i messaggi della chat che pubblicano un annuncio.
export function etichettaAnnuncioChat(messaggio, catalogo = []) {
  const tipo =
    messaggio?.listingType === ROOMMATES ? ROOMMATES : PROPERTIES;
  const annuncio = messaggio?.listingId
    ? catalogo.find((a) => a.id === messaggio.listingId)
    : null;

  const cerco = annuncio
    ? annuncio.roommateType === "cerco"
    : /^\s*(?:🔎|cerco\b|ricerca\b)/i.test(String(messaggio?.text || ""));

  if (tipo === ROOMMATES) {
    return cerco ? "Cerco posto coinquilini" : "Offerta posto coinquilini";
  }
  return cerco ? "Cerco casa" : "Offerta casa";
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