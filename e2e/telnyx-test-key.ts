import { createHash, createPrivateKey, createPublicKey } from "node:crypto";

// The stand-in for Telnyx's webhook signing key in tests: made from a fixed phrase each time, so no key
// is stored anywhere. playwright.config.ts gives the app the public half; the specs sign with the other.
const seed = createHash("sha256").update("loro e2e telnyx stand-in").digest();
const PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

export const testPrivateKey = createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, seed]), format: "der", type: "pkcs8" });
export const testPublicKeyB64 = createPublicKey(testPrivateKey).export({ format: "der", type: "spki" }).subarray(12).toString("base64");
