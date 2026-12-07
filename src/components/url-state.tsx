"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useTransition } from "react";
import { cn } from "cn";

/**
 * Shared by the dashboard filters and the record lists:
 *  1. View state (filters, search, sort, page) lives in the URL.
 *  2. Changing it calls router.replace() inside a React transition.
 *  3. The server re-renders the page with the new state and streams it in.
 *  4. Meanwhile `isPending` is true and the old content stays on screen,
 *     dimmed, instead of flashing loading skeletons.
 */

type UrlState = { isPending: boolean; navigate: (search: string) => void };
const UrlStateContext = createContext<UrlState | null>(null);

export function UrlStateProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();
  const navigate = (search: string) =>
    startTransition(() => router.replace(`${pathname}${search}`, { scroll: false }));
  return <UrlStateContext.Provider value={{ isPending, navigate }}>{children}</UrlStateContext.Provider>;
}

export function useUrlState() {
  const ctx = useContext(UrlStateContext);
  if (!ctx) throw new Error("useUrlState must be used inside UrlStateProvider");
  return ctx;
}

/** Holds the previous results at reduced opacity while new ones load. */
export function PendingArea({ children, className }: { children: React.ReactNode; className?: string }) {
  const { isPending } = useUrlState();
  return (
    <div
      aria-busy={isPending}
      className={cn("transition-opacity duration-200", isPending && "pointer-events-none opacity-50", className)}
    >
      {children}
    </div>
  );
}
