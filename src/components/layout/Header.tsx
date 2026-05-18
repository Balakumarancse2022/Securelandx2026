import { Link } from "react-router-dom";
import logo from "../../assets/logo.png";

const Header = () => {
  return (
    <header className="fixed top-0 left-0 right-0 z-50 h-18 bg-background/95 backdrop-blur-sm border-b border-border">
      <div className="container h-full flex items-center justify-between">
        
        {/* Logo */}
        <Link to="/" className="flex items-center gap-2">
          <img src={logo} alt="SecureLandX" className="h-16" />
        </Link>

        {/* Actions */}
        <div className="flex items-center gap-3">
          <Link
            to="/blockchain/explorer"
            className="text-sm px-4 py-2 bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 text-white rounded-lg transition-all font-bold"
          >
            Blockchain Explorer
          </Link>
          <Link
            to="/"
            className="text-sm px-4 py-2 border border-border rounded-lg text-foreground hover:bg-secondary transition-colors font-medium"
          >
            Home
          </Link>
        </div>

      </div>
    </header>
  );
};

export default Header;