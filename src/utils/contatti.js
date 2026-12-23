// Rileva i contatti scritti nei messaggi della chat e li sostituisce
// con un segnaposto: il contatto vero viene salvato in una collezione
// separata, leggibile solo dall'autore o da chi ha una richiesta approvata.

export const SEGNAPOSTO_CONTATTO = "[contatto nascosto]";
export const SEGNAPOSTO_LINK = "[link nascosto]";

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

const LINK = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;

// Il prefisso è catturato a parte per non perdere lo spazio o la
// punteggiatura che precede il contatto.
const INSTAGRAM =
  /(^|[^\w.@])((?:https?:\/\/)?(?:www\.)?instagram\.com\/[A-Za-z0-9._]{2,30}\/?|@[A-Za-z0-9._]{2,30}(?![A-Za-z0-9._]))/gi;

const TELEFONO = /(^|[^\w+(])(\(?\+?\d[\d\s().-]{7,}\d)(?![\w])/g;

const cifre = (valore) => String(valore).replace(/\D/g, "");

const aggiungiContatto = (lista, tipo, valore) => {
  const pulito = String(valore).trim();
  if (!pulito) return;

  const giaPresente = lista.some(
    (contatto) =>
      contatto.tipo === tipo &&
      contatto.valore.toLowerCase() === pulito.toLowerCase()
  );

  if (!giaPresente) lista.push({ tipo, valore: pulito });
};

const pulisciLink = (valore) => {
  let link = String(valore || "").trim();
  while (/[.,;:!?)]$/.test(link)) link = link.slice(0, -1);
  return link;
};

export function trovaLink(testo = "") {
  const trovati = [];

  String(testo).replace(LINK, (match) => {
    const link = pulisciLink(match);
    if (link && !trovati.some((x) => x.toLowerCase() === link.toLowerCase())) {
      trovati.push(link);
    }
    return match;
  });

  return trovati;
}

export function mascheraLink(testo = "") {
  return String(testo).replace(LINK, (match) => {
    const link = pulisciLink(match);
    if (!link) return match;
    const resto = match.slice(link.length);
    return `${SEGNAPOSTO_LINK}${resto}`;
  });
}

const valoreInstagram = (match) => {
  const senzaQuery = match.split(/[?#]/)[0].replace(/\/+$/, "");

  if (/instagram\.com/i.test(senzaQuery)) {
    const handle = senzaQuery.split(/instagram\.com\/?/i)[1] || "";
    const pulito = handle.replace(/^\/+/, "").replace(/[._]+$/, "");
    return pulito ? `@${pulito}` : "";
  }

  return senzaQuery.replace(/[._]+$/, "");
};

export function mascheraContatti(testo = "") {
  let risultato = String(testo);
  const contatti = [];
  const links = [];

  risultato = risultato.replace(EMAIL, (match) => {
    aggiungiContatto(contatti, "email", match);
    return SEGNAPOSTO_CONTATTO;
  });

  risultato = risultato.replace(INSTAGRAM, (match, prefisso, valore) => {
    const handle = valoreInstagram(valore);
    if (!handle) return match;

    aggiungiContatto(contatti, "instagram", handle);
    return `${prefisso}${SEGNAPOSTO_CONTATTO}`;
  });

  risultato = risultato.replace(LINK, (match) => {
    const link = pulisciLink(match);
    if (!link) return match;

    const completo = /^https?:\/\//i.test(link) ? link : `https://${link}`;
    if (!links.some((x) => x.toLowerCase() === completo.toLowerCase())) {
      links.push(completo);
    }

    const resto = match.slice(link.length);
    return `${SEGNAPOSTO_LINK}${resto}`;
  });

  risultato = risultato.replace(TELEFONO, (match, prefisso, valore) => {
    const numero = cifre(valore);
    if (numero.length < 9 || numero.length > 15) return match;

    aggiungiContatto(contatti, "telefono", valore);
    return `${prefisso}${SEGNAPOSTO_CONTATTO}`;
  });

  return { testo: risultato, contatti, links };
}
