import { notFound } from "next/navigation";
import { currentAdmin } from "@/lib/auth/admin";
import ControlShell, { type ControlNavItem } from "@/components/admin/ControlShell";

// Every Control Center page sits in the navy chrome, and only a platform
// admin gets past this. Anyone else gets a plain 404 from here, before any
// of the page is sent, so the status is a real 404 and the admin area does
// not announce itself. (Each page still checks for itself as well.)

const ITEMS: ControlNavItem[] = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/businesses", label: "Businesses" },
  { href: "/admin/codes", label: "Sign-in codes" },
  { href: "/admin/verify", label: "Verification" },
  { href: "/admin/revenue", label: "Revenue" },
  { href: "/admin/billing", label: "Payments" },
  { href: "/admin/prices", label: "Prices" },
  { href: "/admin/offers", label: "Offers" },
  { href: "/admin/setup", label: "Setup" },
  { href: "/admin/packages", label: "Packages" },
  { href: "/admin/sponsors", label: "Sponsors" },
  { href: "/admin/partners", label: "Partners" },
  { href: "/admin/risk", label: "Risk" },
  { href: "/admin/discover", label: "Discover" },
  { href: "/admin/messaging", label: "Messaging" },
  { href: "/admin/audit", label: "Audit" },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await currentAdmin({ sales: true }).catch(() => null);
  if (!admin) notFound();
  // A sales person (0196) sees only where they quote.
  const items = admin.role === "sales" ? ITEMS.filter((i) => i.href === "/admin/setup" || i.href === "/admin/packages") : ITEMS;
  return (
    <ControlShell items={items} who={`${admin.name} · ${admin.role}`}>
      {children}
    </ControlShell>
  );
}
