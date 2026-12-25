#!/bin/bash
# Run the native iOS tests on a simulator: each local module's (modules/*/ios/Tests,
# CocoaPods test specs, hosted in an app CocoaPods makes) and the app's, which
# test the patches too (ios/learnXTests, hosted in learnX). Prints the line
# coverage of learnX's own Swift and of the native lines the patches add.
#
#   scripts/checks/test-ios.sh <simulator udid> [scheme...]
#
# Use an iPad: an iPhone skips the tests of wide layouts (the split view and
# the sidebar), so its coverage of the patches is below the minimum.
#
# DerivedData goes to $DERIVED_DATA (default
# ~/Library/Developer/Xcode/DerivedData/learnX-tests, which every checkout
# shares, taking turns: scripts/lib/derived-data.sh), result bundles to
# $DERIVED_DATA/results. Extra xcodebuild arguments (e.g. build settings) can
# go in $XCODEBUILD_ARGS, split on spaces. Run `pod install` first after adding
# a module's tests.
set -euo pipefail

device="${1:-}"
if [ -z "$device" ]; then
  echo "usage: $0 <simulator udid> [scheme...]" >&2
  exit 1
fi
shift

cd "$(dirname "$0")/../.."
# shellcheck source=scripts/lib/derived-data.sh
. scripts/lib/derived-data.sh

derived="$(derived_real_path "${DERIVED_DATA:-$HOME/Library/Developer/Xcode/DerivedData/learnX-tests}")"
results="$derived/results"

schemes=("$@")
# The line coverage a run of every scheme must reach (below), of learnX's own
# code and of the patches'; keep them just under the current totals, and raise
# them as coverage grows.
min=0
patch_min=0
if [ ${#schemes[@]} -eq 0 ]; then
  min=88
  patch_min=80
  for podspec in modules/*/ios/*.podspec; do
    if [ -d "$(dirname "$podspec")/Tests" ]; then
      schemes+=("$(basename "$podspec" .podspec)-Unit-Tests")
    fi
  done
  schemes+=(learnX)
fi

read -ra extra_args <<<"${XCODEBUILD_ARGS:-}"

failed=()
# The tests and the coverage of their results, in one turn with the folder.
run_tests() {
  rm -rf "$results"
  mkdir -p "$results"

  for scheme in "${schemes[@]}"; do
    echo "▸ $scheme"
    if ! xcodebuild test \
      -workspace ios/learnX.xcworkspace \
      -scheme "$scheme" \
      -configuration Debug \
      -destination "id=$device" \
      -derivedDataPath "$derived" \
      -enableCodeCoverage YES \
      -resultBundlePath "$results/$scheme.xcresult" \
      -quiet \
      "${extra_args[@]+"${extra_args[@]}"}"; then
      failed+=("$scheme")
    fi
  done

  # Coverage of the app's and the modules' own Swift (not their tests, not
  # pods), each file from the run that covers it best, failing below `min`.
  for result in "$results"/*.xcresult; do
    xcrun xccov view --report --json "$result" 2>/dev/null || true
  done | node scripts/checks/native-coverage.mjs --min="$min" "$PWD" || failed+=(coverage)

  # Coverage of the native lines the patches in patches/ add, failing below
  # `patch_min`. Much of it only runs on the Mac or in the app itself, where the
  # Maestro flows and the UI tests cover it (patches/README.md).
  echo "▸ Patches"
  node scripts/checks/ios-patch-coverage.mjs --min="$patch_min" "$results"/*.xcresult || failed+=("patch coverage")
}
with_derived_lock "$derived" run_tests

if [ ${#failed[@]} -gt 0 ]; then
  echo "Failed: ${failed[*]}" >&2
  exit 1
fi
