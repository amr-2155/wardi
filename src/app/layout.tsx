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

/* Header card (Amr, 1.5.27): Lateef Bold for the surah name (Amr's pick, SIL OFL 1.1,
   github.com/silnrsi/font-lateef) and Amiri Regular
   (Arabic subset, SIL OFL 1.1, github.com/aliftype/amiri) for the meta line.
   Licence texts sit next to the files. */
const lateefName = localFont({
  src: "./fonts/Lateef-Bold.ttf",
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

/* The adhkar reading faces (Amr, 29 Dec 2026: «زود خطوط»). Google Fonts
   Arabic subsets — the range that carries the letters, the tashkeel and the
   Arabic-Indic digits — bundled as woff2 so nothing is fetched at runtime and
   each one costs a few dozen kilobytes. Licence texts sit beside the files.
   The note above is why the Quran face stays the full Amiri Quran: a subset can
   break cursive joining under a diacritic, so every face below is checked on a
   dhikr that carries a shadda and a tanween before it ships. */
const scheherazade = localFont({
  src: "./fonts/scheherazade.woff2",
  variable: "--font-scheherazade-var",
  weight: "400",
  display: "swap",
});
const notoNaskh = localFont({
  src: "./fonts/notonaskh.woff2",
  variable: "--font-notonaskh-var",
  weight: "400",
  display: "swap",
});
const tajawal = localFont({
  src: "./fonts/tajawal.woff2",
  variable: "--font-tajawal-var",
  weight: "400",
  display: "swap",
});
const almarai = localFont({
  src: "./fonts/almarai.woff2",
  variable: "--font-almarai-var",
  weight: "400",
  display: "swap",
});
const notoKufi = localFont({
  src: "./fonts/notokufi.woff2",
  variable: "--font-notokufi-var",
  weight: "400",
  display: "swap",
});

const notosansFace = localFont({
  src: "./fonts/notosans.woff2",
  variable: "--font-notosans-var",
  weight: "400",
  display: "swap",
});
const plexsansFace = localFont({
  src: "./fonts/plexsans.woff2",
  variable: "--font-plexsans-var",
  weight: "400",
  display: "swap",
});
const readexFace = localFont({
  src: "./fonts/readex.woff2",
  variable: "--font-readex-var",
  weight: "400",
  display: "swap",
});
const rubikFace = localFont({
  src: "./fonts/rubik.woff2",
  variable: "--font-rubik-var",
  weight: "400",
  display: "swap",
});
const alexandriaFace = localFont({
  src: "./fonts/alexandria.woff2",
  variable: "--font-alexandria-var",
  weight: "400",
  display: "swap",
});
const elmessiriFace = localFont({
  src: "./fonts/elmessiri.woff2",
  variable: "--font-elmessiri-var",
  weight: "400",
  display: "swap",
});
const harmattanFace = localFont({
  src: "./fonts/harmattan.woff2",
  variable: "--font-harmattan-var",
  weight: "400",
  display: "swap",
});
const markaziFace = localFont({
  src: "./fonts/markazi.woff2",
  variable: "--font-markazi-var",
  weight: "400",
  display: "swap",
});
const madaFace = localFont({
  src: "./fonts/mada.woff2",
  variable: "--font-mada-var",
  weight: "400",
  display: "swap",
});
const vazirmatnFace = localFont({
  src: "./fonts/vazirmatn.woff2",
  variable: "--font-vazirmatn-var",
  weight: "400",
  display: "swap",
});
const kufamFace = localFont({
  src: "./fonts/kufam.woff2",
  variable: "--font-kufam-var",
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
      if (parsed && (parsed.theme === "light" || parsed.theme === "dark" || parsed.theme === "black" || parsed.theme === "system")) {
        theme = parsed.theme;
      }
    }
    var dark = theme === "dark" || theme === "black" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.classList.toggle("black", theme === "black");
  } catch (e) {}
})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="ar"
      dir="rtl"
      suppressHydrationWarning
      className={`${cairo.variable} ${amiriQuran.variable} ${lateefName.variable} ${amiriText.variable} ${scheherazade.variable} ${notoNaskh.variable} ${tajawal.variable} ${almarai.variable} ${notoKufi.variable} ${notosansFace.variable} ${plexsansFace.variable} ${readexFace.variable} ${rubikFace.variable} ${alexandriaFace.variable} ${elmessiriFace.variable} ${harmattanFace.variable} ${markaziFace.variable} ${madaFace.variable} ${vazirmatnFace.variable} ${kufamFace.variable} h-full antialiased`}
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
