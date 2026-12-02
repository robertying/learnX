#!/bin/bash
# Builds the newer E2E builds that scripts/e2e/e2e-updater.sh updates to:
# learnX-<version>.apk in dir for each version (-Pe2eVersion), for the ABI of
# $ANDROID_ABI (default arm64-v8a).
#
#   scripts/e2e/updater-apks.sh <dir> <version>...
#
# Gradle writes every github release build to the same APK, the E2E build that
# scripts/e2e/e2e-build.sh installs, so that one is put back afterwards, even
# when a build fails: later installs take the APK from there
# (scripts/e2e/e2e-upgrade.sh with SKIP_CURRENT_BUILD, a reinstall by hand).
set -euo pipefail

dir="${1:-}"
if [ -z "$dir" ] || [ "$#" -lt 2 ]; then
  echo "usage: $0 <dir> <version>..." >&2
  exit 1
fi
shift
versions=("$@")

cd "$(dirname "$0")/../.."

abi="${ANDROID_ABI:-arm64-v8a}"
apk="android/app/build/outputs/apk/github/release/app-github-$abi-release.apk"
mkdir -p "$dir"

saved=""
if [ -f "$apk" ]; then
  saved="$dir/e2e-build.apk"
  cp "$apk" "$saved"
fi
# shellcheck disable=SC2329 # run by the EXIT trap
put_back() {
  if [ -n "$saved" ]; then
    cp "$saved" "$apk"
    rm -f "$saved"
  fi
}
trap put_back EXIT

# As scripts/e2e/e2e-build.sh builds: TEST_LOGIN, which Gradle doesn't know the
# JS bundle depends on, so the bundle is made again.
export TEST_LOGIN=1
scripts/e2e/ota-e2e-cert.sh
for version in "${versions[@]}"; do
  (cd android && ./gradlew app:createBundleGithubReleaseJsAndAssets --rerun \
    app:assembleGithubRelease -PciRelease -PreactNativeArchitectures="$abi" \
    -Pe2eVersion="$version")
  cp "$apk" "$dir/learnX-$version.apk"
done
