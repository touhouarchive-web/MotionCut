#!/usr/bin/env bash
# Prints the lines that matter from the build logs, so a failed run can be understood from the
# end of the job log alone. Also adds them to the run's page as an annotation and a summary.
#
#   scripts/ci/print-errors.sh <log dir>
set -uo pipefail

log_dir=$1
max_lines=60

# Kotlin, C++/CMake/linker, Java/AAPT, TypeScript, vitest, Metro/Expo, npm, out of memory or disk.
pattern='^e: |error: |error TS[0-9]+|error:|CMake Error|undefined symbol|undefined reference|ninja: build stopped'
pattern+='|FAILED|FAIL |AssertionError|Execution failed for task|Could not (resolve|find|determine|download)'
pattern+='|Unable to resolve|SyntaxError|TypeError|CommandError|PluginError|npm error|Manifest merger failed'
pattern+='|OutOfMemory|out of memory|Killed|No space left|Caused by:'

errors=$(
  shopt -s nullglob
  for log in "$log_dir"/*.log; do
    name=$(basename "$log" .log)
    # Colour codes out, runs of the same line out, very long compiler commands cut.
    sed -E 's/\x1b\[[0-9;]*m//g' "$log" | grep -E "$pattern" | grep -vE '^(clang|/.*clang)[^:]* --target' |
      awk '!seen[$0]++' | cut -c1-400 | head -n "$max_lines" | sed "s/^/[$name] /"
    # Gradle's own explanation.
    sed -E 's/\x1b\[[0-9;]*m//g' "$log" |
      awk '/^\* What went wrong:/{p=1} /^\* Try:/{p=0} p' | cut -c1-400 | head -n 40 | sed "s/^/[$name] /"
  done
)

if [ -z "$errors" ]; then
  errors="No known error pattern found. Last lines of the logs:
$(tail -n 40 "$log_dir"/*.log 2> /dev/null | cut -c1-400)"
fi

echo "================ ERRORS ================"
echo "$errors"
echo "========================================"

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  { echo "### Build failed"; echo '```'; echo "$errors"; echo '```'; } >> "$GITHUB_STEP_SUMMARY"
fi

# Annotations are single-line, with %0A for line breaks, and are cut at 4 KB by GitHub.
if [ -n "${GITHUB_ACTIONS:-}" ]; then
  message=$(printf '%s' "$errors" | head -c 3500)
  message=${message//'%'/%25}
  message=${message//$'\r'/}
  message=${message//$'\n'/%0A}
  echo "::error title=Build errors::$message"
fi
