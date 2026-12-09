"use client";

import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  Leaf,
  Sparkles,
  UserRound,
} from "lucide-react";
import { useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  OFFERING_OPTIONS,
  OTHER_OFFERING_LABEL,
  parseInitialOfferings,
  toggleOfferingSelection,
  validateSellerOfferings,
} from "@/lib/seller-application-offerings";
import type { SellerApplicationInput, SellerType } from "@/types";

const FORM_STEPS = [
  { id: 1, title: "About you" },
  { id: 2, title: "Services & details" },
] as const;

type FormStep = 1 | 2;

type FormErrorKind = "validation" | "save";

function FieldLabel({
  children,
  htmlFor,
  optional = false,
  required = false,
}: {
  children: React.ReactNode;
  htmlFor?: string;
  optional?: boolean;
  required?: boolean;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className="mb-1.5 block text-sm font-medium text-foreground"
    >
      {children}
      {required ? (
        <span className="text-destructive" aria-hidden>
          {" "}
          *
        </span>
      ) : null}
      {optional ? (
        <span className="font-normal text-foreground/70"> (optional)</span>
      ) : null}
    </label>
  );
}

function FieldHint({ children }: { children: React.ReactNode }) {
  return (
    <p className="mt-1.5 text-sm leading-relaxed text-foreground/75">
      {children}
    </p>
  );
}

