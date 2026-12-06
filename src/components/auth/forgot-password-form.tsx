"use client";

import { FormEvent, useId, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useAuth } from "@/contexts/auth-context";
import { getAuthErrorMessage } from "@/lib/firebase/errors";
import { consumeRateLimit } from "@/lib/rate-limit";
import { validateEmail } from "@/lib/validation";

type ForgotPasswordFormProps = {
  initialEmail?: string;
  onBack: () => void;
};

/**
 * Sign-in → Forgot password.
 * Mobile-first: stacked field, full-width actions, inline success/error.
 */
export function ForgotPasswordForm({
  initialEmail = "",
  onBack,
}: ForgotPasswordFormProps) {
  const { firebaseReady, sendPasswordReset } = useAuth();
  const emailId = useId();
  const [email, setEmail] = useState(initialEmail);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSent(false);

    const emailResult = validateEmail(email);
    if (!emailResult.ok) {
      setError(emailResult.error);
      return;
    }

    const rate = consumeRateLimit("auth");
    if (!rate.allowed) {
      setError(rate.message);
      return;
    }

    if (!firebaseReady) {
      setError(
        "Firebase is not configured. Copy .env.local.example to .env.local and add your keys."
      );
      return;
    }

    setSubmitting(true);
    try {
      await sendPasswordReset(emailResult.value);
      setSent(true);
    } catch (err) {
      const code =
        typeof err === "object" &&
        err !== null &&
        "code" in err &&
        typeof (err as { code: string }).code === "string"
          ? (err as { code: string }).code
          : null;

      // Avoid revealing whether an account exists for this email.
      if (code === "auth/user-not-found") {
        setSent(true);
      } else {
        setError(getAuthErrorMessage(err));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card className="w-full max-w-md border-border/80 shadow-lg">
      <CardHeader>
        <CardTitle className="font-heading text-2xl">Reset password</CardTitle>
        <CardDescription>
          Enter the email for your Forest Buddies account and we&apos;ll send a
          reset link.
        </CardDescription>
      </CardHeader>
      <form onSubmit={handleSubmit} noValidate>
        <CardContent className="space-y-4 pb-4">
          {!firebaseReady && (
            <p className="rounded-lg border border-gold/40 bg-gold/10 px-3 py-2 text-sm text-primary">
              Demo mode: configure Firebase in{" "}
              <code className="text-xs">.env.local</code> to enable auth.
            </p>
          )}
          {error ? (
            <p
              className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              role="alert"
            >
              {error}
            </p>
          ) : null}
          {sent && !error ? (
            <p
              className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-sm font-medium text-emerald-950"
              role="status"
            >
              If an account exists for that email, a password reset link is on
              its way. Check your inbox and spam folder.
            </p>
          ) : null}
          <div className="space-y-2">
            <label htmlFor={emailId} className="text-sm font-medium">
              Email
            </label>
            <input
              id={emailId}
              type="email"
              required
              autoComplete="email"
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={submitting}
              className="flex h-11 w-full rounded-lg border border-input bg-background px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
              maxLength={320}
            />
          </div>
        </CardContent>
        <CardFooter className="flex flex-col gap-3">
          <Button
            type="submit"
            className="h-11 w-full"
            disabled={submitting}
          >
            {submitting ? "Sending…" : sent ? "Send again" : "Send reset link"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="h-11 w-full"
            disabled={submitting}
            onClick={onBack}
          >
            Back to sign in
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
