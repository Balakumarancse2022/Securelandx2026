import { useState, useEffect, useCallback } from "react";
import BackButton from "@/components/BackButton";
import { useNavigate } from "react-router-dom";
import { Clock, Pencil, Trash2 } from "lucide-react";
import axios from "axios";
import { getApiBase } from "@/lib/apiBase";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { ownerNavItems } from "./ownerNav";

const API = getApiBase();

const formatInr = (v) => {
  const n = parseFloat(String(v ?? "0").replace(/,/g, ""));
  if (!Number.isFinite(n)) return "0";
  return n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
};

const SPLIT_DIRECTION_OPTIONS = [
  { value: "left", label: "Left" },
  { value: "right", label: "Right" },
  { value: "top", label: "Top" },
  { value: "bottom", label: "Bottom" },
  { value: "center", label: "Centre" },
];

const OwnerPattaRequest = () => {
  const navigate = useNavigate();
  const [pattaData, setPattaData] = useState(null);
  const [sellArea, setSellArea] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [myRequests, setMyRequests] = useState([]);
  const [successReqId, setSuccessReqId] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [splitDirection, setSplitDirection] = useState("left");
  /** Edit total / advance (update-commercial) */
  const [commercialDraft, setCommercialDraft] = useState(null);
  const [savingCommercial, setSavingCommercial] = useState(false);

  const handleDownloadPNG = (req) => {
    const canvas = document.createElement("canvas");
    canvas.width = 800;
    canvas.height = 600;
    const ctx = canvas.getContext("2d");

    // Background
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, 800, 600);

    // Border
    ctx.strokeStyle = "#22c55e";
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, 780, 580);

    // Title
    ctx.fillStyle = "#000000";
    ctx.font = "bold 30px Arial";
    ctx.textAlign = "center";
    ctx.fillText("GOVERNMENT OF TAMIL NADU", 400, 80);
    ctx.font = "bold 24px Arial";
    ctx.fillText("OFFICIAL LAND RECORD (SUBDIVISION PATTA)", 400, 120);

    // Body
    ctx.font = "20px Arial";
    ctx.textAlign = "left";
    
    // OCR Critical Matcher "LAND_ID : XXX"
    ctx.fillStyle = "#22c55e";
    ctx.fillText(`LAND_ID : ${req.new_patta_number}`, 100, 200);

    ctx.fillStyle = "#000000";
    ctx.fillText(`OWNER NAME: ${req.owner_name}`, 100, 240);
    ctx.fillText(`ORIGINAL PATTA: ${req.patta_number}`, 100, 280);
    ctx.fillText(`SURVEY NO: ${req.survey_number}`, 100, 320);
    ctx.fillText(`APPROVED DIVISION AREA: ${req.requested_acres} Acres`, 100, 360);
    ctx.fillText(`REQUEST DATE: ${req.request_date}`, 100, 400);

    // Status Signature
    ctx.fillStyle = "#3b82f6";
    ctx.font = "italic 22px Arial";
    ctx.fillText(`STATUS : APPROVED`, 100, 480);
    
    // Authority Seal
    ctx.strokeStyle = "#ef4444";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(650, 450, 60, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.fillStyle = "#ef4444";
    ctx.font = "bold 14px Arial";
    ctx.textAlign = "center";
    ctx.fillText("AUTHORITY SEAL", 650, 455);

    // Trigger Download
    const dataUrl = canvas.toDataURL("image/png");
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = `Patta_${req.new_patta_number.replace(/\//g, "_")}.png`;
    link.click();
  };

  const ownerName = localStorage.getItem("ownerName") || "Unknown Owner";
  const surveyNo = localStorage.getItem("ownerSurvey") || "";

  const fetchMyPattaRequests = useCallback(() => {
    if (!surveyNo) return;
    axios
      .post(`${API}/owner/my-patta-requests`, { surveyNo, ownerName })
      .then((res) => {
        if (res.data.status === "success") {
          setMyRequests(res.data.data);
        }
      })
      .catch((err) => console.error("Could not fetch my reqs", err));
  }, [surveyNo, ownerName]);

  useEffect(() => {
    fetchMyPattaRequests();
  }, [fetchMyPattaRequests]);

  const saveCommercialDraft = async () => {
    if (!commercialDraft?.request_id) return;
    setSavingCommercial(true);
    try {
      const res = await axios.post(`${API}/owner/patta-request/update-commercial`, {
        requestId: commercialDraft.request_id,
        totalMarketValue: commercialDraft.total_market_value,
        advanceAmount: commercialDraft.advance_amount,
      });
      if (res.data.status === "success") {
        setCommercialDraft(null);
        fetchMyPattaRequests();
      } else {
        alert(res.data.message || "Could not save");
      }
    } catch (e) {
      alert(e.response?.data?.message || "Could not save amounts");
    } finally {
      setSavingCommercial(false);
    }
  };

  const handleDeletePattaRequest = async (req) => {
    if (
      !window.confirm(
        `Delete patta request ${req.request_id}? This cannot be undone. If this split was listed live, the listing will be removed (unless a transfer is in progress).`
      )
    ) {
      return;
    }
    try {
      const res = await axios.post(`${API}/owner/patta-request/delete`, {
        requestId: req.request_id,
        ownerName,
      });
      if (res.data.status === "success") {
        fetchMyPattaRequests();
      } else {
        alert(res.data.message || "Could not delete");
      }
    } catch (err) {
      alert(err.response?.data?.message || "Could not delete request");
    }
  };

  const makeLiveFromApproved = async (req) => {
    try {
      const res = await axios.post(`${API}/owner/patta-request/go-live`, {
        requestId: req.request_id,
        ownerName,
        totalMarketValue: req.total_market_value || "",
        advanceAmount: req.advance_amount || "",
        imageUrl: "https://images.unsplash.com/photo-1500382017468-9049fed747ef?auto=format&fit=crop&w=1200&q=60",
      });
      if (res.data.status === "success") {
        alert(`✅ Live listing created (${res.data.land_id || "done"})`);
        fetchMyPattaRequests();
      } else {
        alert(res.data.message || "Could not move to live");
      }
    } catch (err) {
      alert(err.response?.data?.message || "Could not move to live");
    }
  };

  const fetchPattaDetails = async () => {
    if (!surveyNo) {
      setErrorMsg("No Survey Number found in session. Please login again.");
      return;
    }
    setLoading(true);
    setErrorMsg("");
    try {
      const res = await axios.post(`${API}/owner/patta-details`, {
        surveyNo: surveyNo
      });
      
      if (res.data.status === "success") {
        setPattaData(res.data.data);
      } else {
        setErrorMsg("Could not fetch Patta Details.");
      }
    } catch (err) {
      console.error(err);
      setErrorMsg("Failed to connect to the server.");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (pwd) => {
    if (!sellArea || isNaN(sellArea) || Number(sellArea) <= 0) {
      alert("Please enter a valid sell area in acres.");
      return;
    }
    
    if (Number(sellArea) > Number(pattaData.total_land_area)) {
      alert(`Requested acres cannot exceed total acres (${pattaData.total_land_area}).`);
      return;
    }
    setSubmitting(true);

    try {
      const res = await axios.post(`${API}/owner/patta-request`, {
        ownerName: pattaData.owner_name,
        pattaNumber: pattaData.patta_number,
        totalAcres: pattaData.total_land_area,
        requestedAcres: sellArea,
        splitDirection: splitDirection,
        surveyNumber: pattaData.survey_number,
        district: pattaData.district,
        village: pattaData.village,
        password: pwd
      });

      if (res.data.status === "success") {
        setSuccessReqId(res.data.request_id || "PENDING-GEN");
        setSuccess(true);
      } else {
        alert(res.data.message || "Failed to submit target");
      }
    } catch (err) {
      console.error(err);
      alert(err.response?.data?.message || "Server Error. Try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (success) {
    return (
      <DashboardLayout title="Patta request" navItems={ownerNavItems} role="owner">
        <div className="max-w-lg mx-auto bg-gray-900 border border-green-500/30 rounded-2xl p-10 text-center">
          <h1 className="text-3xl font-bold text-white mb-2">Success, {ownerName}!</h1>
          <p className="text-lg text-gray-300 mb-2">
            Your patta split request was submitted to the authority.
          </p>
          <div className="bg-gray-800 p-4 rounded-lg my-6 border border-gray-700">
            <p className="text-sm text-gray-400 mb-1">Tracking ID</p>
            <p className="text-2xl font-mono text-green-400 font-bold">{successReqId}</p>
          </div>
          <button
            type="button"
            onClick={() => navigate("/owner/dashboard")}
            className="px-8 py-3 bg-green-500 hover:bg-green-600 text-black font-semibold rounded-xl transition duration-300 w-full"
          >
            Return to dashboard
          </button>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout
      title="Patta request"
      subtitle="Request a subdivision / split for partial sale"
      navItems={ownerNavItems}
      role="owner"
    >
      <div className="max-w-4xl mx-auto space-y-8">

        {/* Header */}
        <div className="flex flex-col mb-8">
          <BackButton to="/owner/dashboard" />
          <div className="flex items-center justify-between gap-4 mt-6 flex-wrap">
            <div className="transition-all duration-300">
              <h1 className="text-3xl font-bold tracking-tight bg-gradient-to-r from-emerald-300 to-green-500 bg-clip-text text-transparent">
                Patta request
              </h1>
              <p className="text-gray-400 mt-1 text-sm">Authority workflow for approved subdivision</p>
            </div>
            <div className="flex flex-col items-end gap-3">
              <button
                onClick={fetchPattaDetails}
                disabled={loading || pattaData}
                className="px-6 py-2.5 bg-green-600 hover:bg-green-700 text-white rounded-lg font-medium transition-colors disabled:opacity-50 flex items-center gap-2 border border-green-500/50 hover:border-green-400 shadow-lg shadow-green-900/20 w-fit"
              >
                {loading && <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>}
                {pattaData ? "Data Fetched" : "Fetch Data"}
              </button>
              <button
                onClick={() => {
                  document.getElementById('status-tracking')?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="px-5 py-2 bg-gray-900 hover:bg-gray-800 text-gray-300 rounded-lg text-sm font-medium transition-colors border border-gray-700 flex items-center gap-2 w-fit shadow-md hover:border-green-500/50 hover:text-green-400"
              >
                <Clock className="w-4 h-4" />
                Track My Status
              </button>
            </div>
          </div>
        </div>

        {errorMsg && (
          <div className="bg-red-500/10 border border-red-500/50 p-4 rounded text-center">
            <p className="text-red-400 font-medium text-sm">{errorMsg}</p>
          </div>
        )}

        <div className="bg-gray-900 border border-gray-800 rounded-lg overflow-hidden relative">
          
          {/* Unfetched Overlay */}
          {!pattaData && !loading && (
            <div className="absolute inset-0 z-10 bg-gray-950/40 backdrop-blur-[1px] flex items-center justify-center">
              <div className="bg-gray-900 border border-gray-800 px-6 py-4 rounded-xl shadow-2xl">
                <p className="text-gray-400 text-sm">Click "Fetch Data" to load Official Record Data</p>
              </div>
            </div>
          )}

          {/* Patta Details Table */}
          <div className="p-6 border-b border-gray-800 relative z-0">
            <h2 className="text-lg font-medium text-white mb-4">Master Dataset Record: {pattaData ? pattaData.survey_number : '---'}</h2>
            <div className="overflow-x-auto border border-gray-700 rounded-lg bg-gray-950">
              <table className="w-full text-left text-sm text-gray-300">
                <thead className="bg-gray-800 text-gray-400">
                  <tr>
                    <th className="px-4 py-3 border-b border-gray-700">Attribute</th>
                    <th className="px-4 py-3 border-b border-gray-700 border-l">Value</th>
                    <th className="px-4 py-3 border-b border-gray-700 border-l">Attribute</th>
                    <th className="px-4 py-3 border-b border-gray-700 border-l">Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800">
                  <tr>
                    <td className="px-4 py-3 font-semibold text-gray-400">Patta Number</td>
                    <td className="px-4 py-3 border-l border-gray-800 text-white font-mono">{pattaData?.patta_number || '-'}</td>
                    <td className="px-4 py-3 border-l border-gray-800 font-semibold text-gray-400">Owner Name</td>
                    <td className="px-4 py-3 border-l border-gray-800 text-white">{pattaData?.owner_name || '-'}</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-semibold text-gray-400">Survey Number</td>
                    <td className="px-4 py-3 border-l border-gray-800 text-white font-mono">{pattaData?.survey_number || '-'}</td>
                    <td className="px-4 py-3 border-l border-gray-800 font-semibold text-gray-400">Mobile Number</td>
                    <td className="px-4 py-3 border-l border-gray-800 text-white">{pattaData?.mobile || '-'}</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-semibold text-gray-400">Sub Division</td>
                    <td className="px-4 py-3 border-l border-gray-800 text-white font-mono">{pattaData?.sub_division || '-'}</td>
                    <td className="px-4 py-3 border-l border-gray-800 font-semibold text-gray-400">Taluk</td>
                    <td className="px-4 py-3 border-l border-gray-800 text-white">{pattaData?.taluk || '-'}</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-semibold text-gray-400">Original (record) acres</td>
                    <td className="px-4 py-3 border-l border-gray-800 text-gray-200">{pattaData?.original_land_area != null ? `${pattaData.original_land_area} Ac` : "—"}</td>
                    <td className="px-4 py-3 border-l border-gray-800 font-semibold text-gray-400">Village</td>
                    <td className="px-4 py-3 border-l border-gray-800 text-white">{pattaData?.village || '-'}</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-semibold text-gray-400">Approved split total</td>
                    <td className="px-4 py-3 border-l border-gray-800 text-amber-300">{pattaData?.approved_split_area != null ? `${pattaData.approved_split_area} Ac` : "—"}</td>
                    <td className="px-4 py-3 border-l border-gray-800 font-semibold text-gray-400">District</td>
                    <td className="px-4 py-3 border-l border-gray-800 text-white">{pattaData?.district || '-'}</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-semibold text-gray-400">Remaining (current) acres</td>
                    <td className="px-4 py-3 border-l border-gray-800 text-green-400 font-bold">{pattaData?.remaining_acres != null || pattaData?.total_land_area != null ? `${pattaData.remaining_acres ?? pattaData.total_land_area} Ac` : "—"}</td>
                    <td className="px-4 py-3 border-l border-gray-800 font-semibold text-gray-400">Note</td>
                    <td className="px-4 py-3 border-l border-gray-800 text-gray-400 text-xs">Original − approved splits (max for next split)</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-3 font-semibold text-gray-400">Land Type</td>
                    <td className="px-4 py-3 border-l border-gray-800 text-white">{pattaData?.land_type || '-'}</td>
                    <td className="px-4 py-3 border-l border-gray-800 font-semibold text-gray-400">District</td>
                    <td className="px-4 py-3 border-l border-gray-800 text-white">{pattaData?.district || '-'}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Split Request Form */}
          <div className="p-6 relative z-0">
              <div className="mb-6 space-y-4 max-w-lg">
                <label className="block text-sm text-gray-400 mb-2">Sell Area (Acres) <span className="text-red-500">*</span></label>
                <div className="relative max-w-sm">
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={sellArea}
                    onChange={(e) => setSellArea(e.target.value)}
                    placeholder={`Max available: ${pattaData?.total_land_area || '---'}`}
                    disabled={!pattaData}
                    className="w-full bg-gray-800 border border-gray-700 text-white rounded px-3 py-2 text-sm focus:border-green-500 focus:outline-none placeholder-gray-500 disabled:opacity-50"
                  />
                </div>

                {pattaData && sellArea && !isNaN(sellArea) && Number(sellArea) > 0 && Number(sellArea) <= Number(pattaData?.total_land_area || 0) && (
                  <div className="space-y-2">
                    <span className="block text-sm text-gray-400">Split direction</span>
                    <div className="flex flex-wrap gap-2">
                      {SPLIT_DIRECTION_OPTIONS.map(({ value, label }) => {
                        const active = splitDirection === value;
                        return (
                          <button
                            key={value}
                            type="button"
                            onClick={() => setSplitDirection(value)}
                            aria-pressed={active}
                            className={`px-3 py-1.5 rounded-md text-sm font-medium border transition-colors ${
                              active
                                ? "bg-emerald-600 border-emerald-400 text-white"
                                : "bg-gray-800 border-gray-600 text-gray-200 hover:border-emerald-500/60 hover:bg-gray-700/80"
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex gap-4">
                <Dialog>
                  <DialogTrigger asChild>
                    <button
                      className="px-5 py-2 rounded bg-green-600 hover:bg-green-700 text-white text-sm font-medium transition-colors disabled:opacity-50"
                      disabled={!pattaData || !sellArea || isNaN(sellArea) || Number(sellArea) <= 0 || Number(sellArea) > Number(pattaData?.total_land_area || 0)}
                    >
                      Process Division Request
                    </button>
                  </DialogTrigger>
                  <DialogContent className="bg-gray-900 border border-gray-800">
                    <DialogHeader>
                      <DialogTitle className="text-white text-xl">Identity Verification</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-4 py-4">
                      <p className="text-gray-400 text-sm">Owner Name: <span className="font-bold text-white">{ownerName}</span></p>
                      <p className="text-gray-400 text-sm">Please verify your identity to submit this official request to the Authority.</p>
                      <div className="space-y-2">
                        <label className="text-sm font-medium text-gray-300">Account Password</label>
                        <input 
                          type="password" 
                          id="ownerPasswordConfirm"
                          className="w-full bg-gray-800 border border-gray-700 text-white rounded px-3 py-2 text-sm focus:border-green-500 focus:outline-none placeholder-gray-500"
                          placeholder="Enter your owner password"
                        />
                      </div>
                      <button 
                        onClick={(e) => {
                          const pwd = document.getElementById("ownerPasswordConfirm").value;
                          if (!pwd) {
                            alert("Password required");
                            return;
                          }
                          handleSubmit(pwd);
                        }}
                        disabled={submitting}
                        className="w-full mt-4 bg-green-600 hover:bg-green-700 text-white py-2 rounded-lg font-medium"
                      >
                        {submitting ? "Processing..." : "Confirm & Send to Authority"}
                      </button>
                    </div>
                  </DialogContent>
                </Dialog>

                <button
                  type="button"
                  onClick={() => navigate(-1)}
                  className="px-5 py-2 rounded border border-gray-700 hover:bg-gray-800 text-gray-300 text-sm font-medium transition-colors"
                >
                  Cancel
                </button>
              </div>
            </div>
            
          </div>
        {/* Status Tracking - Module 7 & 8 */}
        <div id="status-tracking" className="mt-12 bg-gray-900 border border-gray-800 rounded-lg overflow-hidden relative z-10 scroll-mt-6">
          <div className="p-6 border-b border-gray-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-medium text-white">Patta Request Status Tracking</h2>
              <p className="text-sm text-gray-400 mt-1">Provide your Tracking ID to view the latest status.</p>
            </div>
            <input 
              type="text" 
              placeholder="Enter Track ID (e.g. REQ-xxxx)..." 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="bg-gray-800 border-gray-700 text-white px-4 py-2 rounded focus:outline-none focus:border-green-500 w-full md:w-80"
            />
          </div>
          <div className="p-6">
            <div className="space-y-4">
              {myRequests.length === 0 ? (
                <div className="text-center py-6 text-gray-500">
                  <p>No patta split requests found for your account.</p>
                </div>
              ) : myRequests.filter(r => r.request_id.toLowerCase().includes(searchTerm.toLowerCase())).length === 0 ? (
                <div className="text-center py-6 text-gray-500">
                  <p>No request found matching the Tracking ID: <strong>{searchTerm}</strong></p>
                </div>
              ) : (
                myRequests
                  .filter(r => r.request_id.toLowerCase().includes(searchTerm.toLowerCase()))
                  .map((req, idx) => (
                  <div key={idx} className="bg-gray-800/50 rounded-lg p-5 border border-gray-700/50 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-2">
                      <div className="flex items-center gap-3 flex-wrap">
                        <span className="text-white font-medium">Req ID: <span className="text-blue-400">{req.request_id}</span></span>
                        <span className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded border ${
                          req.status === 'Approved' ? 'bg-green-500/10 text-green-400 border-green-500/30' :
                          (req.status || '').startsWith('Rejected') ? 'bg-red-500/10 text-red-400 border-red-500/30' :
                          'bg-blue-500/10 text-blue-400 border-blue-500/30'
                        }`}>
                          {req.status}
                        </span>
                      </div>
                      <p className="text-sm text-gray-400 flex items-center gap-4">
                        <span>Requested Split: <strong className="text-gray-200">{req.requested_acres} Acres</strong></span>
                        <span>Date: <span className="text-gray-300">{req.request_date}</span></span>
                      </p>
                      <div className="text-xs text-gray-400 space-y-1">
                        <p>1) Submitted: <span className="text-gray-200">{req.submitted_at || req.request_date || "-"}</span></p>
                        <p>2) Authority Review: <span className="text-gray-200">{req.under_process_at || "Pending"}</span></p>
                        <p>3) Final Decision: <span className={`${req.status === "Approved" ? "text-green-400" : req.status === "Rejected" ? "text-red-400" : "text-yellow-400"}`}>{req.decision_at || "Pending"}</span></p>
                      </div>
                      {req.status === "Rejected" && req.rejection_reason && (
                        <p className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded px-2 py-1">
                          Reason: {req.rejection_reason}
                        </p>
                      )}
                    </div>

                    {req.status === "Approved" && (
                      <div className="flex flex-col items-end gap-2 md:min-w-[340px]">
                        <img
                          src="https://images.unsplash.com/photo-1500382017468-9049fed747ef?auto=format&fit=crop&w=600&q=60"
                          alt="Land preview"
                          className="w-full md:w-72 h-28 object-cover rounded border border-gray-700"
                        />
                        <div className="text-sm bg-green-500/10 text-green-400 border border-green-500/20 px-3 py-1.5 rounded">
                          New Patta: <span className="font-mono font-bold">{req.new_patta_number || "Awaiting Gen"}</span>
                        </div>

                        <div className="w-full md:w-72 rounded-lg border border-gray-700/80 bg-gray-950/60 p-3 space-y-2 text-sm">
                          <div className="flex justify-between gap-2">
                            <span className="text-gray-500">Total market price</span>
                            <span className="text-amber-300 font-mono">₹{formatInr(req.total_market_value)}</span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-gray-500">Advance</span>
                            <span className="text-blue-300 font-mono">₹{formatInr(req.advance_amount)}</span>
                          </div>
                          <div className="flex justify-between gap-2 border-t border-gray-800 pt-2">
                            <span className="text-gray-500">Remaining</span>
                            <span className="text-emerald-300 font-mono">₹{formatInr(req.remaining_amount)}</span>
                          </div>
                        </div>

                        <div className="flex w-full md:w-72 justify-end gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() =>
                              setCommercialDraft({
                                request_id: req.request_id,
                                total_market_value: String(req.total_market_value ?? ""),
                                advance_amount: String(req.advance_amount ?? ""),
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-gray-600 text-gray-300 text-xs font-medium hover:bg-gray-800 transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeletePattaRequest(req)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-red-500/35 text-red-300 text-xs font-medium hover:bg-red-500/10 transition-colors"
                            title="Delete this request"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => makeLiveFromApproved(req)}
                          className="w-full md:w-72 px-4 py-2 bg-green-600 hover:bg-green-700 text-white text-sm font-medium rounded transition-colors"
                        >
                          Live
                        </button>
                        <button
                          onClick={() => handleDownloadPNG(req)}
                          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded transition-colors w-full md:w-auto flex items-center gap-2"
                        >
                          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-download"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>
                          Download Verified Patta
                        </button>
                        {req.live_land_id && (
                          <p className="text-[11px] text-green-300">Live Land ID: {req.live_land_id}</p>
                        )}
                      </div>
                    )}

                    {req.status !== "Approved" && (
                      <div className="w-full flex flex-wrap justify-end gap-2 mt-3 pt-3 border-t border-gray-700/40">
                        <button
                          type="button"
                          onClick={() => handleDeletePattaRequest(req)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-red-500/40 text-red-300 text-xs font-medium hover:bg-red-500/10 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <Dialog open={commercialDraft != null} onOpenChange={(open) => !open && setCommercialDraft(null)}>
          <DialogContent className="bg-gray-900 border border-gray-800 text-white sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="text-white">Edit total &amp; advance</DialogTitle>
            </DialogHeader>
            {commercialDraft ? (
              <div className="space-y-4 py-2">
                <div className="space-y-2">
                  <Label className="text-gray-400">Total market price (₹)</Label>
                  <Input
                    className="bg-gray-800 border-gray-700 text-white"
                    value={commercialDraft.total_market_value}
                    onChange={(e) =>
                      setCommercialDraft((d) =>
                        d ? { ...d, total_market_value: e.target.value } : d
                      )
                    }
                    placeholder="e.g. 50000"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-gray-400">Advance (₹)</Label>
                  <Input
                    className="bg-gray-800 border-gray-700 text-white"
                    value={commercialDraft.advance_amount}
                    onChange={(e) =>
                      setCommercialDraft((d) =>
                        d ? { ...d, advance_amount: e.target.value } : d
                      )
                    }
                    placeholder="e.g. 24998"
                  />
                </div>
                <button
                  type="button"
                  disabled={savingCommercial}
                  onClick={saveCommercialDraft}
                  className="w-full py-2 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-medium disabled:opacity-50"
                >
                  {savingCommercial ? "Saving…" : "Save"}
                </button>
              </div>
            ) : null}
          </DialogContent>
        </Dialog>

      </div>
    </DashboardLayout>
  );
};

export default OwnerPattaRequest;
