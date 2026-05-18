import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { User, ArrowRight } from "lucide-react";
import Header from "@/components/layout/Header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import axios from "axios";
import { getApiBase } from "@/lib/apiBase";

const API = getApiBase();

const UserLogin = () => {
  const navigate = useNavigate();

  const [isRegistering, setIsRegistering] = useState(false);

  const [formData, setFormData] = useState({
    fullName: "",
    mobile: "",
    email: "",
    address: "",
    password: "",
  });

  /* ================= REGEX ================= */

  const phoneRegex = /^[6-9]\d{9}$/;
  const emailRegex = /^[a-zA-Z0-9._%+-]+@gmail\.com$/;
  const passwordRegex = /^.{8,}$/;

  /* ================= VALIDATION ================= */

  const isMobileValid = phoneRegex.test(formData.mobile);
  const isEmailValid = emailRegex.test(formData.email);
  const isPasswordValid = passwordRegex.test(formData.password);

  const isRegisterValid =
    formData.fullName.trim() !== "" &&
    isMobileValid &&
    isEmailValid &&
    formData.address.trim() !== "" &&
    isPasswordValid;

  const isLoginValid = isEmailValid && isPasswordValid;

  const canSubmit = isRegistering ? isRegisterValid : isLoginValid;

  /* ================= INPUT STYLE ================= */

  const inputStyle = (isValid, value) => {
    if (!value) return "";
    return isValid ? "border-green-500" : "border-red-500";
  };

  /* ================= HANDLE CHANGE ================= */

  const handleChange = (field, value) => {
    setFormData({
      ...formData,
      [field]: value,
    });
  };

  /* ================= TOGGLE LOGIN / REGISTER ================= */

  const toggleMode = () => {
    setIsRegistering(!isRegistering);

    setFormData({
      fullName: "",
      mobile: "",
      email: "",
      address: "",
      password: "",
    });
  };

  /* ================= SUBMIT ================= */

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!canSubmit) return;

    try {
      if (isRegistering) {
        const res = await axios.post(`${API}/userorg/register`, {
          fullName: formData.fullName.trim(),
          mobile: formData.mobile.trim(),
          email: formData.email.trim(),
          address: formData.address.trim(),
          password: formData.password,
        });

        alert(res.data.message);

        if (res.data.status === "success") {
          toggleMode();
        }
      } else {
        const res = await axios.post(`${API}/userorg/login`, {
          email: formData.email,
          password: formData.password,
        });

        alert(res.data.message);

        if (res.data.status === "success") {
          localStorage.setItem("userName", res.data.full_name || formData.email.split("@")[0]);
          localStorage.setItem("userEmail", String(res.data.email || formData.email).trim().toLowerCase());
          localStorage.setItem("userQrVerified", res.data.qr_verified === true ? "1" : "0");
          localStorage.setItem("userQrVerifiedAt", String(res.data.qr_verified_at || ""));
          localStorage.setItem("userQrSnapshot", String(res.data.qr_verified_snapshot || ""));
          navigate("/user/dashboard");
        }
      }
    } catch (error) {
      if (error.response) {
        alert(error.response.data.message || "Request failed");
      } else {
        alert("Server Error. Please try again.");
      }
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <Header />

      <div className="pt-20 pb-12 px-4">
        <div className="max-w-md mx-auto">

          {/* Header */}
          <div className="text-center mb-8">

            <div className="h-16 w-16 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-4">
              <User className="h-8 w-8 text-primary" />
            </div>

            <h1 className="text-2xl font-bold mb-2">
              {isRegistering ? "Create Account" : "User Login"}
            </h1>

            <p className="text-sm text-muted-foreground">
              {isRegistering
                ? "Register as a buyer to explore land records"
                : "Sign in to your buyer account"}
            </p>

          </div>

          {/* Form */}
          <form onSubmit={handleSubmit} className="glass-card p-6 space-y-4">

            {isRegistering && (
              <>
                <div className="space-y-2">
                  <Label>Full Name</Label>
                  <Input
                    value={formData.fullName}
                    onChange={(e) =>
                      handleChange("fullName", e.target.value)
                    }
                  />
                </div>

                <div className="space-y-2">
                  <Label>Mobile Number</Label>
                  <Input
                    placeholder="10 digit number"
                    maxLength={10}
                    value={formData.mobile}
                    onChange={(e) =>
                      handleChange("mobile", e.target.value)
                    }
                    className={inputStyle(isMobileValid, formData.mobile)}
                  />
                </div>

                <div className="space-y-2">
                  <Label>Address</Label>
                  <Input
                    value={formData.address}
                    onChange={(e) =>
                      handleChange("address", e.target.value)
                    }
                  />
                </div>
              </>
            )}

            <div className="space-y-2">
              <Label>Email</Label>
              <Input
                type="email"
                placeholder="example@gmail.com"
                value={formData.email}
                onChange={(e) =>
                  handleChange("email", e.target.value)
                }
                className={inputStyle(isEmailValid, formData.email)}
              />
            </div>

            <div className="space-y-2">
              <Label>Password</Label>
              <Input
                type="password"
                placeholder="Minimum 8 characters"
                value={formData.password}
                onChange={(e) =>
                  handleChange("password", e.target.value)
                }
                className={inputStyle(isPasswordValid, formData.password)}
              />
            </div>

            <Button
              type="submit"
              disabled={!canSubmit}
              className="w-full gap-2 disabled:opacity-50"
            >
              {isRegistering ? "Create Account" : "Sign In"}
              <ArrowRight className="h-4 w-4" />
            </Button>

            {/* Switch Login/Register */}
            <div className="text-center pt-4 border-t">
              <p className="text-sm">

                {isRegistering
                  ? "Already have an account?"
                  : "Don't have an account?"}

                <button
                  type="button"
                  onClick={toggleMode}
                  className="text-primary ml-1 font-medium"
                >
                  {isRegistering ? "Sign In" : "Register"}
                </button>

              </p>
            </div>

          </form>

          <p className="text-center text-xs mt-6">
            <Link to="/" className="hover:text-primary">
              ← Back to Home
            </Link>
          </p>

        </div>
      </div>
    </div>
  );
};

export default UserLogin;