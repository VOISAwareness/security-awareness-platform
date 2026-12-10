#!/usr/bin/env bash
# Starts DynamoDB Local (Amazon's, from Maven Central) in memory, for the
# contract tests (docs/database-v3-migration.md, G4). Needs Java 17+ and
# Maven. The jars are cached in $DDB_CACHE (default: .dynamodb-local next to
# this script, ignored by git). Prints nothing on success; the server's log
# is $DDB_CACHE/server.log and its PID $DDB_CACHE/server.pid.
#
#   backend/tests/contract/dynamodb_local.sh            # start on port 8000
#   DYNAMODB_ENDPOINT=http://localhost:8000 pytest tests/contract
#   kill "$(cat backend/tests/contract/.dynamodb-local/server.pid)"
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
version="2.6.1"
cache="${DDB_CACHE:-$here/.dynamodb-local}"
port="${DDB_PORT:-8000}"
if [ ! -f "$cache/lib/DynamoDBLocal-$version.jar" ]; then
  mkdir -p "$cache"
  cat > "$cache/pom.xml" <<POM
<project xmlns="http://maven.apache.org/POM/4.0.0"><modelVersion>4.0.0</modelVersion>
<groupId>contract</groupId><artifactId>dynamodb-local</artifactId><version>1</version>
<dependencies><dependency><groupId>com.amazonaws</groupId><artifactId>DynamoDBLocal</artifactId><version>$version</version></dependency></dependencies>
</project>
POM
  # The plugin by its full name (not the "dependency:" prefix, which needs
  # an extra metadata lookup), and up to 3 tries: downloads from Maven
  # Central fail now and then, and once broke CI on main.
  for attempt in 1 2 3; do
    if (cd "$cache" && mvn -q -B \
        org.apache.maven.plugins:maven-dependency-plugin:3.8.1:copy-dependencies -DoutputDirectory=lib); then
      break
    fi
    if [ "$attempt" = 3 ]; then
      echo "Could not download DynamoDB Local from Maven Central" >&2
      exit 1
    fi
    echo "Maven download failed (attempt $attempt); retrying" >&2
    sleep $((attempt * 10))
  done
fi
(cd "$cache" && exec java -Djava.library.path="$cache/lib" -cp "$cache/lib/*" \
  com.amazonaws.services.dynamodbv2.local.main.ServerRunner -inMemory -port "$port") >"$cache/server.log" 2>&1 &
echo $! > "$cache/server.pid"
for _ in $(seq 1 60); do
  curl -s -o /dev/null "http://localhost:$port" && exit 0
  sleep 1
done
echo "DynamoDB Local did not start; see $cache/server.log" >&2
exit 1
