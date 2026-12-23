#!/usr/bin/env bash
# Loro's Telnyx key (texts and WhatsApp on Loro's number). Asks for each one (typing hidden), tests it, saves it to the
# Vercel project "factura" (production) and redeploys. Nothing is printed or written to disk.
# Press Enter to skip one you don't have yet; run it again later for the rest.
set -uo pipefail
cd "$(dirname "$0")/.."
SCOPE=aterry-5943s-projects
SAVED=0
AZ_REGION=""
check() {
  case "$1" in
    AZURE_SPEECH_REGION)
      [[ "$2" =~ ^[a-z0-9]+$ ]] || { echo "  ✗ Write the region in small letters with no spaces, e.g. eastus. Not saved."; return 1; }
      AZ_REGION="$2"; echo "  ✓ looks right";;
    AZURE_SPEECH_KEY)
      [ -n "$AZ_REGION" ] || { echo "  ✗ Give the region first. Not saved."; return 1; }
      local code; code=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H "Content-Length: 0" -H "Ocp-Apim-Subscription-Key: $2" "https://$AZ_REGION.api.cognitive.microsoft.com/sts/v1.0/issueToken")
      [ "$code" = 200 ] || { echo "  ✗ Azure refused this key for region $AZ_REGION (HTTP $code). Check you copied KEY 1 and the Location/Region of the same Speech resource. Not saved."; return 1; }
      echo "  ✓ Azure accepted the key";;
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
# Loro's number (+1 650 912 4856) and Telnyx's public key are already saved.
# "bash scripts/set-secrets.sh openai" asks for the OpenAI key (Loro's ears and voice);
# "bash scripts/set-secrets.sh azure" for Azure Speech (the backup voice).
if [ "${1:-}" = "openai" ]; then
  ask OPENAI_API_KEY       "platform.openai.com → API keys → Create new secret key (starts with sk-)"
elif [ "${1:-}" = "azure" ]; then
  ask AZURE_SPEECH_REGION  "Azure portal → your Speech resource → Keys and Endpoint → Location/Region (e.g. eastus)"
  ask AZURE_SPEECH_KEY     "Azure portal → the same Speech resource → Keys and Endpoint → KEY 1"
else
  ask TELNYX_API_KEY       "Telnyx portal → Account Settings → API Keys → Create API Key (starts with KEY)"
fi
if [ "$SAVED" = 1 ]; then
  echo; echo "Redeploying Loro…"
  vercel deploy --prod --yes --scope "$SCOPE" >/dev/null 2>&1 && echo "✓ Live at https://factura-eight.vercel.app" || echo "✗ Redeploy failed; tell Claude."
fi
echo; echo "Done. Tell Claude it's in, and Claude checks the rest."
