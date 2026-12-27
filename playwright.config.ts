import { defineConfig } from "@playwright/test";
import { testPublicKeyB64 } from "./e2e/telnyx-test-key";

// Browser tests: a fresh build against a local test database, with Anthropic, Resend and Twilio
// replaced by e2e/fake-services.mjs. Needs TEST_DATABASE_URL (it's wiped).
const db = process.env.TEST_DATABASE_URL;
if (!db) throw new Error("Set TEST_DATABASE_URL to a throwaway Postgres database.");
const FAKE = "http://127.0.0.1:3199";

const env = {
  NEXT_DIST_DIR: ".next-e2e",
  DATABASE_URL: db,
  OWNER_PASSWORD: "prueba-1234",
  SESSION_SECRET: "e2e-secret-e2e-secret-e2e-secret-0000",
  ANTHROPIC_API_KEY: "fake",
  ANTHROPIC_BASE_URL: FAKE,
  RESEND_API_KEY: "re_fake",
  RESEND_API_URL: FAKE,
  EMAIL_FROM: "Facturas <facturas@example.com>",
  TWILIO_ACCOUNT_SID: "AC_fake",
  TWILIO_AUTH_TOKEN: "fake",
  TWILIO_FROM: "+15555550123",
  TWILIO_API_URL: FAKE,
  CRON_SECRET: "cron-fake",
  // The follow-up tests date their documents a few days back: follow-ups count as live since before then.
  FOLLOW_UPS_SINCE: "2026-01-01",
  STRIPE_SECRET_KEY: "sk_test_fake",
  STRIPE_WEBHOOK_SECRET: "whsec_fake",
  STRIPE_API_URL: FAKE,
  LORO_FEE_PERCENT: "1",
  ONEBUILD_API_KEY: "1build_fake",
  ONEBUILD_API_URL: `${FAKE}/`,
  FAL_KEY: "fake",
  FAL_API_URL: FAKE,
  APP_URL: "http://127.0.0.1:3100",
  TELNYX_API_KEY: "KEY_fake",
  TELNYX_API_BASE: FAKE,
  // The public half of the tests' stand-in signing key (e2e/telnyx-test-key.ts).
  TELNYX_PUBLIC_KEY: testPublicKeyB64,
  TELNYX_WHATSAPP_NUMBER: "+14155238886",
  TELNYX_WA_TPL_INVOICE_ES: "loro_invoice_es:es",
  OPENAI_API_KEY: "sk-fake",
  OPENAI_API_URL: FAKE,
};

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:3100",
    locale: "es-US",
    // The opening story plays once per device; every test starts with it seen (e2e/redesign.spec.ts plays it).
    storageState: "e2e/intro-seen.json",
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : undefined,
  },
  // Two copies of one build on the same test database: 3100 has a stand-in Azure Speech (natural
  // voices), 3101 has none (the device's own voice). e2e/voice.spec.ts runs on 3101.
  webServer: [
    { command: "node e2e/fake-services.mjs", url: `${FAKE}/_calls`, reuseExistingServer: false },
    {
      command: `${process.env.E2E_SKIP_BUILD ? "" : "npx next build && "}npx next start -p 3100`,
      url: "http://127.0.0.1:3100/forgot", // a page that doesn't need the database
      timeout: 240_000,
      reuseExistingServer: false,
      env: { ...env, AZURE_SPEECH_KEY: "fake", AZURE_SPEECH_REGION: "fake", AZURE_SPEECH_URL: FAKE },
    },
    {
      command: "npx next start -p 3101",
      url: "http://127.0.0.1:3101/forgot",
      timeout: 60_000,
      reuseExistingServer: false,
      // 3101 also has Loro's own texting number (Telnyx SMS); 3100 texts clients through Twilio.
      // No natural voice on 3101 either (OPENAI_VOICE=off): the device's own voice (e2e/voice.spec.ts).
      env: { ...env, APP_URL: "http://127.0.0.1:3101", TELNYX_SMS_NUMBER: "+16505550100", OPENAI_VOICE: "off" },
    },
    {
      // 3102: Azure Speech and no OpenAI, for the backup voice (e2e/azure-voice.spec.ts).
      command: "npx next start -p 3102",
      url: "http://127.0.0.1:3102/forgot",
      timeout: 60_000,
      reuseExistingServer: false,
      env: { ...env, APP_URL: "http://127.0.0.1:3102", OPENAI_API_KEY: "", AZURE_SPEECH_KEY: "fake", AZURE_SPEECH_REGION: "fake", AZURE_SPEECH_URL: FAKE },
    },
  ],
});