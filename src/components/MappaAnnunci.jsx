import { useEffect, useMemo, useRef, useState } from "react";

import AnnuncioPopup from "./AnnuncioPopup";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

import { posizioneCivico } from "../services/mappa";
import {
  ROOMMATES,
  ZONE_MAPPA,
  classeBordoGenere,
  intentoAnnuncio,
  totaleMensile,
  zoneAnnuncio,
} from "../utils/helpers";
import { posizioneVia, viaAnnuncio } from "../utils/vieBologna";
import POLIGONI_ZONE from "../utils/zonePoligoni.json";
import POLIGONI_COMUNI from "../utils/zonePoligoniComuni.json";

const BOLOGNA = [44.4949, 11.3426];

const LARGHEZZA_SVG = 4000;

const ZONA_PER_NOME = Object.fromEntries(
  ZONE_MAPPA.map((z) => [z.nome, z])
);

const POLIGONI_TUTTE = { ...POLIGONI_ZONE, ...POLIGONI_COMUNI };

// Poligoni delle zone pronti per il disegno e il controllo della zona sotto
// il mouse: quartieri di Bologna e comuni della provincia.
const ZONE = ZONE_MAPPA.map((z) => {
  const anello = (POLIGONI_TUTTE[z.nome] || [])[0] || [];
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  anello.forEach(([lat, lng]) => {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  });
  return { ...z, anello, bbox: [minLat, maxLat, minLng, maxLng] };
}).filter((z) => z.anello.length >= 3);

// Riquadro dell'immagine con tutte le zone colorate: comprende i quartieri
// di Bologna e i 10 comuni della provincia.
const LIMITI_ZONE = (() => {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  ZONE.forEach(({ anello }) => {
    anello.forEach(([lat, lng]) => {
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
    });
  });
  const margine = 0.01;
  return {
    sw: [minLat - margine, minLng - margine],
    ne: [maxLat + margine, maxLng + margine],
  };
})();

function dentroAnello(lat, lng, anello) {
  let dentro = false;
  for (let i = 0, j = anello.length - 1; i < anello.length; j = i++) {
    const [latI, lngI] = anello[i];
    const [latJ, lngJ] = anello[j];
    if (
      (latI > lat) !== (latJ > lat) &&
      lng < ((lngJ - lngI) * (lat - latI)) / (latJ - latI) + lngI
    ) {
      dentro = !dentro;
    }
  }
  return dentro;
}

function zonaDaPunto(lat, lng) {
  for (const z of ZONE) {
    const [minLat, maxLat, minLng, maxLng] = z.bbox;
    if (lat < minLat || lat > maxLat || lng < minLng || lng > maxLng) {
      continue;
    }
    if (dentroAnello(lat, lng, z.anello)) return z;
  }
  return null;
}

const mercatore = (lat) =>
  Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

