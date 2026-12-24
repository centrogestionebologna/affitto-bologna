import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

import {
  ROOMMATES,
  ZONE_MAPPA,
  percorsoDettaglio,
  totaleMensile,
} from "../utils/helpers";
import POLIGONI_ZONE from "../utils/zonePoligoni.json";

const BOLOGNA = [44.4949, 11.3426];

// Riquadro di Bologna: comprende tutte le zone, comprese quelle grandi in
// periferia, fino ai bordi delle città vicine (che restano senza colore).
const LIMITI_ZONE = {
  sw: [44.417, 11.226],
  ne: [44.56, 11.437],
};
const LARGHEZZA_SVG = 2400;

const LIMITI_MAPPA = L.latLngBounds(
  [LIMITI_ZONE.sw[0], LIMITI_ZONE.sw[1]],
  [LIMITI_ZONE.ne[0], LIMITI_ZONE.ne[1]]
);

const ZONA_PER_NOME = Object.fromEntries(
  ZONE_MAPPA.map((z) => [z.nome, z])
);

// Poligoni delle zone pronti per il controllo della zona sotto il mouse.
const ZONE = ZONE_MAPPA.map((z) => {
  const anello = (POLIGONI_ZONE[z.nome] || [])[0] || [];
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

function prezzoAnnuncio(a, tipo) {
  if (tipo === ROOMMATES && a.roommateType === "cerco") {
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
  const [zonaIniziale] = useState(() =>
    singolo ? ZONE.find((z) => z.nome === annunci[0]?.zone) || null : null
  );
  const [senzaAperto, setSenzaAperto] = useState(false);

  // Annunci senza una posizione valida tra le zone della mappa.
  const senzaPosizione = annunci.filter((a) => !ZONA_PER_NOME[a.zone]);

  const conteggi = {};
  annunci.forEach((a) => {
    if (ZONA_PER_NOME[a.zone]) {
      conteggi[a.zone] = (conteggi[a.zone] || 0) + 1;
    }
  });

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
      if (zonaIniziale) {
        const [minLat, maxLat, minLng, maxLng] = zonaIniziale.bbox;
        mappa.fitBounds(
          L.latLngBounds([minLat, minLng], [maxLat, maxLng]),
          { padding: [16, 16], maxZoom: 14 }
        );
        return;
      }
      mappa.fitBounds(LIMITI_MAPPA, { padding: [2, 2], maxZoom: 13 });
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
  }, [zonaIniziale]);

  useEffect(() => {
    const gruppo = gruppoRef.current;
    if (!gruppo) return;

    gruppo.clearLayers();

    const perZona = {};
    annunci.forEach((a) => {
      if (ZONA_PER_NOME[a.zone]) {
        if (!perZona[a.zone]) perZona[a.zone] = [];
        perZona[a.zone].push(a);
      }
    });

    Object.entries(perZona).forEach(([zona, lista]) => {
      const [latBase, lngBase] = ZONA_PER_NOME[zona].centro;

      lista.forEach((a, i) => {
        // Distribuisce i pin della stessa zona a spirale per non sovrapporli.
        const angolo = i * 2.399963;
        const raggio = 0.0011 * Math.sqrt(i);
        const lat = latBase + Math.sin(angolo) * raggio;
        const lng = lngBase + Math.cos(angolo) * raggio * 1.35;

        const icona = L.divIcon({
          className: "mappa-pin-wrap",
          html: `<span class="mappa-pin ${
            tipo === ROOMMATES ? "mappa-pin--coinq" : "mappa-pin--casa"
          }">${tipo === ROOMMATES ? "👥" : "🏠"}</span>`,
          iconSize: [36, 36],
          iconAnchor: [18, 18],
          popupAnchor: [0, -18],
        });

        const popup = document.createElement("div");
        popup.className = "mappa-popup";

        const titolo = document.createElement("strong");
        titolo.textContent = a.title || "Annuncio";

        const prezzo = document.createElement("span");
        prezzo.textContent = prezzoAnnuncio(a, tipo);

        const zonaTesto = document.createElement("span");
        zonaTesto.textContent = `📍 ${a.zone}`;

        const link = document.createElement("a");
        link.href = percorsoDettaglio(tipo, a.id);
        link.target = "_blank";
        link.rel = "noreferrer";
        link.textContent = "Apri annuncio";

        if (singolo) {
          popup.append(titolo, prezzo, zonaTesto);
        } else {
          popup.append(titolo, prezzo, zonaTesto, link);
        }

        L.marker([lat, lng], { icon: icona }).bindPopup(popup).addTo(gruppo);
      });
    });
  }, [annunci, tipo, singolo]);

  return (
    <div className="mappa-pubblica">
      <h2 className="sezione__titolo">
        {singolo ? "🗺 Posizione sulla mappa" : "🗺 Mappa annunci"}
      </h2>
      <p className="tenue">
        {singolo
          ? "Posizione approssimativa per zona."
          : "Posizioni approssimative per zona."}{" "}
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
                      <a
                        href={percorsoDettaglio(tipo, a.id)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <strong>{a.title || "Annuncio"}</strong>
                        <span>{prezzoAnnuncio(a, tipo)}</span>
                        <span>
                          📍 {a.subzone || a.zone || "Zona non indicata"}
                        </span>
                      </a>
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

      {!singolo && (
        <ul className="mappa-pubblica__legenda" aria-label="Zone della mappa">
          {ZONE_MAPPA.map((z) => {
            const n = conteggi[z.nome] || 0;
            return (
              <li key={z.nome} className={n === 0 ? "is-vuota" : undefined}>
                <span
                  className="mappa-pubblica__legenda-colore"
                  style={{ background: z.colore }}
                  aria-hidden="true"
                />
                {z.nome}
                <span className="mappa-pubblica__legenda-n">{n}</span>
              </li>
            );
          })}
        </ul>
      )}

      {annunci.length === 0 && (
        <p className="tenue">Nessun annuncio da mostrare sulla mappa.</p>
      )}
    </div>
  );
}

export default MappaAnnunci;
