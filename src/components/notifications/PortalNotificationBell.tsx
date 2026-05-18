import { useEffect, useState, useCallback, useRef } from "react";
import { Bell } from "lucide-react";
import axios from "axios";
import { getApiBase } from "@/lib/apiBase";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Link } from "react-router-dom";

type Role = "user" | "owner" | "authority";

type Snap = Record<string, string>;

const SNAP_KEYS: Record<Role, string> = {
  user: "slx_user_req_status_snap",
  owner: "slx_owner_req_status_snap",
  authority: "slx_authority_pending_snap",
};

const TRACKING_LINKS: Record<Role, string> = {
  user: "/user/tracking",
  owner: "/owner/requests",
  authority: "/authority/verify",
};

function loadSnap(key: string): Snap {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const o = JSON.parse(raw) as Snap;
    return typeof o === "object" && o ? o : {};
  } catch {
    return {};
  }
}

function saveSnap(key: string, m: Snap) {
  try {
    localStorage.setItem(key, JSON.stringify(m));
  } catch {
    /* ignore */
  }
}

type NotifItem = { id: string; text: string; at: string; read: boolean };

/**
 * Polls transfer requests and surfaces status changes for buyer, owner, and authority portals.
 */
export default function PortalNotificationBell({ role }: { role: Role }) {
  const API = getApiBase();
  const buyerName = localStorage.getItem("userName") || "";
  const buyerEmail = localStorage.getItem("userEmail") || "";
  const ownerName = localStorage.getItem("ownerName") || "";
  const [items, setItems] = useState<NotifItem[]>([]);
  const [open, setOpen] = useState(false);
  const seeded = useRef(false);

  const snapKey = SNAP_KEYS[role];

  const refresh = useCallback(async () => {
    const rows: { req_id?: string; status?: string }[] = [];
    try {
      if (role === "user") {
        if (!buyerName) return;
        const res = await axios.post(`${API}/buyer/my-requests`, { buyerName, buyerEmail });
        if (res.data.status !== "success" || !Array.isArray(res.data.data)) return;
        rows.push(...res.data.data);
      } else if (role === "owner") {
        if (!ownerName) return;
        const res = await axios.post(`${API}/owner/sell-requests`, { ownerName });
        if (res.data.status !== "success" || !Array.isArray(res.data.data)) return;
        rows.push(...res.data.data);
      } else {
        const res = await axios.get(`${API}/authority/pending-requests`);
        if (res.data.status !== "success" || !Array.isArray(res.data.data)) return;
        rows.push(...res.data.data);
      }
    } catch {
      return;
    }

    const snap = loadSnap(snapKey);
    const nextNotifs: NotifItem[] = [];
    const seenIds = new Set<string>();

    for (const r of rows) {
      const id = String(r.req_id || "").trim();
      const st = String(r.status || "").trim();
      if (!id) continue;
      seenIds.add(id);
      const prev = snap[id];
      snap[id] = st;

      if (seeded.current) {
        if (prev !== undefined && prev !== st) {
          nextNotifs.push({
            id: `${id}-${st}-${Date.now()}-${Math.random()}`,
            text: `Request ${id}: status updated to “${st}”.`,
            at: new Date().toISOString(),
            read: false,
          });
        } else if (prev === undefined && st) {
          nextNotifs.push({
            id: `${id}-new-${Date.now()}-${Math.random()}`,
            text: `New request ${id}: “${st}”.`,
            at: new Date().toISOString(),
            read: false,
          });
        }
      }
    }

    if (role === "authority" && seeded.current) {
      for (const oldId of Object.keys(snap)) {
        if (!seenIds.has(oldId)) {
          nextNotifs.push({
            id: `${oldId}-gone-${Date.now()}-${Math.random()}`,
            text: `Request ${oldId} left authority queue (advanced or completed).`,
            at: new Date().toISOString(),
            read: false,
          });
          delete snap[oldId];
        }
      }
    }

    seeded.current = true;
    saveSnap(snapKey, snap);

    if (nextNotifs.length) {
      setItems((prev) => [...nextNotifs, ...prev].slice(0, 50));
    }
  }, [role, buyerName, buyerEmail, ownerName, API, snapKey]);

  useEffect(() => {
    void refresh();
    const t = window.setInterval(() => void refresh(), 45_000);
    return () => window.clearInterval(t);
  }, [refresh]);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [refresh]);

  const unread = items.filter((i) => !i.read).length;

  const markAllRead = () => {
    setItems((prev) => prev.map((i) => ({ ...i, read: true })));
  };

  const trackingHref = TRACKING_LINKS[role];
  const title =
    role === "user"
      ? "Buyer notifications"
      : role === "owner"
        ? "Owner notifications"
        : "Authority notifications";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="relative border-border bg-secondary/40"
          aria-label="Notifications"
        >
          <Bell className="h-4 w-4" />
          {unread > 0 ? (
            <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-primary text-[10px] font-bold text-primary-foreground flex items-center justify-center">
              {unread > 9 ? "9+" : unread}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0 bg-popover border-border" align="end">
        <div className="flex items-center justify-between px-3 py-2 border-b border-border">
          <span className="text-sm font-semibold">{title}</span>
          {items.length > 0 ? (
            <button type="button" className="text-xs text-primary hover:underline" onClick={markAllRead}>
              Mark read
            </button>
          ) : null}
        </div>
        <ScrollArea className="h-[min(320px,50vh)]">
          {items.length === 0 ? (
            <p className="text-xs text-muted-foreground p-4">
              Status updates appear here when a transfer request changes. Refreshes every 45s while this portal is open
              (also when you return to this tab).
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {items.map((n) => (
                <li key={n.id} className={`px-3 py-2 text-xs ${n.read ? "opacity-60" : "bg-primary/5"}`}>
                  <p className="text-foreground">{n.text}</p>
                  <p className="text-[10px] text-muted-foreground mt-1">{new Date(n.at).toLocaleString()}</p>
                </li>
              ))}
            </ul>
          )}
        </ScrollArea>
        <div className="px-3 py-2 border-t border-border text-center">
          <Link to={trackingHref} className="text-xs text-primary hover:underline" onClick={() => setOpen(false)}>
            Open queue / tracking
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
