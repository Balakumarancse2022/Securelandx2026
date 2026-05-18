import QRCode from "react-qr-code";
import { useLocation, useNavigate } from "react-router-dom";
import DashboardLayout from "@/components/layout/DashboardLayout";
import BackButton from "@/components/BackButton";
import { LayoutDashboard, Map, FileText, Plus, QrCode as QrCodeIcon, Book, CheckCircle } from "lucide-react";

const navItems = [
  { label: "Dashboard", path: "/owner/dashboard", icon: LayoutDashboard },
  { label: "My Lands", path: "/owner/lands", icon: Map },
  { label: "Sell Requests", path: "/owner/requests", icon: FileText },
  { label: "Add Land", path: "/owner/add-land", icon: Plus },
  { label: "Generate QR", path: "/owner/qr", icon: QrCodeIcon },
  { label: "Patta Requests", path: "/owner/patta-request", icon: Book },
];

export default function OwnerQR() {
  const location = useLocation();
  const navigate = useNavigate();
  const stateData = location.state;

  if (!stateData) {
    return (
      <DashboardLayout title="Generate QR" subtitle="QR code verification" navItems={navItems} role="owner">
        <BackButton to="/owner/dashboard" />
        <div className="flex flex-col items-center justify-center p-20 text-center">
          <p className="text-gray-400 mb-6">No active land record found to generate a QR in this context.</p>
          <button onClick={() => navigate('/owner/lands')} className="px-5 py-2 bg-green-500 text-black font-bold rounded">
            Go to My Lands
          </button>
        </div>
      </DashboardLayout>
    );
  }

  const ownerNm = typeof localStorage !== "undefined" ? localStorage.getItem("ownerName") || "" : "";
  const qrPayload = JSON.stringify({
    LandID: stateData.land_id,
    SurveyNo: stateData.surveyNo || "",
    PattaNo: stateData.pattaNo || "",
    Owner: ownerNm || stateData.ownerName || "",
    District: stateData.district || "",
    Village: stateData.village || "",
    Status: "VERIFIED BY SECURELANDX",
  });

  return (
    <DashboardLayout title="Generate QR" subtitle="Secure Verification Block" navItems={navItems} role="owner">
      <BackButton to="/owner/dashboard" />
      <div className="flex justify-center items-start mt-10">
        <div className="bg-gray-900 border border-green-500/30 p-8 rounded-2xl text-center w-[400px]">
          <div className="flex items-center justify-center mb-6 gap-2 text-green-400">
            <CheckCircle className="w-6 h-6" />
            <h2 className="text-xl font-bold">Land Activated!</h2>
          </div>

          <div className="bg-white p-4 rounded-xl inline-block mb-6 relative">
            <QRCode
              value={qrPayload}
              size={220}
            />
          </div>

          <div className="space-y-4 text-sm text-left bg-gray-950 p-4 rounded-lg border border-gray-800">
            <div className="flex justify-between">
              <span className="text-gray-500">Patta Number</span>
              <span className="text-gray-200 font-semibold">{stateData.pattaNo}</span>
            </div>
            <div className="flex justify-between border-t border-gray-800 pt-3">
              <span className="text-gray-500">Market Price</span>
              <span className="text-green-400 font-bold tracking-wide">₹{stateData.marketPrice}</span>
            </div>
          </div>

          <p className="text-xs text-gray-400 mt-6">
            This land is now LIVE on the Buyer Portal. Ensure you monitor the 'Sell Requests' tab for visits.
          </p>

          <button onClick={() => navigate('/owner/lands')} className="mt-8 w-full px-5 py-3 bg-gray-800 hover:bg-gray-700 text-white font-medium rounded transition">
            View in My Lands
          </button>
        </div>
      </div>
    </DashboardLayout>
  );
}
