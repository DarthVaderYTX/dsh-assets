#!/usr/bin/env bash
#
# Install the DSH 随身 companion gateway into a DSH profile.
#
# This script belongs to apps/dsh-mobile and installs the gateway from
# apps/dsh-mobile/gateway. It is intentionally separate from the repository's
# general install.sh/plugins flow.
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
GATEWAY_DIR="$APP_DIR/gateway"
PLUGIN_NAME="dsh-mobile-gateway"
DSH_HOME="${DSH_HOME:-$HOME/.dsh}"
DSH_BIN="${DSH_BIN:-}"
PROFILE=""
DRY_RUN=0
UNINSTALL=0

usage() {
  cat <<'EOF'
Usage: ./install-gateway.sh [options]

Installs the app-bundled DSH mobile gateway into a DSH profile. The profile
defaults to "desktop" when it exists in $DSH_HOME, otherwise to "web".

Options:
  --profile <name>    target profile (desktop, web, or a custom profile)
  --dsh <path>        DSH CLI executable (defaults to the installed runtime CLI)
  --dsh-home <path>   DSH_HOME (defaults to $DSH_HOME or ~/.dsh)
  --uninstall         remove the gateway from the selected profile
  --dry-run           print the command without running it
  -h, --help          show this help

The desktop profile is owned by the DeepSeek Harness application. Fully quit
the desktop app before installing into it, then start it again afterwards.
EOF
}

die() {
  printf 'error: %s\n' "$*" >&2
  exit 1
}

ok() {
  printf '✓ %s\n' "$*"
}

warn() {
  printf '! %s\n' "$*" >&2
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --profile)
      [ "$#" -ge 2 ] || die "--profile needs a value"
      PROFILE="$2"
      shift 2
      ;;
    --profile=*)
      PROFILE="${1#*=}"
      shift
      ;;
    --dsh)
      [ "$#" -ge 2 ] || die "--dsh needs a path"
      DSH_BIN="$2"
      shift 2
      ;;
    --dsh=*)
      DSH_BIN="${1#*=}"
      shift
      ;;
    --dsh-home)
      [ "$#" -ge 2 ] || die "--dsh-home needs a path"
      DSH_HOME="$2"
      shift 2
      ;;
    --dsh-home=*)
      DSH_HOME="${1#*=}"
      shift
      ;;
    --uninstall)
      UNINSTALL=1
      shift
      ;;
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      die "unknown argument: $1 (see --help)"
      ;;
  esac
done

[ -f "$GATEWAY_DIR/package.json" ] || die "gateway package not found: $GATEWAY_DIR"

if [ -z "$PROFILE" ]; then
  if [ -f "$DSH_HOME/profiles/desktop/package.json" ]; then
    PROFILE="desktop"
  else
    PROFILE="web"
  fi
fi
case "$PROFILE" in
  *[!A-Za-z0-9._-]*|'')
    die "invalid profile name: $PROFILE"
    ;;
esac

resolve_dsh() {
  if [ -n "$DSH_BIN" ]; then
    [ -x "$DSH_BIN" ] || die "--dsh is not executable: $DSH_BIN"
    printf '%s' "$DSH_BIN"
    return 0
  fi
  local candidate
  for candidate in \
    "/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh" \
    "$HOME/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh" \
    "$(command -v dsh 2>/dev/null || true)"
  do
    if [ -n "$candidate" ] && [ -x "$candidate" ]; then
      printf '%s' "$candidate"
      return 0
    fi
  done
  return 1
}

DSH="$(resolve_dsh)" || die "cannot find the DSH runtime CLI; pass --dsh <path> or add dsh to PATH"

if [ "$PROFILE" = "desktop" ]; then
  [ -f "$DSH_HOME/profiles/desktop/package.json" ] || \
    die "the desktop profile is not initialized under $DSH_HOME; open DeepSeek Harness once, fully quit it, then rerun"
  if pgrep -f "DeepSeek Harness" >/dev/null 2>&1; then
    die "DeepSeek Harness is running; fully quit the desktop app before installing into the desktop profile"
  fi
fi

if [ "$UNINSTALL" -eq 1 ]; then
  ACTION="remove"
  TARGET="$PLUGIN_NAME"
else
  ACTION="add"
  TARGET="$GATEWAY_DIR"
fi

if [ "$DRY_RUN" -eq 1 ]; then
  printf '%s plugin --profile %s %s %s\n' "$DSH" "$PROFILE" "$ACTION" "$TARGET"
  exit 0
fi

export DSH_HOME
"$DSH" plugin --profile "$PROFILE" "$ACTION" "$TARGET"

MANIFEST="$DSH_HOME/profiles/$PROFILE/package.json"
[ -f "$MANIFEST" ] || die "profile manifest not found after install: $MANIFEST"

manifest_has_bundle() {
  awk -v want="$2" '
    {
      rest = $0
      if (!inside) {
        at = index($0, "\"bundles\"")
        if (at > 0) { inside = 1; rest = substr($0, at + 9) }
      }
      if (inside) {
        if (index(rest, "\"" want "\"") > 0) found = 1
        if (index(rest, "]") > 0) inside = 0
      }
    }
    END { exit(found ? 0 : 1) }
  ' "$1"
}

if [ "$UNINSTALL" -eq 1 ]; then
  if grep -q "\"$PLUGIN_NAME\"" "$MANIFEST"; then
    warn "the plugin still appears in $MANIFEST; the uninstall may be incomplete"
  else
    ok "removed $PLUGIN_NAME from profile $PROFILE"
  fi
  exit 0
fi

if ! grep -q "\"$PLUGIN_NAME\"" "$MANIFEST"; then
  die "the plugin command ran but $PLUGIN_NAME was not added to $MANIFEST"
fi
if manifest_has_bundle "$MANIFEST" "$PLUGIN_NAME"; then
  ok "installed $PLUGIN_NAME into profile $PROFILE"
else
  warn "$PLUGIN_NAME is a dependency but is not listed in dsh.profile.bundles"
fi

if [ "$PROFILE" = "desktop" ]; then
  printf 'Start DeepSeek Harness again to load the gateway.\n'
else
  printf 'Restart the DSH instance for profile %s to load the gateway.\n' "$PROFILE"
fi
printf 'Then run: node "%s/tools/pair-info.mjs"\n' "$GATEWAY_DIR"
printf 'and enter the printed address and six-digit code in the DSH mobile app.\n'
