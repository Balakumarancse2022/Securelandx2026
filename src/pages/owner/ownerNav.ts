import { LayoutDashboard, Map, FileText, Book, FolderOpen } from "lucide-react";

/** Owner portal navigation — no Add Land / Generate QR (removed per product spec). */
export const ownerNavItems = [
  { label: "Dashboard", path: "/owner/dashboard", icon: LayoutDashboard },
  { label: "My lands", path: "/owner/lands", icon: Map },
  { label: "Sell requests", path: "/owner/requests", icon: FileText },
  { label: "Documents", path: "/owner/documents", icon: FolderOpen },
  { label: "Patta request", path: "/owner/patta-request", icon: Book },
];
