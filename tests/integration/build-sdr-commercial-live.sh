#!/bin/bash
# Emits an isolated, bundled probe to stdout. Pipe into the Star app container
# using node --input-type=module. Requires the container's normal env and pg
# bundle; no database writes, no WhatsApp requests, synthetic scenarios only.
set -euo pipefail
cd "$(dirname "$0")/../.."
probe=$(mktemp src/lib/server/.sdr-commercial-probe.XXXXXX); mv "$probe" "$probe.ts"; probe="$probe.ts"
bundle=$(mktemp)
trap 'rm -f "$probe" "$bundle"' EXIT
python3 - "$probe" <<'PY'
from pathlib import Path
import sys
p=Path('src/lib/server/sdr-intelligence.ts').read_text()
fn=p[p.index('export async function modelDecision('):p.index('export async function runSdrSimulationTurn(')]
Path(sys.argv[1]).write_text('import {parseSdrProviderDecision,stopDecision,type SdrDecision} from "../sdr-intelligence";\nimport {constrainOperationalDecision} from "../sdr-attendance";\nimport {directCommercialDecision,guardCommercialReply,naturalConversationStyle} from "../sdr-commercial";\nclass SdrError extends Error {constructor(message:string,public status=400){super(message)}}\n'+p[p.index('export type Source='):p.index('export async function modelDecision(')]+fn+'\nexport {stopDecision,constrainOperationalDecision};\n')
PY
./node_modules/.bin/esbuild "$probe" --bundle --platform=node --format=esm --outfile="$bundle" >&2
python3 - "$bundle" <<'PY'
from pathlib import Path
import sys
s=Path(sys.argv[1]).read_text()
print(s[:s.rfind('\nexport {')])
print(Path('tests/integration/sdr-commercial-live.mjs').read_text())
PY
