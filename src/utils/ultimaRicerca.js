import { FILTRI_INIZIALI } from "./helpers";

// Salva l'ultima ricerca fatta in "Casa" o in "Coinquilini" (filtri e
// scheda) e la ripropone quando si riapre la stessa sezione.
const PREFISSO = "affitto_ultima_ricerca_";
const ORDINI = ["recenti", "vecchi", "prezzo-asc", "prezzo-desc"];

function pulisciFiltri(filtri) {
  const sorgente = filtri && typeof filtri === "object" ? filtri : {};
  const risultato = { ...FILTRI_INIZIALI, testo: "" };

  for (const chiave of Object.keys(FILTRI_INIZIALI)) {
    if (chiave === "testo") continue;
    const valore = sorgente[chiave];
    if (typeof valore === "boolean") risultato[chiave] = valore;
    else if (typeof valore === "string") risultato[chiave] = valore.slice(0, 80);
  }

  if (!ORDINI.includes(risultato.ordine)) risultato.ordine = "recenti";
  return risultato;
}

export function ricercaVuota(tab, filtri) {
  if (tab && tab !== "offro") return false;
  const f = filtri || {};
  return Object.keys(FILTRI_INIZIALI).every((chiave) => {
    if (chiave === "testo") return true;
    return (f[chiave] ?? FILTRI_INIZIALI[chiave]) === FILTRI_INIZIALI[chiave];
  });
}

export function leggiUltimaRicerca(sezione) {
  try {
    const grezzo = localStorage.getItem(PREFISSO + sezione);
    if (!grezzo) return null;

    const dati = JSON.parse(grezzo);
    if (!dati || typeof dati !== "object") return null;

    const tab = dati.tab === "cerco" ? "cerco" : "offro";
    const filtri = pulisciFiltri(dati.filtri);
    if (ricercaVuota(tab, filtri)) return null;
    return { tab, filtri };
  } catch {
    return null;
  }
}

export function salvaUltimaRicerca(sezione, { tab, filtri }) {
  try {
    if (ricercaVuota(tab, filtri)) {
      localStorage.removeItem(PREFISSO + sezione);
      return;
    }
    localStorage.setItem(
      PREFISSO + sezione,
      JSON.stringify({ tab, filtri: pulisciFiltri(filtri) })
    );
  } catch {
    // localStorage non disponibile
  }
}

export function azzeraUltimaRicerca(sezione) {
  try {
    localStorage.removeItem(PREFISSO + sezione);
  } catch {
    // localStorage non disponibile
  }
}

// Testo breve per il riquadro "Ultima ricerca ripristinata".
export function descriviRicerca(tab, filtri, { casa = true } = {}) {
  const parti = [];
  if (tab === "cerco") parti.push(casa ? "Cerco casa" : "Cerco posto letto");
  if (filtri.zona) parti.push(filtri.zona);
  if (filtri.prezzoMax) parti.push(`max € ${filtri.prezzoMax}`);
  if (filtri.tipologia) parti.push(filtri.tipologia);
  if (filtri.genere) parti.push(filtri.genere);
  if (filtri.occupazione) parti.push(filtri.occupazione);
  if (filtri.animali) parti.push("animali ammessi");
  if (filtri.fumatori) parti.push("fumatori ammessi");
  if (filtri.depositoMax) parti.push(`deposito max € ${filtri.depositoMax}`);
  if (filtri.disponibileEntro) parti.push(`entro il ${filtri.disponibileEntro}`);
  return parti.join(" · ");
}
