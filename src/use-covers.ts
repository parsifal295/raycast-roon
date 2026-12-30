import { useEffect, useState } from "react";
import type { Cover } from "./picture";

// An SVG loads nothing from an address, so the picture has to hold the cover itself.
export async function loadCover(url: string): Promise<Cover> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) return null;
    const type = response.headers.get("content-type")?.split(";")[0] ?? "image/jpeg";
    return `data:${type};base64,${Buffer.from(await response.arrayBuffer()).toString("base64")}`;
  } catch {
    return null;
  }
}

/** Loads covers by their addresses. One without an address has no cover. */
export function useCovers(urls: (string | undefined)[]): Cover[] | undefined[] {
  const [covers, setCovers] = useState<Record<string, Cover>>({});
  useEffect(() => {
    let isStale = false;
    for (const url of new Set(urls)) {
      if (!url || covers[url] !== undefined) continue;
      loadCover(url).then((cover) => isStale || setCovers((before) => ({ ...before, [url]: cover })));
    }
    return () => {
      isStale = true;
    };
  }, [urls.join()]);
  return urls.map((url) => (url ? covers[url] : null)) as Cover[];
}
