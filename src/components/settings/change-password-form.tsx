"use client";

import { Check, Loader2 } from "lucide-react";
import { FormEvent, useId, useState } from "react";

import { useAppToast } from "@/components/ui/app-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/auth-context";
import { getAuthErrorMessage } from "@/lib/firebase/errors";
import { validatePassword } from "@/lib/validation";

function hasPasswordProvider(
  providerData: { providerId: string }[] | undefined
): boolean {
  return (providerData ?? []).some((p) => p.providerId === "password");
}

/**
 * Account Settings → Security → Change password.
 * Mobile-first: stacked fields, full-width submit, inline errors + success.
 */
export function ChangePasswordForm() {
  const { user, changePassword } = useAuth();
  const { showSuccess } = useAppToast();
  const currentId = useId();
  const nextId = useId();
  const confirmId = useId();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!user) return null;

  if (!hasPasswordProvider(user.providerData)) {
    return (
      <div className="rounded-xl border border-border/70 bg-card p-4">
        <p className="font-medium text-foreground">Password</p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          You signed in with Google. Password changes are managed in your Google
          account, not here.
        </p>
      </div>
    );
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);

    const currentResult = validatePassword(currentPassword);
    if (!currentResult.ok) {
      setError(
        currentResult.error === "Password is required."
          ? "Current password is required."
          : currentResult.error
      );
      return;
    }

    const nextResult = validatePassword(newPassword);
    if (!nextResult.ok) {
      setError(
        nextResult.error === "Password is required."
          ? "New password is required."
          : nextResult.error
      );
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }

    if (currentPassword === newPassword) {
      setError("Choose a new password that is different from your current one.");
      return;
    }

    setSaving(true);
    try {
      await changePassword(currentResult.value, nextResult.value);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSaved(true);
      showSuccess(
        "Password updated",
        "Your password was changed successfully."
      );
      window.setTimeout(() => setSaved(false), 2800);
    } catch (err) {
      const code =
        typeof err === "object" &&
        err !== null &&
        "code" in err &&
        typeof (err as { code: string }).code === "string"
          ? (err as { code: string }).code
          : null;
      if (
        code === "auth/wrong-password" ||
        code === "auth/invalid-credential"
      ) {
        setError("Current password is incorrect.");
      } else {
        setError(getAuthErrorMessage(err));
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      className="space-y-4 rounded-xl border border-border/70 bg-card p-4"
      noValidate
    >
      <div>
        <p className="font-medium text-foreground">Change password</p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          Enter your current password, then choose a new one (at least 6
          characters).
        </p>
      </div>

      <div className="space-y-3">
        <div className="space-y-2">
          <Label htmlFor={currentId}>Current password</Label>
          <Input
            id={currentId}
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            disabled={saving}
            required
            minLength={6}
            className="h-11 text-base md:h-10"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={nextId}>New password</Label>
          <Input
            id={nextId}
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            disabled={saving}
            required
            minLength={6}
            className="h-11 text-base md:h-10"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={confirmId}>Confirm new password</Label>
          <Input
            id={confirmId}
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            disabled={saving}
            required
            minLength={6}
            className="h-11 text-base md:h-10"
          />
        </div>
      </div>

      {error && (
        <p
          className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
          role="alert"
        >
          {error}
        </p>
      )}

      {saved && !error && (
        <p
          className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-medium text-emerald-950"
          role="status"
        >
          Password updated successfully.
        </p>
      )}

      <Button
        type="submit"
        disabled={saving}
        className="h-11 w-full min-w-[9rem] sm:h-9 sm:w-auto"
      >
        {saving ? (
          <>
            <Loader2 className="size-3.5 animate-spin" />
            Updating…
          </>
        ) : saved ? (
          <>
            <Check className="size-3.5" />
            Updated
          </>
        ) : (
          "Update password"
        )}
      </Button>
    </form>
  );
}
