import { LayoutDashboard, Map, FileText, Clock, Wallet, Home } from "lucide-react";

/** Single Payments entry: advance + total procedures live inside `/user/advance-payment` and `/user/total-payment` (same component). */
export const userNavItems = [
  { label: "Dashboard", path: "/user/dashboard", icon: LayoutDashboard },
  { label: "Live lands", path: "/user/lands", icon: Map },
  { label: "My requests", path: "/user/requests", icon: FileText },
  { label: "Owned lands", path: "/user/owned-lands", icon: Home },
  { label: "Payments", path: "/user/advance-payment", icon: Wallet },
  { label: "Status tracking", path: "/user/tracking", icon: Clock },
];
