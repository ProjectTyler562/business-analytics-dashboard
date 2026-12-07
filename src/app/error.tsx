"use client"; // Error boundaries must be Client Components

import { TriangleAlertIcon } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

/**
 * Shown when a page throws (for example, the database is unreachable).
 * The real error is logged, never shown: it could leak connection details.
 */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto max-w-lg py-12">
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
          <TriangleAlertIcon className="size-8 text-delta-bad" aria-hidden />
          <div>
            <p className="font-medium">Something went wrong loading this page</p>
            <p className="text-sm text-muted-foreground">
              The data service may be temporarily unavailable. Please try again.
            </p>
          </div>
          <Button onClick={() => retry()}>Try again</Button>
        </CardContent>
      </Card>
    </div>
  );
}
