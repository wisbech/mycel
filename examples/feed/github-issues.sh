#!/usr/bin/env bash
# Feed source: GitHub issues updated since the cursor, as JSONL items, then a new cursor line.
# Usage: FEED_REPO=owner/name github-issues.sh [cursor]   (needs an authenticated `gh`)
# Dedup key is the issue number, so a later update to an old issue is not captured again.
set -euo pipefail

repo="${FEED_REPO:?set FEED_REPO=owner/name}"
now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
since="${1:-$(date -u -v-1d +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || date -u -d '1 day ago' +%Y-%m-%dT%H:%M:%SZ)}"

gh issue list --repo "$repo" --state all --search "updated:>$since" --limit 100 \
  --json number,title,url,state,updatedAt \
  --jq '.[] | {id: (.number | tostring), title, url, note: .state, kind: "issue", ts: .updatedAt} | tojson'

echo "{\"cursor\":\"$now\"}"
