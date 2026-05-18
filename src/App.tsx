import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/components/theme-provider";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";

import Index from "./pages/Index";
import NotFound from "./pages/NotFound";
import QRVerify from "./pages/QRVerify";

// Auth
import UserLogin from "./pages/auth/UserLogin";
import OwnerLogin from "./pages/auth/OwnerLogin";
import AuthorityLogin from "./pages/auth/AuthorityLogin";
import AuthorityRegister from "./pages/auth/AuthorityRegister";

// User Dashboard
import UserDashboard from "./pages/user/UserDashboard";
import UserLands from "./pages/user/UserLands";
import UserRequests from "./pages/user/UserRequests";
import UserTracking from "./pages/user/UserTracking";
import UserAdvancePayment from "./pages/user/UserAdvancePayment";
import UserOwnedLands from "./pages/user/UserOwnedLands";

// Owner Dashboard
import OwnerDashboard from "./pages/owner/OwnerDashboard";
import OwnerRequests from "./pages/owner/OwnerRequests";
import OwnerMylands from "./pages/owner/OwnerMyLands.jsx";
import OwnerPattaRequest from "./pages/owner/OwnerPattaRequest.jsx";
import OwnerDocuments from "./pages/owner/OwnerDocuments";

// Authority Dashboard
import AuthorityDashboard from "./pages/authority/AuthorityDashboard";
import AuthorityOwners from "./pages/authority/AuthorityOwners";
import AuthorityLogs from "./pages/authority/AuthorityLogs";
import AuthorityPattaRequests from "./pages/authority/AuthPattaRequests";
import AuthorityVerify from "./pages/authority/AuthorityVerify";
import AuthorityBlockchain from "./pages/authority/AuthorityBlockchain";

// Blockchain Central Portal
import CentralExplorer from "./pages/blockchain/CentralExplorer";

const queryClient = new QueryClient();

/** Vite `BASE_URL` ends with `/`; React Router `basename` must not end with `/`. Skip for root and relative `./` builds. */
const _base = import.meta.env.BASE_URL.replace(/\/$/, "");
const routerBasename =
  _base && _base !== "." && _base !== "./" ? _base : undefined;

const App = () => (
  <ThemeProvider>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter
          basename={routerBasename}
          future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
        >
          <Routes>
          <Route path="/" element={<Index />} />
          <Route path="/qr-verify" element={<QRVerify />} />
          
          {/* Auth Routes */}
          <Route path="/login/user" element={<UserLogin />} />
          <Route path="/login/owner" element={<OwnerLogin />} />
          <Route path="/login/authority" element={<AuthorityLogin />} />
          <Route path="/register/authority" element={<AuthorityRegister />} />
          
          {/* User Routes */}
          <Route path="/user/dashboard" element={<UserDashboard />} />
          <Route path="/user/lands" element={<UserLands />} />
          <Route path="/user/requests" element={<UserRequests />} />
          <Route path="/user/tracking" element={<UserTracking />} />
          <Route path="/user/owned-lands" element={<UserOwnedLands />} />
          <Route path="/user/advance-payment" element={<UserAdvancePayment />} />
          <Route path="/user/total-payment" element={<UserAdvancePayment />} />
          
          {/* Owner Routes */}
          <Route path="/owner/dashboard" element={<OwnerDashboard />} />
          <Route path="/owner/lands" element={<OwnerMylands />} />
          <Route path="/owner/add-land" element={<Navigate to="/owner/dashboard" replace />} />
          <Route path="/owner/requests" element={<OwnerRequests />} />
          <Route path="/owner/audit" element={<Navigate to="/owner/requests" replace />} />
          <Route path="/owner/documents" element={<OwnerDocuments />} />
          <Route path="/owner/qr" element={<Navigate to="/owner/dashboard" replace />} />
          <Route path="/owner/patta-request" element={<OwnerPattaRequest />} />

          
          {/* Authority Routes */}
          <Route path="/authority/dashboard" element={<AuthorityDashboard />} />
          <Route path="/authority/owners" element={<AuthorityOwners />} />
          <Route path="/authority/lands" element={<AuthorityDashboard />} />
          <Route path="/authority/verify" element={<AuthorityVerify />} />
          <Route path="/authority/logs" element={<AuthorityLogs />} />
          <Route path="/authority/patta" element={<AuthorityPattaRequests />} />
          <Route path="/authority/blockchain" element={<AuthorityBlockchain />} />
          <Route path="/blockchain/explorer" element={<CentralExplorer />} />
          
          <Route path="*" element={<NotFound />} />
          </Routes>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  </ThemeProvider>
);

export default App;
