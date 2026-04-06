"use client";

export function LoadingOverlay({ show, label = "Loading…" }: { show: boolean; label?: string }) {
  if (!show) return null;
  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-neutral-950/70 backdrop-blur-[1px]"
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-neutral-700 bg-neutral-900 px-8 py-6 shadow-xl">
        <div className="size-8 animate-spin rounded-full border-2 border-neutral-600 border-t-white" />
        <p className="text-sm text-neutral-300">{label}</p>
      </div>
    </div>
  );
}
