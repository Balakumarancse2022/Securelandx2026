import { useState, useEffect, useMemo } from "react";
import { Map, FileText, Clock, Calendar, CheckCircle, ChevronDown, ChevronUp, Copy, Clock3, QrCode } from "lucide-react";
import DashboardLayout from "@/components/layout/DashboardLayout";
import BackButton from "@/components/BackButton";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Calendar as UICalendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import axios from "axios";
import QRCode from "react-qr-code";
import { useNavigate } from "react-router-dom";
import { getApiBase } from "@/lib/apiBase";
import { userNavItems } from "./userNav";

const navItems = userNavItems;

/** Prefer Flask `{ message }` body on 4xx/5xx so we don't only show Axios generic text. */
function axiosBackendMessage(err: unknown): string {
  if (!axios.isAxiosError(err) || err.response?.data == null) return "";
  const d = err.response.data;
  if (typeof d === "object" && d !== null && "message" in d && typeof (d as { message: unknown }).message === "string") {
    return String((d as { message: string }).message).trim();
  }
  if (typeof d === "string") return d.trim();
  return "";
}

const HERO_IMAGES = [
  "https://images.unsplash.com/photo-1500382017468-9049fed747ef?auto=format&fit=crop&w=900&q=65",
  "https://images.unsplash.com/photo-1501706353309-8e1d37e7e0a0?auto=format&fit=crop&w=900&q=65",
  "https://images.unsplash.com/photo-1625246333195-78d9c38ad449?auto=format&fit=crop&w=900&q=65",
  "https://images.unsplash.com/photo-1560518883-ce09059eeffa?auto=format&fit=crop&w=900&q=65",
];

const DATE_12H_REGEX = /^(0[1-9]|[12][0-9]|3[01])\/(0[1-9]|1[0-2])\/\d{4}\s(0[1-9]|1[0-2]):[0-5][0-9]\s(AM|PM)$/i;

/** Avoid float noise (e.g. 0.040000000000000924) in acre displays. */
const formatAcresLabel = (v: unknown) => {
  if (v == null || v === "") return "";
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  return String(Number(n.toPrecision(12)));
};

const to12h = (d: Date) => {
  const day = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const year = d.getFullYear();
  const hh = d.getHours();
  const hour12 = hh % 12 || 12;
  const min = String(d.getMinutes()).padStart(2, "0");
  const ampm = hh >= 12 ? "PM" : "AM";
  return `${day}/${month}/${year} ${String(hour12).padStart(2, "0")}:${min} ${ampm}`;
};

type TimePick = {
  hour: string;
  minute: string;
  period: "AM" | "PM";
};
type DatePick = {
  day: string;
  month: string;
  year: string;
};

const CLOCK_HOURS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0"));
const CLOCK_MINUTES = ["00", "15", "30", "45"];

const formatDateAndTime12h = (dateValue: DatePick, time: TimePick) => {
  if (!dateValue?.day || !dateValue?.month || !dateValue?.year || !time.hour || !time.minute || !time.period) return "";
  return `${dateValue.day}/${dateValue.month}/${dateValue.year} ${time.hour}:${time.minute} ${time.period}`;
};

const datePickToDate = (value: DatePick) => {
  if (!value.day || !value.month || !value.year) return undefined;
  return new Date(Number(value.year), Number(value.month) - 1, Number(value.day));
};

const dateToDatePick = (d?: Date): DatePick => {
  if (!d) return { day: "", month: "", year: "" };
  return {
    day: String(d.getDate()).padStart(2, "0"),
    month: String(d.getMonth() + 1).padStart(2, "0"),
    year: String(d.getFullYear()),
  };
};

const datePickLabel = (value: DatePick) => {
  if (!value.day || !value.month || !value.year) return "Select date";
  return `${value.day}/${value.month}/${value.year}`;
};

