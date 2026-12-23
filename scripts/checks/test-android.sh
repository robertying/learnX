#!/bin/bash
# Run the local modules' Android unit tests (modules/*/android/src/test, JUnit
# with Robolectric and MockK) and the app's (android/app/src/test), and print
# their line coverage. Also runs the tests of what the patches in patches/
# change (android/patch-tests), and prints the coverage of the lines the
# patches add. Fails below the minimums set at the end.
#
#   scripts/checks/test-android.sh [gradle option...]
#
# Extra arguments go to Gradle, e.g. --build-cache on CI.
set -euo pipefail

cd "$(dirname "$0")/../.."

projects=()
for tests in modules/*/android/src/test; do
  projects+=("$(basename "$(dirname "$(dirname "$(dirname "$tests")")")")")
done

tasks=()
for project in "${projects[@]}"; do
  tasks+=(":$project:testDebugUnitTest" ":$project:createDebugUnitTestCoverageReport")
done

# The app's tests run in one flavor; its report counts the dialog module alone.
tasks+=(":app:testGooglePlayDebugUnitTest" ":app:createGooglePlayDebugUnitTestCoverageReport")
tasks+=(":patch-tests:testDebugUnitTest" ":patch-tests:createPatchedCoverageReport")

(cd android && ./gradlew --console=plain "$@" "${tasks[@]}")

reports=()
for project in "${projects[@]}"; do
  reports+=("modules/$project/android/build/reports/coverage/test/debug/report.xml")
done
reports+=("android/app/build/reports/coverage/test/googlePlay/debug/report.xml#io/robertying/learnx/dialog")
# Fails below this line coverage of the modules' and the dialog module's
# Kotlin. Keep it just under the current total; raise it as coverage grows.
node scripts/checks/android-coverage.mjs --min=99 "${reports[@]}"

# The same for the native lines the patches add. The ones to
# react-native-screens only show in the app, so its Maestro flows cover them
# (patches/README.md) and they count as not covered here.
echo "Patches"
node scripts/checks/android-patch-coverage.mjs --min=54 \
  android/patch-tests/build/reports/coverage/patched.xml
