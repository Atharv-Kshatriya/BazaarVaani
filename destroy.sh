#!/usr/bin/env bash
# Removes everything BazaarVaani created (run after Demo Day to stay within Free Tier).
set -euo pipefail
STACK="${STACK:-bazaarvaani}"
REGION="${REGION:-${AWS_REGION:-ap-south-1}}"
out() { aws cloudformation describe-stacks --stack-name "$STACK" --region "$REGION" \
          --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
for b in "$(out WebBucketName)" "$(out MediaBucketName)"; do
  [[ -n "$b" && "$b" != "None" ]] && aws s3 rm "s3://$b" --recursive --region "$REGION" || true
done
aws cloudformation delete-stack --stack-name "$STACK" --region "$REGION"
aws cloudformation wait stack-delete-complete --stack-name "$STACK" --region "$REGION"
echo "Deleted stack $STACK"
