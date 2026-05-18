import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Home, ArrowRight, CheckCircle } from "lucide-react";
import Header from "@/components/layout/Header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import axios from "axios";
import { getApiBase } from "@/lib/apiBase";

const API = getApiBase();

const OwnerLogin = () => {

const navigate = useNavigate();

const [isRegistering, setIsRegistering] = useState(false);
const [ocrExtracted, setOcrExtracted] = useState(false);
const [loading, setLoading] = useState(false);
const [preview, setPreview] = useState<string | null>(null);
const [ocrError, setOcrError] = useState("");

const [formData, setFormData] = useState({
ownerName: "",
mobile: "",
email: "",
surveyNo: "",
pattaNo: "",
village: "",
taluk: "",
landArea: "",
landType: "",
password: "",
});

const phoneRegex = /^[6-9]\d{9}$/;
const emailRegex = /^[a-zA-Z0-9._%+-]+@gmail.com$/;
const passwordRegex = /^.{8,}$/;

const isMobileValid = phoneRegex.test(formData.mobile);
const isEmailValid = emailRegex.test(formData.email);
const isPasswordValid = passwordRegex.test(formData.password);

const isRegisterValid =
ocrExtracted &&
formData.ownerName.length > 0 &&
isMobileValid &&
isEmailValid &&
isPasswordValid;

const isLoginValid =
formData.surveyNo.length > 0 &&
isPasswordValid;

const canSubmit = isRegistering ? isRegisterValid : isLoginValid;

// OCR Upload
const handleFileUpload = async (e: any) => {

const file = e.target.files[0];
if (!file) return;

setPreview(URL.createObjectURL(file));

const data = new FormData();
data.append("file", file);

try {

  setLoading(true);
  setOcrError("");

  const res = await axios.post(`${API}/verify-patta`, data, {
    headers: { "Content-Type": "multipart/form-data" },
  });

  if (res.data.status === "verified") {

    const extracted = res.data.extracted_data || {};
    const record = res.data.record_data || {};

    setFormData((prev) => ({
      ...prev,

      surveyNo:
        record["Survey No"] ||
        record["Survey Number"] ||
        extracted.surveyNo ||
        "",

      pattaNo:
        record["Land Record ID"] ||
        extracted.record_id ||
        "",

      ownerName:
        record["Owner Name"] ||
        extracted.ownerName ||
        "",

      village:
        record["Village"] ||
        extracted.village ||
        "",

      taluk:
        record["Taluk"] ||
        extracted.taluk ||
        "",

      landArea:
        record["Land Area (Acres)"] ||
        extracted.landArea ||
        "",

      landType:
        record["Land Type"] ||
        extracted.landType ||
        ""
    }));

    setOcrExtracted(true);
    setOcrError("");

  } else {

    const msg = res.data.message || "FULL DOCUMENT FIELDS NOT MATCHED IN DATASET";
    alert(`❌ ${msg}`);
    setOcrError(`❌ ${msg}`);
    setOcrExtracted(false);

    setFormData((prev) => ({
      ...prev,
      surveyNo: "",
      pattaNo: "",
      ownerName: "",
      village: "",
      taluk: "",
      landArea: "",
      landType: ""
    }));

  }

} catch (err: any) {

  console.error(err);
  const msg = err?.response?.data?.message || "OCR Verification Failed";
  alert(`❌ ${msg}`);
  setOcrError(`❌ ${msg}`);
  setOcrExtracted(false);

  setFormData((prev) => ({
    ...prev,
    surveyNo: "",
    pattaNo: "",
    ownerName: "",
    village: "",
    taluk: "",
    landArea: "",
    landType: ""
  }));

} finally {

  setLoading(false);

}

};

const handleSubmit = async (e: any) => {

e.preventDefault();

if (!canSubmit) return;

if (isRegistering) {

  try {

    await axios.post(`${API}/owner/register`, formData);

    alert("✅ Registration Successful");

    setFormData({
      ownerName: "",
      mobile: "",
      email: "",
      surveyNo: "",
      pattaNo: "",
      village: "",
      taluk: "",
      landArea: "",
      landType: "",
      password: "",
    });

    setIsRegistering(false);
    setOcrExtracted(false);
    setPreview(null);

  } catch (err: any) {
    const msg =
      err?.response?.data?.message ||
      err?.response?.data?.Failure ||
      err?.message ||
      "Registration Failed";
    alert(`❌ ${msg}`);
  }

} else {

  try {

    const res = await axios.post(`${API}/owner/login`, {
      surveyNo: formData.surveyNo,
      password: formData.password,
    });

    if (res.data.status === "success") {
      if (res.data.token) localStorage.setItem("token", res.data.token);
      localStorage.setItem("ownerName", res.data.ownerName || "Balakumaran M");
      localStorage.setItem("ownerSurvey", res.data.surveyNo || formData.surveyNo);
      localStorage.setItem("ownerArea", res.data.landArea || "2.5 Acres");
      localStorage.setItem("ownerType", res.data.landType || "Agricultural");
      
      navigate("/owner/dashboard");
    } else {
      alert("❌ Invalid Credentials");
    }

  } catch {

    alert("❌ Invalid Credentials");

  }

}

};

const inputStyle = (valid: boolean, value: string) =>
value ? (valid ? "border-green-500" : "border-red-500") : "";

return (

<div className="min-h-screen bg-background">

  <Header />

  <div className="pt-20 pb-12 px-4">

    <div className="max-w-lg mx-auto">

      <div className="text-center mb-8">

        <div className="h-16 w-16 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-4">
          <Home className="h-8 w-8 text-primary" />
        </div>

        <h1 className="text-2xl font-bold mb-2">
          {isRegistering ? "Register as Land Owner" : "Owner Login"}
        </h1>

      </div>

      <form onSubmit={handleSubmit} className="glass-card p-6 space-y-4">

        {isRegistering ? (

          <>

            <Label>Upload Land Document</Label>
            <Input type="file" onChange={handleFileUpload} />

            {preview && (
              <img
                src={preview}
                alt="preview"
                className="rounded-lg border mt-2"
              />
            )}

            {loading && (
              <p className="text-sm text-blue-500 animate-pulse">
                🔍 AI scanning document...
              </p>
            )}

            {ocrError && (
              <div className="bg-red-50 border border-red-300 text-red-700 rounded-lg p-3 text-sm">
                {ocrError}
              </div>
            )}

            {ocrExtracted && (
              <div className="bg-primary/10 p-4 rounded-lg">
                <div className="flex items-center gap-2 text-primary">
                  <CheckCircle className="h-5 w-5" />
                  OCR Verified Successfully
                </div>
              </div>
            )}

            <Label>Survey Number</Label>
            <Input disabled value={formData.surveyNo} />

            <Label>Record ID</Label>
            <Input disabled value={formData.pattaNo} />

            <Label>Owner Name</Label>
            <Input disabled value={formData.ownerName} />

            <Label>Village</Label>
            <Input disabled value={formData.village} />

            <Label>Taluk</Label>
            <Input disabled value={formData.taluk} />

            <Label>Land Area</Label>
            <Input disabled value={formData.landArea} />

            <Label>Land Type</Label>
            <Input disabled value={formData.landType} />

            <Label>Mobile</Label>
            <Input
              value={formData.mobile}
              onChange={(e) =>
                setFormData({ ...formData, mobile: e.target.value })
              }
              className={inputStyle(isMobileValid, formData.mobile)}
            />

            <Label>Email</Label>
            <Input
              value={formData.email}
              onChange={(e) =>
                setFormData({ ...formData, email: e.target.value })
              }
              className={inputStyle(isEmailValid, formData.email)}
            />

            <Label>Password</Label>
            <Input
              type="password"
              value={formData.password}
              onChange={(e) =>
                setFormData({ ...formData, password: e.target.value })
              }
              className={inputStyle(isPasswordValid, formData.password)}
            />

          </>

        ) : (

          <>

            <Label>Survey Number</Label>
            <Input
              value={formData.surveyNo}
              onChange={(e) =>
                setFormData({ ...formData, surveyNo: e.target.value })
              }
            />

            <Label>Password</Label>
            <Input
              type="password"
              value={formData.password}
              onChange={(e) =>
                setFormData({ ...formData, password: e.target.value })
              }
            />

          </>

        )}

        <Button type="submit" disabled={!canSubmit} className="w-full gap-2">
          {isRegistering ? "Complete Registration" : "Sign In"}
          <ArrowRight className="h-4 w-4" />
        </Button>

        <div className="text-center pt-4 border-t">

          <p className="text-sm">
            {isRegistering ? "Already registered?" : "New land owner?"}

            <button
              type="button"
              onClick={() => {
                setIsRegistering(!isRegistering);
                setOcrExtracted(false);
              }}
              className="text-primary ml-1"
            >
              {isRegistering ? "Sign In" : "Register Land"}
            </button>

          </p>

        </div>

      </form>

      <p className="text-center text-xs mt-6">
        <Link to="/">← Back to Home</Link>
      </p>

    </div>

  </div>

</div>

);
};

export default OwnerLogin;