function TimeSimplePicker({
  value,
  onChange,
  onCloseRequest,
}: {
  value: TimePick;
  onChange: (next: TimePick) => void;
  /** Call when minute or AM/PM changes so the popover can auto-close without closing on hour-only. */
  onCloseRequest?: () => void;
}) {
  return (
    <div className="grid grid-cols-3 gap-2">
      <select
        value={value.hour}
        onChange={(e) => onChange({ ...value, hour: e.target.value })}
        className="px-2 py-2 rounded-md bg-gray-800 border border-gray-700 text-xs text-gray-100"
      >
        <option value="">Hour</option>
        {CLOCK_HOURS.map((h) => (
          <option key={h} value={h}>{h}</option>
        ))}
      </select>
      <select
        value={value.minute}
        onChange={(e) => {
          onChange({ ...value, minute: e.target.value });
          onCloseRequest?.();
        }}
        className="px-2 py-2 rounded-md bg-gray-800 border border-gray-700 text-xs text-gray-100"
      >
        {CLOCK_MINUTES.map((m) => (
          <option key={m} value={m}>{m}</option>
        ))}
      </select>
      <select
        value={value.period}
        onChange={(e) => {
          onChange({ ...value, period: e.target.value as "AM" | "PM" });
          onCloseRequest?.();
        }}
        className="px-2 py-2 rounded-md bg-gray-800 border border-gray-700 text-xs text-gray-100"
      >
        <option value="AM">AM</option>
        <option value="PM">PM</option>
      </select>
    </div>
  );
}

