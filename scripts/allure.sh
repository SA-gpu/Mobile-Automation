#!/bin/sh
# Run the Allure CLI with a resolvable JDK.
#
# Allure is a Java program. On macOS, `/usr/bin/java` is a stub that fails with
# "Unable to locate a Java Runtime" when no JDK is registered, so we look for one:
#   1. $JAVA_HOME, if it has a working bin/java
#   2. Homebrew's openjdk (21, then 17)
#   3. macOS /usr/libexec/java_home
set -eu

is_jdk() {
  [ -n "${1:-}" ] && [ -x "$1/bin/java" ]
}

if ! is_jdk "${JAVA_HOME:-}"; then
  JAVA_HOME=""
  for prefix in "$(brew --prefix openjdk 2>/dev/null || true)" \
                "$(brew --prefix openjdk@21 2>/dev/null || true)" \
                "$(brew --prefix openjdk@17 2>/dev/null || true)" \
                "$(/usr/libexec/java_home 2>/dev/null || true)"; do
    if is_jdk "$prefix"; then
      JAVA_HOME="$prefix"
      break
    fi
  done
  export JAVA_HOME
fi

if ! is_jdk "${JAVA_HOME:-}"; then
  echo "Allure needs a JDK. Install one (brew install openjdk@17) or set JAVA_HOME." >&2
  exit 1
fi

exec "$(dirname "$0")/../node_modules/.bin/allure" "$@"
