#!/usr/bin/env bash
# Holt Pico CSS aus der npm-Registry nach static/vendor.
# Zur Laufzeit lädt die Oberfläche nichts von außen, alles liegt im Repo.
#
# Aufruf: ./vendorupdate.sh            neueste Versionen
#         ./vendorupdate.sh --check    nur anzeigen, ob es neuere Versionen gibt
#
# Jeder Tarball wird gegen den sha512-Wert aus der Registry geprüft. Die Versionen stehen in $VENDOR/VERSIONS.
set -euo pipefail

cd "$(dirname "$(readlink -f "$0")")"
VENDOR="static/vendor"
VERSIONS="$VENDOR/VERSIONS"
REGISTRY="https://registry.npmjs.org"

# Pakete, die auf einer Major-Version bleiben sollen (Paket -> Major). Alle anderen folgen "latest".
declare -A MAJOR=()

# Paket | Datei im Paket | Ziel unter $VENDOR
FILES=(
  "@picocss/pico|css/pico.min.css|pico.min.css"
)

check=0
case "${1:-}" in
  --check) check=1 ;;
  "") ;;
  *) echo "Aufruf: $0 [--check]" >&2; exit 2 ;;
esac

for tool in curl jq tar openssl; do
  command -v "$tool" >/dev/null || { echo "Fehlt: $tool" >&2; exit 1; }
done

current_version() {
  [[ -f "$VERSIONS" ]] && awk -v p="$1" '$1 == p { print $2 }' "$VERSIONS" || true
}

# Zielversion aus den Paket-Metadaten: "latest" oder die neueste Version der festgelegten Major-Version.
# Vorabversionen (mit Bindestrich) fallen durch das Muster heraus.
resolve() {
  local pkg=$1 meta=$2
  if [[ -z "${MAJOR[$pkg]:-}" ]]; then
    jq -r '."dist-tags".latest' "$meta"
  else
    jq -r --arg m "${MAJOR[$pkg]}" '.versions | keys[] | select(test("^" + $m + "\\.[0-9]+\\.[0-9]+$"))' "$meta" \
      | sort -V | tail -n 1
  fi
}

# Tarball laden, gegen die Registry prüfen und nach $3 entpacken
fetch() {
  local pkg=$1 version=$2 dir=$3 meta=$4 tarball integrity actual
  tarball="$(jq -r --arg v "$version" '.versions[$v].dist.tarball // empty' "$meta")"
  integrity="$(jq -r --arg v "$version" '.versions[$v].dist.integrity // empty' "$meta")"
  [[ -n "$tarball" && "$integrity" == sha512-* ]] || { echo "Keine Tarball-Daten für $pkg $version" >&2; exit 1; }
  mkdir -p "$dir"
  curl -fsSL "$tarball" -o "$dir.tgz"
  actual="sha512-$(openssl dgst -sha512 -binary "$dir.tgz" | openssl base64 -A)"
  [[ "$actual" == "$integrity" ]] || { echo "Prüfsumme von $pkg $version stimmt nicht" >&2; exit 1; }
  tar -xzf "$dir.tgz" -C "$dir" --strip-components=1 --no-same-owner
}

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

mapfile -t PACKAGES < <(printf '%s\n' "${FILES[@]}" | cut -d'|' -f1 | sort -u)
declare -A NEW_VERSION=() CHANGED=()

for pkg in "${PACKAGES[@]}"; do
  meta="$TMP/${pkg//\//_}.json"
  curl -fsSL "$REGISTRY/${pkg/\//%2f}" -o "$meta"
  version="$(resolve "$pkg" "$meta")"
  [[ -n "$version" ]] || { echo "Keine passende Version für $pkg" >&2; exit 1; }
  latest="$(jq -r '."dist-tags".latest' "$meta")"
  note=""
  [[ "$latest" != "$version" ]] && note=" (festgelegt auf ${MAJOR[$pkg]}.x, neueste Version $latest)"
  old="$(current_version "$pkg")"
  NEW_VERSION[$pkg]="$version"
  if [[ "$old" == "$version" ]]; then
    echo "  $pkg $version aktuell$note"
    continue
  fi
  echo "  $pkg ${old:-–} -> $version$note"
  CHANGED[$pkg]=1
  (( check )) && continue
  fetch "$pkg" "$version" "$TMP/pkg/${pkg//\//_}" "$meta"
done

(( check || ${#CHANGED[@]} == 0 )) && exit 0

# Erst alles im Staging-Verzeichnis zusammenstellen: Fehlt eine Datei im Paket, bleibt $VENDOR unverändert.
STAGE="$TMP/stage"
mkdir -p "$STAGE"
for entry in "${FILES[@]}"; do
  IFS='|' read -r pkg src target <<<"$entry"
  [[ -n "${CHANGED[$pkg]:-}" ]] || continue
  file="$TMP/pkg/${pkg//\//_}/$src"
  [[ -f "$file" ]] || { echo "Nicht im Paket $pkg ${NEW_VERSION[$pkg]}: $src" >&2; exit 1; }
  mkdir -p "$STAGE/$(dirname "$target")"
  case "$target" in
    # Source-Map-Verweise entfernen, die .map-Dateien liefern wir nicht aus
    *.js | *.mjs | *.css) sed -E '/^\/[/*]# sourceMappingURL=/d' "$file" >"$STAGE/$target" ;;
    *) cp "$file" "$STAGE/$target" ;;
  esac
done

mkdir -p "$VENDOR"
cp -r "$STAGE/." "$VENDOR/"
{
  echo "# Von vendorupdate.sh geschrieben"
  for pkg in "${PACKAGES[@]}"; do
    echo "$pkg ${NEW_VERSION[$pkg]}"
  done
} >"$VERSIONS"

echo "Vendor-Dateien aktualisiert, Stand in $VERSIONS. Änderungen mit git diff prüfen."
