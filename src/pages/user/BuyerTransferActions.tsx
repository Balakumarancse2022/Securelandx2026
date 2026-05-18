import { useState, useCallback } from "react";
import axios from "axios";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";

const DATE_12H_REGEX = /^(0[1-9]|[12][0-9]|3[01])\/(0[1-9]|1[0-2])\/\d{4}\s(0[1-9]|1[0-2]):[0-5][0-9]\s(AM|PM)$/i;

const FORMAT_HINT = "DD/MM/YYYY hh:mm AM/PM";

type Props = {
  req: { req_id: string; status: string };
  buyerName: string;
  apiBase: string;
  onUpdated: () => void | Promise<void>;
};

type Kind = "scale" | "registration";

export type SlotParts = { iso: string; hour: string; minute: string; ampm: "AM" | "PM" };

function todayIsoLocal(): string {
  const t = new Date();
  const y = t.getFullYear();
  const m = String(t.getMonth() + 1).padStart(2, "0");
  const d = String(t.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function defaultSlot(): SlotParts {
  return { iso: todayIsoLocal(), hour: "9", minute: "00", ampm: "AM" };
}

/** Backend expects e.g. 02/04/2026 09:30 AM */
export function composeSlot12h(p: SlotParts): string {
  const iso = String(p.iso || "").trim();
  if (!iso) return "";
  const parts = iso.split("-").map((x) => parseInt(x, 10));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return "";
  const [y, mo, d] = parts;
  const dd = String(d).padStart(2, "0");
  const mmDate = String(mo).padStart(2, "0");
  const yyyy = String(y);
  const h = parseInt(String(p.hour), 10);
  if (!Number.isFinite(h) || h < 1 || h > 12) return "";
  const hh = String(h).padStart(2, "0");
  const minNum = parseInt(String(p.minute ?? "0"), 10);
  if (!Number.isFinite(minNum) || minNum < 0 || minNum > 59) return "";
  const minStr = String(minNum).padStart(2, "0");
  const ap = p.ampm === "PM" ? "PM" : "AM";
  return `${dd}/${mmDate}/${yyyy} ${hh}:${minStr} ${ap}`;
}

function StepDots({ step, total = 3 }: { step: number; total?: number }) {
  return (
    <div className="flex items-center justify-center gap-2 py-2" aria-hidden>
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={`h-2 rounded-full transition-all ${
            i + 1 === step ? "w-6 bg-primary" : i + 1 < step ? "w-2 bg-primary/60" : "w-2 bg-muted-foreground/30"
          }`}
        />
      ))}
    </div>
  );
}

