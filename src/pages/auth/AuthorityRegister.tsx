import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Shield, User, Lock, Mail, Phone, ArrowRight, CheckCircle, XCircle } from "lucide-react";
import Header from "@/components/layout/Header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import axios from "axios";
import { getApiBase } from "@/lib/apiBase";

const API = getApiBase();

const authorityCategories = [
  "Land Registration Officer",
  "Sub Registrar",
  "District Land Officer",
  "Survey Department Officer",
  "Revenue Inspector"
];

const AuthorityRegister = () => {
  const navigate = useNavigate();
  const [formData, setFormData] = useState({
    fullName: "",
    email: "",
    mobile: "",
    category: "",
    authorityId: "",
    password: "",
    confirmPassword: "",
  });

  const [message, setMessage] = useState<{ text: string, type: 'error' | 'success' } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);

    // Basic Validation
    if (!formData.fullName || !formData.email || !formData.mobile || !formData.category || !formData.authorityId || !formData.password || !formData.confirmPassword) {
      setMessage({ text: "Please fill all fields", type: "error" });
      return;
    }

    // Email validation
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailPattern.test(formData.email)) {
      setMessage({ text: "Please enter a valid email address", type: "error" });
      return;
    }

    // Mobile validation (10 digits)
    const mobilePattern = /^\d{10}$/;
    if (!mobilePattern.test(formData.mobile)) {
      setMessage({ text: "Mobile number must contain 10 digits", type: "error" });
      return;
    }

    // Password matching validation
    if (formData.password !== formData.confirmPassword) {
      setMessage({ text: "Passwords do not match", type: "error" });
      return;
    }

    try {
      const payload = {
        full_name: formData.fullName,
        email: formData.email,
        mobile: formData.mobile,
        authority_category: formData.category,
        authority_number: formData.authorityId,
        password: formData.password,
        confirm_password: formData.confirmPassword
      };
      
      const res = await axios.post(`${API}/api/authority/register`, payload);
      
      if (res.data.Success) {
        setMessage({ text: res.data.Success || "Registration Successful", type: "success" });
        setTimeout(() => {
          navigate("/login/authority");
        }, 1500);
      } else if (res.data.Failure) {
        setMessage({ text: res.data.Failure, type: "error" });
      }
    } catch (err: any) {
      if (err.response && err.response.data && err.response.data.Failure) {
        setMessage({ text: err.response.data.Failure, type: "error" });
      } else {
        setMessage({ text: "Server Error. Please try again.", type: "error" });
      }
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <Header showAuth={false} />
      
      <div className="pt-20 pb-12 px-4">
        <div className="max-w-xl mx-auto">
          <div className="text-center mb-8">
            <div className="h-16 w-16 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-4">
              <Shield className="h-8 w-8 text-primary" />
            </div>
            <h1 className="text-2xl font-bold text-foreground mb-2">
              Authority Registration
            </h1>
            <p className="text-sm text-muted-foreground">
              Register to access the government officials portal
            </p>
          </div>

          <form onSubmit={handleSubmit} className="glass-card p-6 space-y-4">
            
            {message && (
              <div className={`p-3 rounded-lg flex items-center gap-2 text-sm ${message.type === 'error' ? 'bg-destructive/10 text-destructive border border-destructive/20' : 'bg-green-500/10 text-green-600 border border-green-500/20'}`}>
                {message.type === 'error' ? <XCircle className="h-4 w-4" /> : <CheckCircle className="h-4 w-4" />}
                {message.text}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="fullName">Full Name</Label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="fullName"
                    placeholder="Enter full name"
                    value={formData.fullName}
                    onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                    className="bg-secondary border-border pl-10"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="email">Email Address</Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="email"
                    type="email"
                    placeholder="Enter email address"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    className="bg-secondary border-border pl-10"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="mobile">Mobile Number</Label>
                <div className="relative">
                  <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="mobile"
                    placeholder="Enter 10 digit mobile number"
                    maxLength={10}
                    value={formData.mobile}
                    onChange={(e) => {
                      const val = e.target.value.replace(/\D/g, '');
                      setFormData({ ...formData, mobile: val });
                    }}
                    className="bg-secondary border-border pl-10"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="authorityId">Authority Number</Label>
                <div className="relative">
                  <Shield className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="authorityId"
                    placeholder="e.g. AUTH1001"
                    value={formData.authorityId}
                    onChange={(e) => setFormData({ ...formData, authorityId: e.target.value })}
                    className="bg-secondary border-border pl-10"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2 pt-2">
              <Label htmlFor="category">Authority Category</Label>
              <select
                id="category"
                value={formData.category}
                onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                className="flex h-10 w-full rounded-md border border-border bg-secondary px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <option value="">Select Category</option>
                {authorityCategories.map((category, index) => (
                  <option key={index} value={category}>{category}</option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="password"
                    type="password"
                    placeholder="••••••••"
                    value={formData.password}
                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                    className="bg-secondary border-border pl-10"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="confirmPassword">Confirm Password</Label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="confirmPassword"
                    type="password"
                    placeholder="••••••••"
                    value={formData.confirmPassword}
                    onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
                    className="bg-secondary border-border pl-10"
                  />
                </div>
              </div>
            </div>

            <Button type="submit" className="w-full gap-2 mt-4">
              Register Authority
              <ArrowRight className="h-4 w-4" />
            </Button>
            
          </form>

          <p className="text-center text-sm text-muted-foreground mt-6">
            Already registered?{" "}
            <Link to="/login/authority" className="text-primary hover:underline font-medium">
              Login here
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
};

export default AuthorityRegister;
