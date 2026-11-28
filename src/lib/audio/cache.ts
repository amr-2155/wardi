/**
 * Bounded, automatic cache for streamed recitation audio.
 *
 * The reciter streams per-verse files from the quran.com CDN. This module
 * wraps that URL: a played verse is stored in a Cache API bucket (LRU,
 * capped), and a cached verse replays offline from a blob URL. The cap keeps
 * storage bounded; Settings shows the size and offers a clear action.
 *
 * Failure honesty: when the network fails and the verse is NOT cached, the
 * original URL is returned so the element fails exactly as before and the
 * provider's fail-stop error path reports it. The cache never swallows an
 * error into silence.
 */

const CACHE_NAME = "wardi-audio-v1";
const INDEX_KEY = "wardi:audio:cache-index-v1";
/** ~120 short verses ≈ 15-25 MB worst case. */
const MAX_ENTRIES = 120;

/* reciter: the Quran.com reciter id whose verse this URL belongs to. Two
   reciters' files share the SSSVVV.mp3 filename shape, so the filename alone
   cannot tell them apart; the tag is written at cache time. Entries from
   before tagging have no reciter: they count toward (and are deleted by) any
   reciter's view, and pick up their tag the next time they are played. */
type CacheIndexEntry = { ts: number; size: number; pinned?: boolean; reciter?: string };
type CacheIndex = Record<string, CacheIndexEntry>;

/* A handful of live object URLs: enough for the current track plus the ones
   an in-flight retry might still hold, revoked as they roll off. */
const liveObjectUrls: string[] = [];

function supported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.caches !== "undefined" &&
    typeof URL.createObjectURL === "function"
  );
}

function readIndex(): CacheIndex {
  try {
    const raw = localStorage.getItem(INDEX_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null) return {};
    return parsed as CacheIndex;
  } catch {
    return {};
  }
}

function writeIndex(idx: CacheIndex): void {
  try {
    localStorage.setItem(INDEX_KEY, JSON.stringify(idx));
  } catch {
    /* storage full or blocked: caching just degrades to network */
  }
}

function trackObjectUrl(objectUrl: string): void {
  liveObjectUrls.push(objectUrl);
  while (liveObjectUrls.length > 4) {
    const old = liveObjectUrls.shift();
    if (old) URL.revokeObjectURL(old);
  }
}

async function evict(cache: Cache, idx: CacheIndex): Promise<void> {
  // Pinned (whole-surah download) entries never evict.
  const urls = Object.keys(idx).filter((u) => !idx[u]?.pinned);
  if (urls.length <= MAX_ENTRIES) return;
  const byAge = urls.sort((a, b) => (idx[a]?.ts ?? 0) - (idx[b]?.ts ?? 0));
  for (const old of byAge.slice(0, urls.length - MAX_ENTRIES)) {
    try {
      await cache.delete(old);
    } catch {
      /* best effort */
    }
    delete idx[old];
  }
}

/**
 * Returns a playable URL for `url`: a blob from the cache when present, the
 * fetched-and-stored blob on first play, or the original URL when caching is
 * impossible (the honest fallback).
 */
