#!/bin/sh
# Project Semgrep scan (R13 SAST triage, 09/12/2026). The same rulesets and targets run in CI (.github/workflows/semgrep.yml)
# and locally from a git checkout (exclusions resolve against the git root): `sh scripts/semgrep-scan.sh [extra semgrep args]`. No Semgrep account or token; metrics off. Scope: .semgrepignore.
# A finding verified as a false positive carries an inline `nosemgrep: <rule> -- <reason>` comment; any other finding fails the scan.
# Rulesets (Semgrep Registry, fetched at scan time): p/javascript p/nodejsscan p/secrets p/react. Engine pinned in CI: semgrep 1.136.0.
#
# api/index.js is byte-pinned by tests (dta-s1c / dta-s1d), so it cannot carry inline comments. It is scanned on its own with every
# rule except its two verified false positives (triage 09/12/2026):
#   - cors-misconfiguration: Origin is echoed only after an exact allow-list match (with Vary: Origin);
#   - node_insecure_random_generator: the "init-" request id is a log fallback, overwritten by randomUUID() / x-request-id.
set -eu
cd "$(dirname "$0")/.."
CONFIGS="--config p/javascript --config p/nodejsscan --config p/secrets --config p/react"
COMMON="--error --metrics=off --disable-version-check --timeout 60"
# shellcheck disable=SC2086
semgrep scan $COMMON $CONFIGS --exclude api/index.js "$@" api src services scripts middleware.js
# shellcheck disable=SC2086
semgrep scan $COMMON $CONFIGS \
  --exclude-rule javascript.express.security.cors-misconfiguration.cors-misconfiguration \
  --exclude-rule ajinabraham.njsscan.crypto.crypto_node.node_insecure_random_generator \
  "$@" api/index.js
