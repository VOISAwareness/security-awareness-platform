#!/usr/bin/env bash
# Phase 6a: the concurrency proof on this machine. Fetches DynamoDB Local
# (Amazon's, from Maven Central, cached in loadtest/local/.dynamodb-local),
# starts it in memory, runs harness.py, stops it. Needs Java 17+, Maven,
# Python 3.11+ with boto3. Arguments go to harness.py, e.g.
#   loadtest/local/run_local.sh --people 1000 --processes 32
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cache="$here/.dynamodb-local"
port="${DDB_PORT:-8765}"
if [ ! -f "$cache/lib/DynamoDBLocal-2.6.1.jar" ]; then
  mkdir -p "$cache"
  cat > "$cache/pom.xml" <<'POM'
<project xmlns="http://maven.apache.org/POM/4.0.0"><modelVersion>4.0.0</modelVersion>
<groupId>loadtest</groupId><artifactId>dynamodb-local</artifactId><version>1</version>
<dependencies><dependency><groupId>com.amazonaws</groupId><artifactId>DynamoDBLocal</artifactId><version>2.6.1</version></dependency></dependencies>
</project>
POM
  (cd "$cache" && mvn -q -B dependency:copy-dependencies -DoutputDirectory=lib)
fi
# started inside its cache folder, where it keeps its own small files
(cd "$cache" && exec java -Djava.library.path="$cache/lib" -cp "$cache/lib/*" \
  com.amazonaws.services.dynamodbv2.local.main.ServerRunner -inMemory -port "$port") >"$cache/server.log" 2>&1 &
server=$!
trap 'kill $server 2>/dev/null || true' EXIT
for _ in $(seq 1 60); do
  curl -s -o /dev/null "http://localhost:$port" && break
  sleep 1
done
python3 "$here/harness.py" --endpoint "http://localhost:$port" "$@"