export async function resolveAudioSrc(
  url: string,
  reciterId?: string | null
): Promise<string> {
  if (!supported() || !/^https:\/\//.test(url)) return url;
  try {
    const cache = await caches.open(CACHE_NAME);
    const hit = await cache.match(url);
    if (hit) {
      const blob = await hit.blob();
      const idx = readIndex();
      idx[url] = {
        ts: Date.now(),
        size: idx[url]?.size ?? blob.size,
        reciter: idx[url]?.reciter ?? reciterId ?? undefined,
      };
      writeIndex(idx);
      const objectUrl = URL.createObjectURL(blob);
      trackObjectUrl(objectUrl);
      return objectUrl;
    }
    const res = await fetch(url);
    if (!res.ok) return url;
    const blob = await res.blob();
    await cache.put(
      url,
      new Response(blob, {
        headers: { "content-type": res.headers.get("content-type") ?? "audio/mpeg" },
      })
    );
    const idx = readIndex();
    idx[url] = { ts: Date.now(), size: blob.size, reciter: reciterId ?? undefined };
    await evict(cache, idx);
    writeIndex(idx);
    const objectUrl = URL.createObjectURL(blob);
    trackObjectUrl(objectUrl);
    return objectUrl;
  } catch {
    return url;
  }
}

/** Removes every cached verse and the index. */
export async function clearAudioCache(): Promise<void> {
  if (supported()) {
    try {
      await caches.delete(CACHE_NAME);
    } catch {
      /* best effort */
    }
  }
  try {
    localStorage.removeItem(INDEX_KEY);
  } catch {
    /* ignore */
  }
}

/** What Settings shows: how many verses and roughly how much storage. */
export function audioCacheStats(): { count: number; bytes: number } {
  const idx = readIndex();
  let bytes = 0;
  let count = 0;
  for (const url of Object.keys(idx)) {
    count += 1;
    bytes += idx[url]?.size ?? 0;
  }
  return { count, bytes };
}

/* ---- Whole-surah downloads (pinned entries) -------------------------- */

/** Cache-index keys of one surah's verses: verse files are SSSAAA.mp3. */
function surahKeyRe(surah: number): RegExp {
  return new RegExp(`/${String(surah).padStart(3, "0")}\\d{3}\\.mp3$`);
}

/** How much of a surah is already stored (works fully offline). With a
    reciter id, only that reciter's files count; untagged legacy entries
    count toward everyone until they are re-tagged or cleared. */
export function surahCacheInfo(
  surah: number,
  reciterId?: string | null
): { count: number; bytes: number } {
  const idx = readIndex();
  const re = surahKeyRe(surah);
  let count = 0;
  let bytes = 0;
  for (const url of Object.keys(idx)) {
    if (!re.test(url)) continue;
    const entry = idx[url];
    if (reciterId && entry?.reciter && entry.reciter !== reciterId) continue;
    count += 1;
    bytes += entry?.size ?? 0;
  }
  return { count, bytes };
}

/**
 * Download every verse of a surah and pin it: pinned entries survive the LRU
 * cap so a downloaded surah never evaporates to make room for casual plays.
 * Verses already cached are re-pinned, not re-fetched. Returns bytes added.
 */
export async function downloadTracks(
  urls: string[],
  onProgress?: (done: number, total: number) => void,
  reciterId?: string | null
): Promise<number> {
  if (!supported()) return 0;
  let added = 0;
  try {
    const cache = await caches.open(CACHE_NAME);
    for (let i = 0; i < urls.length; i++) {
      const url = urls[i]!;
      const idx = readIndex();
      if (idx[url]) {
        if (!idx[url].pinned || (reciterId && !idx[url].reciter)) {
          idx[url] = { ...idx[url]!, pinned: true, reciter: idx[url]!.reciter ?? reciterId ?? undefined };
          writeIndex(idx);
        }
      } else {
        try {
          const res = await fetch(url);
          if (res.ok) {
            const blob = await res.blob();
            await cache.put(
              url,
              new Response(blob, {
                headers: { "content-type": res.headers.get("content-type") ?? "audio/mpeg" },
              })
            );
            idx[url] = { ts: Date.now(), size: blob.size, pinned: true, reciter: reciterId ?? undefined };
            writeIndex(idx);
            added += blob.size;
          }
        } catch {
          /* a failed verse just stays undownloaded */
        }
      }
      onProgress?.(i + 1, urls.length);
    }
  } catch {
    /* cache unavailable: nothing was pinned, playback stays online */
  }
  return added;
}

/** Remove one surah's downloaded verses from the cache and the index. With
    a reciter id, only that reciter's copies go (plus untagged legacy ones);
    another reciter's download of the same surah is left alone. */
export async function removeSurahFromCache(
  surah: number,
  reciterId?: string | null
): Promise<void> {
  const re = surahKeyRe(surah);
  const idx = readIndex();
  const mine = Object.keys(idx).filter((u) => {
    if (!re.test(u)) return false;
    const entry = idx[u];
    if (reciterId && entry?.reciter && entry.reciter !== reciterId) return false;
    return true;
  });
  if (supported()) {
    try {
      const cache = await caches.open(CACHE_NAME);
      for (const url of mine) {
        try {
          await cache.delete(url);
        } catch {
          /* best effort */
        }
      }
    } catch {
      /* best effort */
    }
  }
  for (const url of mine) delete idx[url];
  writeIndex(idx);
}