// Immagine SVG unica con tutte le zone colorate, proiettata come la mappa
// (Web Mercator). Si crea una volta sola all'avvio: la mappa la mostra già
// pronta sopra le tessere e non la ricarica quando viene spostata.
function creaSvgZone() {
  const [swLat, swLng] = LIMITI_ZONE.sw;
  const [neLat, neLng] = LIMITI_ZONE.ne;
  const yNord = mercatore(neLat);
  const ySud = mercatore(swLat);
  const larghezza = LARGHEZZA_SVG;
  const altezza = Math.round(
    (larghezza * (yNord - ySud)) / (((neLng - swLng) * Math.PI) / 180)
  );

  const x = (lng) => ((lng - swLng) / (neLng - swLng)) * larghezza;
  const y = (lat) => ((yNord - mercatore(lat)) / (yNord - ySud)) * altezza;

  const percorsi = ZONE.map((z) => {
    const d = `${z.anello
      .map(
        ([lat, lng], i) =>
          `${i === 0 ? "M" : "L"}${x(lng).toFixed(1)} ${y(lat).toFixed(1)}`
      )
      .join("")}Z`;
    return `<path d="${d}" fill="${z.colore}" fill-opacity="0.28"/>`;
  }).join("");

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${larghezza}" ` +
    `height="${altezza}" viewBox="0 0 ${larghezza} ${altezza}">` +
    `${percorsi}</svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const IMMAGINE_ZONE = creaSvgZone();
const LIMITI_IMMAGINE_ZONE = L.latLngBounds(
  [LIMITI_ZONE.sw[0], LIMITI_ZONE.sw[1]],
  [LIMITI_ZONE.ne[0], LIMITI_ZONE.ne[1]]
);

const normalizzaTestoMappa = (valore) =>
  String(valore || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// Comuni della provincia aggiunti alla mappa (non hanno il poligono di
// quartiere: usano il centro del comune come punto di riferimento).
function comuneAnnuncio(annuncio) {
  const zona = zonaUfficiale(annuncio.zone);
  if (ZONA_PER_NOME[zona]?.comune) return zona;

  const testo = normalizzaTestoMappa(
    `${annuncio.zone || ""} ${annuncio.subzone || ""} ${annuncio.title || ""}`
  );
  for (const z of ZONE_MAPPA) {
    if (z.comune && testo.includes(normalizzaTestoMappa(z.nome))) {
      return z.nome;
    }
  }
  return "";
}

// Indirizzo da cercare con Nominatim: per i comuni della provincia aggiunge
// il nome del comune, così vie omonime non finiscono dentro Bologna.
function chiaveIndirizzo(annuncio, datiVia) {
  if (!datiVia?.indirizzo) return "";
  const comune = comuneAnnuncio(annuncio);
  if (
    comune &&
    !normalizzaTestoMappa(datiVia.indirizzo).includes(normalizzaTestoMappa(comune))
  ) {
    return `${datiVia.indirizzo}, ${comune}`;
  }
  return datiVia.indirizzo;
}

const ZONE_VECCHIE = {
  "Centro storico": "Malpighi",
  "Città Universitaria": "Irnerio",
  Bolognina: "Bolognina",
  "San Donato": "San Donato Vecchio",
  Massarenti: "Cirenaica - Massarenti - Scandellara",
  Murri: "Murri",
  Saragozza: "Saragozza - San Luca",
  "San Mamolo": "Osservanza - Paderno",
  "Santa Viola": "Santa Viola",
};

function zonaUfficiale(zona) {
  if (ZONA_PER_NOME[zona]) return zona;
  return ZONE_VECCHIE[zona] || "";
}

// Cache in memoria delle posizioni con civico già richieste al Worker.
const CACHE_POSIZIONI_CIVICHE = new Map();

// Calcola il punto di ogni annuncio: via (a metà strada), civico se
// disponibile, oppure centro della zona come ripiego.
// Chi cerca casa o posto letto in più zone compare in tutte le zone scelte,
// una alla volta, sulla mappa pubblica.
function calcolaPosizioni(annunci, posizioniCiviche = {}, espandiZone = true) {
  return annunci.flatMap((annuncio) => {
    const zoneScelte = [
      ...new Set(
        zoneAnnuncio(annuncio)
          .map((zona) => zonaUfficiale(zona))
          .filter(Boolean)
      ),
    ];
    if (
      espandiZone &&
      intentoAnnuncio(annuncio) === "cerco" &&
      zoneScelte.length > 1
    ) {
      const punti = zoneScelte
        .map((nome) => ({ nome, centro: ZONA_PER_NOME[nome]?.centro }))
        .filter((z) => Array.isArray(z.centro));
      if (punti.length > 0) {
        return punti.map(({ nome, centro }) => ({
          annuncio,
          posizione: {
            lat: centro[0],
            lng: centro[1],
            tipo: "zona",
            via: "",
            zona: nome,
          },
        }));
      }
    }

    const datiVia = viaAnnuncio(annuncio);
    let lat = null;
    let lng = null;
    let tipo = "";
    let via = datiVia.via || "";

    const comune = comuneAnnuncio(annuncio);
    const indirizzo = chiaveIndirizzo(annuncio, datiVia);

    if (indirizzo && posizioniCiviche[indirizzo]) {
      const pos = posizioniCiviche[indirizzo];
      lat = pos.lat;
      lng = pos.lng;
      tipo = "civico";
    }
    if (lat === null && datiVia.via && !comune) {
      const punto = posizioneVia(datiVia.via);
      if (punto) {
        lat = punto.lat;
        lng = punto.lng;
        tipo = "via";
      }
    }
    if (lat === null) {
      via = "";
      const zona = zonaUfficiale(annuncio.zone) || comune;
      const centro = ZONA_PER_NOME[zona]?.centro;
      if (centro) {
        lat = centro[0];
        lng = centro[1];
        tipo = "zona";
      }
    }
    if (lat === null) return [{ annuncio, posizione: null }];

    const zonaPoligono = zonaDaPunto(lat, lng);
    const zona =
      zonaPoligono?.nome ||
      zonaUfficiale(annuncio.zone) ||
      comune ||
      "";
    return [
      {
        annuncio,
        posizione: { lat, lng, tipo, via, zona },
      },
    ];
  });
}

function prezzoAnnuncio(a) {
  if (a.roommateType === "cerco") {
    return `Budget € ${a.monthlyPrice || 0}/mese`;
  }
  return `€ ${totaleMensile(a)}/mese`;
}

function MappaAnnunci({ annunci = [], tipo, singolo = false }) {
  const divRef = useRef(null);
  const mappaRef = useRef(null);
  const gruppoRef = useRef(null);
  const zonaAttivaRef = useRef(null);
  const evidenziaRef = useRef(null);
  const timerTapRef = useRef(null);
  const [vistaSingola] = useState(() => {
    if (!singolo || !annunci[0]) return null;
    const pos = calcolaPosizioni([annunci[0]], {}, false)[0]?.posizione;
    if (!pos) return null;
    if (pos.tipo === "via" || pos.tipo === "civico") {
      return { tipo: "punto", lat: pos.lat, lng: pos.lng };
    }
    const zona = ZONE.find((z) => z.nome === pos.zona);
    return zona
      ? { tipo: "zona", bbox: zona.bbox }
      : { tipo: "punto", lat: pos.lat, lng: pos.lng };
  });
  const [senzaAperto, setSenzaAperto] = useState(false);
  const [annuncioAperto, setAnnuncioAperto] = useState(null);

  const indirizziCivici = useMemo(() => {
    const indirizzi = new Set();
    annunci.forEach((a) => {
      const chiave = chiaveIndirizzo(a, viaAnnuncio(a));
      if (chiave) indirizzi.add(chiave);
    });
    return [...indirizzi];
  }, [annunci]);

  const [posizioniCiviche, setPosizioniCiviche] = useState(() =>
    Object.fromEntries(CACHE_POSIZIONI_CIVICHE)
  );
  const [posizioniPronte, setPosizioniPronte] = useState(
    () => indirizziCivici.length === 0
  );
  const posizioniCivicheRef = useRef(posizioniCiviche);
  useEffect(() => {
    posizioniCivicheRef.current = posizioniCiviche;
  }, [posizioniCiviche]);

  useEffect(() => {
    if (indirizziCivici.length === 0) return undefined;

    let attivo = true;
    (async () => {
      const noti = posizioniCivicheRef.current || {};
      const daAggiornare = {};

      // Prima usa le posizioni già in cache, senza chiamate di rete.
      indirizziCivici.forEach((indirizzo) => {
        if (noti[indirizzo]) {
          daAggiornare[indirizzo] = noti[indirizzo];
          return;
        }
        const inCache = CACHE_POSIZIONI_CIVICHE.get(indirizzo);
        if (inCache) daAggiornare[indirizzo] = inCache;
      });

      // Poi carica in parallelo solo gli indirizzi mancanti, con una sola
      // aggiornamento di stato alla fine: evita che i pin spariscano e
      // ricompaiano mentre la mappa si carica.
      const mancanti = indirizziCivici.filter(
        (indirizzo) =>
          !CACHE_POSIZIONI_CIVICHE.has(indirizzo) && !noti[indirizzo]
      );

      const esiti = await Promise.all(
        mancanti.map(async (indirizzo) => {
          if (!attivo) return null;
          try {
            const pos = await posizioneCivico(indirizzo);
            if (Number.isFinite(pos?.lat) && Number.isFinite(pos?.lng)) {
              CACHE_POSIZIONI_CIVICHE.set(indirizzo, pos);
              return [indirizzo, pos];
            }
          } catch (errore) {
            console.warn("Posizione civico non trovata:", errore.message);
          }
          return null;
        })
      );

      if (!attivo) return;
      esiti.forEach((esito) => {
        if (esito) daAggiornare[esito[0]] = esito[1];
      });

      if (Object.keys(daAggiornare).length > 0) {
        setPosizioniCiviche((precedenti) => ({
          ...precedenti,
          ...daAggiornare,
        }));
      }
      setPosizioniPronte(true);
    })();

    return () => {
      attivo = false;
    };
  }, [indirizziCivici]);

  const posizionate = useMemo(
    () => calcolaPosizioni(annunci, posizioniCiviche, !singolo),
    [annunci, posizioniCiviche, singolo]
  );

  // Annunci senza una posizione valida (né via né zona).
  const senzaPosizione = posizionate
    .filter((voce) => !voce.posizione)
    .map((voce) => voce.annuncio);

  useEffect(() => {
    const div = divRef.current;
    if (!div) return undefined;

    const mappa = L.map(div, {
      center: BOLOGNA,
      zoom: 12,
      zoomControl: true,
      scrollWheelZoom: false,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
    }).addTo(mappa);

    // Zone colorate: un'unica immagine già pronta, sopra le tessere della
    // mappa. Spostando o ingrandendo la mappa l'immagine si muove con lei e
    // non viene mai ricaricata.
    L.imageOverlay(IMMAGINE_ZONE, LIMITI_IMMAGINE_ZONE, {
      className: "mappa-zone-overlay",
      interactive: false,
      opacity: 1,
    }).addTo(mappa);

    const etichetta = L.tooltip({
      className: "mappa-zona-etichetta",
      direction: "top",
      offset: [0, -10],
    });

    const nascondiZona = () => {
      if (timerTapRef.current) {
        window.clearTimeout(timerTapRef.current);
        timerTapRef.current = null;
      }
      if (evidenziaRef.current) {
        mappa.removeLayer(evidenziaRef.current);
        evidenziaRef.current = null;
      }
      if (mappa.hasLayer(etichetta)) mappa.removeLayer(etichetta);
      zonaAttivaRef.current = null;
    };

    const mostraZona = (zona, latlng) => {
      if (zonaAttivaRef.current?.nome !== zona.nome) {
        if (evidenziaRef.current) mappa.removeLayer(evidenziaRef.current);
        evidenziaRef.current = L.polygon(zona.anello, {
          interactive: false,
          color: zona.colore,
          weight: 2,
          opacity: 0.95,
          fillColor: zona.colore,
          fillOpacity: 0.1,
          className: "mappa-zona-attiva",
        }).addTo(mappa);
        zonaAttivaRef.current = zona;
      }
      etichetta.setLatLng(latlng).setContent(zona.nome);
      if (!mappa.hasLayer(etichetta)) etichetta.addTo(mappa);
    };

    const sopraInterfaccia = (evento) => {
      const bersaglio = evento.originalEvent?.target;
      return Boolean(
        bersaglio?.closest?.(
          ".leaflet-marker-icon, .leaflet-popup, .leaflet-control, .mappa-pubblica__senza"
        )
      );
    };

    mappa.on("mousemove", (e) => {
      if (timerTapRef.current) {
        window.clearTimeout(timerTapRef.current);
        timerTapRef.current = null;
      }
      if (sopraInterfaccia(e)) {
        nascondiZona();
        return;
      }
      const zona = zonaDaPunto(e.latlng.lat, e.latlng.lng);
      if (!zona) {
        nascondiZona();
        return;
      }
      mostraZona(zona, e.latlng);
    });

    mappa.on("mouseout", nascondiZona);
    mappa.on("movestart", nascondiZona);

    // Al tocco (o al clic) la zona resta indicata per qualche secondo.
    mappa.on("click", (e) => {
      if (sopraInterfaccia(e)) return;
      const zona = zonaDaPunto(e.latlng.lat, e.latlng.lng);
      if (!zona) return;
      mostraZona(zona, e.latlng);
      if (timerTapRef.current) window.clearTimeout(timerTapRef.current);
      timerTapRef.current = window.setTimeout(() => {
        timerTapRef.current = null;
        if (evidenziaRef.current) {
          mappa.removeLayer(evidenziaRef.current);
          evidenziaRef.current = null;
        }
        if (mappa.hasLayer(etichetta)) mappa.removeLayer(etichetta);
        zonaAttivaRef.current = null;
      }, 2600);
    });

    const gruppo = L.layerGroup().addTo(mappa);
    mappaRef.current = mappa;
    gruppoRef.current = gruppo;

    const adatta = () => {
      mappa.invalidateSize();
      if (vistaSingola?.tipo === "zona") {
        const [minLat, maxLat, minLng, maxLng] = vistaSingola.bbox;
        mappa.fitBounds(
          L.latLngBounds([minLat, minLng], [maxLat, maxLng]),
          { padding: [16, 16], maxZoom: 14 }
        );
        return;
      }
      if (vistaSingola?.tipo === "punto") {
        mappa.setView([vistaSingola.lat, vistaSingola.lng], 16);
        return;
      }
      // Vista iniziale ravvicinata su Bologna città. I comuni della
      // provincia restano visibili allontanando la mappa.
      mappa.setView(BOLOGNA, 12);
    };
    const timer = window.setTimeout(adatta, 150);
    const timer2 = window.setTimeout(adatta, 600);

    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(timer2);
      if (timerTapRef.current) {
        window.clearTimeout(timerTapRef.current);
        timerTapRef.current = null;
      }
      zonaAttivaRef.current = null;
      evidenziaRef.current = null;
      mappa.remove();
      mappaRef.current = null;
      gruppoRef.current = null;
    };
  }, [vistaSingola]);

  useEffect(() => {
    const gruppo = gruppoRef.current;
    if (!gruppo || !posizioniPronte) return;

    gruppo.clearLayers();

    const emoji = tipo === ROOMMATES ? "👥" : "🏠";
    const classiPer = (a) =>
      [
        "mappa-pin",
        tipo === ROOMMATES ? "mappa-pin--coinq" : "mappa-pin--casa",
        classeBordoGenere(a.genderPreference),
      ]
        .filter(Boolean)
        .join(" ");

    // Costruisce il contenuto del popup per un singolo annuncio.
    const contenutoPopup = ({ a, posizione }) => {
      const titolo = document.createElement("strong");
      titolo.textContent = a.title || "Annuncio";

      const prezzo = document.createElement("span");
      prezzo.textContent = prezzoAnnuncio(a);

      const zonaTesto = document.createElement("span");
      const luogo =
        posizione.via || zoneAnnuncio(a).join(" • ") || a.subzone || "Bologna";
      zonaTesto.textContent = `📍 ${luogo}`;

      const nodi = [titolo, prezzo, zonaTesto];

      if (!singolo) {
        const link = document.createElement("button");
        link.type = "button";
        link.className = "mappa-popup__apri";
        link.textContent = "Apri annuncio";
        link.addEventListener("click", (evento) => {
          evento.preventDefault();
          evento.stopPropagation();
          setAnnuncioAperto({ tipo, id: a.id });
          if (mappaRef.current) mappaRef.current.closePopup();
        });
        nodi.push(link);
      }

      return nodi;
    };

    // Raggruppa i pin che cadono nello stesso punto (stessa via o zona).
    const perPunto = new Map();
    posizionate.forEach(({ annuncio: a, posizione }) => {
      if (!posizione) return;
      const chiave = `${posizione.lat.toFixed(4)},${posizione.lng.toFixed(4)}`;
      if (!perPunto.has(chiave)) perPunto.set(chiave, []);
      perPunto.get(chiave).push({ a, posizione });
    });

    perPunto.forEach((lista) => {
      const totale = lista.length;
      const lat = lista.reduce((somma, voce) => somma + voce.posizione.lat, 0) / totale;
      const lng = lista.reduce((somma, voce) => somma + voce.posizione.lng, 0) / totale;

      let icona;

      if (totale === 1) {
        icona = L.divIcon({
          className: "mappa-pin-wrap",
          html: `<span class="${classiPer(lista[0].a)}">${emoji}</span>`,
          iconSize: [36, 36],
          iconAnchor: [18, 18],
          popupAnchor: [0, -18],
        });
      } else {
        // Più annunci nello stesso punto: un solo cerchio con il numero.
        // Il cerchio cresce un poco con il conteggio, per restare leggibile.
        const dimensione = totale >= 100 ? 50 : totale >= 10 ? 44 : 38;
        const classeDimensione =
          totale >= 100
            ? "mappa-pin--gruppo-grande"
            : totale >= 10
              ? "mappa-pin--gruppo-medio"
              : "";
        const classeTipo =
          tipo === ROOMMATES
            ? "mappa-pin--gruppo-coinq"
            : "mappa-pin--gruppo-casa";

        icona = L.divIcon({
          className: "mappa-pin-wrap",
          html: `<span class="mappa-pin mappa-pin--gruppo ${classeTipo} ${classeDimensione}">${totale}</span>`,
          iconSize: [dimensione, dimensione],
          iconAnchor: [dimensione / 2, dimensione / 2],
          popupAnchor: [0, -dimensione / 2 - 2],
        });
      }

      const popup = document.createElement("div");
      popup.className = "mappa-popup";

      if (totale === 1) {
        popup.append(...contenutoPopup(lista[0]));
      } else {
        const titolo = document.createElement("strong");
        titolo.textContent = `${totale} annunci in questo punto`;

        const elenco = document.createElement("div");
        elenco.className = "mappa-popup__lista";
        lista.forEach((voce) => {
          const riga = document.createElement("div");
          riga.className = "mappa-popup__voce";
          riga.append(...contenutoPopup(voce));
          elenco.append(riga);
        });

        popup.append(titolo, elenco);
      }

      L.marker([lat, lng], { icon: icona }).bindPopup(popup).addTo(gruppo);
    });
  }, [posizionate, tipo, singolo, posizioniPronte]);

  return (
    <div className="mappa-pubblica">
      <h2 className="sezione__titolo">
        {singolo ? "🗺 Posizione sulla mappa" : "🗺 Mappa annunci"}
      </h2>
      <p className="tenue">
        {singolo
          ? "Posizione sulla via o sulla zona dell'annuncio."
          : "Posizioni sulle vie o sulle zone degli annunci."}{" "}
        L&apos;indirizzo esatto è visibile solo agli amministratori.
      </p>
      <div className="mappa-pubblica__canvas-wrap">
        <div className="mappa-pubblica__canvas" ref={divRef} />

        {!singolo && senzaPosizione.length > 0 && (
          <div className="mappa-pubblica__senza">
            {senzaAperto && (
              <div
                className="mappa-pubblica__senza-popup"
                role="dialog"
                aria-label="Annunci senza posizione"
              >
                <div className="mappa-pubblica__senza-testa">
                  <strong>Annunci senza posizione</strong>
                  <button
                    type="button"
                    onClick={() => setSenzaAperto(false)}
                    aria-label="Chiudi elenco"
                  >
                    ✕
                  </button>
                </div>
                <ul className="mappa-pubblica__senza-lista">
                  {senzaPosizione.map((a) => (
                    <li key={a.id}>
                      <button
                        type="button"
                        className="mappa-senza__apri"
                        onClick={() => setAnnuncioAperto({ tipo, id: a.id })}
                      >
                        <strong>{a.title || "Annuncio"}</strong>
                        <span>{prezzoAnnuncio(a)}</span>
                        <span>
                          📍
                          {a.subzone ||
                            zoneAnnuncio(a).join(" • ") ||
                            "Zona non indicata"}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <button
              type="button"
              className="mappa-pubblica__senza-bottone"
              onClick={() => setSenzaAperto((v) => !v)}
              aria-expanded={senzaAperto}
            >
              📍 Annunci senza posizione ({senzaPosizione.length})
            </button>
          </div>
        )}
      </div>

      {singolo && senzaPosizione.length > 0 && (
        <p className="tenue">Posizione non indicata per questo annuncio.</p>
      )}

      {annunci.length === 0 && (
        <p className="tenue">Nessun annuncio da mostrare sulla mappa.</p>
      )}

      <AnnuncioPopup
        tipo={annuncioAperto?.tipo || tipo}
        id={annuncioAperto?.id}
        aperto={Boolean(annuncioAperto)}
        chiudi={() => setAnnuncioAperto(null)}
      />
    </div>
  );
}

export default MappaAnnunci;
