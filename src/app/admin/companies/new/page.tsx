import { requireSuperAdmin } from "@/lib/auth";
import { flashParams, type SP } from "@/lib/flash";
import { Card, Field, Flash, PageHeader } from "@/components/ui";
import { createClientCompany } from "../../actions";

export default async function NewCompany({ searchParams }: { searchParams: SP }) {
  await requireSuperAdmin();
  const { error } = await flashParams(searchParams);
  const nextMonth = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  return (
    <div className="max-w-3xl">
      <PageHeader title="New client company" subtitle="Creates the company (active) and its first admin login" />
      <Flash error={error} />
      <form action={createClientCompany} className="space-y-6">
        <Card title="Company">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Company name" className="sm:col-span-2"><input name="name" className="input" required /></Field>
            <Field label="Phone"><input name="phone" className="input" /></Field>
            <Field label="Email"><input name="email" type="email" className="input" /></Field>
            <Field label="Address" className="sm:col-span-2"><input name="address" className="input" /></Field>
            <Field label="TIN"><input name="tin" className="input" /></Field>
          </div>
        </Card>
        <Card title="Subscription">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Plan"><input name="plan" className="input" placeholder="e.g. Standard" /></Field>
            <Field label="Monthly fee (USD)"><input name="monthly_fee_usd" type="number" step="0.01" min="0" className="input" /></Field>
            <Field label="Paid until"><input name="paid_until" type="date" defaultValue={nextMonth} className="input" /></Field>
            <Field label="Internal notes (only you see these)" className="sm:col-span-3"><input name="platform_notes" className="input" placeholder="Setup fee, contact person, training date…" /></Field>
          </div>
        </Card>
        <Card title="First admin user">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Full name"><input name="admin_name" className="input" required /></Field>
            <Field label="Email (login)"><input name="admin_email" type="email" className="input" required /></Field>
            <Field label="Temporary password"><input name="admin_password" minLength={8} className="input" required /></Field>
          </div>
        </Card>
        <button className="btn">Create company</button>
      </form>
    </div>
  );
}
