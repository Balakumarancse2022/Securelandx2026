const Footer = () => {
  return (
    <footer className="bg-card/50 border-t border-border py-8">
      <div className="container text-center">
        <p className="text-xs text-muted-foreground">
          © {new Date().getFullYear()} SecureLandX — UI prototype. Demo only.
        </p>
      </div>
    </footer>
  );
};

export default Footer;
