function Caricamento({ testo = "Caricamento..." }) {
  return (
    <div className="caricamento-schermo" role="status" aria-live="polite">
      <img
        className="caricamento-schermo__logo"
        src="/icons/icon-192.png"
        alt="Affitto Bologna"
        width="128"
        height="128"
      />
      <span className="spinner" aria-hidden="true" />
      <span>{testo}</span>
    </div>
  );
}

export default Caricamento;
