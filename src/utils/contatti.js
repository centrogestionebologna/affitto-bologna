// Rileva i contatti scritti nei messaggi della chat e li sostituisce
// con un segnaposto: il contatto vero viene salvato in una collezione
// separata, leggibile solo dall'autore o da chi ha una richiesta approvata.

export const SEGNAPOSTO_CONTATTO = "[contatto nascosto]";

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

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

  risultato = risultato.replace(TELEFONO, (match, prefisso, valore) => {
    const numero = cifre(valore);
    if (numero.length < 9 || numero.length > 15) return match;

    aggiungiContatto(contatti, "telefono", valore);
    return `${prefisso}${SEGNAPOSTO_CONTATTO}`;
  });

  return { testo: risultato, contatti };
}
