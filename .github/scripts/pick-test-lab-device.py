"""Pick a Test Lab virtual phone that runs the app's ABI.

Usage: pick-test-lab-device.py models.json abi [model] [version]
Prints "model=..." and "version=..." lines for $GITHUB_OUTPUT.
"""
import json
import sys

MAX_API = 34
PREFERRED = ["MediumPhone.arm", "SmallPhone.arm", "MediumPhone", "Pixel6", "Pixel5", "Pixel4", "Pixel3", "Pixel2", "SmallPhone"]

models = json.load(open(sys.argv[1]))
abi = sys.argv[2]
want_model = sys.argv[3] if len(sys.argv) > 3 else ""
want_version = sys.argv[4] if len(sys.argv) > 4 else ""

print(f"All virtual models ({len(models)}):", file=sys.stderr)
for m in models:
    print(f"  {m.get('id')}: ABIs {m.get('supportedAbis')} API {m.get('supportedVersionIds')}"
          f" tags {m.get('tags')} ({m.get('name', '')})", file=sys.stderr)

print(f"Virtual models that run {abi} apps:", file=sys.stderr)
usable = []
for m in models:
    abis = m.get("supportedAbis") or []
    if abi not in abis:
        continue
    versions = sorted(int(v) for v in (m.get("supportedVersionIds") or []) if str(v).isdigit())
    print(f"  {m['id']}: API {versions} ({m.get('name', '')})", file=sys.stderr)
    usable.append((m["id"], versions))

if want_model:
    match = [u for u in usable if u[0] == want_model]
    if not match:
        sys.exit(f"Model {want_model} isn't a virtual phone that runs {abi} apps.")
    usable = match


def rank(u):
    mid = u[0]
    return PREFERRED.index(mid) if mid in PREFERRED else len(PREFERRED)


for mid, versions in sorted(usable, key=rank):
    if want_version:
        if int(want_version) in versions:
            print(f"model={mid}\nversion={want_version}")
            break
        continue
    ok = [v for v in versions if 24 <= v <= MAX_API]
    if ok:
        print(f"model={mid}\nversion={max(ok)}")
        break
else:
    sys.exit(f"No virtual phone found that runs {abi} apps at the API level asked for.")
