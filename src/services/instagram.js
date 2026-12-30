import { caricaAnnunci } from "./annunciCache";
import {
  PROPERTIES,
  ROOMMATES,
  secondi,
  zoneAnnuncio,
} from "../utils/helpers";

// Dimensioni delle immagini per il feed Instagram.
export const LATO_IMMAGINE = 1080;
// Annunci per immagine: 3 restano leggibili anche da telefono.
export const ANNUNCI_PER_SLIDE = 3;
// Un post carosello Instagram accetta al massimo 10 immagini:
// solo annunci, senza immagine di copertina.
export const MASSIMO_SLIDE = 10;

// Reel Instagram: immagini verticali 1080×1920 px (formato 9:16).
export const ALTEZZA_REEL = 1920;
// Annunci per immagine verticale: 6 schede restano leggibili da telefono.
export const ANNUNCI_PER_REEL = 6;
// Un reel mostra al massimo 10 immagini verticali.
export const MASSIMO_SLIDE_REEL = 10;

const COLORI = {
  verde: "#0e5c4c",
  verdeScuro: "#083f35",
  verdeChiaro: "#dff0ea",
  crema: "#f7f4ec",
  bianco: "#ffffff",
  inchiostro: "#16211e",
  tenue: "#5b6964",
  bordo: "#e7e2d5",
  zafferano: "#e3a21a",
  rosa: "#fde8ef",
  rosaTesto: "#b0245b",
  azzurro: "#e3eefb",
  azzurroTesto: "#17558f",
  sabbia: "#fdf0d6",
  ambraTesto: "#8a5600",
};

const FONT_TITOLI = '"Bricolage Grotesque", "Figtree", system-ui, sans-serif';
const FONT_TESTO = '"Figtree", system-ui, -apple-system, "Segoe UI", sans-serif';

// Ritaglio del logo (public/logo.png, 1080×720) attorno al simbolo e al nome.
const LOGO_RITAGLIO = { x: 346, y: 132, w: 388, h: 456 };
const LOGO_ASPETTO = LOGO_RITAGLIO.w / LOGO_RITAGLIO.h;

let promessaRisorse = null;

// Carica font e logo una sola volta; serve sia per le anteprime sia per il download.
export function preparaRisorse() {
  if (promessaRisorse) return promessaRisorse;

  promessaRisorse = (async () => {
    try {
      await Promise.all([
        document.fonts.load(`700 40px ${FONT_TITOLI}`),
        document.fonts.load(`600 40px ${FONT_TITOLI}`),
        document.fonts.load(`700 40px ${FONT_TESTO}`),
        document.fonts.load(`600 40px ${FONT_TESTO}`),
        document.fonts.load(`500 40px ${FONT_TESTO}`),
        document.fonts.load(`400 40px ${FONT_TESTO}`),
      ]);
      await document.fonts.ready;
    } catch {
      // Se i font non sono disponibili si usano quelli di sistema.
    }

    const logo = await new Promise((risolvi) => {
      const img = new Image();
      img.onload = () => risolvi(img);
      img.onerror = () => risolvi(null);
      img.src = "/logo.png";
    });

    return { logo };
  })();

  return promessaRisorse;
}

// ---------------------------------------------------------------------------
// Dati degli annunci e gruppi dei caroselli
// ---------------------------------------------------------------------------

export async function caricaTuttiAnnunci() {
  // Gli annunci pubblici dell'area social sono gli stessi del sito:
  // basta un account collegato (non serve essere amministratori).
  const dati = await caricaAnnunci({ forza: true });

  return [
    ...(dati.properties || []).map((a) => ({ ...a, _tipo: PROPERTIES })),
    ...(dati.roommateAds || []).map((a) => ({ ...a, _tipo: ROOMMATES })),
  ];
}

const GRUPPI = [
  {
    chiave: "case-offro",
    tipo: PROPERTIES,
    cerco: false,
    riga1: "CASE IN",
    riga2: "AFFITTO",
    etichetta: "Case in affitto · Offro casa",
  },
  {
    chiave: "case-cerco",
    tipo: PROPERTIES,
    cerco: true,
    riga1: "CERCO",
    riga2: "CASA",
    etichetta: "Case in affitto · Cerco casa",
  },
  {
    chiave: "coinquilini-offro",
    tipo: ROOMMATES,
    cerco: false,
    riga1: "POSTI",
    riga2: "LETTO",
    etichetta: "Coinquilini · Offro posto letto",
  },
  {
    chiave: "coinquilini-cerco",
    tipo: ROOMMATES,
    cerco: true,
    riga1: "CERCO",
    riga2: "POSTO LETTO",
    etichetta: "Coinquilini · Cerco posto letto",
  },
];

