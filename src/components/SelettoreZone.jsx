import { useEffect, useRef } from "react";

import L from "leaflet";
import "leaflet/dist/leaflet.css";

import { ZONE_MAPPA } from "../utils/helpers";
import POLIGONI_ZONE from "../utils/zonePoligoni.json";
import POLIGONI_COMUNI from "../utils/zonePoligoniComuni.json";

const POLIGONI_TUTTE = { ...POLIGONI_ZONE, ...POLIGONI_COMUNI };

// Poligoni di tutte le zone (quartieri di Bologna e comuni della provincia).
const ZONE = ZONE_MAPPA.map((z) => {
  const anello = (POLIGONI_TUTTE[z.nome] || [])[0] || [];
  return { ...z, anello };
}).filter((z) => z.anello.length >= 3);

const LIMITI_ZONE = (() => {
  const punti = [];
  ZONE.forEach(({ anello }) => anello.forEach((p) => punti.push(p)));
  return L.latLngBounds(punti);
})();

// Stile di una zona in base allo stato di selezione.
function stileZona(zona, selezionata) {
  return {
    color: zona.colore,
    weight: selezionata ? 3 : 1,
    opacity: selezionata ? 1 : 0.7,
    fillColor: zona.colore,
    fillOpacity: selezionata ? 0.6 : 0.22,
    className: "zona-mappa",
  };
}

// Mappa con le zone cliccabili: un clic seleziona la zona, un secondo clic
// la deseleziona. Permette di scegliere più zone insieme.
function SelettoreZone({ selezionate = [], onCambia }) {
  const divRef = useRef(null);
  const mappaRef = useRef(null);
  const stratiRef = useRef(new Map());
  const onCambiaRef = useRef(onCambia);

  useEffect(() => {
    onCambiaRef.current = onCambia;
  }, [onCambia]);

  // Crea la mappa una sola volta.
  useEffect(() => {
    const div = divRef.current;
    if (!div) return undefined;

    const mappa = L.map(div, {
      zoomControl: true,
      scrollWheelZoom: false,
      attributionControl: true,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
    }).addTo(mappa);

    const strati = stratiRef.current;
    strati.clear();

    ZONE.forEach((zona) => {
      const poligono = L.polygon(zona.anello, {
        ...stileZona(zona, false),
        interactive: true,
      }).addTo(mappa);

      poligono.bindTooltip(zona.nome, {
        className: "mappa-zona-etichetta",
        sticky: true,
        direction: "top",
      });

      poligono.on("click", (evento) => {
        L.DomEvent.stopPropagation(evento);
        if (onCambiaRef.current) onCambiaRef.current(zona.nome);
      });

      strati.set(zona.nome, poligono);
    });

    mappa.fitBounds(LIMITI_ZONE, { padding: [10, 10] });
    mappaRef.current = mappa;
    const timer = window.setTimeout(() => mappa.invalidateSize(), 150);

    return () => {
      window.clearTimeout(timer);
      strati.clear();
      mappa.remove();
      mappaRef.current = null;
    };
  }, []);

  // Aggiorna lo stile delle zone quando cambia la selezione.
  useEffect(() => {
    const strati = stratiRef.current;
    const scelte = new Set(selezionate);
    ZONE.forEach((zona) => {
      const poligono = strati.get(zona.nome);
      if (poligono) poligono.setStyle(stileZona(zona, scelte.has(zona.nome)));
    });
  }, [selezionate]);

  return (
    <div className="selettore-zone">
      <div className="selettore-zone__canvas" ref={divRef} />
      <p className="tenue selettore-zone__aiuto">
        Clicca sulla mappa per scegliere una zona. Clicca di nuovo sulla zona
        per toglierla. Puoi scegliere più zone insieme.
      </p>
    </div>
  );
}

export default SelettoreZone;