function SlotDateTimePicker({
  value,
  onChange,
  accentClass,
  showMinutes,
}: {
  value: SlotParts;
  onChange: (next: SlotParts) => void;
  accentClass: string;
  /** Scale land: user picks Hrs + Min + AM/PM; registration keeps minutes at :00 in UI */
  showMinutes: boolean;
}) {
  const minuteOptions = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0"));

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label className={`text-xs ${accentClass}`}>Date (calendar)</Label>
        <Input
          type="date"
          value={value.iso}
          onChange={(e) => onChange({ ...value, iso: e.target.value })}
          className="bg-gray-900 border-gray-700 text-sm h-11 [color-scheme:dark]"
        />
      </div>
      <div className={`grid gap-3 ${showMinutes ? "grid-cols-3" : "grid-cols-2"}`}>
        <div className="space-y-1.5">
          <Label className={`text-xs ${accentClass}`}>Hrs</Label>
          <Select
            value={value.hour}
            onValueChange={(hour) => onChange({ ...value, hour })}
          >
            <SelectTrigger className="bg-gray-900 border-gray-700 h-11">
              <SelectValue placeholder="Hrs" />
            </SelectTrigger>
            <SelectContent className="max-h-[min(280px,50vh)]">
              {Array.from({ length: 12 }, (_, i) => {
                const h = String(i + 1);
                return (
                  <SelectItem key={h} value={h}>
                    {h}
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        </div>
        {showMinutes ? (
          <div className="space-y-1.5">
            <Label className={`text-xs ${accentClass}`}>Min</Label>
            <Select
              value={String(parseInt(value.minute || "0", 10)).padStart(2, "0")}
              onValueChange={(minute) => onChange({ ...value, minute })}
            >
              <SelectTrigger className="bg-gray-900 border-gray-700 h-11">
                <SelectValue placeholder="Min" />
              </SelectTrigger>
              <SelectContent className="max-h-[min(280px,50vh)]">
                {minuteOptions.map((m) => (
                  <SelectItem key={m} value={m}>
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        <div className="space-y-1.5">
          <Label className={`text-xs ${accentClass}`}>AM / PM</Label>
          <Select
            value={value.ampm}
            onValueChange={(ampm) => onChange({ ...value, ampm: ampm as "AM" | "PM" })}
          >
            <SelectTrigger className="bg-gray-900 border-gray-700 h-11">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="AM">AM</SelectItem>
              <SelectItem value="PM">PM</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <p className="text-[11px] text-gray-500">
        {showMinutes ? (
          <>
            Time uses <span className="font-mono text-gray-400">Hrs</span>, <span className="font-mono text-gray-400">Min</span>, and{" "}
            <span className="font-mono text-gray-400">AM/PM</span> (12-hour).
          </>
        ) : (
          <>
            Minutes fixed at <span className="font-mono text-gray-400">:00</span> — date, Hrs, and AM/PM.
          </>
        )}
      </p>
    </div>
  );
}

export default function BuyerTransferActions({ req, buyerName, apiBase, onUpdated }: Props) {
  const [scaleOpen, setScaleOpen] = useState(false);
  const [regOpen, setRegOpen] = useState(false);
  const [scaleStep, setScaleStep] = useState(1);
  const [regStep, setRegStep] = useState(1);
  const [scaleSlots, setScaleSlots] = useState<[SlotParts, SlotParts, SlotParts]>([
    defaultSlot(),
    defaultSlot(),
    defaultSlot(),
  ]);
  const [regSlots, setRegSlots] = useState<[SlotParts, SlotParts, SlotParts]>([
    defaultSlot(),
    defaultSlot(),
    defaultSlot(),
  ]);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);

  const validateComposed = (s: string) => {
    const t = String(s).trim();
    if (!t) return "Choose date and time for this step.";
    if (!DATE_12H_REGEX.test(t)) return `Invalid slot — expected ${FORMAT_HINT}`;
    return null;
  };

  const resetScale = useCallback(() => {
    setScaleStep(1);
    setScaleSlots([defaultSlot(), defaultSlot(), defaultSlot()]);
    setErr("");
  }, []);

  const resetReg = useCallback(() => {
    setRegStep(1);
    setRegSlots([defaultSlot(), defaultSlot(), defaultSlot()]);
    setErr("");
  }, []);

  const submitScale = async () => {
    const dates = scaleSlots.map((p) => composeSlot12h(p).trim());
    const bad = dates.map(validateComposed).find(Boolean);
    if (bad) {
      setErr(bad);
      return;
    }
    setErr("");
    setLoading(true);
    try {
      const res = await axios.post(`${apiBase}/buyer/scale-propose-dates`, {
        req_id: req.req_id,
        dates,
        actor: buyerName,
      });
      if (res.data.status === "success") {
        resetScale();
        setScaleOpen(false);
        await onUpdated();
      } else {
        setErr(res.data.message || "Failed");
      }
    } catch (e: unknown) {
      const ax = e as { response?: { data?: { message?: string } } };
      setErr(ax.response?.data?.message || "Request failed");
    } finally {
      setLoading(false);
    }
  };

  const submitReg = async () => {
    const dates = regSlots.map((p) => composeSlot12h(p).trim());
    const bad = dates.map(validateComposed).find(Boolean);
    if (bad) {
      setErr(bad);
      return;
    }
    setErr("");
    setLoading(true);
    try {
      const res = await axios.post(`${apiBase}/buyer/registration-propose-dates`, {
        req_id: req.req_id,
        dates,
        actor: buyerName,
      });
      if (res.data.status === "success") {
        resetReg();
        setRegOpen(false);
        await onUpdated();
      } else {
        setErr(res.data.message || "Failed");
      }
    } catch (e: unknown) {
      const ax = e as { response?: { data?: { message?: string } } };
      setErr(ax.response?.data?.message || "Request failed");
    } finally {
      setLoading(false);
    }
  };

  const nextScale = () => {
    const idx = scaleStep - 1;
    const cur = composeSlot12h(scaleSlots[idx]);
    const m = validateComposed(cur);
    if (m) {
      setErr(m);
      return;
    }
    setErr("");
    if (scaleStep < 3) setScaleStep((s) => s + 1);
    else void submitScale();
  };

  const nextReg = () => {
    const idx = regStep - 1;
    const cur = composeSlot12h(regSlots[idx]);
    const m = validateComposed(cur);
    if (m) {
      setErr(m);
      return;
    }
    setErr("");
    if (regStep < 3) setRegStep((s) => s + 1);
    else void submitReg();
  };

  const setScaleAt = (i: number, next: SlotParts) => {
    setScaleSlots((prev) => {
      const copy: [SlotParts, SlotParts, SlotParts] = [...prev];
      copy[i] = next;
      return copy;
    });
  };

  const setRegAt = (i: number, next: SlotParts) => {
    setRegSlots((prev) => {
      const copy: [SlotParts, SlotParts, SlotParts] = [...prev];
      copy[i] = next;
      return copy;
    });
  };

  const scalePicker = (step: number) => {
    const i = step - 1;
    return (
      <SlotDateTimePicker
        value={scaleSlots[i]}
        onChange={(next) => setScaleAt(i, next)}
        accentClass="text-amber-200/90"
        showMinutes
      />
    );
  };

  const regPicker = (step: number) => {
    const i = step - 1;
    return (
      <SlotDateTimePicker
        value={regSlots[i]}
        onChange={(next) => setRegAt(i, { ...next, minute: "00" })}
        accentClass="text-sky-200/90"
        showMinutes={false}
      />
    );
  };

  const dateProposalDialog = (kind: Kind) => {
    const isScale = kind === "scale";
    const open = isScale ? scaleOpen : regOpen;
    const setOpen = isScale ? setScaleOpen : setRegOpen;
    const step = isScale ? scaleStep : regStep;
    const setStep = isScale ? setScaleStep : setRegStep;
    const title = isScale ? "Scale verification — choose 3 slots" : "Registration — choose 3 slots";
    const desc = isScale
      ? "Pick date, Hrs, Min, and AM/PM for each slot. You may use the same calendar day with different times for options 1–3. Owner picks 2; authority locks 1."
      : "Calendar + Hrs + AM/PM; minutes stay :00. Same calendar day with different times is allowed.";
    const labels = ["First option", "Second option", "Third option"];
    const previewIdx = step - 1;
    const previewParts = isScale ? scaleSlots[previewIdx] : regSlots[previewIdx];
    const previewText = composeSlot12h(previewParts);

    return (
      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) {
            setErr("");
            if (isScale) resetScale();
            else resetReg();
          } else {
            setErr("");
            setStep(1);
          }
        }}
      >
        <DialogContent className="sm:max-w-[440px] bg-gray-950 border-gray-800 text-foreground gap-0 p-0 overflow-hidden max-h-[90vh] overflow-y-auto">
          <DialogHeader className="px-6 pt-6 pb-2 space-y-1">
            <DialogTitle className="text-lg pr-8">{title}</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground leading-relaxed">{desc}</DialogDescription>
          </DialogHeader>

          <div className="px-6 pb-2">
            <StepDots step={step} />
            <p className="text-center text-xs text-muted-foreground mb-2">
              Step {step} of 3 · {FORMAT_HINT}
            </p>
            {previewText ? (
              <p className="text-center text-[11px] font-mono text-gray-400 mb-3 break-all">{previewText}</p>
            ) : null}
            <div className="space-y-2">
              <Label className={isScale ? "text-sm text-amber-100/90" : "text-sm text-sky-100/90"}>{labels[step - 1]}</Label>
              {isScale ? scalePicker(step) : regPicker(step)}
            </div>
            {err ? <p className="text-xs text-red-400 mt-3">{err}</p> : null}
          </div>

          <DialogFooter className="flex-row justify-between sm:justify-between gap-2 px-6 py-4 bg-secondary/40 border-t border-border">
            <Button
              type="button"
              variant="ghost"
              className="text-muted-foreground"
              onClick={() => {
                if (step > 1) {
                  setErr("");
                  setStep((s: number) => s - 1);
                } else {
                  setOpen(false);
                }
              }}
            >
              <ChevronLeft className="w-4 h-4 mr-1" />
              {step === 1 ? "Close" : "Back"}
            </Button>
            <Button
              type="button"
              className={isScale ? "bg-amber-600 hover:bg-amber-700" : "bg-sky-600 hover:bg-sky-700"}
              disabled={loading}
              onClick={() => (isScale ? nextScale() : nextReg())}
            >
              {loading ? "Submitting…" : step === 3 ? "Submit to owner" : "Next"}
              {!loading && step < 3 ? <ChevronRight className="w-4 h-4 ml-1" /> : null}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  };

  if (req.status === "Scale Verification Pending") {
    return (
      <>
        <div className="mb-6 rounded-xl border border-amber-500/35 bg-amber-950/25 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="rounded-lg bg-amber-500/15 p-2.5 shrink-0">
              <Calendar className="w-5 h-5 text-amber-400" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-amber-100">Scale verification</p>
              <p className="text-xs text-gray-500 mt-1 leading-relaxed">
                Calendar, Hrs, Min, AM/PM per slot. Three steps, then submit to owner.
              </p>
            </div>
          </div>
          <Button
            type="button"
            className="bg-amber-600 hover:bg-amber-700 shrink-0 w-full sm:w-auto"
            onClick={() => {
              resetScale();
              setScaleOpen(true);
            }}
          >
            Choose 3 dates
          </Button>
        </div>
        {dateProposalDialog("scale")}
      </>
    );
  }

  if (req.status === "Registration Scheduling Pending") {
    return (
      <>
        <div className="mb-6 rounded-xl border border-sky-500/35 bg-sky-950/25 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="rounded-lg bg-sky-500/15 p-2.5 shrink-0">
              <Calendar className="w-5 h-5 text-sky-400" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-sky-100">Registration scheduling</p>
              <p className="text-xs text-gray-500 mt-1 leading-relaxed">
                Same picker: calendar, hour, AM/PM — :00 minutes by default.
              </p>
            </div>
          </div>
          <Button
            type="button"
            className="bg-sky-600 hover:bg-sky-700 shrink-0 w-full sm:w-auto"
            onClick={() => {
              resetReg();
              setRegOpen(true);
            }}
          >
            Choose 3 dates
          </Button>
        </div>
        {dateProposalDialog("registration")}
      </>
    );
  }

  return null;
}
