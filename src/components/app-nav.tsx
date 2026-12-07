"use client";

import { BoxIcon, LayoutDashboardIcon, ReceiptIcon, SparklesIcon, UsersIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { cn } from "cn";

const NAV = [
  { href: "/", label: "Dashboard", icon: LayoutDashboardIcon },
  { href: "/insights", label: "AI Insights", icon: SparklesIcon },
  { href: "/orders", label: "Orders", icon: ReceiptIcon },
  { href: "/products", label: "Products", icon: BoxIcon },
  { href: "/customers", label: "Customers", icon: UsersIcon },
] as const;

/**
 * Sidebar links on desktop, a horizontal strip on mobile (same component).
 *
 * On dynamic routes like /orders/[id] the pathname is only known at request
 * time, so the active highlight streams in inside Suspense; the prerendered
 * shell shows the same links without a highlight.
 */
export function AppNav() {
  return (
    <Suspense fallback={<NavLinks pathname={null} />}>
      <ActiveNav />
    </Suspense>
  );
}

function ActiveNav() {
  return <NavLinks pathname={usePathname()} />;
}

function NavLinks({ pathname }: { pathname: string | null }) {
  return (
    // Mobile: five equal tabs, icon over a short label, so every page is in view without scrolling.
    <nav aria-label="Main" className="grid grid-cols-5 gap-1 md:flex md:flex-col">
      {NAV.map(({ href, label, icon: Icon }) => {
        const active = pathname !== null && (href === "/" ? pathname === "/" : pathname.startsWith(href));
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-w-0 flex-col items-center gap-1 rounded-md px-0.5 py-1.5 text-[11px] font-medium transition-colors md:flex-row md:gap-2 md:px-3 md:py-2 md:text-sm",
              active
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
            )}
          >
            <Icon className="size-4 shrink-0" aria-hidden />
            <span className="max-w-full truncate">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
