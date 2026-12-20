import { useEffect, useState } from "react";
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
} from "firebase/firestore";

import { db } from "../firebase";

// Avvisi pubblicati dagli amministratori. Visibili a tutti gli utenti
// registrati nella Home e nella pagina Notifiche.
function ComunicazioniServizio({ massimo = 5 }) {
  const [voci, setVoci] = useState([]);

  useEffect(() => {
    const q = query(
      collection(db, "comunicazioniServizio"),
      orderBy("createdAt", "desc"),
      limit(30)
    );

    return onSnapshot(
      q,
      (snap) => {
        const attive = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((c) => c.active !== false)
          .slice(0, massimo);
        setVoci(attive);
      },
      (error) => {
        console.error("Comunicazioni di servizio non caricate:", error);
      }
    );
  }, [massimo]);

  if (voci.length === 0) return null;

  return (
    <section className="sezione comunicazioni-servizio">
      <h2 className="sezione__titolo">📢 Comunicazioni di servizio</h2>

      {voci.map((c) => (
        <div className="scheda comunicazione" key={c.id}>
          <div className="comunicazione__testa">
            <strong>📢 {c.title}</strong>
            {c.createdAt?.toDate && (
              <small className="tenue">
                {c.createdAt.toDate().toLocaleDateString("it-IT")}
              </small>
            )}
          </div>
          <p className="comunicazione__testo">{c.text}</p>
        </div>
      ))}
    </section>
  );
}

export default ComunicazioniServizio;
