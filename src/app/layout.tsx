import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { CoffeeIcon, LockIcon } from "lucide-react";
import { AppNav } from "@/components/app-nav";
import { ThemeProvider, ThemeToggle } from "@/components/theme";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { isReadOnly, READ_ONLY_MESSAGE } from "@/lib/read-only";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: {
    default: "Northside Coffee & Tea · Analytics",
    template: "%s · Northside Analytics",
  },
  description: "Sales analytics dashboard: KPIs, trends, and record management backed by Postgres.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: next-themes sets the theme class before React loads.
    <html lang="en" suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full bg-muted/40">
        <ThemeProvider>
          <TooltipProvider>
            <div className="flex min-h-screen flex-col md:flex-row">
              <aside className="border-b bg-background md:sticky md:top-0 md:h-screen md:w-56 md:shrink-0 md:border-r md:border-b-0">
                <div className="flex items-center justify-between gap-2 px-4 py-3 md:py-5">
                  <div className="flex items-center gap-2">
                    <span className="flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
                      <CoffeeIcon className="size-4" aria-hidden />
                    </span>
                    <div className="leading-tight">
                      <p className="text-sm font-semibold">Northside</p>
                      <p className="text-xs text-muted-foreground">Coffee &amp; Tea</p>
                    </div>
                  </div>
                  <ThemeToggle />
                </div>
                <div className="px-2 pb-2 md:px-3">
                  <AppNav />
                </div>
              </aside>
              <main className="min-w-0 flex-1 px-4 py-6 md:px-8">
                {isReadOnly() && (
                  <p
                    role="note"
                    className="mx-auto mb-4 flex max-w-7xl items-center gap-2 rounded-md border bg-background px-3 py-2 text-sm text-muted-foreground"
                  >
                    <LockIcon className="size-4 shrink-0" aria-hidden />
                    {READ_ONLY_MESSAGE} You can still browse everything and use AI Insights.
                  </p>
                )}
                {children}
              </main>
            </div>
            <Toaster richColors closeButton />
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
