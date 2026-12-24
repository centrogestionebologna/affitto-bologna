// Torna alla pagina precedente solo se esiste una cronologia interna.
// Se la pagina è stata aperta da un link diretto o in una nuova scheda,
// apre la pagina di riferimento.
export function tornaIndietro(navigate, fallback = "/") {
  const idx = window.history.state?.idx;
  const precedenteInterna =
    typeof idx === "number"
      ? idx > 0
      : window.history.length > 1;

  if (precedenteInterna) {
    navigate(-1);
  } else {
    navigate(fallback, { replace: true });
  }
}
