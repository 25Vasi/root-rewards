"use client";

import { HelpCircle, Mic, Square } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  VOICE_NAV_GREETING_SPOKEN,
  VOICE_NAV_HELP_LINES,
  handleSiteVoiceTranscript,
  isLikelyVoiceGreetingEcho,
  isSpeechRecognitionSupported,
  startListening,
  unlockSpeechSynthesis,
  type SpeechRecognitionHandle,
} from "@/lib/voice-nav";
import { cn } from "@/lib/utils";

/** If utterance onend never fires, still re-arm so listening is not hung. */
const SPEAK_REARM_SAFETY_MS = 9000;
/** Short cushion after TTS so the mic does not catch room/Bluetooth echo. */
const POST_SPEAK_ECHO_CUSHION_MS = 400;

type VoiceNavControlProps = {
  /** icon = compact header mic; menu = mobile drawer row; panel = Ask Leafy strip */
  variant?: "icon" | "menu" | "panel";
  className?: string;
  onAfterNavigate?: () => void;
};

export function VoiceNavControl({
  variant = "icon",
  className,
  onAfterNavigate,
}: VoiceNavControlProps) {
  const router = useRouter();
  const pathname = usePathname();
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<SpeechRecognitionHandle | null>(null);
  const rearmTimerRef = useRef<number | null>(null);
  const rearmGenerationRef = useRef(0);
  /** True after a greeting until the next real command / stop / navigate. */
  const awaitingFollowUpRef = useRef(false);
  const [listening, setListening] = useState(false);
  const [supported, setSupported] = useState(true);
  const [status, setStatus] = useState<string | null>(null);
  const [interim, setInterim] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [offerOpen, setOfferOpen] = useState<{
    href: string;
    label: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);

  function clearRearmTimer() {
    if (rearmTimerRef.current != null) {
      window.clearTimeout(rearmTimerRef.current);
      rearmTimerRef.current = null;
    }
    rearmGenerationRef.current += 1;
  }

  /**
   * Re-arm after the spoken reply ends (utterance onend). A safety timeout
   * covers missing onend so listening cannot hang forever.
   */
  function scheduleFollowUpListen(speakEnded: Promise<void>) {
    const generation = rearmGenerationRef.current;
    let settled = false;

    const rearm = () => {
      if (settled) return;
      settled = true;
      if (rearmTimerRef.current != null) {
        window.clearTimeout(rearmTimerRef.current);
        rearmTimerRef.current = null;
      }
      if (generation !== rearmGenerationRef.current) return;
      if (handleRef.current) return;
      rearmTimerRef.current = window.setTimeout(() => {
        rearmTimerRef.current = null;
        if (generation !== rearmGenerationRef.current) return;
        if (handleRef.current) return;
        beginListening({ preserveStatus: true });
      }, POST_SPEAK_ECHO_CUSHION_MS);
    };

    // Missing onend must not suppress listening indefinitely.
    rearmTimerRef.current = window.setTimeout(rearm, SPEAK_REARM_SAFETY_MS);
    void speakEnded.then(rearm).catch(rearm);
  }

  useEffect(() => {
    setSupported(isSpeechRecognitionSupported());
  }, []);

  useEffect(() => {
    return () => {
      clearRearmTimer();
      handleRef.current?.stop();
      handleRef.current = null;
    };
  }, []);

  useEffect(() => {
    clearRearmTimer();
    awaitingFollowUpRef.current = false;
    setShowHelp(false);
    setOfferOpen(null);
    setPanelOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!status || listening || showHelp || offerOpen) return;
    const timer = window.setTimeout(() => setStatus(null), 10000);
    return () => window.clearTimeout(timer);
  }, [status, listening, showHelp, offerOpen]);

  useEffect(() => {
    if (!panelOpen && !listening) return;
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        clearRearmTimer();
        setPanelOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [panelOpen, listening]);

  function stopListening() {
    clearRearmTimer();
    awaitingFollowUpRef.current = false;
    handleRef.current?.stop();
    handleRef.current = null;
    setListening(false);
    setInterim(null);
  }

  function applyTranscript(transcript: string): {
    keepListening: boolean;
    speakEnded: Promise<void>;
  } {
    // Mic often hears our own welcome TTS right after a greeting re-arm.
    if (
      awaitingFollowUpRef.current &&
      isLikelyVoiceGreetingEcho(transcript, VOICE_NAV_GREETING_SPOKEN)
    ) {
      setShowHelp(false);
      setError(null);
      setPanelOpen(true);
      return { keepListening: true, speakEnded: Promise.resolve() };
    }

    let resolveSpeak!: () => void;
    const speakEnded = new Promise<void>((resolve) => {
      resolveSpeak = resolve;
    });

    const action = handleSiteVoiceTranscript(transcript, {
      pathname,
      navigate: (href) => {
        router.push(href);
        onAfterNavigate?.();
      },
      onSpeakEnd: () => resolveSpeak(),
    });
    setStatus(action.status);
    setError(null);
    setPanelOpen(true);
    setOfferOpen(action.offerOpen ?? null);
    if (action.showHelp) setShowHelp(true);
    else setShowHelp(false);
    const keep = Boolean(action.keepListening);
    awaitingFollowUpRef.current = keep;
    return { keepListening: keep, speakEnded };
  }

  function acceptOfferOpen() {
    if (!offerOpen) return;
    clearRearmTimer();
    router.push(offerOpen.href);
    setStatus(`Opening ${offerOpen.label.replace(/^Open\s+/i, "")} for you…`);
    setOfferOpen(null);
    onAfterNavigate?.();
  }

  function beginListening(opts?: {
    /** Preserve greeting / prior status while waiting for the next command. */
    preserveStatus?: boolean;
  }) {
    if (!isSpeechRecognitionSupported()) {
      setSupported(false);
      setError(
        "Voice help isn’t available in this browser. Try Chrome or Edge — the menu and buttons still work fine."
      );
      setShowHelp(true);
      setPanelOpen(true);
      setStatus("Speech recognition isn’t supported here — tap Commands for ideas.");
      return;
    }

    // Unlock TTS inside the user gesture (mic tap) before recognition starts.
    unlockSpeechSynthesis();

    clearRearmTimer();
    handleRef.current?.stop();
    handleRef.current = null;
    setError(null);
    if (!opts?.preserveStatus) {
      awaitingFollowUpRef.current = false;
      setStatus("Listening… say hi, or try “Open Buy Local” or “Help”");
      setShowHelp(false);
      setOfferOpen(null);
    }
    setInterim(null);
    setListening(true);
    setPanelOpen(true);

    let shouldRearm = false;
    let pendingSpeakEnded: Promise<void> = Promise.resolve();
    const handle = startListening({
      continuous: false,
      onInterim: (text) => setInterim(text),
      onSpeechStart: () => {
        // Keep the welcome message visible while we re-listen after a greeting.
        if (!opts?.preserveStatus) {
          setStatus("Hearing you… go ahead");
        }
      },
      onResult: (transcript) => {
        // Stop mic before TTS so mobile browsers do not suppress speech audio.
        try {
          handleRef.current?.stop();
        } catch {
          // ignore — startListening also stops on final result
        }
        const result = applyTranscript(transcript);
        shouldRearm = result.keepListening;
        pendingSpeakEnded = result.speakEnded;
      },
      onError: (message, meta) => {
        clearRearmTimer();
        setInterim(null);

        // After a greeting, silence / empty catch should wait quietly — not open examples.
        if (awaitingFollowUpRef.current && meta?.soft) {
          shouldRearm = true;
          pendingSpeakEnded = Promise.resolve();
          setError(null);
          setShowHelp(false);
          setPanelOpen(true);
          return;
        }

        shouldRearm = false;
        awaitingFollowUpRef.current = false;
        setError(message);
        setStatus(null);
        setShowHelp(true);
        setPanelOpen(true);
      },
      onEnd: () => {
        setListening(false);
        setInterim(null);
        handleRef.current = null;
        if (!shouldRearm) return;
        scheduleFollowUpListen(pendingSpeakEnded);
      },
    });
    handleRef.current = handle;
  }

  function startVoiceNav() {
    beginListening();
  }

  function toggleListen() {
    // Prime speechSynthesis on every mic gesture (required on iOS / mobile Chrome).
    unlockSpeechSynthesis();
    if (listening) {
      stopListening();
      setStatus(null);
      return;
    }
    startVoiceNav();
  }

  const statusBlock = (
    <div
      className="space-y-2 text-xs leading-relaxed sm:text-sm"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      {interim && listening ? (
        <p className="text-muted-foreground">
          Hearing: <span className="text-foreground">“{interim}”</span>
        </p>
      ) : null}
      {status ? (
        <p className="font-medium text-emerald-900">{status}</p>
      ) : null}
      {offerOpen ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="min-h-9 border-emerald-300 bg-white text-emerald-950"
          onClick={acceptOfferOpen}
        >
          {offerOpen.label}
        </Button>
      ) : null}
      {error ? <p className="text-amber-900">{error}</p> : null}
      {!supported ? (
        <p className="text-muted-foreground">
          Speech recognition isn’t supported here. Use the menu links — everything
          still works without voice.
        </p>
      ) : null}
    </div>
  );

  const helpList = showHelp ? (
    <ul
      id={panelId}
      className="mt-2 grid gap-1.5 rounded-xl border border-emerald-200/80 bg-white/90 px-3 py-2.5 text-xs text-emerald-950 sm:text-sm"
    >
      <li className="mb-0.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-800/70">
        Friendly examples
      </li>
      {VOICE_NAV_HELP_LINES.map((line) => (
        <li key={line} className="leading-snug">
          “{line}”
        </li>
      ))}
    </ul>
  ) : null;

  if (variant === "menu") {
    return (
      <div className={cn("flex flex-col gap-2", className)}>
        <p className="px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          Voice help
        </p>
        <div className="flex gap-2">
          <Button
            type="button"
            variant={listening ? "default" : "outline"}
            className={cn(
              "min-h-12 flex-1 justify-start gap-2.5 text-sm font-semibold",
              listening && "bg-red-600 text-white hover:bg-red-600/90"
            )}
            aria-pressed={listening}
            aria-label={
              listening
                ? "Stop site voice help"
                : "Site voice help — open pages and stores by voice"
            }
            onClick={toggleListen}
          >
            {listening ? (
              <Square className="size-5 shrink-0" aria-hidden />
            ) : (
              <Mic className="size-5 shrink-0" aria-hidden />
            )}
            {listening ? "Listening… tap to stop" : "Voice help"}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-12 shrink-0"
            aria-label="Show site voice commands"
            aria-expanded={showHelp}
            aria-controls={panelId}
            onClick={() => setShowHelp((v) => !v)}
          >
            <HelpCircle className="size-5" />
          </Button>
        </div>
        {statusBlock}
        {helpList}
      </div>
    );
  }

  if (variant === "panel") {
    return (
      <div
        className={cn(
          "rounded-2xl border border-emerald-300/80 bg-emerald-50/50 p-3 sm:p-3.5",
          className
        )}
      >
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-medium text-primary">Site voice help</p>
          <Button
            type="button"
            size="sm"
            variant={listening ? "default" : "outline"}
            className={cn(
              "min-h-10 gap-1.5 border-emerald-300 bg-white",
              listening && "border-transparent bg-red-600 text-white hover:bg-red-600/90"
            )}
            aria-pressed={listening}
            aria-label={
              listening
                ? "Stop site voice help"
                : "Site voice help — navigate by voice"
            }
            onClick={toggleListen}
          >
            <Mic className={cn("size-3.5", listening && "animate-pulse")} />
            {listening ? "Listening…" : "Voice help"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="min-h-10 gap-1.5"
            aria-expanded={showHelp}
            onClick={() => setShowHelp((v) => !v)}
          >
            <HelpCircle className="size-3.5" />
            Commands
          </Button>
        </div>
        <p className="mt-1.5 text-xs text-muted-foreground">
          Opens pages and Buy Local stores — say hi anytime for a quick welcome.{" "}
          <strong className="font-medium text-foreground">Speak</strong> above is
          only for shopping questions — it won’t run site navigation.
        </p>
        <div className="mt-2">{statusBlock}</div>
        {helpList}
      </div>
    );
  }

  return (
    <div className={cn("relative isolate shrink-0", className)} ref={rootRef}>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={cn(
          "relative z-10 min-h-11 min-w-11 shrink-0 p-0",
          listening && "bg-red-600 text-white hover:bg-red-600/90"
        )}
        aria-pressed={listening}
        aria-label={
          listening ? "Stop site voice help" : "Site voice help — speak a command"
        }
        title="Site voice help"
        onClick={toggleListen}
        onContextMenu={(e) => {
          e.preventDefault();
          setPanelOpen(true);
          setShowHelp(true);
        }}
      >
        <Mic className={cn("size-4", listening && "animate-pulse")} />
      </Button>
      {(panelOpen || listening) && (
        <div
          className={cn(
            // Keep the panel fully on-canvas under 768px (mic sits near the right edge)
            "z-50 mt-2 rounded-2xl border border-emerald-200 bg-cream p-3 shadow-lg",
            "absolute top-full right-0 w-[min(19rem,calc(100dvw-1.5rem))]",
            "max-md:fixed max-md:top-14 max-md:right-3 max-md:left-3 max-md:mt-1 max-md:w-auto max-md:max-w-none sm:max-md:top-16"
          )}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800/80">
              Site voice help
            </p>
            <button
              type="button"
              className="text-xs font-medium text-primary underline-offset-2 hover:underline"
              onClick={() => setShowHelp((v) => !v)}
            >
              {showHelp ? "Hide" : "Commands"}
            </button>
          </div>
          {statusBlock}
          {helpList}
        </div>
      )}
    </div>
  );
}
