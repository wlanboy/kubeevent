#!/usr/bin/env bash
# Holt Pico CSS aus der npm-Registry nach static/vendor.
# Zur Laufzeit lädt die Oberfläche nichts von außen, alles liegt im Repo.
#
# Aufruf: ./vendorupdate.sh            neueste Version
#         ./vendorupdate.sh --check    nur anzeigen, ob es eine neuere Version gibt
#
# Der Tarball wird gegen den sha512-Wert aus der Registry geprüft. Die Version steht in $VENDOR/VERSIONS.
set -euo pipefail

cd "$(dirname "$(readlink -f "$0")")"
VENDOR="static/vendor"
VERSIONS="$VENDOR/VERSIONS"
REGISTRY="https://registry.npmjs.org"

PACKAGE="@picocss/pico"
SOURCE="css/pico.min.css"
TARGET="pico.min.css"

check=0
case "${1:-}" in
  --check) check=1 ;;
  "") ;;
  *) echo "Aufruf: $0 [--check]" >&2; exit 2 ;;
esac

for tool in curl jq tar openssl; do
  command -v "$tool" >/dev/null || { echo "Fehlt: $tool" >&2; exit 1; }
done

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

meta="$TMP/meta.json"
curl -fsSL "$REGISTRY/${PACKAGE/\//%2f}" -o "$meta"
version="$(jq -r '."dist-tags".latest // empty' "$meta")"
[[ -n "$version" ]] || { echo "Keine Version für $PACKAGE" >&2; exit 1; }

old=""
[[ -f "$VERSIONS" ]] && old="$(awk -v p="$PACKAGE" '$1 == p { print $2 }' "$VERSIONS")"
if [[ "$old" == "$version" ]]; then
  echo "  $PACKAGE $version aktuell"
  exit 0
fi
echo "  $PACKAGE ${old:-–} -> $version"
(( check )) && exit 0

# Tarball laden, gegen die Registry prüfen und entpacken
tarball="$(jq -r --arg v "$version" '.versions[$v].dist.tarball // empty' "$meta")"
integrity="$(jq -r --arg v "$version" '.versions[$v].dist.integrity // empty' "$meta")"
[[ -n "$tarball" && "$integrity" == sha512-* ]] || { echo "Keine Tarball-Daten für $PACKAGE $version" >&2; exit 1; }
curl -fsSL "$tarball" -o "$TMP/package.tgz"
actual="sha512-$(openssl dgst -sha512 -binary "$TMP/package.tgz" | openssl base64 -A)"
[[ "$actual" == "$integrity" ]] || { echo "Prüfsumme von $PACKAGE $version stimmt nicht" >&2; exit 1; }
mkdir "$TMP/package"
tar -xzf "$TMP/package.tgz" -C "$TMP/package" --strip-components=1 --no-same-owner

file="$TMP/package/$SOURCE"
[[ -f "$file" ]] || { echo "Nicht im Paket $PACKAGE $version: $SOURCE" >&2; exit 1; }

# Source-Map-Verweis entfernen, die .map-Datei liefern wir nicht aus.
# Erst im Temp-Verzeichnis schreiben, damit $VENDOR bei einem Fehler unverändert bleibt.
sed -E '/^\/[/*]# sourceMappingURL=/d' "$file" >"$TMP/$TARGET"

mkdir -p "$VENDOR"
cp "$TMP/$TARGET" "$VENDOR/$TARGET"
printf '# Von vendorupdate.sh geschrieben\n%s %s\n' "$PACKAGE" "$version" >"$VERSIONS"

echo "Vendor-Dateien aktualisiert, Stand in $VERSIONS. Änderungen mit git diff prüfen."
