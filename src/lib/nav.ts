import {
  Bell,
  Bot,
  Building2,
  LayoutDashboard,
  ChartNoAxesCombined,
  Settings,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  title: string;
  href: string;
  icon: LucideIcon;
  /** Set on the Notifications item; the sidebar renders the unread badge. */
  showUnreadBadge?: boolean;
  /** Set on the AI changes item; the sidebar renders the pending-review badge. */
  showPendingProposalsBadge?: boolean;
  /** Hidden from the sidebar in Simple view (page still reachable by URL). */
  advancedOnly?: boolean;
}

/** Config-driven sidebar per the dashboard-ui-patterns skill (PLAN.md §4). */
export const navItems: NavItem[] = [
  { title: "Overview", href: "/", icon: LayoutDashboard },
  { title: "Properties", href: "/properties", icon: Building2 },
  {
    title: "Investment Performance",
    href: "/investment-performance",
    icon: ChartNoAxesCombined,
    advancedOnly: true,
  },
  { title: "Tenants", href: "/tenants", icon: Users, advancedOnly: true },
  { title: "Contractors", href: "/contractors", icon: Wrench, advancedOnly: true },
  { title: "Notifications", href: "/notifications", icon: Bell, showUnreadBadge: true },
  { title: "AI changes", href: "/ai-changes", icon: Bot, showPendingProposalsBadge: true },
  { title: "Settings", href: "/settings", icon: Settings },
];

export function titleForPath(pathname: string): string {
  const match = [...navItems]
    .sort((a, b) => b.href.length - a.href.length)
    .find((i) => (i.href === "/" ? pathname === "/" : pathname.startsWith(i.href)));
  return match?.title ?? "Property Manager";
}
