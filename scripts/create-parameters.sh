#!/usr/bin/env bash
set -euo pipefail

region="eu-north-1"

aws ssm put-parameter --region "$region" --name /athlete/session-secret --type SecureString \
  --value "$(openssl rand -hex 32)" >/dev/null
echo "Written /athlete/session-secret"
