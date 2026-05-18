import { ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";

export function trimLoc(v: unknown): string {
  return String(v ?? "").trim();
}

function isHttpUrl(s: string): boolean {
  return /^https?:\/\//i.test(s.trim());
}

function isGoogleMapsUrl(s: string): boolean {
  const u = s.trim().toLowerCase();
  return (
    u.includes("google.com/maps") ||
    u.includes("maps.google") ||
    u.includes("goo.gl/maps") ||
    u.includes("maps.app.goo.gl") ||
    /^https?:\/\/goo\.gl\//i.test(s.trim())
  );
}

/** Renders plain text or a short “Open in Google Maps” / “Open link” control; stops propagation for use inside clickable rows. */
export function MeetingLocationInline({ value, className }: { value: string; className?: string }) {
  const v = trimLoc(value);
  if (!v) return null;
  if (isHttpUrl(v)) {
    const label = isGoogleMapsUrl(v) ? "Open in Google Maps" : "Open link";
    return (
      <a
        href={v}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(
          "text-sky-400 hover:text-sky-300 underline underline-offset-2 inline-flex items-center gap-1.5 max-w-full min-w-0",
          className,
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <ExternalLink className="w-3 h-3 shrink-0" aria-hidden />
        {label}
      </a>
    );
  }
  return <span className={cn("text-gray-300 break-words", className)}>{v}</span>;
}
