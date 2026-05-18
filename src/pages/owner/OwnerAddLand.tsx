import { useState } from "react";
import { LayoutDashboard, Map, FileText, Plus, QrCode, Upload, CheckCircle, Book } from "lucide-react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import BackButton from "@/components/BackButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useNavigate } from "react-router-dom";
import { getApiBase } from "@/lib/apiBase";

const navItems = [
  { label: "Dashboard", path: "/owner/dashboard", icon: LayoutDashboard },
  { label: "My Lands", path: "/owner/lands", icon: Map },
  { label: "Sell Requests", path: "/owner/requests", icon: FileText },
  { label: "Add Land", path: "/owner/add-land", icon: Plus },
  { label: "Generate QR", path: "/owner/qr", icon: QrCode },
  { label: "Patta Requests", path: "/owner/patta-request", icon: Book },
];

const OwnerAddLand = () => {
  const navigate = useNavigate();
  const [uploaded, setUploaded] = useState(false);
  const [ocrComplete, setOcrComplete] = useState(false);
  const [formData, setFormData] = useState({
    surveyNo: "",
    pattaNo: "",
    village: "",
    taluk: "",
    district: "",
    area: "",
    landType: "",
    marketPrice: "",
    description: "",
  });

  const ownerSurvey = localStorage.getItem("ownerSurvey") || "TN-337/1";

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    
    setUploaded(true);
    setOcrComplete(false);

    try {
      const formDataUpload = new FormData();
      formDataUpload.append("file", e.target.files[0]);
      formDataUpload.append("surveyNo", ownerSurvey);

      const API = getApiBase();
      const { default: axios } = await import("axios");
      const res = await axios.post(`${API}/owner/ocr-upload`, formDataUpload, {
        headers: { "Content-Type": "multipart/form-data" }
      });

      if (res.data.status === "success") {
        setOcrComplete(true);
        setFormData({
          surveyNo: res.data.data.surveyNo || "",
          pattaNo: res.data.data.pattaNo || "",
          village: res.data.data.village || "",
          taluk: res.data.data.taluk || "",
          district: res.data.data.district || "",
          area: res.data.data.area || "",
          landType: res.data.data.landType || "",
          marketPrice: res.data.data.marketPrice || "",
          description: "",
        });
      } else {
        alert("OCR Failed: " + res.data.message);
        setUploaded(false);
      }
    } catch (err: any) {
      console.error(err);
      const backendMessage = err?.response?.data?.message;
      alert(backendMessage || "Error occurred during OCR extraction.");
      setUploaded(false);
    }
  };

  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ocrComplete) return;

    setSubmitting(true);
    try {
      const API = getApiBase();
      const { default: axios } = await import("axios");
      const res = await axios.post(`${API}/owner/add-live-land`, {
        ...formData,
        ownerName: localStorage.getItem("ownerName") || "Unknown Owner"
      });

      if (res.data.status === "success") {
        navigate("/owner/qr", { 
          state: { 
            land_id: res.data.land_id,
            ...formData
          }
        });
      } else {
        alert("Failed to register land: " + res.data.message);
      }
    } catch (err) {
      console.error(err);
      alert("Error occurred while saving your land record.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <DashboardLayout
      title="Add New Land"
      subtitle="Register a new property with OCR verification"
      navItems={navItems}
      role="owner"
    >
      <BackButton to="/owner/dashboard" />
      <div className="max-w-2xl">
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Document Upload */}
          <div className="glass-card p-6">
            <h3 className="font-semibold text-foreground mb-4">Step 1: Upload Land Document</h3>
            
            {!uploaded ? (
              <div
                onClick={handleUpload}
                className="border-2 border-dashed border-border rounded-xl p-10 text-center cursor-pointer hover:border-primary/50 transition-colors"
              >
                <Upload className="h-10 w-10 text-muted-foreground mx-auto mb-4" />
                <p className="text-foreground mb-2">Click to upload land document</p>
                <p className="text-sm text-muted-foreground">
                  PDF, JPG, PNG (Max 10MB) - Patta, Chitta, or Sale Deed
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center gap-3 p-4 bg-secondary/50 rounded-lg">
                  <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
                    <FileText className="h-5 w-5 text-primary" />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-medium text-foreground">land_document.pdf</p>
                    <p className="text-xs text-muted-foreground">2.3 MB</p>
                  </div>
                  {ocrComplete && (
                    <CheckCircle className="h-5 w-5 text-primary" />
                  )}
                </div>

                {ocrComplete && (
                  <div className="bg-primary/10 border border-primary/30 rounded-lg p-4 animate-fade-in">
                    <div className="flex items-center gap-2 text-primary mb-2">
                      <CheckCircle className="h-5 w-5" />
                      <span className="font-medium">OCR Extraction Successful</span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      ✓ Document background verified<br />
                      ✓ Survey number not duplicated<br />
                      ✓ Matches reference registry format
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Land Details */}
          <div className="glass-card p-6">
            <h3 className="font-semibold text-foreground mb-4">Step 2: Verify Land Details</h3>
            
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="surveyNo">Survey Number</Label>
                <Input
                  id="surveyNo"
                  value={formData.surveyNo}
                  onChange={(e) => setFormData({ ...formData, surveyNo: e.target.value })}
                  className="bg-secondary"
                  placeholder="Auto-filled from OCR"
                  disabled={ocrComplete}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="pattaNo">Patta Number</Label>
                <Input
                  id="pattaNo"
                  value={formData.pattaNo}
                  onChange={(e) => setFormData({ ...formData, pattaNo: e.target.value })}
                  className="bg-secondary"
                  placeholder="Auto-filled from OCR"
                  disabled={ocrComplete}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="village">Village</Label>
                <Input
                  id="village"
                  value={formData.village}
                  onChange={(e) => setFormData({ ...formData, village: e.target.value })}
                  className="bg-secondary"
                  disabled={ocrComplete}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="taluk">Taluk</Label>
                <Input
                  id="taluk"
                  value={formData.taluk}
                  onChange={(e) => setFormData({ ...formData, taluk: e.target.value })}
                  className="bg-secondary"
                  disabled={ocrComplete}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="district">District</Label>
                <Input
                  id="district"
                  value={formData.district}
                  onChange={(e) => setFormData({ ...formData, district: e.target.value })}
                  className="bg-secondary"
                  disabled={ocrComplete}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="area">Land Area</Label>
                <Input
                  id="area"
                  value={formData.area}
                  onChange={(e) => setFormData({ ...formData, area: e.target.value })}
                  className="bg-secondary"
                  disabled={ocrComplete}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="landType">Land Type</Label>
                <Input
                  id="landType"
                  value={formData.landType}
                  onChange={(e) => setFormData({ ...formData, landType: e.target.value })}
                  className="bg-secondary"
                  disabled={ocrComplete}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="marketPrice">Market Price (₹)</Label>
                <Input
                  id="marketPrice"
                  placeholder="Enter expected price"
                  value={formData.marketPrice}
                  onChange={(e) => setFormData({ ...formData, marketPrice: e.target.value })}
                  className="bg-secondary"
                />
              </div>
            </div>

            <div className="mt-4 space-y-2">
              <Label htmlFor="description">Additional Description (Optional)</Label>
              <Textarea
                id="description"
                placeholder="Any additional details about the property..."
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                className="bg-secondary"
                rows={3}
              />
            </div>
          </div>

          {/* Actions */}
          <div className="flex gap-4">
            <Button type="submit" className="flex-1" disabled={!ocrComplete}>
              <QrCode className="h-4 w-4 mr-2" />
              Register & Generate QR
            </Button>
          </div>
        </form>
      </div>
    </DashboardLayout>
  );
};

export default OwnerAddLand;
