"use client";

import { Check, Share2 } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { useAppToast } from "@/components/ui/app-toast";
import {
  ASK_LEAFY_SENDER_NOTE_MAX,
  buildAskLeafyShareText,
  buildAskLeafyShareUrl,
  describeShareResult,
  sanitizeSenderNote,
  shareOrCopy,
  type AskLeafyShareMatchInput,
} from "@/lib/ask-leafy-share";

export function AskLeafyShareButton({
  question,
  matchCount,
  summary,
  productIds,
  productNames,
  categoryHint,
  labels,
  cityId,
  maxMiles,
  kind = "vision",
  className,
}: AskLeafyShareMatchInput & {
  className?: string;
}) {
  const { showSuccess } = useAppToast();
  const noteId = useId();
  const [status, setStatus] = useState<"idle" | "copied" | "shared">("idle");
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");

  async function share() {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "";
    const pathname =
      typeof window !== "undefined" ? window.location.pathname : "/recommend";
    const senderNote = sanitizeSenderNote(noteDraft);
    const url = buildAskLeafyShareUrl({
      origin,
      pathname,
      question,
      summary,
      productIds,
      categoryHint,
      labels,
      cityId,
      maxMiles,
      kind,
      senderNote,
    });
    const text = buildAskLeafyShareText({
      question,
      matchCount,
      summary,
      productNames,
      senderNote,
    });
    const title = "Ask Leafy · Forest Buddies";

    const result = await shareOrCopy({ title, text, url });
    const feedback = describeShareResult(result, "match");
    if (feedback) {
      showSuccess(feedback.title, feedback.description, {
        tone: feedback.tone,
      });
    }

    if (result === "shared") {
      setStatus("shared");
      window.setTimeout(() => setStatus("idle"), 2000);
    } else if (result === "copied") {
      setStatus("copied");
      window.setTimeout(() => setStatus("idle"), 2200);
    }
  }

  const label =
    status === "copied"
      ? "Link copied"
      : status === "shared"
        ? "Shared"
        : "Share this match";

  const noteLen = noteDraft.length;
  const noteOver = noteLen > ASK_LEAFY_SENDER_NOTE_MAX;

  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          className="min-h-11 gap-2 rounded-2xl border-emerald-300/90 bg-white/90 text-sm font-semibold text-emerald-950"
          onClick={() => void share()}
          aria-live="polite"
        >
          {status === "copied" || status === "shared" ? (
            <Check className="size-4 text-emerald-800" aria-hidden />
          ) : (
            <Share2 className="size-4" aria-hidden />
          )}
          {label}
        </Button>
        <button
          type="button"
          className="min-h-10 rounded-xl px-2.5 text-xs font-semibold text-emerald-900/80 underline-offset-2 hover:text-emerald-950 hover:underline"
          aria-expanded={noteOpen}
          aria-controls={noteId}
          onClick={() => setNoteOpen((open) => !open)}
        >
          {noteOpen
            ? "Hide note"
            : noteDraft.trim()
              ? "Edit note"
              : "Add a note"}
        </button>
      </div>
      {noteOpen ? (
        <div id={noteId} className="mt-2 max-w-sm">
          <label
            htmlFor={`${noteId}-input`}
            className="mb-1 block text-xs font-medium text-muted-foreground"
          >
            Optional note for your friend
          </label>
          <textarea
            id={`${noteId}-input`}
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value.slice(0, ASK_LEAFY_SENDER_NOTE_MAX))}
            maxLength={ASK_LEAFY_SENDER_NOTE_MAX}
            rows={2}
            placeholder="e.g. Thought you’d like this for the picnic"
            className="w-full resize-none rounded-xl border border-emerald-200/90 bg-white/95 px-3 py-2 text-sm leading-snug text-emerald-950 shadow-inner placeholder:text-muted-foreground/70 focus:outline-none focus:ring-2 focus:ring-ring"
          />
          <p
            className={`mt-1 text-[11px] tabular-nums ${
              noteOver ? "text-amber-800" : "text-muted-foreground"
            }`}
          >
            {noteLen}/{ASK_LEAFY_SENDER_NOTE_MAX} — included in the link only when
            filled in
          </p>
        </div>
      ) : null}
    </div>
  );
}