const prezzoIt = (valore) =>
  Number(valore || 0).toLocaleString("it-IT", { maximumFractionDigits: 0 });

export function datiAnnuncio(a) {
  const cerco = a.roommateType === "cerco";
  const tipologia =
    (Array.isArray(a.propertyTypes) && a.propertyTypes.length
      ? a.propertyTypes.join(" · ")
      : a.propertyType) || "Annuncio";
  const zone =
    zoneAnnuncio(a).join(" · ") || a.subzone || "Bologna";
  const genereRaw = String(a.genderPreference || "").trim();
  const genere =
    genereRaw && genereRaw.toLowerCase() !== "indifferente" ? genereRaw : "";
  const testoGenere = genere.toLowerCase();
  const genereTono =
    /ragazz|donn|femmin/.test(testoGenere) && !/ragazz[oi]\b.*ragazze/.test(testoGenere)
      ? /ragazzi|uomin|maschi/.test(testoGenere) &&
        !/ragazze|donne|femmine/.test(testoGenere)
        ? "azzurro"
        : "rosa"
      : /ragazzi|uomin|maschi/.test(testoGenere)
        ? "azzurro"
        : "neutro";

  return {
    chiave: a._tipo && a.id ? `${a._tipo}:${a.id}` : "",
    titolo: String(a.title || tipologia).trim(),
    tipologia: String(tipologia).trim(),
    intento: cerco ? "CERCO" : "OFFRO",
    cerco,
    genere,
    genereTono,
    zone,
    prezzo: prezzoIt(a.monthlyPrice),
    tipo: a._tipo,
  };
}

const rangeTesto = (da, a) => (da === a ? `${da}` : `${da}–${a}`);

function costruisciImmagini(annunci, esclusi, opzioni) {
  const {
    annunciPerSlide,
    massimoSlide,
    prefissoId,
    formato,
    etichetta,
  } = opzioni;
  const usati = esclusi instanceof Set ? esclusi : new Set(esclusi || []);
  const attivi = (annunci || []).filter(
    (a) =>
      a.status === "active" &&
      !usati.has(`${a._tipo}:${a.id}`)
  );

  return GRUPPI.flatMap((gruppo) => {
    const lista = attivi
      .filter(
        (a) =>
          a._tipo === gruppo.tipo &&
          (a.roommateType === "cerco") === gruppo.cerco
      )
      .sort((a, b) => secondi(b.createdAt) - secondi(a.createdAt));

    if (!lista.length) return [];

    // Solo immagini di annunci, senza copertina.
    const perImmagine = massimoSlide * annunciPerSlide;
    const blocchi = [];

    for (let inizio = 0; inizio < lista.length; inizio += perImmagine) {
      blocchi.push(lista.slice(inizio, inizio + perImmagine));
    }

    return blocchi.map((blocco, indiceBlocco) => {
      const primo = indiceBlocco * perImmagine + 1;
      const ultimo = indiceBlocco * perImmagine + blocco.length;
      const slides = [];

      for (let i = 0; i < blocco.length; i += annunciPerSlide) {
        slides.push({
          kind: formato === "reel" ? "reel" : "annunci",
          formato,
          titolo: `${gruppo.riga1} ${gruppo.riga2}`,
          annunci: blocco.slice(i, i + annunciPerSlide).map(datiAnnuncio),
          numero: slides.length + 1,
          totale: Math.ceil(blocco.length / annunciPerSlide),
        });
      }

      const id = `${prefissoId}${gruppo.chiave}${
        blocchi.length > 1 ? `-${indiceBlocco + 1}` : ""
      }`;
      const etichettaBase = etichetta(gruppo.etichetta);

      return {
        id,
        etichetta:
          blocchi.length > 1
            ? `${etichettaBase} (${rangeTesto(primo, ultimo)})`
            : etichettaBase,
        fileBase: `affitto-bologna_${id}`,
        formato,
        tipo: gruppo.tipo,
        cerco: gruppo.cerco,
        totaleAnnunci: blocco.length,
        slides,
      };
    });
  });
}

