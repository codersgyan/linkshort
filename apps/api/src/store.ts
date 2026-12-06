import { generateCode } from "./short-code.ts";

export interface LinkStore {
  /** Stores the URL under a new unique code and returns the code. */
  create(url: string): string;
  /** Returns the URL stored under the code, or undefined. */
  get(code: string): string | undefined;
}

/** In-memory store. Pass `seed` (code -> URL) to preload links. */
export function createMemoryStore(seed: Record<string, string> = {}): LinkStore {
  const links = new Map(Object.entries(seed));

  return {
    create(url) {
      let code = generateCode();
      while (links.has(code)) code = generateCode();
      links.set(code, url);
      return code;
    },
    get(code) {
      return links.get(code);
    },
  };
}
