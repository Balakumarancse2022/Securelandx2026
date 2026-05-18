import { ReactNode, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { LucideIcon, LogOut, Home, ImagePlus, Trash2, User, Shield } from "lucide-react";
import logo from "@/assets/logo.png";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import PortalNotificationBell from "@/components/notifications/PortalNotificationBell";

interface NavItem {
  label: string;
  path: string;
  icon: LucideIcon;
}

interface DashboardLayoutProps {
  children: ReactNode;
  title: string;
  subtitle?: string;
  navItems: NavItem[];
  role: "user" | "owner" | "authority";
  /** Extra controls beside the header (notification bell is always shown for all roles). */
  headerExtra?: ReactNode;
}

const DashboardLayout = ({ children, title, subtitle, navItems, role, headerExtra }: DashboardLayoutProps) => {
  const location = useLocation();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [photoTick, setPhotoTick] = useState(0); // force re-render after localStorage write

  const handleLogout = () => {
    navigate("/");
  };

  const getProfileName = () => {
    if (role === "owner") return localStorage.getItem("ownerName") || "Owner";
    if (role === "user") return localStorage.getItem("userName") || "User";
    if (role === "authority") return localStorage.getItem("authorityName") || "Official";
    return "User";
  };

  const profileName = getProfileName();

  const RoleGlyph = () => {
    const stroke = 1.75;
    const className = "h-[18px] w-[18px] text-foreground/85";
    if (role === "owner") return <Home className={className} strokeWidth={stroke} />;
    if (role === "authority") return <Shield className={className} strokeWidth={stroke} />;
    return <User className={className} strokeWidth={stroke} />;
  };

  const photoStorageKey = useMemo(() => {
    if (role === "owner") return "ownerPhoto";
    if (role === "user") return "userPhoto";
    return "authorityPhoto";
  }, [role]);

  const profilePhoto = useMemo(() => {
    void photoTick;
    return localStorage.getItem(photoStorageKey) || "";
  }, [photoStorageKey, photoTick]);

  const onPickPhoto = async (file?: File | null) => {
    if (!file) return;
    // Keep it small to avoid localStorage quota issues
    if (file.size > 2.5 * 1024 * 1024) {
      alert("Please choose a photo under 2.5 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      if (!dataUrl.startsWith("data:image/")) {
        alert("Invalid image file.");
        return;
      }
      try {
        localStorage.setItem(photoStorageKey, dataUrl);
        setPhotoTick((t) => t + 1);
      } catch {
        alert("Photo too large to store. Please choose a smaller image.");
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="min-h-screen flex w-full bg-background">
      {/* Sidebar */}
      <aside className="fixed left-0 top-0 bottom-0 w-64 bg-sidebar border-r border-sidebar-border flex flex-col">
        <div className="h-14 flex items-center px-4 border-b border-sidebar-border">
          <Link to="/">
            <img src={logo} alt="SecureLandX" className="h-23" />
          </Link>
        </div>
        
        <nav className="flex-1 p-4 space-y-1">
          {navItems.map((item) => {
            const isActive = location.pathname === item.path;
            return (
              <Link
                key={item.path}
                to={item.path}
                className={`nav-link ${isActive ? "active" : ""}`}
              >
                <item.icon className="h-5 w-5" strokeWidth={1.75} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-sidebar-border">
          <button
            onClick={handleLogout}
            className="nav-link w-full text-left hover:text-destructive"
          >
            <LogOut className="h-5 w-5" strokeWidth={1.75} />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 ml-64">
        <header className="h-14 border-b border-border bg-background/95 backdrop-blur-sm sticky top-0 z-40 flex items-center justify-between px-6">
          <div>
            <h1 className="text-lg font-semibold text-foreground">{title}</h1>
            {subtitle && (
              <p className="text-xs text-muted-foreground">{subtitle}</p>
            )}
          </div>
          
          <div className="flex items-center gap-4">
            <PortalNotificationBell role={role} />
            {headerExtra ? <div className="flex items-center gap-2">{headerExtra}</div> : null}
            <div className="hidden md:flex flex-col items-end">
              <span className="text-xs text-muted-foreground">Signed in as</span>
              <span className="text-sm font-bold text-primary">{profileName}</span>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => onPickPhoto(e.target.files?.[0] || null)}
            />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="rounded-full focus:outline-none focus:ring-2 focus:ring-primary/40 focus:ring-offset-2 focus:ring-offset-background"
                  aria-label="Profile menu"
                >
                  <div className="rounded-full p-[2px] bg-gradient-to-br from-amber-400/90 via-pink-500/85 to-violet-500/90">
                    <Avatar className="h-9 w-9 border border-border/80 bg-background">
                      {profilePhoto ? (
                        <AvatarImage src={profilePhoto} alt={profileName} className="object-cover" />
                      ) : null}
                      <AvatarFallback className="bg-background text-foreground border-0 flex items-center justify-center">
                        <RoleGlyph />
                      </AvatarFallback>
                    </Avatar>
                  </div>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="text-xs">Profile photo</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => fileInputRef.current?.click()}
                  className="cursor-pointer"
                >
                  <ImagePlus className="h-4 w-4 mr-2" /> Upload photo
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    localStorage.removeItem(photoStorageKey);
                    setPhotoTick((t) => t + 1);
                  }}
                  disabled={!profilePhoto}
                  className="cursor-pointer text-destructive focus:text-destructive"
                >
                  <Trash2 className="h-4 w-4 mr-2" /> Remove photo
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Back to Home Button - Show for all except Owner on their main dashboard */}
            {!(role === "owner" && location.pathname === "/owner/dashboard") && (
              <Link 
                to="/" 
                className="flex items-center gap-2 text-sm text-muted-foreground hover:text-primary transition-colors bg-secondary/50 px-4 py-2 rounded-lg border border-border group"
              >
                <Home className="w-4 h-4 transition-transform group-hover:scale-110" />
                <span className="font-medium">Back to Home</span>
              </Link>
            )}
          </div>
        </header>
        <div className="p-6">
          {children}
        </div>
      </main>
    </div>
  );
};

export default DashboardLayout;