function DateTimePickerField({
  label,
  dateValue,
  timeValue,
  onDateChange,
  onTimeChange,
}: {
  label: string;
  dateValue: DatePick;
  timeValue: TimePick;
  onDateChange: (next: DatePick) => void;
  onTimeChange: (next: TimePick) => void;
}) {
  const [dateOpen, setDateOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);

  const disableTodayAndPast = (date: Date) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    return d <= today; // block current day and past
  };

  return (
    <div className="space-y-2 rounded-lg border border-gray-800 bg-gray-950/40 p-3">
      <Label className="text-xs text-gray-400">{label}</Label>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <Popover open={dateOpen} onOpenChange={setDateOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="w-full rounded-md border border-gray-700 bg-gray-800 px-3 py-2 text-left text-sm text-gray-100 hover:border-primary/50 transition"
            >
              <span className="inline-flex items-center gap-2">
                <Calendar className="w-4 h-4 text-primary" />
                {datePickLabel(dateValue)}
              </span>
            </button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0 bg-gray-900 border-gray-700 text-white" align="start">
            <UICalendar
              mode="single"
              selected={datePickToDate(dateValue)}
              onSelect={(d) => {
                if (d) {
                  onDateChange(dateToDatePick(d));
                  setDateOpen(false);
                }
              }}
              disabled={disableTodayAndPast}
              className="rounded-md"
            />
          </PopoverContent>
        </Popover>

        <Popover open={timeOpen} onOpenChange={setTimeOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="w-full rounded-md border border-gray-700 bg-gray-800 px-3 py-2 text-left text-sm text-gray-100 hover:border-primary/50 transition"
            >
              <span className="inline-flex items-center gap-2">
                <Clock3 className="w-4 h-4 text-primary" />
                {timeValue.hour
                  ? `${timeValue.hour}:${timeValue.minute} ${timeValue.period}`
                  : "Select time"}
              </span>
            </button>
          </PopoverTrigger>
          <PopoverContent className="w-72 bg-gray-900 border-gray-700 text-white" align="start">
            <TimeSimplePicker
              value={timeValue}
              onChange={onTimeChange}
              onCloseRequest={() => setTimeOpen(false)}
            />
          </PopoverContent>
        </Popover>
      </div>
    </div>
  );
}

function LandRecordBlock({ record }: { record: Record<string, string> | null | undefined }) {
  const [open, setOpen] = useState(false);
  if (!record || Object.keys(record).length === 0) return null;
  const entries = Object.entries(record);
  return (
    <div className="mt-2 border border-gray-700 rounded-lg bg-gray-950/80">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-3 py-2 text-xs text-gray-400 hover:text-primary"
      >
        <span>Land record fields</span>
        {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
      </button>
      {open && (
        <div className="max-h-48 overflow-y-auto px-3 pb-3 space-y-1 border-t border-gray-800">
          {entries.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-2 text-[11px] border-b border-gray-800/80 pb-1">
              <span className="text-gray-500 shrink-0">{k}</span>
              <span className="text-gray-200 text-right">{String(v ?? "—")}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const parseListingPrice = (p: unknown) => {
  const n = Number(String(p ?? "").replace(/[^\d.]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

/** Buyer Live lands card QR — same field names as ledger verify; status phrase accepted by backend. */
function buildLiveLandQrPayload(land: Record<string, unknown>) {
  return JSON.stringify({
    LandID: String(land.land_id ?? "").trim(),
    SurveyNo: String(land.survey_no ?? "").trim(),
    PattaNo: String(land.patta_no ?? "").trim(),
    Owner: String(land.owner_name ?? "").trim(),
    District: String(land.district ?? "").trim(),
    Village: String(land.village ?? "").trim(),
    Status: "VERIFIED BY SECURELANDX",
  });
}

const UserLands = () => {
  const navigate = useNavigate();
  const API = getApiBase();
  const buyerName = localStorage.getItem("userName") || "Buyer";
  const [lands, setLands] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [searchText, setSearchText] = useState("");
  const [district, setDistrict] = useState<string>("all");
  const [landType, setLandType] = useState<string>("all");
  const [priceBand, setPriceBand] = useState<string>("all");

  const [selectedLand, setSelectedLand] = useState<any>(null);
  const [dates, setDates] = useState<{
    date1: DatePick;
    date2: DatePick;
    date3: DatePick;
  }>({
    date1: { day: "", month: "", year: "" },
    date2: { day: "", month: "", year: "" },
    date3: { day: "", month: "", year: "" },
  });
  const [times, setTimes] = useState<{
    time1: TimePick;
    time2: TimePick;
    time3: TimePick;
  }>({
    time1: { hour: "", minute: "00", period: "AM" },
    time2: { hour: "", minute: "00", period: "AM" },
    time3: { hour: "", minute: "00", period: "AM" },
  });
  const [requestedAcres, setRequestedAcres] = useState("");
  const [visitRequested, setVisitRequested] = useState<string[]>([]);
  const [dateError, setDateError] = useState("");

  const [successOpen, setSuccessOpen] = useState(false);
  const [successPayload, setSuccessPayload] = useState<{
    track_id: string;
    req_id: string;
    land_record: Record<string, string>;
  } | null>(null);
  const [qrModalLand, setQrModalLand] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    let cancelled = false;
    const fetchLiveLands = async () => {
      setFetchError(null);
      setLoading(true);
      try {
        const res = await axios.get(`${API}/buyer/all-live-lands`);
        if (cancelled) return;
        if (res.data.status === "success") {
          setLands(Array.isArray(res.data.data) ? res.data.data : []);
        } else {
          setFetchError(res.data.message || "Could not load lands.");
          setLands([]);
        }
      } catch (err: unknown) {
        console.error("Fetch lands err:", err);
        if (cancelled) return;
        const ax = err as { code?: string; message?: string; response?: { data?: { message?: string } } };
        const msg = String(ax?.message || "");
        const code = String(ax?.code || "");
        const net =
          code === "ECONNREFUSED" ||
          code === "ERR_NETWORK" ||
          code === "ETIMEDOUT" ||
          msg.includes("Network Error") ||
          msg.includes("Failed to fetch") ||
          msg.includes("NetworkError");
        const backendHint =
          import.meta.env.DEV
            ? "Start the Flask app (port 5000), e.g. run `python app.py` from the `backend` folder, then click Retry."
            : `Ensure the API is reachable at ${API} (port 5000) or set VITE_API_URL in .env.`;
        const serverDetail = axiosBackendMessage(err);
        setFetchError(
          net
            ? `Cannot connect to the server. ${backendHint}`
            : serverDetail || String(ax?.message || "Failed to load lands."),
        );
        setLands([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    fetchLiveLands();
    return () => {
      cancelled = true;
    };
  }, [API]);

  const districts = useMemo(() => {
    const s = new Set<string>();
    lands.forEach((l) => {
      if (l?.district != null && String(l.district).trim()) s.add(String(l.district).trim());
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [lands]);

  const landTypes = useMemo(() => {
    const s = new Set<string>();
    lands.forEach((l) => {
      if (l?.land_type != null && String(l.land_type).trim()) s.add(String(l.land_type).trim());
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [lands]);

  const filteredLands = useMemo(() => {
    return lands.filter((land) => {
      const listingSt = String(land?.status ?? "").trim().toLowerCase();
      if (listingSt === "transferred" || listingSt === "sold" || listingSt === "closed") return false;
      const q = searchText.trim().toLowerCase();
      if (q) {
        const blob = `${land.land_id} ${land.village} ${land.district} ${land.survey_no} ${land.owner_name} ${land.land_type}`
          .toLowerCase();
        if (!blob.includes(q)) return false;
      }
      if (district !== "all" && String(land.district) !== district) return false;
      if (landType !== "all" && String(land.land_type) !== landType) return false;
      const price = parseListingPrice(land.market_price);
      if (priceBand === "under25" && price >= 2_500_000) return false;
      if (priceBand === "25-50" && (price < 2_500_000 || price >= 5_000_000)) return false;
      if (priceBand === "50-100" && (price < 5_000_000 || price >= 10_000_000)) return false;
      if (priceBand === "above1cr" && price < 10_000_000) return false;
      return true;
    });
  }, [lands, searchText, district, landType, priceBand]);

  const handleRequestVisit = async (land: any) => {
    if (!requestedAcres) {
      alert("Please specify the acreage you wish to buy.");
      return;
    }
    const reqAc = Number(requestedAcres || 0);
    const maxAc = Number(land?.max_request_acres ?? land?.area ?? 0);
    if (!Number.isFinite(reqAc) || reqAc <= 0) {
      alert("Requested acres must be greater than 0.");
      return;
    }
    if (Number.isFinite(maxAc) && maxAc > 0 && reqAc > maxAc) {
      alert(`Requested acres cannot exceed available acres (${maxAc}).`);
      return;
    }
    const allDates = [
      formatDateAndTime12h(dates.date1, times.time1),
      formatDateAndTime12h(dates.date2, times.time2),
      formatDateAndTime12h(dates.date3, times.time3),
    ];
    if (!allDates[0] || !allDates[1] || !allDates[2]) {
      alert("Please provide 3 preferred date/time values using calendar + clock.");
      return;
    }
    const invalid = allDates.some((d) => !DATE_12H_REGEX.test(d));
    if (invalid) {
      setDateError("Use this 12-hour format: DD/MM/YYYY hh:mm AM/PM");
      return;
    }
    setDateError("");

    const buyerName = localStorage.getItem("userName") || "Buyer";

    try {
      const res = await axios.post(`${API}/buyer/buy-request`, {
        land_id: land.land_id,
        buyer_name: buyerName,
        owner_name: land.owner_name,
        requested_acres: requestedAcres,
        date1: allDates[0],
        date2: allDates[1],
        date3: allDates[2],
        survey_no: land.survey_no,
      });

      if (res.data.status === "success") {
        setVisitRequested((prev) => [...prev, land.land_id]);
        setSelectedLand(null);
        setDates({
          date1: { day: "", month: "", year: "" },
          date2: { day: "", month: "", year: "" },
          date3: { day: "", month: "", year: "" },
        });
        setTimes({
          time1: { hour: "", minute: "00", period: "AM" },
          time2: { hour: "", minute: "00", period: "AM" },
          time3: { hour: "", minute: "00", period: "AM" },
        });
        setRequestedAcres("");
        setSuccessPayload({
          track_id: res.data.track_id,
          req_id: res.data.req_id,
          land_record: res.data.land_record || {},
        });
        setSuccessOpen(true);
      } else {
        alert("Failed to send request: " + res.data.message);
      }
    } catch (err: any) {
      console.error(err);
      const msg = err?.response?.data?.message;
      alert(typeof msg === "string" && msg ? msg : "Error sending buy request.");
    }
  };

  const heroSrc = (land: any, index: number) =>
    (land.image_url && String(land.image_url).trim()) || HERO_IMAGES[index % HERO_IMAGES.length];

  return (
    <DashboardLayout
      title="Live lands"
      subtitle="Owner-listed properties — filter by place, type, and price."
      navItems={navItems}
      role="user"
    >
      <BackButton to="/user/dashboard" />
      {fetchError && (
        <div className="mb-4 rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-3 text-sm text-red-100">
          <p className="font-medium">Live lands could not be loaded</p>
          <p className="text-xs text-red-200/90 mt-1">{fetchError}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-3 border-red-400/50 text-red-100"
            onClick={() => {
              setFetchError(null);
              setLoading(true);
              void axios.get(`${API}/buyer/all-live-lands`).then(
                (res) => {
                  if (res.data.status === "success") {
                    setLands(Array.isArray(res.data.data) ? res.data.data : []);
                    setFetchError(null);
                  } else {
                    setFetchError(res.data.message || "Could not load lands.");
                  }
                },
                (err: unknown) => {
                  const ax = err as { message?: string };
                  setFetchError(ax?.message || "Retry failed.");
                }
              ).finally(() => setLoading(false));
            }}
          >
            Retry
          </Button>
        </div>
      )}
      <div className="glass-card p-4 mb-6 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <Input
            placeholder="Search village, district, survey, land ID, owner…"
            className="max-w-md bg-secondary"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
          <select
            value={district}
            onChange={(e) => setDistrict(e.target.value)}
            className="px-3 py-2 bg-secondary border border-border rounded-md text-sm min-w-[140px]"
          >
            <option value="all">All districts</option>
            {districts.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <select
            value={landType}
            onChange={(e) => setLandType(e.target.value)}
            className="px-3 py-2 bg-secondary border border-border rounded-md text-sm min-w-[140px]"
          >
            <option value="all">All land types</option>
            {landTypes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <select
            value={priceBand}
            onChange={(e) => setPriceBand(e.target.value)}
            className="px-3 py-2 bg-secondary border border-border rounded-md text-sm min-w-[160px]"
          >
            <option value="all">All prices</option>
            <option value="under25">Under ₹25 Lakhs</option>
            <option value="25-50">₹25–50 Lakhs</option>
            <option value="50-100">₹50 L–₹1 Cr</option>
            <option value="above1cr">Above ₹1 Crore</option>
          </select>
        </div>
      </div>

      <Dialog open={successOpen} onOpenChange={setSuccessOpen}>
        <DialogContent className="bg-gray-900 border border-gray-800 text-white max-w-lg">
          <DialogHeader>
            <DialogTitle>Request sent to owner</DialogTitle>
          </DialogHeader>
          {successPayload && (
            <div className="space-y-4 py-2">
              <p className="text-sm text-gray-400">
                Your buy request was submitted. The land owner will see it in their portal immediately. Save your tracking ID.
              </p>
              <div className="bg-gray-950 border border-green-500/30 rounded-lg p-4 space-y-2">
                <p className="text-xs text-gray-500">Tracking ID</p>
                <p className="font-mono text-lg text-green-400 font-bold">{successPayload.track_id}</p>
                <p className="text-xs text-gray-500">Request ID</p>
                <p className="font-mono text-sm text-blue-300">{successPayload.req_id}</p>
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full border-gray-600"
                  onClick={() => {
                    navigator.clipboard.writeText(successPayload.track_id);
                    alert("Tracking ID copied");
                  }}
                >
                  <Copy className="w-4 h-4 mr-2" /> Copy tracking ID
                </Button>
              </div>
              <LandRecordBlock record={successPayload.land_record} />
              <div className="flex flex-col sm:flex-row gap-2">
                <Button
                  className="flex-1 bg-green-600 hover:bg-green-700"
                  onClick={() => {
                    setSuccessOpen(false);
                    navigate(`/user/tracking?track=${encodeURIComponent(successPayload.track_id)}`);
                  }}
                >
                  <Clock className="w-4 h-4 mr-2" /> Track status
                </Button>
                <Button
                  variant="outline"
                  className="flex-1 border-gray-600"
                  onClick={() => {
                    setSuccessOpen(false);
                    navigate("/user/requests");
                  }}
                >
                  <FileText className="w-4 h-4 mr-2" /> My requests
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {loading ? (
        <div className="flex justify-center p-20">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-primary"></div>
        </div>
      ) : filteredLands.length === 0 ? (
        <div className="text-center p-20 bg-gray-900 border border-gray-800 rounded-xl space-y-2">
          <p className="text-gray-400">
            {lands.length === 0
              ? "No active lands available for sale at the moment."
              : "No lands match your filters. Try clearing search or price band."}
          </p>
          {!fetchError && (
            <p className="text-xs text-gray-500 max-w-md mx-auto">
              Owners list properties after subdivision approval. If you just started the app, add a live land from the owner portal or check backend data.
            </p>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredLands.map((land, idx) => (
            <div key={land.land_id} className="glass-card overflow-hidden glow-effect relative">
              <div className="h-44 bg-gray-800 relative w-full border-b border-gray-700 overflow-hidden">
                <img
                  src={heroSrc(land, idx)}
                  alt=""
                  className="absolute inset-0 w-full h-full object-cover opacity-90"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-gray-950/90 to-transparent" />
                <div className="absolute bottom-2 right-2 z-20 flex flex-wrap gap-2 justify-end">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="h-8 text-xs bg-gray-900/90 border-gray-600 text-gray-100"
                    onClick={(e) => {
                      e.stopPropagation();
                      void navigator.clipboard.writeText(land.land_id);
                    }}
                  >
                    <Copy className="h-3.5 w-3.5 mr-1" />
                    Copy ID
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="h-8 text-xs bg-gray-900/90 border-green-500/40 text-green-300"
                    onClick={(e) => {
                      e.stopPropagation();
                      setQrModalLand(land as Record<string, unknown>);
                    }}
                  >
                    <QrCode className="h-3.5 w-3.5 mr-1" />
                    QR verify
                  </Button>
                </div>
              </div>

              <div className="p-4 space-y-3 pt-4">
                <div className="flex items-center justify-between mb-1">
                  <span className="font-mono text-sm text-primary font-bold">{land.land_id}</span>
                  <div className="flex items-center gap-1 text-xs text-primary font-semibold bg-primary/10 px-2 py-0.5 rounded">
                    <CheckCircle className="h-3.5 w-3.5" /> SecureLandX Live
                  </div>
                </div>

                <div className="flex justify-between items-center pb-2 border-b border-gray-800">
                  <span className="text-xl font-bold text-green-400">₹{land.market_price}</span>
                  <div className="text-right text-xs">
                    <span className="block text-sm font-medium text-gray-200">Listing: {land.area} Ac</span>
                    {land.survey_remaining_acres != null && land.survey_remaining_acres !== "" && (
                      <span className="block text-emerald-400/90 mt-0.5">
                        Survey remaining (CRT −): {formatAcresLabel(land.survey_remaining_acres)} Ac
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex justify-between items-center text-sm">
                  <span className="text-muted-foreground">Survey</span>
                  <span className="font-medium text-foreground font-mono text-xs">{land.survey_no || "—"}</span>
                </div>

                <div className="flex justify-between items-center text-sm">
                  <span className="text-muted-foreground">Village / Dist</span>
                  <span className="font-medium text-foreground">
                    {land.village}, {land.district}
                  </span>
                </div>

                <div className="flex justify-between items-center text-sm">
                  <span className="text-muted-foreground">Type</span>
                  <span className="font-medium text-foreground">{land.land_type}</span>
                </div>

                <div className="flex justify-between items-center text-sm bg-gray-800/50 p-2 rounded">
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded-full bg-gradient-to-r from-blue-500 to-indigo-500" />
                    <span className="text-xs text-muted-foreground">Owner</span>
                  </div>
                  <span className="font-semibold text-gray-200">{land.owner_name}</span>
                </div>

                <LandRecordBlock record={land.land_record} />
              </div>

              <div className="p-4 pt-0">
                <Dialog>
                  <DialogTrigger asChild>
                    <Button
                      className="w-full bg-green-600 hover:bg-green-700 text-white font-medium"
                      disabled={visitRequested.includes(land.land_id)}
                      onClick={() => setSelectedLand(land)}
                    >
                      {visitRequested.includes(land.land_id) ? "Buy Request Sent" : "Send Buy Request"}
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="bg-gray-900 border border-gray-800 text-white max-h-[90vh] overflow-y-auto">
                    <DialogHeader>
                      <DialogTitle>Buy Request</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-4 py-4">
                      <div className="bg-blue-500/10 border border-blue-500/20 text-blue-400 rounded-lg p-4 text-sm">
                        Provide <strong>requested area</strong> and <strong>3 preferred dates</strong>. After submit you get a{" "}
                        <strong>tracking ID</strong>; the owner sees the request in their portal immediately.
                      </div>
                      <div className="rounded-lg border border-gray-700 bg-gray-950/70 p-3 text-xs text-gray-300">
                        Date format (mandatory): <span className="font-semibold text-primary">DD/MM/YYYY hh:mm AM/PM</span>
                        <br />
                        Example: <span className="font-mono">05/04/2026 09:30 AM</span>
                      </div>

                      <div className="space-y-3 mt-4">
                        <div className="rounded-lg border border-emerald-500/20 bg-emerald-950/30 px-3 py-2 text-[11px] text-emerald-200/90">
                          Max request: <strong>{selectedLand?.max_request_acres ?? selectedLand?.area ?? "—"}</strong> Ac (listing size). Requesting more shows an error.
                          {selectedLand?.survey_remaining_acres != null && selectedLand?.survey_remaining_acres !== "" && (
                            <span className="block mt-1 text-gray-400">
                              Survey remaining after splits:{" "}
                              <strong className="text-emerald-300">
                                {formatAcresLabel(selectedLand.survey_remaining_acres)}
                              </strong>{" "}
                              Ac
                            </span>
                          )}
                        </div>
                        <div className="space-y-1 mb-2">
                          <Label className="text-xs text-gray-400">Target Acres</Label>
                          <Input
                            type="number"
                            placeholder={`Max ${selectedLand?.max_request_acres ?? selectedLand?.area ?? ""} Ac`}
                            value={requestedAcres}
                            onChange={(e) => setRequestedAcres(e.target.value)}
                            className="bg-gray-800"
                          />
                        </div>
                        <DateTimePickerField
                          label="Option 1 Date & Time"
                          dateValue={dates.date1}
                          timeValue={times.time1}
                          onDateChange={(next) => {
                            setDates({ ...dates, date1: next });
                            setDateError("");
                          }}
                          onTimeChange={(next) => {
                            setTimes((prev) => ({ ...prev, time1: next }));
                            setDateError("");
                          }}
                        />
                        <DateTimePickerField
                          label="Option 2 Date & Time"
                          dateValue={dates.date2}
                          timeValue={times.time2}
                          onDateChange={(next) => {
                            setDates({ ...dates, date2: next });
                            setDateError("");
                          }}
                          onTimeChange={(next) => {
                            setTimes((prev) => ({ ...prev, time2: next }));
                            setDateError("");
                          }}
                        />
                        <DateTimePickerField
                          label="Option 3 Date & Time"
                          dateValue={dates.date3}
                          timeValue={times.time3}
                          onDateChange={(next) => {
                            setDates({ ...dates, date3: next });
                            setDateError("");
                          }}
                          onTimeChange={(next) => {
                            setTimes((prev) => ({ ...prev, time3: next }));
                            setDateError("");
                          }}
                        />
                        {dateError && (
                          <p className="text-xs text-red-400">{dateError}</p>
                        )}
                      </div>

                      <Button className="w-full bg-green-600 hover:bg-green-700 mt-4" onClick={() => handleRequestVisit(selectedLand)}>
                        <Calendar className="h-4 w-4 mr-2" />
                        Submit request
                      </Button>
                    </div>
                  </DialogContent>
                </Dialog>
                <Button
                  variant="outline"
                  className="w-full mt-2 border-gray-600 text-gray-300"
                  onClick={() => navigate("/user/tracking")}
                >
                  <Clock className="w-4 h-4 mr-2" /> Track status
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={!!qrModalLand} onOpenChange={(open) => !open && setQrModalLand(null)}>
        <DialogContent className="bg-gray-900 border border-green-500/30 text-white max-w-sm">
          {qrModalLand ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-left">
                  <QrCode className="h-5 w-5 text-green-400 shrink-0" />
                  SecureLandX
                </DialogTitle>
              </DialogHeader>
              <div className="flex justify-center py-2">
                <div className="rounded-xl bg-white p-4 shadow-lg">
                  <QRCode value={buildLiveLandQrPayload(qrModalLand)} size={220} />
                </div>
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
};

export default UserLands;
