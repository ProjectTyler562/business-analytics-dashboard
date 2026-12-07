"use client";

import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { saveCustomer } from "@/lib/actions/customers";
import type { CustomerDetail } from "@/lib/queries/records";
import { Field, fieldProps, SubmitButton, useActionForm } from "./form-kit";

export function CustomerForm({ customer, readOnly = false }: { customer?: CustomerDetail; readOnly?: boolean }) {
  const { isPending, errors, onSubmit, onChange } = useActionForm(saveCustomer.bind(null, customer?.id ?? null));

  return (
    <form onSubmit={onSubmit} onChange={onChange} noValidate>
      <fieldset disabled={readOnly} className="min-w-0">
        <Card>
          <CardContent className="grid gap-5 sm:grid-cols-2">
            <Field label="First name" name="firstName" errors={errors}>
              <Input {...fieldProps("firstName", errors)} defaultValue={customer?.firstName} maxLength={60} autoComplete="off" required />
            </Field>
            <Field label="Last name" name="lastName" errors={errors}>
              <Input {...fieldProps("lastName", errors)} defaultValue={customer?.lastName} maxLength={60} autoComplete="off" required />
            </Field>
            <Field label="Email" name="email" errors={errors} className="sm:col-span-2">
              <Input {...fieldProps("email", errors)} type="email" defaultValue={customer?.email} maxLength={254} autoComplete="off" required />
            </Field>
            <Field label="City" name="city" errors={errors} hint="Optional">
              <Input {...fieldProps("city", errors)} defaultValue={customer?.city ?? ""} maxLength={80} autoComplete="off" />
            </Field>
            <Field label="State" name="state" errors={errors} hint="Optional, two letters, e.g. OH">
              <Input
                {...fieldProps("state", errors)}
                defaultValue={customer?.state ?? ""}
                maxLength={2}
                autoCapitalize="characters"
                autoComplete="off"
                className="uppercase"
              />
            </Field>
          </CardContent>
          {!readOnly && (
            <CardFooter className="justify-end">
              <SubmitButton isPending={isPending}>{customer ? "Save changes" : "Create customer"}</SubmitButton>
            </CardFooter>
          )}
        </Card>
      </fieldset>
    </form>
  );
}
