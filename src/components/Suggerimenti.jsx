import { useEffect, useState } from "react";

import { auth } from "../firebase";
import { caricaAnnunciTipo } from "../services/annunciCache";
import ListingCard from "./ListingCard";
import {
  PROPERTIES,
  intentoAnnuncio,
  offertaSenzaPosizione,
  punteggioSuggerimento,
  secondi,
} from "../utils/helpers";

// referenti: annunci (o criteri) su cui basare i suggerimenti
// catalogo: annunci già caricati dalla pagina; se assente li prende dalla cache
// esclusi: id da non mostrare
// tipo: properties | roommateAds (quale elenco usare)
// riempi: se i simili bastano, completa con gli altri annunci dello stesso tipo
// soloStessoIntento: mostra solo offerte con offerte o ricerche con ricerche
function Suggerimenti({
  referenti = [],
  catalogo,
  esclusi = [],
  onApri,
  tipo = PROPERTIES,
  titolo = "🏠 Potrebbero interessarti",
  limite = 3,
  riempi = false,
  soloStessoIntento = false,
}) {
  const [caricati, setCaricati] = useState([]);
  const [caricatoPer, setCaricatoPer] = useState("");

  useEffect(() => {
    if (catalogo) return undefined;
    let attivo = true;

    caricaAnnunciTipo(tipo)
      .then((lista) => {
        if (!attivo) return;
        setCaricati(
          lista.filter(
            (a) => a.status === "active" && !offertaSenzaPosizione(a)
          )
        );
        setCaricatoPer(tipo);
      })
      .catch((error) => console.error(error));

    return () => {
      attivo = false;
    };
  }, [catalogo, tipo]);

  const lista = catalogo || (caricatoPer === tipo ? caricati : []);
  if (!referenti.length || !lista.length) return null;

  const uid = auth.currentUser?.uid || "";
  const intento = soloStessoIntento ? intentoAnnuncio(referenti[0]) : "";

  const candidati = lista
    .filter(
      (a) =>
        a.status === "active" &&
        !offertaSenzaPosizione(a) &&
        a.ownerId !== uid &&
        !esclusi.includes(a.id) &&
        (!intento || intentoAnnuncio(a) === intento)
    )
    .map((a) => ({ a, punti: punteggioSuggerimento(a, referenti) }))
    .sort(
      (x, y) =>
        y.punti - x.punti || secondi(y.a.createdAt) - secondi(x.a.createdAt)
    );

  let suggeriti = candidati.filter((x) => x.punti >= 2).slice(0, limite);

  if (riempi && suggeriti.length < limite) {
    const presi = new Set(suggeriti.map((x) => x.a.id));
    const altri = candidati.filter((x) => !presi.has(x.a.id));
    suggeriti = [...suggeriti, ...altri].slice(0, limite);
  }

  if (!suggeriti.length) return null;

  return (
    <section className="sezione suggerimenti">
      <h2 className="sezione__titolo">{titolo}</h2>
      <div className="griglia-annunci">
        {suggeriti.map(({ a }) => (
          <ListingCard
            key={a.id}
            annuncio={a}
            tipo={tipo}
            compatta
            onApri={onApri}
          />
        ))}
      </div>
    </section>
  );
}

export default Suggerimenti;
