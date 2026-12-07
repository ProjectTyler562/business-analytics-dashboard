import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-24 text-center">
      <p className="text-sm font-medium text-muted-foreground">404</p>
      <h1 className="text-2xl font-semibold tracking-tight">We couldn&apos;t find that</h1>
      <p className="text-sm text-muted-foreground">
        The record may have been deleted, or the link may be wrong.
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button nativeButton={false} render={<Link href="/" />}>
          Back to dashboard
        </Button>
        <Button variant="outline" nativeButton={false} render={<Link href="/orders" />}>
          Orders
        </Button>
      </div>
    </div>
  );
}
