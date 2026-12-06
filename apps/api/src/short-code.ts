import { randomInt } from "node:crypto";

export const BASE62 =
  "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
export const CODE_LENGTH = 6;

/** Returns a random six-character Base62 code, e.g. "A7zk91". */
export function generateCode(): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) {
    code += BASE62[randomInt(BASE62.length)];
  }
  return code;
}
