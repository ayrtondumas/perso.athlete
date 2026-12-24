#!/usr/bin/env bash
set -euo pipefail

: "${ALLOWED_EMAILS:?Set ALLOWED_EMAILS to a comma-separated list}"
region="eu-north-1"

aws ssm put-parameter --region "$region" --name /athlete/session-secret --type SecureString \
  --value "$(openssl rand -hex 32)" >/dev/null
echo "Written /athlete/session-secret"

aws ssm put-parameter --region "$region" --name /athlete/allowed-emails --type SecureString \
  --value "$ALLOWED_EMAILS" >/dev/null
echo "Written /athlete/allowed-emails"
