"use client";

import { WifiOff } from "lucide-react";
import { useConnectivity } from "@/lib/net/connectivity";
import { useLocale } from "@/lib/locale";

/**
 * A thin bar while the phone has no connection.
 *
 * Nothing in the app said so before: recitation and tafsir simply failed, and
 * the reader was left to guess why. The mushaf itself keeps working offline —
 * the dataset is bundled and cached — so the bar says what does need the
 * network instead of implying the whole app is broken.
 */
export function ConnectivityBanner() {
  const online = useConnectivity();
  const { t } = useLocale();
  if (online) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 top-0 z-[60] mx-auto flex w-full max-w-lg items-center justify-center gap-1.5 bg-danger px-4 pb-1.5 text-[10.5px] font-black text-white"
      style={{ paddingTop: "max(0.3rem, env(safe-area-inset-top))" }}
    >
      <WifiOff size={12} strokeWidth={2.6} />
      {t("net.offline")}
    </div>
  );
}
