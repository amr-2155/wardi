/**
 * A readable name for a coordinate pair.
 *
 * The prayer card used to show the raw numbers ("30.04, 31.24") as the only
 * description of where the times come from. Numbers are not a place: a reader
 * glancing at the bar cannot tell whether the app is praying for Cairo or for
 * a spot in the desert. There is no reverse-geocoding service here on purpose
 * -- the app is offline-first and must not send the reader's position anywhere
 * -- so this is a small offline table of cities and the nearest one wins.
 *
 * Honest by construction: outside `maxKm` of every entry the function returns
 * null and the caller says "current location" instead of inventing a city.
 */

export type Place = { ar: string; en: string; lat: number; lon: number };

/** Cities whose prayer times readers of this app actually use. */
const PLACES: Place[] = [
  // Egypt
  { ar: "القاهرة", en: "Cairo", lat: 30.0444, lon: 31.2357 },
  { ar: "الجيزة", en: "Giza", lat: 30.0131, lon: 31.2089 },
  { ar: "الإسكندرية", en: "Alexandria", lat: 31.2001, lon: 29.9187 },
  { ar: "بورسعيد", en: "Port Said", lat: 31.2653, lon: 32.3019 },
  { ar: "السويس", en: "Suez", lat: 29.9668, lon: 32.5498 },
  { ar: "الإسماعيلية", en: "Ismailia", lat: 30.6043, lon: 32.2715 },
  { ar: "دمياط", en: "Damietta", lat: 31.4165, lon: 31.8133 },
  { ar: "المنصورة", en: "Mansoura", lat: 31.0409, lon: 31.3785 },
  { ar: "طنطا", en: "Tanta", lat: 30.7865, lon: 31.0004 },
  { ar: "الزقازيق", en: "Zagazig", lat: 30.5877, lon: 31.502 },
  { ar: "دمنهور", en: "Damanhour", lat: 31.0341, lon: 30.4682 },
  { ar: "كفر الشيخ", en: "Kafr El-Sheikh", lat: 31.1107, lon: 30.9388 },
  { ar: "بنها", en: "Banha", lat: 30.4667, lon: 31.1833 },
  { ar: "شبين الكوم", en: "Shebin El-Kom", lat: 30.5544, lon: 31.0091 },
  { ar: "الفيوم", en: "Fayoum", lat: 29.3084, lon: 30.8428 },
  { ar: "بني سويف", en: "Beni Suef", lat: 29.0661, lon: 31.0994 },
  { ar: "المنيا", en: "Minya", lat: 28.1099, lon: 30.7503 },
  { ar: "أسيوط", en: "Asyut", lat: 27.1809, lon: 31.1837 },
  { ar: "سوهاج", en: "Sohag", lat: 26.5591, lon: 31.6957 },
  { ar: "قنا", en: "Qena", lat: 26.1551, lon: 32.716 },
  { ar: "الأقصر", en: "Luxor", lat: 25.6872, lon: 32.6396 },
  { ar: "أسوان", en: "Aswan", lat: 24.0889, lon: 32.8998 },
  { ar: "الغردقة", en: "Hurghada", lat: 27.2579, lon: 33.8116 },
  { ar: "شرم الشيخ", en: "Sharm El-Sheikh", lat: 27.9158, lon: 34.3299 },
  { ar: "مرسى مطروح", en: "Marsa Matrouh", lat: 31.3543, lon: 27.2373 },
  { ar: "العريش", en: "Arish", lat: 31.1316, lon: 33.7984 },
  // Wider region, so a reader travelling still sees a name
  { ar: "مكة المكرمة", en: "Makkah", lat: 21.4225, lon: 39.8262 },
  { ar: "المدينة المنورة", en: "Madinah", lat: 24.4672, lon: 39.6111 },
  { ar: "جدة", en: "Jeddah", lat: 21.4858, lon: 39.1925 },
  { ar: "الرياض", en: "Riyadh", lat: 24.7136, lon: 46.6753 },
  { ar: "دبي", en: "Dubai", lat: 25.2048, lon: 55.2708 },
  { ar: "أبوظبي", en: "Abu Dhabi", lat: 24.4539, lon: 54.3773 },
  { ar: "الدوحة", en: "Doha", lat: 25.2854, lon: 51.531 },
  { ar: "الكويت", en: "Kuwait City", lat: 29.3759, lon: 47.9774 },
  { ar: "المنامة", en: "Manama", lat: 26.2285, lon: 50.586 },
  { ar: "مسقط", en: "Muscat", lat: 23.588, lon: 58.3829 },
  { ar: "صنعاء", en: "Sanaa", lat: 15.3694, lon: 44.191 },
  { ar: "عمّان", en: "Amman", lat: 31.9539, lon: 35.9106 },
  { ar: "بيروت", en: "Beirut", lat: 33.8938, lon: 35.5018 },
  { ar: "دمشق", en: "Damascus", lat: 33.5138, lon: 36.2765 },
  { ar: "بغداد", en: "Baghdad", lat: 33.3152, lon: 44.3661 },
  { ar: "الخرطوم", en: "Khartoum", lat: 15.5007, lon: 32.5599 },
  { ar: "طرابلس", en: "Tripoli", lat: 32.8872, lon: 13.1913 },
  { ar: "تونس", en: "Tunis", lat: 36.8065, lon: 10.1815 },
  { ar: "الجزائر", en: "Algiers", lat: 36.7538, lon: 3.0588 },
  { ar: "الدار البيضاء", en: "Casablanca", lat: 33.5731, lon: -7.5898 },
];

const EARTH_KM = 6371;

function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * The nearest listed city to a coordinate pair, or null when none is close
 * enough to be honest about.
 */
export function nearestPlace(
  lat: number,
  lon: number,
  maxKm = 45
): { place: Place; km: number } | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  let best: { place: Place; km: number } | null = null;
  for (const place of PLACES) {
    const km = distanceKm(lat, lon, place.lat, place.lon);
    if (km <= maxKm && (!best || km < best.km)) best = { place, km };
  }
  return best;
}
