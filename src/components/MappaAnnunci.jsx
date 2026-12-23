import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

import { ROOMMATES, percorsoDettaglio, totaleMensile } from "../utils/helpers";

const BOLOGNA = [44.4949, 11.3426];

// Posizioni approssimative delle zone di Bologna. Servono solo a mostrare
// gli annunci sulla mappa pubblica senza rivelare l'indirizzo esatto,
// che resta visibile solo agli amministratori.
const CENTRI_ZONA = {
  "Città Universitaria": [44.4968, 11.3478],
  Bolognina: [44.5095, 11.3445],
  Massarenti: [44.4875, 11.3735],
  Murri: [44.4765, 11.3575],
  Saragozza: [44.4875, 11.317],
};

function prezzoAnnuncio(a, tipo) {
  if (tipo === ROOMMATES && a.roommateType === "cerco") {
    return `Budget € ${a.monthlyPrice || 0}/mese`;
  }
  return `€ ${totaleMensile(a)}/mese`;
}

function MappaAnnunci({ annunci = [], tipo }) {
  const divRef = useRef(null);
  const mappaRef = useRef(null);
  const gruppoRef = useRef(null);

  useEffect(() => {
    const div = divRef.current;
    if (!div) return undefined;

    const mappa = L.map(div, {
      center: BOLOGNA,
      zoom: 13,
      zoomControl: true,
      scrollWheelZoom: false,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
    }).addTo(mappa);

    const gruppo = L.layerGroup().addTo(mappa);
    mappaRef.current = mappa;
    gruppoRef.current = gruppo;

    const timer = window.setTimeout(() => mappa.invalidateSize(), 150);
    const timer2 = window.setTimeout(() => mappa.invalidateSize(), 600);

    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(timer2);
      mappa.remove();
      mappaRef.current = null;
      gruppoRef.current = null;
    };
  }, []);

  useEffect(() => {
    const gruppo = gruppoRef.current;
    if (!gruppo) return;

    gruppo.clearLayers();

    const perZona = {};
    annunci.forEach((a) => {
      if (CENTRI_ZONA[a.zone]) {
        if (!perZona[a.zone]) perZona[a.zone] = [];
        perZona[a.zone].push(a);
      }
    });

    Object.entries(perZona).forEach(([zona, lista]) => {
      const [latBase, lngBase] = CENTRI_ZONA[zona];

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

        popup.append(titolo, prezzo, zonaTesto, link);

        L.marker([lat, lng], { icon: icona })
          .bindPopup(popup)
          .addTo(gruppo);
      });
    });
  }, [annunci, tipo]);

  return (
    <div className="mappa-pubblica">
      <h2 className="sezione__titolo">🗺 Mappa annunci</h2>
      <p className="tenue">
        Posizioni approssimative per zona. L&apos;indirizzo esatto è visibile
        solo agli amministratori.
      </p>
      <div className="mappa-pubblica__canvas" ref={divRef} />
      {annunci.length === 0 && (
        <p className="tenue">Nessun annuncio da mostrare sulla mappa.</p>
      )}
    </div>
  );
}

export default MappaAnnunci;
