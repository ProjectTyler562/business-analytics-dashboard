"use client";

import { Loader2Icon, Trash2Icon } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { ActionResult } from "@/lib/actions/shared";
import type { FieldErrors } from "@/lib/validation";

/**
 * Submits a form to a Server Action and tracks its result.
 *
 * We use onSubmit + a transition instead of <form action={...}> because React
 * resets a form after an action prop runs. That's fine on success, but on a
 * validation error the user would lose everything they typed.
 *
 * A create action redirects to the new record (the redirect is handled by
 * Next.js, so `result` stays undefined); an update returns a result, which we
 * show as a toast plus inline field errors.
 */
export function useActionForm(action: (formData: FormData) => Promise<ActionResult>) {
  const [isPending, startTransition] = useTransition();
  const [errors, setErrors] = useState<FieldErrors>({});
  // Set after a failed save, so the effect below moves focus once (not on every later edit).
  const focusForm = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    const form = focusForm.current;
    if (!form) return;
    focusForm.current = null;
    // Keyboard and screen-reader users land on the first field to fix instead of on <body>.
    form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [errors]);

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    startTransition(async () => {
      const result = await action(formData);
      if (!result) return;
      if (!result.ok && result.errors) focusForm.current = form;
      setErrors(result.ok ? {} : (result.errors ?? {}));
      if (result.ok) toast.success(result.message);
      else toast.error(result.message);
    });
  }

  const clearError = (name: string) => setErrors((e) => (e[name] ? { ...e, [name]: undefined } : e));
  // Typing into a field clears its stale error (change events bubble to the form).
  const onChange = (event: React.FormEvent<HTMLFormElement>) => {
    const name = (event.target as HTMLInputElement).name;
    if (name) clearError(name);
  };

  return { isPending, errors, onSubmit, onChange, clearError };
}

export function Field({
  label,
  name,
  errors,
  hint,
  className,
  children,
}: {
  label: string;
  name: string;
  errors: FieldErrors;
  hint?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const error = errors[name]?.[0];
  return (
    <div className={className}>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={name}>{label}</Label>
        {children}
        {error ? (
          <p id={`${name}-error`} className="text-xs text-destructive">
            {error}
          </p>
        ) : hint ? (
          <p className="text-xs text-muted-foreground">{hint}</p>
        ) : null}
      </div>
    </div>
  );
}

/** Props that wire an input to its label and error message. */
export function fieldProps(name: string, errors: FieldErrors) {
  const invalid = Boolean(errors[name]?.length);
  return {
    id: name,
    name,
    "aria-invalid": invalid || undefined,
    "aria-describedby": invalid ? `${name}-error` : undefined,
  };
}

export function SubmitButton({ isPending, children }: { isPending: boolean; children: React.ReactNode }) {
  return (
    <Button type="submit" disabled={isPending}>
      {isPending && <Loader2Icon className="animate-spin" aria-hidden />}
      {isPending ? "Saving…" : children}
    </Button>
  );
}

/**
 * A destructive action behind a confirmation dialog. On success the action
 * redirects to the list page; on failure (e.g. the record is still in use)
 * the dialog closes and the reason shows as a toast.
 */
export function ConfirmButton({
  title,
  description,
  confirmLabel,
  triggerLabel,
  action,
  variant = "destructive",
}: {
  title: string;
  description: string;
  confirmLabel: string;
  triggerLabel: string;
  action: () => Promise<ActionResult>;
  variant?: "destructive" | "outline";
}) {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  return (
    <AlertDialog open={open} onOpenChange={(next) => !isPending && setOpen(next)}>
      <AlertDialogTrigger render={<Button variant={variant === "destructive" ? "outline" : variant} />}>
        {variant === "destructive" && <Trash2Icon aria-hidden />}
        {triggerLabel}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant={variant === "destructive" ? "destructive" : "default"}
            disabled={isPending}
            onClick={() =>
              startTransition(async () => {
                const result = await action();
                if (!result) return;
                setOpen(false);
                if (result.ok) toast.success(result.message);
                else toast.error(result.message);
              })
            }
          >
            {isPending && <Loader2Icon className="animate-spin" aria-hidden />}
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * Shows a toast for ?notice=created|deleted after a redirect, then removes the
 * parameter so a refresh doesn't show it again. Only known codes are shown,
 * so a crafted link can't put arbitrary text on screen.
 */
export function NoticeToast({ noun }: { noun: string }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const notice = params.get("notice");
  const message = notice === "created" ? `${noun} created.` : notice === "deleted" ? `${noun} deleted.` : null;
  const shown = useRef<string | null>(null);

  useEffect(() => {
    if (!notice || shown.current === notice) return;
    shown.current = notice;
    if (message) toast.success(message);
    const rest = new URLSearchParams(params);
    rest.delete("notice");
    const s = rest.toString();
    router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
  }, [notice, message, params, pathname, router]);

  return null;
}
