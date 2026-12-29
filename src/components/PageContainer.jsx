function PageContainer({ children, className = "" }) {
  return (
    <div className={"pagina " + className}>
      {children}
    </div>
  );
}

export default PageContainer;