export function SellerApplicationProgress({
  step,
  done = false,
}: {
  step: FormStep;
  done?: boolean;
}) {
  if (done) {
    return (
      <div className="mb-5">
        <p className="text-sm font-semibold text-primary">Application received</p>
        <div className="mt-2 flex items-center gap-2">
          {FORM_STEPS.map((s) => (
            <div key={s.id} className="flex flex-1 items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded-full bg-primary text-primary-foreground">
                <Check className="size-3.5" aria-hidden />
              </span>
              <span className="hidden text-xs font-medium text-primary sm:inline">
                {s.title}
              </span>
              {s.id < FORM_STEPS.length ? (
                <span className="h-px flex-1 bg-primary/40" aria-hidden />
              ) : null}
            </div>
          ))}
          <span className="flex size-7 items-center justify-center rounded-full bg-emerald-700 text-white">
            <CheckCircle2 className="size-3.5" aria-hidden />
          </span>
          <span className="hidden text-xs font-medium text-emerald-800 sm:inline">
            Done
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="mb-5">
      <p className="text-sm font-semibold text-primary">
        Step {step} of {FORM_STEPS.length}
        <span className="font-normal text-foreground/70">
          {" "}
          · {FORM_STEPS[step - 1].title}
        </span>
      </p>
      <div
        className="mt-2 flex gap-2"
        role="progressbar"
        aria-valuenow={step}
        aria-valuemin={1}
        aria-valuemax={FORM_STEPS.length}
        aria-label={`Step ${step} of ${FORM_STEPS.length}`}
      >
        {FORM_STEPS.map((s) => (
          <div
            key={s.id}
            className={`h-1.5 flex-1 rounded-full ${
              s.id <= step ? "bg-primary" : "bg-border"
            }`}
          />
        ))}
      </div>
    </div>
  );
}

export function BecomeSellerHero() {
  return (
    <div className="mb-8 text-center sm:mb-10">
      <Badge variant="secondary" className="mb-3 gap-1">
        <Sparkles className="size-3" />
        Welcome, makers &amp; professionals
      </Badge>
      <h1 className="font-heading text-3xl font-semibold text-primary sm:text-4xl">
        Become a Forest Buddies seller
      </h1>
      <p className="mx-auto mt-3 max-w-xl text-muted-foreground">
        Solo makers, self-employed consultants, and eco companies are all
        welcome. Choose how you sell — we’ll meet you there.
      </p>
    </div>
  );
}

export function BecomeSellerPathCards({
  sellerType,
  onSelect,
}: {
  sellerType: SellerType | null;
  onSelect: (type: SellerType) => void;
}) {
  const options = [
    {
      value: "individual" as const,
      icon: UserRound,
      label: "Individual / Self-Employed",
      hint: "Freelancers, solo makers, consultants, coaches",
      points: [
        "Trading name & services",
        "Legal, workshops, repair & more",
        "No company registration required",
      ],
    },
    {
      value: "business" as const,
      icon: Building2,
      label: "Business / Company",
      hint: "Registered brands, studios, and eco shops",
      points: [
        "Brand or company name",
        "Team or multi-SKU catalogs",
        "Goods, rentals & services",
      ],
    },
  ];

  return (
    <fieldset className="space-y-3">
      <legend className="mb-1 text-sm font-semibold text-primary">
        How do you sell? <span className="text-destructive">*</span>
      </legend>
      <FieldHint>Pick one — you can refine details after approval.</FieldHint>
      <div className="grid gap-3 sm:grid-cols-2">
        {options.map((opt) => {
          const Icon = opt.icon;
          const selected = sellerType === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onSelect(opt.value)}
              aria-pressed={selected}
              className={`rounded-2xl border p-4 text-left transition-all ${
                selected
                  ? "border-primary bg-primary/5 shadow-sm ring-2 ring-primary/20"
                  : "border-border bg-background hover:border-primary/40 hover:bg-muted/30"
              }`}
            >
              <div className="flex items-start gap-3">
                <span
                  className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${
                    selected
                      ? "bg-primary text-primary-foreground"
                      : "bg-primary/10 text-primary"
                  }`}
                >
                  <Icon className="size-5" />
                </span>
                <div className="min-w-0">
                  <p className="font-heading text-base font-semibold text-primary">
                    {opt.label}
                  </p>
                  <p className="mt-0.5 text-sm text-foreground/75">{opt.hint}</p>
                  <ul className="mt-3 space-y-1">
                    {opt.points.map((p) => (
                      <li
                        key={p}
                        className="flex items-center gap-1.5 text-sm text-foreground/80"
                      >
                        <CheckCircle2 className="size-3.5 shrink-0 text-emerald-700" />
                        {p}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

function OfferingPicker({
  selected,
  otherText,
  onToggle,
  onOtherTextChange,
  required,
}: {
  selected: string[];
  otherText: string;
  onToggle: (label: string) => void;
  onOtherTextChange: (value: string) => void;
  required: boolean;
}) {
  const otherOn = selected.includes(OTHER_OFFERING_LABEL);

  return (
    <div>
      <FieldLabel required={required} optional={!required}>
        Services &amp; offerings
      </FieldLabel>
      <FieldHint>
        Tap every category that fits. Choose Other if yours isn’t listed.
      </FieldHint>
      <div
        className="mt-3 grid gap-2 sm:grid-cols-2"
        role="group"
        aria-label="Services and offerings"
      >
        {OFFERING_OPTIONS.map((opt) => {
          const on = selected.includes(opt);
          return (
            <button
              key={opt}
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onToggle(opt);
              }}
              aria-pressed={on}
              data-offering={opt}
              data-selected={on ? "true" : "false"}
              className={`flex items-center gap-3 rounded-xl border px-3 py-3 text-left text-sm font-medium transition-colors ${
                on
                  ? "border-primary bg-primary/5 text-primary ring-1 ring-primary/25"
                  : "border-input bg-background text-foreground hover:border-primary/40 hover:bg-muted/30"
              }`}
            >
              <span
                className={`flex size-5 shrink-0 items-center justify-center rounded-md border ${
                  on
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-input bg-background"
                }`}
                aria-hidden
              >
                {on ? <Check className="size-3.5" /> : null}
              </span>
              {opt}
            </button>
          );
        })}
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onToggle(OTHER_OFFERING_LABEL);
          }}
          aria-pressed={otherOn}
          data-offering={OTHER_OFFERING_LABEL}
          data-selected={otherOn ? "true" : "false"}
          className={`flex items-center gap-3 rounded-xl border px-3 py-3 text-left text-sm font-medium transition-colors sm:col-span-2 ${
            otherOn
              ? "border-primary bg-primary/5 text-primary ring-1 ring-primary/25"
              : "border-input bg-background text-foreground hover:border-primary/40 hover:bg-muted/30"
          }`}
        >
          <span
            className={`flex size-5 shrink-0 items-center justify-center rounded-md border ${
              otherOn
                ? "border-primary bg-primary text-primary-foreground"
                : "border-input bg-background"
            }`}
            aria-hidden
          >
            {otherOn ? <Check className="size-3.5" /> : null}
          </span>
          Other
        </button>
      </div>
      {otherOn ? (
        <div className="mt-3">
          <FieldLabel htmlFor="other-offering" required>
            Describe your other offering
          </FieldLabel>
          <input
            id="other-offering"
            required
            value={otherText}
            onChange={(e) => onOtherTextChange(e.target.value)}
            placeholder="e.g. Zero-waste catering, bike repair pop-ups"
            className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm"
          />
          <FieldHint>
            We’ll include this in your application and admin review.
          </FieldHint>
        </div>
      ) : null}
    </div>
  );
}

export function BecomeSellerApplicationConfirmation({
  shopName,
  applicantEmail,
  syncError,
  syncing,
  onResubmit,
}: {
  shopName: string;
  applicantEmail?: string | null;
  syncError?: string | null;
  syncing?: boolean;
  onResubmit?: () => void | Promise<void>;
}) {
  return (
    <div className="space-y-5">
      <SellerApplicationProgress step={2} done />
      <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/50 p-5">
        <div className="mb-3 flex size-12 items-center justify-center rounded-full bg-gold/25">
          <CheckCircle2 className="size-6 text-primary" />
        </div>
        <p className="font-heading text-lg font-semibold text-primary">
          Application received
        </p>
        <p className="mt-2 text-sm leading-relaxed text-foreground/85">
          Thanks — we received your application for{" "}
          <strong>{shopName}</strong>
          {applicantEmail ? (
            <>
              . Confirmation details go to{" "}
              <strong>{applicantEmail}</strong>
            </>
          ) : null}
          .
        </p>
        <p className="mt-3 text-sm font-medium text-primary">What happens next</p>
        <ol className="mt-2 space-y-2 text-sm leading-relaxed text-foreground/85">
          <li>
            1. Our team reviews your application in Admin → Sellers — usually
            within <strong>1–3 business days</strong>.
          </li>
          <li>
            2. We’ll email{" "}
            {applicantEmail ? <strong>{applicantEmail}</strong> : "you"} when
            your shop is approved — no self-approve in production.
          </li>
          <li>
            3. Once approved, open your shop and list products, services, or
            hire.
          </li>
        </ol>
        <p className="mt-4 text-sm text-foreground/75">
          You should also get a short “application received” email shortly.
          Check spam if it doesn’t arrive within a few minutes.
        </p>
        {syncError ? (
          <div className="mt-4 rounded-xl border border-amber-300/80 bg-amber-50 px-3 py-3 text-sm text-amber-950">
            <p className="font-medium">Review queue sync needed</p>
            {syncError.split("\n\n").map((part, index) => (
              <p
                key={`sync-err-${index}`}
                className={
                  index === 0
                    ? "mt-1 text-amber-900/90"
                    : "mt-2 font-mono text-xs leading-relaxed text-amber-900/80"
                }
              >
                {part}
              </p>
            ))}
            {onResubmit ? (
              <button
                type="button"
                onClick={() => void onResubmit()}
                disabled={syncing}
                className="mt-3 inline-flex h-9 items-center rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground disabled:opacity-60"
              >
                {syncing ? "Resubmitting…" : "Resubmit to review queue"}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function BecomeSellerApplicationForm({
  onSubmit,
  initial,
}: {
  onSubmit: (application: SellerApplicationInput) => void | Promise<void>;
  initial?: Partial<SellerApplicationInput>;
}) {
  const parsedOfferings = useMemo(
    () => parseInitialOfferings(initial?.servicesOffered),
    [initial?.servicesOffered]
  );

  const [step, setStep] = useState<FormStep>(1);
  const [submitting, setSubmitting] = useState(false);
  const [sellerType, setSellerType] = useState<SellerType | null>(
    initial?.sellerType ?? null
  );
  const [tradingName, setTradingName] = useState(initial?.tradingName ?? "");
  const [companyName, setCompanyName] = useState(initial?.companyName ?? "");
  const shopName = initial?.shopName ?? "";
  const [bio, setBio] = useState(initial?.bio ?? "");
  const [story, setStory] = useState(initial?.story ?? "");
  const [location, setLocation] = useState(initial?.location ?? "");
  const [professionalBackground, setProfessionalBackground] = useState(
    initial?.professionalBackground ?? ""
  );
  const [selectedOfferings, setSelectedOfferings] = useState<string[]>(
    () => parsedOfferings.selected
  );
  const [otherOfferingText, setOtherOfferingText] = useState(
    () => parsedOfferings.otherText
  );
  const [error, setError] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<FormErrorKind | null>(null);

  const isIndividual = sellerType === "individual";
  const isBusiness = sellerType === "business";

  function setValidationError(message: string) {
    setErrorKind("validation");
    setError(message);
  }

  function setSaveError(message: string) {
    setErrorKind("save");
    setError(message);
  }

  function clearFormError() {
    setError(null);
    setErrorKind(null);
  }

  function toggleOffering(label: string) {
    setSelectedOfferings((prev) => toggleOfferingSelection(prev, label));
    // Clear stale "select at least one" after the user actually picks something.
    clearFormError();
  }

  function validateStep1(): string | null {
    if (!sellerType) {
      return "Please choose Individual / Self-Employed or Business / Company.";
    }
    const resolvedShop =
      (isIndividual
        ? tradingName.trim() || shopName.trim()
        : companyName.trim() || shopName.trim()) || "";
    if (!resolvedShop) {
      return isIndividual
        ? "Add your trading name so shoppers know who you are."
        : "Add your company or brand name.";
    }
    if (!bio.trim()) {
      return "A short bio helps shoppers trust you — one or two sentences is enough.";
    }
    return null;
  }

  function goNext() {
    const stepError = validateStep1();
    if (stepError) {
      setValidationError(stepError);
      return;
    }
    clearFormError();
    setStep(2);
  }

  function goBack() {
    clearFormError();
    setStep(1);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (step !== 2) {
      goNext();
      return;
    }

    const step1Error = validateStep1();
    if (step1Error) {
      setValidationError(step1Error);
      setStep(1);
      return;
    }
    const offerings = validateSellerOfferings({
      selected: selectedOfferings,
      otherText: otherOfferingText,
      requireOfferings: isIndividual,
    });
    if (!offerings.ok) {
      setValidationError(offerings.error);
      return;
    }
    if (!sellerType) return;

    const resolvedShop =
      (isIndividual
        ? tradingName.trim() || shopName.trim()
        : companyName.trim() || shopName.trim()) || "";

    clearFormError();
    setSubmitting(true);
    try {
      await onSubmit({
        sellerType,
        shopName: resolvedShop,
        bio,
        story,
        location,
        tradingName: isIndividual
          ? tradingName.trim() || resolvedShop
          : undefined,
        servicesOffered: offerings.servicesOffered || undefined,
        professionalBackground: isIndividual
          ? professionalBackground
          : undefined,
        companyName: isBusiness
          ? companyName.trim() || resolvedShop
          : undefined,
      });
      // Parent flips to the pending confirmation screen (Step done).
    } catch (err) {
      const raw =
        err instanceof Error && err.message.trim()
          ? err.message
          : "Something went wrong saving your application. Please try again.";
      // Distinguish save failures from field validation (above).
      const message = raw.startsWith("Could not save")
        ? raw
        : `Could not save your application.\n\n${raw}`;
      setSaveError(message);
      setSubmitting(false);
    }
  }

  return (
    <Card className="overflow-hidden border-primary/20">
      <CardHeader className="border-b border-primary/10 bg-gradient-to-br from-emerald-50/80 via-cream to-background">
        <div className="mb-1 flex items-center gap-2 text-primary">
          <Leaf className="size-4" />
          <span className="text-xs font-semibold uppercase tracking-wide">
            Seller application
          </span>
        </div>
        <CardTitle className="font-heading">Tell us about your practice</CardTitle>
        <CardDescription>
          Two short steps. Solo professionals and companies use the same
          friendly review — we just ask for the right details.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-6">
        <SellerApplicationProgress step={step} />
        <form className="space-y-6" onSubmit={handleSubmit}>
          {step === 1 ? (
            <div className="space-y-5">
              <BecomeSellerPathCards
                sellerType={sellerType}
                onSelect={(type) => {
                  setSellerType(type);
                  clearFormError();
                }}
              />

              {sellerType ? (
                <div className="space-y-4 border-t border-border/60 pt-5">
                  <div>
                    <p className="text-sm font-semibold text-primary">
                      {isIndividual
                        ? "Your self-employed profile"
                        : "Your company profile"}
                    </p>
                    <FieldHint>
                      {isIndividual
                        ? "Trading name and a little about your practice."
                        : "Brand details shoppers will see on your public shop."}
                    </FieldHint>
                  </div>

                  {isIndividual ? (
                    <div>
                      <FieldLabel htmlFor="trading-name" required>
                        Trading name
                      </FieldLabel>
                      <input
                        id="trading-name"
                        required
                        value={tradingName}
                        onChange={(e) => setTradingName(e.target.value)}
                        placeholder="e.g. Leaf Counsel, River Studio"
                        className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm"
                      />
                      <FieldHint>
                        The name customers see — your practice, not necessarily
                        a registered company. Example: Leaf Counsel.
                      </FieldHint>
                    </div>
                  ) : (
                    <div>
                      <FieldLabel htmlFor="company-name" required>
                        Company / brand name
                      </FieldLabel>
                      <input
                        id="company-name"
                        required
                        value={companyName}
                        onChange={(e) => setCompanyName(e.target.value)}
                        placeholder="e.g. GreenNest Co."
                        className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm"
                      />
                      <FieldHint>
                        Your public shop name. Example: GreenNest Co.
                      </FieldHint>
                    </div>
                  )}

                  <div>
                    <FieldLabel htmlFor="bio" required>
                      Short bio
                    </FieldLabel>
                    <textarea
                      id="bio"
                      rows={2}
                      required
                      value={bio}
                      onChange={(e) => setBio(e.target.value)}
                      placeholder={
                        isIndividual
                          ? "One line that captures your eco mission as a solo practice"
                          : "One line that captures your brand’s eco mission"
                      }
                      className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm"
                    />
                    <FieldHint>
                      One or two sentences shoppers see first. Example: “I help
                      local makers cut packaging waste.”
                    </FieldHint>
                  </div>

                  <div>
                    <FieldLabel htmlFor="story" optional>
                      Your story
                    </FieldLabel>
                    <textarea
                      id="story"
                      rows={4}
                      value={story}
                      onChange={(e) => setStory(e.target.value)}
                      placeholder="Why you started, who you serve, the change you want to grow…"
                      className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm"
                    />
                    <FieldHint>
                      Why you started and who you serve. Example: “After years
                      in fashion, I rebuild textiles into everyday gear.”
                    </FieldHint>
                  </div>

                  <div>
                    <FieldLabel htmlFor="location" optional>
                      Location
                    </FieldLabel>
                    <input
                      id="location"
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      placeholder="e.g. Lea Valley, East London · pickup or local delivery"
                      className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm"
                    />
                    <FieldHint>
                      Neighbourhood or delivery area. Example: Lea Valley, East
                      London · pickup or local delivery.
                    </FieldHint>
                  </div>

                  {isIndividual ? (
                    <div>
                      <FieldLabel htmlFor="background" optional>
                        Professional background
                      </FieldLabel>
                      <textarea
                        id="background"
                        rows={3}
                        value={professionalBackground}
                        onChange={(e) =>
                          setProfessionalBackground(e.target.value)
                        }
                        placeholder="Credentials, years of practice, who you typically help…"
                        className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm"
                      />
                      <FieldHint>
                        Credentials or years of practice. Example: “8 years
                        advising regenerative farms on contracts.”
                      </FieldHint>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="space-y-5">
              <div>
                <p className="text-sm font-semibold text-primary">
                  What will you offer?
                </p>
                <FieldHint>
                  Select every service or product type you plan to list. You can
                  change this after approval.
                </FieldHint>
              </div>

              <OfferingPicker
                selected={selectedOfferings}
                otherText={otherOfferingText}
                onToggle={toggleOffering}
                onOtherTextChange={(value) => {
                  setOtherOfferingText(value);
                  clearFormError();
                }}
                required={isIndividual}
              />
            </div>
          )}

          {error ? (
            <div
              className={
                errorKind === "save"
                  ? "rounded-lg border border-amber-300/80 bg-amber-50 px-3 py-2 text-sm text-amber-950"
                  : "rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
              }
              role="alert"
            >
              {errorKind === "save" ? (
                <p className="font-medium">Application not saved</p>
              ) : (
                <p className="font-medium">Please fix the form</p>
              )}
              {error.split("\n\n").map((part, index) => (
                <p
                  key={`form-err-${index}`}
                  className={
                    index === 0
                      ? "mt-1 whitespace-pre-wrap"
                      : "mt-2 font-mono text-xs leading-relaxed opacity-90"
                  }
                >
                  {part}
                </p>
              ))}
            </div>
          ) : null}

          <div className="flex flex-col gap-3 border-t border-border/60 pt-4 sm:flex-row sm:items-center">
            {step === 2 ? (
              <Button
                type="button"
                variant="outline"
                className="gap-2 sm:w-auto"
                onClick={goBack}
                disabled={submitting}
              >
                <ArrowLeft className="size-4" />
                Back
              </Button>
            ) : null}
            {step === 1 ? (
              <Button
                type="button"
                className="w-full gap-2 sm:ml-auto sm:w-auto"
                disabled={!sellerType}
                onClick={goNext}
              >
                Next
                <ArrowRight className="size-4" />
              </Button>
            ) : (
              <Button
                type="submit"
                className="w-full gap-2 sm:ml-auto sm:w-auto"
                disabled={submitting}
              >
                <Briefcase className="size-4" />
                {submitting ? "Submitting…" : "Submit seller application"}
              </Button>
            )}
          </div>
          <p className="text-center text-sm text-foreground/75">
            Free to apply. We&apos;ll email when your shop is approved.
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
