import { generateCode } from "./short-code.ts";

export interface StoredLink {
  url: string;
  /** Epoch milliseconds. Absent means the link never expires. */
  expiresAt?: number;
}

export interface LinkStore {
  /** Stores the URL under a new unique code and returns the code. */
  create(url: string, expiresAt?: number): string;
  /** Returns the link stored under the code, or undefined. */
  get(code: string): StoredLink | undefined;
  /** Replaces the expiry of an existing link; null removes it. */
  setExpiry(code: string, expiresAt: number | null): void;
}

/** In-memory store. Pass `seed` (code -> URL or record) to preload links. */
export function createMemoryStore(seed: Record<string, string | StoredLink> = {}): LinkStore {
  const links = new Map<string, StoredLink>(
    Object.entries(seed).map(([code, value]) => [code, typeof value === "string" ? { url: value } : value]),
  );

  return {
    create(url, expiresAt) {
      let code = generateCode();
      while (links.has(code)) code = generateCode();
      links.set(code, { url, expiresAt });
      return code;
    },
    get(code) {
      return links.get(code);
    },
    setExpiry(code, expiresAt) {
      const link = links.get(code);
      if (link) links.set(code, { url: link.url, expiresAt: expiresAt ?? undefined });
    },
  };
}
