"use client";

import { IconLibrary, IconProgress, IconSettings, IconWardi } from "@/components/wardi-icons";
import { useLocale } from "@/lib/locale";
import type { TabId } from "@/lib/types";

const ITEMS: { id: TabId; labelKey: string; icon: typeof IconWardi }[] = [
  { id: "home", labelKey: "nav.home", icon: IconWardi },
  { id: "progress", labelKey: "nav.progress", icon: IconProgress },
  { id: "library", labelKey: "nav.library", icon: IconLibrary },
  { id: "settings", labelKey: "nav.settings", icon: IconSettings },
];

export function BottomNav({
  active,
  onChange,
  onDark = false,
}: {
  active: TabId;
  onChange: (tab: TabId) => void;
  /* Home paints its own deep-green canvas in both themes, so the bar that sits
     over it takes the same treatment. Every other tab keeps the theme bar. */
  onDark?: boolean;
}) {
  const { t } = useLocale();
  return (
    <nav
      className={`fixed inset-x-0 bottom-0 z-40 border-t pb-[env(safe-area-inset-bottom)] backdrop-blur ${
        onDark ? "border-white/10 bg-[#07160f]/92" : "border-line bg-surface/95"
      }`}
    >
      <div className="mx-auto grid max-w-lg grid-cols-4">
        {ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChange(item.id)}
              aria-current={isActive ? "page" : undefined}
              className="flex flex-col items-center gap-1 py-3 transition"
            >
              {/* One stroke weight for every state: the active tab is
                  marked by the gold pill and the label, not by a heavier
                  glyph, so the row reads evenly. */}
              <span
                className={`flex h-8 w-14 items-center justify-center rounded-full transition ${
                  isActive
                    ? onDark
                      ? "bg-gold/18 text-gold"
                      : "bg-gold-soft text-gold-strong"
                    : onDark
                      ? "text-white/60"
                      : "text-muted"
                }`}
              >
                <Icon size={22} strokeWidth={1.8} />
              </span>
              <span
                className={`text-[10px] font-bold ${
                  isActive ? (onDark ? "text-gold" : "text-primary-ink") : onDark ? "text-white/60" : "text-muted"
                }`}
              >
                {t(item.labelKey)}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
