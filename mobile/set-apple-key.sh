#!/usr/bin/env bash
# Hands Loro's iPhone build its Apple key, once. Before running it, in App Store Connect:
#   Users and Access → Integrations → App Store Connect API → "+" → name "Loro builds", access "Admin"
#   → Generate → Download (a file AuthKey_XXXXXXXXXX.p8 lands in Downloads; Apple lets you download it once).
# This script finds that file, asks for the two IDs shown on the same page, and saves all of it as
# GitHub secrets for the "Mobile apps" build. Nothing is printed.
set -euo pipefail
REPO=aterry-cmyk/factura
P8=$(ls -t ~/Downloads/AuthKey_*.p8 2>/dev/null | head -1 || true)
[ -n "$P8" ] || { echo "No AuthKey_….p8 in Downloads. Download the key from App Store Connect first."; exit 1; }
KEY_ID=$(basename "$P8" .p8 | sed 's/^AuthKey_//')
echo "Found the key $KEY_ID."
read -rp "Issuer ID (above the keys list, looks like 1a2b3c4d-…): " ISSUER
read -rp "Team ID (Membership details at developer.apple.com/account, 10 letters/numbers): " TEAM
[[ "$ISSUER" =~ ^[0-9a-f-]{36}$ ]] || { echo "That Issuer ID doesn't look right."; exit 1; }
[[ "$TEAM" =~ ^[A-Z0-9]{10}$ ]] || { echo "That Team ID doesn't look right."; exit 1; }
gh secret set ASC_KEY_P8 -R "$REPO" < "$P8"
printf '%s' "$KEY_ID" | gh secret set ASC_KEY_ID -R "$REPO"
printf '%s' "$ISSUER" | gh secret set ASC_ISSUER_ID -R "$REPO"
printf '%s' "$TEAM" | gh secret set APPLE_TEAM_ID -R "$REPO"
echo "✓ Saved. Tell Claude, and Claude starts the iPhone build."
