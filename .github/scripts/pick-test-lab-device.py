"""Pick a Test Lab virtual phone that runs x86_64 apps.

Usage: pick-test-lab-device.py models.json [model] [version]
Prints "model=..." and "version=..." lines for $GITHUB_OUTPUT.
"""
import json
import sys

MAX_API = 34
PREFERRED = ["MediumPhone", "Pixel6", "Pixel5", "Pixel4", "Pixel3", "Pixel2", "SmallPhone"]

models = json.load(open(sys.argv[1]))
want_model = sys.argv[2] if len(sys.argv) > 2 else ""
want_version = sys.argv[3] if len(sys.argv) > 3 else ""

print(f"All virtual models ({len(models)}):", file=sys.stderr)
for m in models:
    print(f"  {m.get('id')}: ABIs {m.get('supportedAbis')} API {m.get('supportedVersionIds')}"
          f" tags {m.get('tags')} ({m.get('name', '')})", file=sys.stderr)

print("Virtual models that run x86_64 apps:", file=sys.stderr)
usable = []
for m in models:
    abis = m.get("supportedAbis") or []
    if "x86_64" not in abis:
        continue
    versions = sorted(int(v) for v in (m.get("supportedVersionIds") or []) if str(v).isdigit())
    print(f"  {m['id']}: API {versions} ({m.get('name', '')})", file=sys.stderr)
    usable.append((m["id"], versions))

if want_model:
    match = [u for u in usable if u[0] == want_model]
    if not match:
        sys.exit(f"Model {want_model} isn't a virtual phone that runs x86_64 apps.")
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
    sys.exit("No virtual phone found that runs x86_64 apps at the API level asked for.")
