import { requirePage } from "@/lib/auth";
import { ROLE_LABEL } from "@/lib/permissions";
import { ActionForm, Field, SubmitButton } from "@/components/form";
import { KV, PageHeader, Section } from "@/components/kit";
import { changePasswordAction } from "@/actions/session";

export const metadata = { title: "My account" };

export default async function Account() {
  const user = await requirePage();
  return (
    <>
      <PageHeader title="My account" />
      <div className="grid max-w-3xl gap-4">
        <Section>
          <KV items={[["Name", user.name], ["Role", ROLE_LABEL[user.role]], ["Email", user.email ?? "—"], ["Mobile", user.phone ?? "—"]]} />
        </Section>
        <Section title="Change password">
          <ActionForm action={changePasswordAction} className="grid max-w-sm gap-3" resetOnSuccess>
            <Field label="Current password" name="current" type="password" autoComplete="current-password" required />
            <Field label="New password" name="password" type="password" autoComplete="new-password" required />
            <Field label="Repeat new password" name="confirm" type="password" autoComplete="new-password" required />
            <SubmitButton>Change password</SubmitButton>
          </ActionForm>
        </Section>
      </div>
    </>
  );
}
