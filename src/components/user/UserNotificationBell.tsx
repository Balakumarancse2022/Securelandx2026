import PortalNotificationBell from "@/components/notifications/PortalNotificationBell";

/** @deprecated Prefer `PortalNotificationBell` from `@/components/notifications/PortalNotificationBell` — the layout now mounts it for all portals. */
export default function UserNotificationBell() {
  return <PortalNotificationBell role="user" />;
}
