import STRADE from "./vieBologna.json";

// Dati OpenStreetMap (ODbL) delle vie di Bologna: per ogni via il punto
// centrale calcolato sulla geometria della strada.
const normalizza = (valore) =>
  String(valore || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const TIPI_VIA = [
  "via",
  "viale",
  "piazza",
  "piazzale",
  "strada",
  "vicolo",
  "largo",
  "rotonda",
  "circonvallazione",
  "borgo",
];
const CONNETTORI = new Set([
  "di",
  "del",
  "dello",
  "della",
  "dei",
  "degli",
  "delle",
  "da",
  "de",
  "d",
  "don",
  "san",
  "sant",
  "santa",
  "santo",
]);
const PAROLE_STOP = new Set([
  "zona",
  "centro",
  "quartiere",
  "stazione",
  "universitaria",
  "bologna",
  "dentro",
  "fuori",
  "pressi",
  "vicino",
  "angolo",
  "incrocio",
  "tra",
  "e",
  "ed",
  "per",
  "disponibile",
  "breve",
  "lungo",
  "posto",
  "camera",
  "singola",
  "doppia",
  "casa",
  "appartamento",
]);

const CHIAVI = Object.keys(STRADE);
const cache = new Map();

export function estraiViaECivico(testo) {
  const t = String(testo || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return { via: "", civico: "", indirizzo: "" };

  const re = new RegExp(`\\b(${TIPI_VIA.join("|")})\\b`, "i");
  const trovato = re.exec(t);
  if (!trovato) return { via: "", civico: "", indirizzo: "" };

  const pezzo = t
    .slice(trovato.index)
    .split(/[,;()/–—•|]|\s+-\s+/)[0]
    .replace(/[.,;]+$/g, "");
  const parole = pezzo.replace(/[.,;:!?]+$/g, "").split(/\s+/);
  const tipo =
    trovato[1].charAt(0).toUpperCase() + trovato[1].slice(1).toLowerCase();
  const nome = [];
  let civico = "";

  const pulisci = (valore) =>
    String(valore || "").replace(/^[«"']+|[»".,;:!?]+$/g, "");

  for (let i = 1; i < parole.length; i += 1) {
    const w = pulisci(parole[i]);
    if (!w) continue;
    const low = w.toLowerCase();

    if (["n", "numero", "civico"].includes(low)) {
      const prossimo = pulisci(parole[i + 1]);
      if (/^\d{1,4}(?:[a-zA-Z]|\/[a-zA-Z0-9]{1,4})?$/.test(prossimo)) {
        civico = prossimo;
      }
      break;
    }

    if (/^\d/.test(low)) {
      if (
        /^\d{1,4}(?:[a-zA-Z]|\/[a-zA-Z0-9]{1,4})?$/.test(w) &&
        !(/^\d{4}$/.test(w) && Number(w) >= 1900 && Number(w) <= 2100)
      ) {
        civico = w;
      }
      break;
    }

    if (TIPI_VIA.includes(low) || PAROLE_STOP.has(low)) break;

    if (
      CONNETTORI.has(low) ||
      /^(?:dell|dall|nell|all|sant|l|d)['’]/i.test(w)
    ) {
      nome.push(w);
      continue;
    }

    if (/^[A-ZÀ-Ý]/.test(w)) {
      nome.push(w);
      continue;
    }

    // Una parola minuscola è accettata solo come prima parola del nome
    // (es. "via nadi" scritto tutto in minuscolo).
    if (nome.length === 0) {
      nome.push(w);
      continue;
    }
    break;
  }

  while (
    nome.length &&
    CONNETTORI.has(nome[nome.length - 1].toLowerCase())
  ) {
    nome.pop();
  }

  if (!nome.length) return { via: "", civico: "", indirizzo: "" };

  const via = `${tipo} ${nome.join(" ")}`;
  return {
    via,
    civico,
    indirizzo: civico ? `${via} ${civico}` : "",
  };
}

// Cerca la via nell'elenco di Bologna. La ricerca accetta anche nomi
// parziali: "Via Nadi" trova "Via Gaspare Nadi".
export function posizioneVia(via) {
  const q = normalizza(via);
  if (!q) return null;
  if (cache.has(q)) return cache.get(q);

  let risultato = null;
  if (STRADE[q]) {
    risultato = { lat: STRADE[q][0], lng: STRADE[q][1] };
  } else {
    const token = q.split(" ").filter(Boolean);
    let migliore = null;
    for (const chiave of CHIAVI) {
      const parole = chiave.split(" ");
      if (!token.every((t) => parole.includes(t))) continue;
      const extra = parole.length - token.length;
      if (
        !migliore ||
        extra < migliore.extra ||
        (extra === migliore.extra && chiave.length < migliore.chiave.length)
      ) {
        migliore = { chiave, extra };
      }
    }
    if (migliore) {
      const punto = STRADE[migliore.chiave];
      risultato = { lat: punto[0], lng: punto[1] };
    }
  }

  cache.set(q, risultato);
  return risultato;
}

// Dati della via di un annuncio: controlla sottozona, titolo e descrizione,
// preferendo il testo che contiene anche il numero civico.
export function viaAnnuncio(annuncio) {
  const testi = [annuncio?.subzone, annuncio?.title, annuncio?.description];
  let primo = null;
  for (const testo of testi) {
    if (!testo) continue;
    const dati = estraiViaECivico(testo);
    if (!dati.via) continue;
    if (dati.civico) return dati;
    if (!primo) primo = dati;
  }
  return primo || { via: "", civico: "", indirizzo: "" };
}

export { normalizza as normalizzaVia };