export function costruisciCaroselli(annunci, esclusi = []) {
  return costruisciImmagini(annunci, esclusi, {
    annunciPerSlide: ANNUNCI_PER_SLIDE,
    massimoSlide: MASSIMO_SLIDE,
    prefissoId: "",
    formato: "quadrato",
    etichetta: (nome) => nome,
  });
}

export function costruisciReels(annunci, esclusi = []) {
  return costruisciImmagini(annunci, esclusi, {
    annunciPerSlide: ANNUNCI_PER_REEL,
    massimoSlide: MASSIMO_SLIDE_REEL,
    prefissoId: "reel-",
    formato: "reel",
    etichetta: (nome) => `Reel · ${nome}`,
  });
}

// ---------------------------------------------------------------------------
// Disegno delle immagini (canvas 2D, coordinate su un quadrato 1080×1080)
// ---------------------------------------------------------------------------

function rettangoloArrotondato(ctx, x, y, w, h, r) {
  const raggio = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + raggio, y);
  ctx.lineTo(x + w - raggio, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + raggio);
  ctx.lineTo(x + w, y + h - raggio);
  ctx.quadraticCurveTo(x + w, y + h, x + w - raggio, y + h);
  ctx.lineTo(x + raggio, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - raggio);
  ctx.lineTo(x, y + raggio);
  ctx.quadraticCurveTo(x, y, x + raggio, y);
  ctx.closePath();
}

function testoAccorciato(ctx, testo, larghezzaMassima) {
  const stringa = String(testo || "");
  if (ctx.measureText(stringa).width <= larghezzaMassima) return stringa;

  let risultato = stringa;
  while (risultato.length > 1) {
    risultato = risultato.slice(0, -1);
    const prova = `${risultato.trimEnd()}…`;
    if (ctx.measureText(prova).width <= larghezzaMassima) return prova;
  }
  return "…";
}

