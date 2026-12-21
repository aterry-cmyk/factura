#!/usr/bin/env bash
# Loro's keys for voice notes and WhatsApp. Asks for each one (typing hidden), tests it, saves it to the
# Vercel project "factura" (production) and redeploys. Nothing is printed or written to disk.
# Press Enter to skip one you don't have yet; run it again later for the rest.
set -uo pipefail
cd "$(dirname "$0")/.."
SCOPE=aterry-5943s-projects
SAVED=0
check() {
  case "$1" in
    OPENAI_API_KEY)
      local code; code=$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $2" https://api.openai.com/v1/models)
      [ "$code" = 200 ] || { echo "  ✗ OpenAI refused this key (HTTP $code). Not saved."; return 1; }
      echo "  ✓ OpenAI accepted the key";;
    TELNYX_API_KEY)
      local code; code=$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $2" "https://api.telnyx.com/v2/phone_numbers?page%5Bsize%5D=1")
      [ "$code" = 200 ] || { echo "  ✗ Telnyx refused this key (HTTP $code). Copy the key itself (starts with KEY). Not saved."; return 1; }
      echo "  ✓ Telnyx accepted the key";;
    TELNYX_PUBLIC_KEY)
      [ "$(printf '%s' "$2" | base64 -d 2>/dev/null | wc -c | tr -d ' ')" = 32 ] || { echo "  ✗ That isn't Telnyx's public key (Keys & Credentials → Public Key). Not saved."; return 1; }
      echo "  ✓ looks right";;
    TELNYX_WHATSAPP_NUMBER)
      [[ "$2" =~ ^\+[1-9][0-9]{7,14}$ ]] || { echo "  ✗ Write it as +1 and the 10 digits, e.g. +17035550100. Not saved."; return 1; }
      echo "  ✓ looks right";;
  esac
  return 0
}
ask() {
  local name="$1" help="$2" value
  printf '\n%s\n  %s\n  Paste and press Enter (hidden), or just Enter to skip: ' "$name" "$help"
  IFS= read -rs value; echo
  value="$(printf '%s' "$value" | sed $'s/\x1b\\[20[01]~//g' | LC_ALL=C tr -d '[:cntrl:][:space:]')"
  [ -z "$value" ] && { echo "  skipped"; return; }
  check "$name" "$value" || return
  vercel env rm "$name" production --yes --scope "$SCOPE" >/dev/null 2>&1
  if printf '%s' "$value" | vercel env add "$name" production --scope "$SCOPE" >/dev/null 2>&1; then echo "  ✓ saved"; SAVED=1; else echo "  ✗ couldn't save it (is the Vercel CLI signed in?)"; fi
}
ask OPENAI_API_KEY         "platform.openai.com → API keys → Create new secret key (starts with sk-)"
ask TELNYX_API_KEY         "Telnyx portal → Account Settings → API Keys → Create API Key (starts with KEY)"
ask TELNYX_PUBLIC_KEY      "Telnyx portal → Account Settings → Keys & Credentials → Public Key"
ask TELNYX_WHATSAPP_NUMBER "Loro's WhatsApp number in Telnyx, as +1XXXXXXXXXX"
if [ "$SAVED" = 1 ]; then
  echo; echo "Redeploying Loro…"
  vercel deploy --prod --yes --scope "$SCOPE" >/dev/null 2>&1 && echo "✓ Live at https://factura-eight.vercel.app" || echo "✗ Redeploy failed; tell Claude."
fi
echo; echo "Done. Tell Claude it's in, and Claude checks the rest."
