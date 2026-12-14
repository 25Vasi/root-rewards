"use client";

import { AlertCircle, Check, Info, ShoppingBag, X } from "lucide-react";
import Link from "next/link";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { cn } from "@/lib/utils";

type ToastAction = {
  label: string;
  href: string;
};

type ToastTone = "success" | "info" | "error" | "cart";

type ToastMessage = {
  id: number;
  title: string;
  description?: string;
  tone: ToastTone;
  action?: ToastAction;
};

type ToastOpts = {
  tone?: ToastTone;
  accent?: "default" | "cart";
  action?: ToastAction;
};

type ToastContextValue = {
  showSuccess: (
    title: string,
    description?: string,
    opts?: ToastOpts
  ) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

function ToastIcon({ tone }: { tone: ToastTone }) {
  if (tone === "cart") {
    return <ShoppingBag className="size-4" strokeWidth={2.5} />;
  }
  if (tone === "error") {
    return <AlertCircle className="size-4" strokeWidth={2.5} />;
  }
  if (tone === "info") {
    return <Info className="size-4" strokeWidth={2.5} />;
  }
  return <Check className="size-4" strokeWidth={2.5} />;
}

export function AppToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showSuccess = useCallback(
    (title: string, description?: string, opts?: ToastOpts) => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      const tone: ToastTone =
        opts?.tone ??
        (opts?.accent === "cart" ? "cart" : "success");
      setToasts((prev) => [
        ...prev.slice(-2),
        {
          id,
          title,
          description,
          tone,
          action: opts?.action,
        },
      ]);
      const ms =
        tone === "error" ? 5200 : opts?.action ? 5600 : 3600;
      window.setTimeout(() => dismiss(id), ms);
    },
    [dismiss]
  );

  const value = useMemo(() => ({ showSuccess }), [showSuccess]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {/*
        Lifted above SupportChat FAB + Ask Leafy section nav / safe-area.
        Desktop: clears the right-side chat FAB; mobile: clears bottom chrome.
      */}
      <div
        className="pointer-events-none fixed inset-x-0 bottom-[max(5.5rem,calc(env(safe-area-inset-bottom)+4.5rem))] z-[100] flex flex-col items-center gap-2 px-3 sm:bottom-24 sm:items-end sm:px-6"
        aria-live="polite"
        aria-relevant="additions text"
      >
        {toasts.map((toast) => {
          const isCart = toast.tone === "cart";
          const isError = toast.tone === "error";
          const isInfo = toast.tone === "info";
          return (
            <div
              key={toast.id}
              role="status"
              className={cn(
                "pointer-events-auto w-full max-w-sm overflow-hidden rounded-2xl border shadow-lg backdrop-blur-md",
                "animate-[fb-fade-up_0.35s_ease-out]",
                isCart
                  ? "border-emerald-700/40 bg-emerald-900 text-cream shadow-emerald-900/25"
                  : isError
                    ? "border-rose-200 bg-rose-50/95 text-rose-950 shadow-rose-900/10"
                    : isInfo
                      ? "border-sky-200 bg-sky-50/95 text-sky-950 shadow-sky-900/10"
                      : "border-emerald-200 bg-cream/95 text-emerald-950 shadow-emerald-900/10"
              )}
            >
              <div className="flex items-start gap-3 px-4 py-3.5 text-sm">
                <span
                  className={cn(
                    "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full",
                    isCart
                      ? "bg-cream/15 text-cream"
                      : isError
                        ? "bg-rose-100 text-rose-800"
                        : isInfo
                          ? "bg-sky-100 text-sky-800"
                          : "bg-emerald-100 text-emerald-800"
                  )}
                >
                  <ToastIcon tone={toast.tone} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium leading-snug">{toast.title}</p>
                  {toast.description && (
                    <p
                      className={cn(
                        "mt-0.5 text-xs leading-relaxed",
                        isCart
                          ? "text-cream/75"
                          : isError
                            ? "text-rose-900/75"
                            : isInfo
                              ? "text-sky-900/75"
                              : "text-emerald-900/70"
                      )}
                    >
                      {toast.description}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => dismiss(toast.id)}
                  className={cn(
                    "rounded-md p-1 transition-colors",
                    isCart
                      ? "text-cream/60 hover:bg-cream/10 hover:text-cream"
                      : isError
                        ? "text-rose-800/60 hover:bg-rose-100 hover:text-rose-950"
                        : isInfo
                          ? "text-sky-800/60 hover:bg-sky-100 hover:text-sky-950"
                          : "text-emerald-800/60 hover:bg-emerald-100 hover:text-emerald-950"
                  )}
                  aria-label="Dismiss"
                >
                  <X className="size-3.5" />
                </button>
              </div>
              {toast.action && (
                <Link
                  href={toast.action.href}
                  onClick={() => dismiss(toast.id)}
                  className={cn(
                    "block border-t px-4 py-2.5 text-center text-sm font-semibold transition-colors",
                    isCart
                      ? "border-cream/15 bg-cream/10 text-cream hover:bg-cream/20"
                      : "border-emerald-200 bg-emerald-50/80 text-emerald-900 hover:bg-emerald-100"
                  )}
                >
                  {toast.action.label}
                </Link>
              )}
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useAppToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useAppToast must be used within AppToastProvider");
  }
  return ctx;
}

/** @deprecated Prefer useAppToast — kept for settings imports */
export const useSettingsToast = useAppToast;
export const SettingsToastProvider = AppToastProvider;
