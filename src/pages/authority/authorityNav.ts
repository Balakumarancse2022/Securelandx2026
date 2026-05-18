import {
  LayoutDashboard,
  FileCheck,
  FileText,
  Blocks,
} from "lucide-react";

export const authorityNavItems = [
  { label: "Dashboard", path: "/authority/dashboard", icon: LayoutDashboard },
  { label: "Document Verification", path: "/authority/verify", icon: FileCheck },
  { label: "Patta request approval", path: "/authority/patta", icon: FileText },
  { label: "Blockchain", path: "/authority/blockchain", icon: Blocks },
];
