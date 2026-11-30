"use client";

import * as React from "react";
import { ActionForm, Field, SubmitButton } from "@/components/form";
import { createApiKeyAction } from "@/actions/admin";

export function ApiKeyForm({ scopes }: { scopes: readonly string[] }) {
  const [key, setKey] = React.useState("");
  return (
    <div>
      <ActionForm action={createApiKeyAction} className="grid gap-3" onSuccess={(s) => setKey((s.data as { key: string }).key)} resetOnSuccess>
        <Field label="Name" name="name" placeholder="Website production" required />
        <fieldset className="grid gap-1 text-sm">
          <legend className="mb-1 font-medium">Scopes</legend>
          {scopes.map((s) => (
            <label key={s} className="flex items-center gap-2">
              <input type="checkbox" name={`scope_${s}`} defaultChecked /> <code>{s}</code>
            </label>
          ))}
        </fieldset>
        <SubmitButton data-testid="create-key">Create key</SubmitButton>
      </ActionForm>
      {key && (
        <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm" role="status">
          <p className="font-medium">Copy this key now. It is stored hashed and will not be shown again.</p>
          <code className="mt-1 block break-all select-all" data-testid="new-key">
            {key}
          </code>
        </div>
      )}
    </div>
  );
}
