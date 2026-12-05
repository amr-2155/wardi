import type { Metadata, Viewport } from "next";
import { Cairo } from "next/font/google";
import localFont from "next/font/local";
import { LocaleProvider } from "@/components/LocaleProvider";
import "./globals.css";

const cairo = Cairo({
  variable: "--font-cairo",
  subsets: ["arabic", "latin"],
  display: "swap",
});

/* Bundled official Amiri Quran (amirifont.org, OFL): the Google Fonts subset
   breaks cursive joining whenever a letter carries a diacritic (a medial ن
   renders in its final form), which made Quranic text look "broken". The full
   font keeps every OpenType lookup, and bundling it removes the runtime
   request to Google Fonts. */
const amiriQuran = localFont({
  src: "./fonts/AmiriQuran.woff2",
  variable: "--font-quran-var",
  weight: "400",
  display: "swap",
});

/* Header card (Amr, 1.5.27): Aref Ruqaa Bold for the surah name (calligraphic
   ruqaa, SIL OFL 1.1, github.com/alif-type/aref-ruqaa) and Amiri Regular
   (Arabic subset, SIL OFL 1.1, github.com/aliftype/amiri) for the meta line.
   Licence texts sit next to the files. */
const arefRuqaa = localFont({
  src: "./fonts/ArefRuqaa-Bold.ttf",
  variable: "--font-ruqaa-var",
  weight: "700",
  display: "swap",
});
const amiriText = localFont({
  src: "./fonts/Amiri-Regular-ar.ttf",
  variable: "--font-amiri-var",
  weight: "400",
  display: "swap",
});

export const metadata: Metadata = {
  title: "وردي",
  description: "مساعدك في متابعة وردك اليومي وقراءة القرآن",
  applicationName: "وردي",
  appleWebApp: {
    capable: true,
    title: "وردي",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  /* cover lets the WebView draw edge-to-edge so env(safe-area-inset-*) carry
     real values on the device; without it every inset resolves to 0. */
  viewportFit: "cover",
  themeColor: "#123b30",
};

const THEME_SCRIPT = `(function () {
  try {
    var stored = localStorage.getItem("ward:v2:settings");
    var theme = "system";
    if (stored) {
      var parsed = JSON.parse(stored);
      if (parsed && (parsed.theme === "light" || parsed.theme === "dark" || parsed.theme === "system")) {
        theme = parsed.theme;
      }
    }
    var dark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
  } catch (e) {}
})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="ar"
      dir="rtl"
      suppressHydrationWarning
      className={`${cairo.variable} ${amiriQuran.variable} ${arefRuqaa.variable} ${amiriText.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col bg-bg text-ink">
        <LocaleProvider>{children}</LocaleProvider>
      </body>
    </html>
  );
}
