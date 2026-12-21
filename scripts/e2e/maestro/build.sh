#!/bin/bash
# Build Maestro from source with the patches in this folder, applied in the
# order below (README.md says what each one changes and why).
#
#   scripts/e2e/maestro/build.sh <install folder>
#
# Clones Maestro's base commit (no history) into a temporary folder, applies
# the patches, builds it, puts the installed tool in <install folder> (replacing
# an earlier one there) and deletes the clone, so only what running needs is
# kept. Prints the folder to put first on PATH:
#   PATH="$(scripts/e2e/maestro/build.sh <install folder> | tail -n 1):$PATH" scripts/e2e/e2e.sh ios
#
# MAESTRO_SOURCE=<checkout> builds that checkout as it is instead, and keeps
# it, after cloning the base and applying the patches there if it doesn't
# exist: for changing the patches or moving them to a new Maestro release.
#
# Needs Xcode, JDK 17 and the Android SDK (platform 37, and the build tools
# android/build.gradle names).
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
install="${1:-}"
if [ -z "$install" ]; then
  echo "Usage: scripts/e2e/maestro/build.sh <install folder>" >&2
  exit 2
fi
install="$(cd "$(dirname "$install")" && pwd)/$(basename "$install")"
# Only an earlier install is replaced.
if [ -e "$install" ] && [ ! -x "$install/bin/maestro" ]; then
  echo "$install isn't an earlier Maestro install; choose another folder" >&2
  exit 2
fi
# The upstream commit the patches were written against.
base="${MAESTRO_BASE:-7c7f4bc7affc80020b6fa14389fe23415c7530da}"

# The patches, in the order they apply.
patches=(
  "$here/maestro-display.patch"
  "$here/maestro-fold-posture.patch"
  "$here/maestro-tiny-elements.patch"
  "$here/maestro-springboard-alerts.patch"
  "$here/maestro-instrumentation-shell.patch"
  "$here/maestro-sim-touch.patch"
  "$here/maestro-inner-display-tree.patch"
  "$here/maestro-inner-display-alerts.patch"
  "$here/maestro-pinch.patch"
  "$here/maestro-look-alike-elements.patch"
  "$here/maestro-landscape-alerts.patch"
  "$here/maestro-hosted-sheets.patch"
  "$here/maestro-first-display.patch"
)
# A checkout of the base with the patches applied, in folder $1.
patched_checkout() {
  git init -q "$1"
  git -C "$1" fetch -q --depth 1 https://github.com/mobile-dev-inc/Maestro.git "$base"
  git -C "$1" checkout -q -B learnx-patched FETCH_HEAD
  git -C "$1" -c commit.gpgsign=false am -q "${patches[@]}"
}

if [ -n "${MAESTRO_SOURCE:-}" ]; then
  dir="$MAESTRO_SOURCE"
  if [ ! -d "$dir" ]; then
    patched_checkout "$dir" >&2
  fi
else
  tmp="$(mktemp -d -t maestro-build)"
  trap 'rm -rf "$tmp"' EXIT
  dir="$tmp/Maestro"
  patched_checkout "$dir" >&2
fi
cd "$dir"

if [ -z "${JAVA_HOME:-}" ] && [ -x /usr/libexec/java_home ]; then
  JAVA_HOME="$(/usr/libexec/java_home -v 17)"
  export JAVA_HOME
fi

# grpc-java's protoc plugin is x86_64 only before 1.76, which needs Rosetta on
# Apple silicon. Build with 1.76.0, whose plugin is a universal binary.
if [ "$(uname -m)" = arm64 ]; then
  sed -i '' 's/^grpc = ".*"/grpc = "1.76.0"/' gradle/libs.versions.toml
fi

# Maestro ships its Android driver as prebuilt APKs, which maestro-pinch.patch
# changes, so they're built here and copied into the CLI's resources: the app by
# assemble, the instrumentation (the driver itself) by copyMaestroServer.
# Maestro's Android Gradle plugin finds SDK platforms by their old names
# (android-37), which newer SDKs install as android-37.0.
sdk="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
if [ ! -d "$sdk/platforms/android-37" ] && [ -d "$sdk/platforms/android-37.0" ]; then
  sed -i '' 's/^    compileSdk = 37$/    compileSdkVersion("android-37.0")/' maestro-android/build.gradle.kts
fi
# Built with learnX's build tools: without a version, Maestro's Android Gradle
# plugin takes its default, an older one Gradle would install into the SDK.
build_tools="$(sed -n 's/^ *buildToolsVersion = "\(.*\)"$/\1/p' "$here/../../../android/build.gradle")"
sed -i '' "s/^android {.*/android { buildToolsVersion = \"$build_tools\"/" maestro-android/build.gradle.kts
ANDROID_HOME="$sdk" ./gradlew --no-daemon :maestro-android:assemble :maestro-android:copyMaestroServer >&2

# installDist bundles the iOS driver, which buildIosDriver builds (always, since
# Gradle can take a failed earlier build for up to date), for the simulator on
# Apple silicon only, enough for local runs.
# --no-daemon: a one-off build with its own Gradle version, whose daemon (and
# the Kotlin daemon it starts) would otherwise sit idle for hours.
ARCHS=arm64 ./gradlew --no-daemon :maestro-ios-driver:buildIosDriver --rerun :maestro-cli:installDist >&2

# Swap the install in only once it is complete.
rm -rf "$install.new"
cp -R maestro-cli/build/install/maestro "$install.new"
# The patches it has, one name a line, for scripts/e2e/e2e.sh to know which
# commands it takes.
printf '%s\n' "${patches[@]##*/}" >"$install.new/learnx-patches"
rm -rf "$install"
mv "$install.new" "$install"
echo "$install/bin"