function disegnaLogo(ctx, logo, x, y, larghezza, altezza) {
  // Riquadro bianco arrotondato con il logo ritagliato dentro.
  ctx.save();
  ctx.shadowColor = "rgba(8, 63, 53, 0.18)";
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 10;
  rettangoloArrotondato(ctx, x, y, larghezza, altezza, 34);
  ctx.fillStyle = COLORI.bianco;
  ctx.fill();
  ctx.restore();

  if (!logo) {
    ctx.save();
    ctx.fillStyle = COLORI.verde;
    ctx.font = `700 34px ${FONT_TITOLI}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("Affitto Bologna", x + larghezza / 2, y + altezza / 2, larghezza - 40);
    ctx.restore();
    return;
  }

  const margine = Math.min(larghezza, altezza) * 0.14;
  const spazioW = larghezza - margine * 2;
  const spazioH = altezza - margine * 2;
  let w = spazioH * LOGO_ASPETTO;
  let h = spazioH;
  if (w > spazioW) {
    w = spazioW;
    h = w / LOGO_ASPETTO;
  }
  const dx = x + (larghezza - w) / 2;
  const dy = y + (altezza - h) / 2;

  ctx.drawImage(
    logo,
    LOGO_RITAGLIO.x,
    LOGO_RITAGLIO.y,
    LOGO_RITAGLIO.w,
    LOGO_RITAGLIO.h,
    dx,
    dy,
    w,
    h
  );
}

function disegnaPillola(ctx, x, y, testo, opzioni) {
  const {
    sfondo,
    colore,
    dimensione = 25,
    peso = 700,
    altezza = 48,
    larghezzaMassima = 470,
  } = opzioni;
  ctx.save();
  // Riduce un po' il carattere prima di accorciare il testo con i puntini.
  let misura = dimensione;
  ctx.font = `${peso} ${misura}px ${FONT_TESTO}`;
  while (
    misura > 19 &&
    ctx.measureText(String(testo || "")).width > larghezzaMassima - 36
  ) {
    misura -= 1;
    ctx.font = `${peso} ${misura}px ${FONT_TESTO}`;
  }
  const testoDisegnato = testoAccorciato(ctx, testo, larghezzaMassima - 36);
  const larghezza = Math.min(
    larghezzaMassima,
    Math.ceil(ctx.measureText(testoDisegnato).width) + 36
  );
  rettangoloArrotondato(ctx, x, y, larghezza, altezza, altezza / 2);
  ctx.fillStyle = sfondo;
  ctx.fill();
  ctx.fillStyle = colore;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(testoDisegnato, x + 18, y + altezza / 2 + 1);
  ctx.restore();
  return larghezza;
}

function disegnaCopertina(ctx, slide, risorse) {
  const gradiente = ctx.createLinearGradient(0, 0, 1080, 1080);
  gradiente.addColorStop(0, COLORI.verde);
  gradiente.addColorStop(1, COLORI.verdeScuro);
  ctx.fillStyle = gradiente;
  ctx.fillRect(0, 0, 1080, 1080);

  // Cerchi decorativi di sfondo.
  ctx.save();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(960, 120, 320, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(930, 900, 420, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "rgba(227, 162, 26, 0.14)";
  ctx.beginPath();
  ctx.arc(1040, 980, 180, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Logo in alto a sinistra.
  disegnaLogo(ctx, risorse.logo, 72, 64, 300, 232);

  // Numero dell'immagine in alto a destra.
  ctx.save();
  ctx.font = `600 28px ${FONT_TESTO}`;
  ctx.fillStyle = "rgba(255, 255, 255, 0.8)";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillText(`${slide.numero}/${slide.totale}`, 1008, 104, 220);
  ctx.restore();

  // Titolo grande su due righe.
  ctx.save();
  ctx.fillStyle = COLORI.crema;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  const righe = [slide.riga1, slide.riga2].filter(Boolean);
  // Riduce il carattere se una riga è troppo lunga.
  let dimensione = 128;
  ctx.font = `700 ${dimensione}px ${FONT_TITOLI}`;
  for (const riga of righe) {
    while (ctx.measureText(riga).width > 936 && dimensione > 64) {
      dimensione -= 4;
      ctx.font = `700 ${dimensione}px ${FONT_TITOLI}`;
    }
  }
  const interlinea = Math.round(dimensione * 0.98);
  const basePrima = 640 - (righe.length - 1) * interlinea;
  righe.forEach((riga, i) => {
    ctx.fillText(riga, 72, basePrima + i * interlinea);
  });
  ctx.restore();

  // Sottotitolo.
  ctx.save();
  ctx.font = `500 40px ${FONT_TESTO}`;
  ctx.fillStyle = "rgba(247, 244, 236, 0.92)";
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(
    testoAccorciato(ctx, slide.sottotitolo, 936),
    76,
    basePrima + righe.length * interlinea + 24
  );
  ctx.restore();

  // Invito a scorrere.
  ctx.save();
  const testoInvito = "Scorri per vedere gli annunci  →";
  ctx.font = `700 34px ${FONT_TESTO}`;
  const larghezzaInvito = Math.ceil(ctx.measureText(testoInvito).width) + 76;
  rettangoloArrotondato(ctx, 72, 936, larghezzaInvito, 76, 38);
  ctx.fillStyle = COLORI.zafferano;
  ctx.fill();
  ctx.fillStyle = COLORI.inchiostro;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(testoInvito, 110, 976);
  ctx.restore();
}

function disegnaAnnuncio(ctx, annuncio, x, y, w, h) {
  // Scheda bianca con bordo morbido.
  ctx.save();
  ctx.shadowColor = "rgba(22, 33, 30, 0.08)";
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 10;
  rettangoloArrotondato(ctx, x, y, w, h, 36);
  ctx.fillStyle = COLORI.bianco;
  ctx.fill();
  ctx.restore();

  rettangoloArrotondato(ctx, x + 1, y + 1, w - 2, h - 2, 35);
  ctx.strokeStyle = COLORI.bordo;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Pillole: tipologia, intento (cerco/offro) e preferenza di genere.
  let cursoreX = x + 34;
  const rigaPillole = y + 30;

  cursoreX +=
    disegnaPillola(ctx, cursoreX, rigaPillole, annuncio.tipologia, {
      sfondo: COLORI.verdeChiaro,
      colore: COLORI.verde,
      larghezzaMassima: 420,
    }) + 12;

  cursoreX +=
    disegnaPillola(ctx, cursoreX, rigaPillole, annuncio.intento, {
      sfondo: annuncio.cerco ? COLORI.sabbia : COLORI.verde,
      colore: annuncio.cerco ? COLORI.ambraTesto : COLORI.bianco,
      larghezzaMassima: 160,
    }) + 12;

  if (annuncio.genere) {
    const sfondo =
      annuncio.genereTono === "rosa"
        ? COLORI.rosa
        : annuncio.genereTono === "azzurro"
          ? COLORI.azzurro
          : COLORI.crema;
    const colore =
      annuncio.genereTono === "rosa"
        ? COLORI.rosaTesto
        : annuncio.genereTono === "azzurro"
          ? COLORI.azzurroTesto
          : COLORI.tenue;
    disegnaPillola(ctx, cursoreX, rigaPillole, annuncio.genere, {
      sfondo,
      colore,
      peso: 600,
      larghezzaMassima: Math.max(160, x + w - 34 - cursoreX),
    });
  }

  // Titolo.
  ctx.save();
  ctx.font = `700 38px ${FONT_TITOLI}`;
  ctx.fillStyle = COLORI.inchiostro;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(
    testoAccorciato(ctx, annuncio.titolo, w - 68),
    x + 34,
    y + 142
  );
  ctx.restore();

  // Prezzo in basso a destra.
  const baseRiga = y + h - 34;
  ctx.save();
  ctx.textAlign = "right";
  ctx.textBaseline = "alphabetic";
  const testoMese = "/mese";
  ctx.font = `500 26px ${FONT_TESTO}`;
  const larghezzaMese = ctx.measureText(testoMese).width;
  ctx.fillStyle = COLORI.tenue;
  ctx.fillText(testoMese, x + w - 34, baseRiga - 4);

  const testoPrezzo = `€ ${annuncio.prezzo}`;
  ctx.font = `700 48px ${FONT_TITOLI}`;
  const larghezzaPrezzo = ctx.measureText(testoPrezzo).width;
  ctx.fillStyle = COLORI.verde;
  ctx.fillText(testoPrezzo, x + w - 34 - larghezzaMese - 8, baseRiga);
  ctx.restore();

  // Zona in basso a sinistra.
  const larghezzaZona = Math.max(
    160,
    w - 68 - larghezzaMese - larghezzaPrezzo - 44
  );
  ctx.save();
  ctx.fillStyle = COLORI.zafferano;
  ctx.beginPath();
  ctx.arc(x + 43, baseRiga - 14, 9, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = `500 28px ${FONT_TESTO}`;
  ctx.fillStyle = COLORI.tenue;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(
    testoAccorciato(ctx, annuncio.zone, larghezzaZona),
    x + 64,
    baseRiga - 4
  );
  ctx.restore();
}

function disegnaSlideAnnunci(ctx, slide, risorse) {
  ctx.fillStyle = COLORI.crema;
  ctx.fillRect(0, 0, 1080, 1080);

  // Intestazione: logo, titolo del carosello, numero immagine.
  disegnaLogo(ctx, risorse.logo, 60, 44, 168, 126);

  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = COLORI.verde;
  ctx.font = `700 36px ${FONT_TITOLI}`;
  ctx.fillText(testoAccorciato(ctx, slide.titolo, 520), 250, 98);
  ctx.fillStyle = COLORI.tenue;
  ctx.font = `500 26px ${FONT_TESTO}`;
  ctx.fillText("Annunci a Bologna", 252, 136);
  ctx.restore();

  ctx.save();
  ctx.font = `700 28px ${FONT_TESTO}`;
  const etichetta = `${slide.numero}/${slide.totale}`;
  const larghezza = Math.ceil(ctx.measureText(etichetta).width) + 44;
  rettangoloArrotondato(ctx, 1020 - larghezza, 72, larghezza, 56, 28);
  ctx.fillStyle = COLORI.verde;
  ctx.fill();
  ctx.fillStyle = COLORI.bianco;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(etichetta, 1020 - larghezza / 2, 101);
  ctx.restore();

  // Schede degli annunci.
  const schede = slide.annunci || [];
  const margineSuperiore = 204;
  const altezzaScheda = 254;
  const spazio = 22;

  schede.forEach((annuncio, i) => {
    disegnaAnnuncio(
      ctx,
      annuncio,
      60,
      margineSuperiore + i * (altezzaScheda + spazio),
      960,
      altezzaScheda
    );
  });

  // Piede.
  ctx.save();
  ctx.font = `500 24px ${FONT_TESTO}`;
  ctx.fillStyle = COLORI.tenue;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(
    "Affitto Bologna · community di studenti e lavoratori",
    540,
    1046
  );
  ctx.restore();
}

function disegnaReel(ctx, slide, risorse) {
  ctx.fillStyle = COLORI.crema;
  ctx.fillRect(0, 0, LATO_IMMAGINE, ALTEZZA_REEL);

  // Intestazione: logo, titolo del reel, numero immagine.
  disegnaLogo(ctx, risorse.logo, 60, 56, 168, 126);

  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = COLORI.verde;
  ctx.font = `700 38px ${FONT_TITOLI}`;
  ctx.fillText(testoAccorciato(ctx, slide.titolo, 520), 250, 112);
  ctx.fillStyle = COLORI.tenue;
  ctx.font = `500 27px ${FONT_TESTO}`;
  ctx.fillText("Annunci a Bologna · Reel", 252, 152);
  ctx.restore();

  ctx.save();
  ctx.font = `700 28px ${FONT_TESTO}`;
  const etichetta = `${slide.numero}/${slide.totale}`;
  const larghezza = Math.ceil(ctx.measureText(etichetta).width) + 44;
  rettangoloArrotondato(ctx, 1020 - larghezza, 84, larghezza, 56, 28);
  ctx.fillStyle = COLORI.verde;
  ctx.fill();
  ctx.fillStyle = COLORI.bianco;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(etichetta, 1020 - larghezza / 2, 113);
  ctx.restore();

  // Schede degli annunci: sei per immagine verticale.
  const schede = slide.annunci || [];
  const margineSuperiore = 222;
  const altezzaScheda = 250;
  const spazio = 18;

  schede.forEach((annuncio, i) => {
    disegnaAnnuncio(
      ctx,
      annuncio,
      60,
      margineSuperiore + i * (altezzaScheda + spazio),
      960,
      altezzaScheda
    );
  });

  // Piede.
  ctx.save();
  ctx.font = `500 26px ${FONT_TESTO}`;
  ctx.fillStyle = COLORI.tenue;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(
    "Affitto Bologna · community di studenti e lavoratori",
    540,
    1874
  );
  ctx.restore();
}

export function disegnaSlide(
  ctx,
  slide,
  risorse,
  larghezza = LATO_IMMAGINE,
  altezza
) {
  const reel = slide.formato === "reel" || slide.kind === "reel";
  const alt =
    altezza ||
    Math.round(larghezza * (reel ? ALTEZZA_REEL / LATO_IMMAGINE : 1));
  const scala = larghezza / LATO_IMMAGINE;
  ctx.save();
  ctx.clearRect(0, 0, larghezza, alt);
  ctx.scale(scala, scala);

  if (slide.kind === "copertina") {
    disegnaCopertina(ctx, slide, risorse);
  } else if (reel) {
    disegnaReel(ctx, slide, risorse);
  } else {
    disegnaSlideAnnunci(ctx, slide, risorse);
  }

  ctx.restore();
}

export async function generaAnteprima(slide, dimensione = 420) {
  const risorse = await preparaRisorse();
  const reel = slide.formato === "reel" || slide.kind === "reel";
  const canvas = document.createElement("canvas");
  canvas.width = dimensione;
  canvas.height = Math.round(
    dimensione * (reel ? ALTEZZA_REEL / LATO_IMMAGINE : 1)
  );
  const ctx = canvas.getContext("2d");
  disegnaSlide(ctx, slide, risorse, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.86);
}

export async function esportaSlidePng(slide) {
  const risorse = await preparaRisorse();
  const reel = slide.formato === "reel" || slide.kind === "reel";
  const canvas = document.createElement("canvas");
  canvas.width = LATO_IMMAGINE;
  canvas.height = reel ? ALTEZZA_REEL : LATO_IMMAGINE;
  const ctx = canvas.getContext("2d");
  disegnaSlide(ctx, slide, risorse, canvas.width, canvas.height);
  return new Promise((risolvi) => canvas.toBlob(risolvi, "image/png"));
}

export function nomeFileSlide(carosello, indice) {
  return `${carosello.fileBase}_${String(indice + 1).padStart(2, "0")}.png`;
}
