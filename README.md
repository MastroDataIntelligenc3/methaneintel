# MethaneIntel

Methane intelligence and compliance dashboard. Concept prototype and reference
implementation.

**Owner:** Gbemisola Adewuya, Big Data Rhino
**Engineering lead:** Caleb Nielsen
**Regulatory driver:** CARB Landfill Methane Regulation as amended November 2025,
effective 1 January 2027, covering roughly 188 California municipal solid waste
landfills including active, inactive and closed sites.

---

## The constraint that shapes everything here

Requirement REQ-010 states that the Sentinel-2 pipeline identifies potential
methane plumes but **cannot quantify their emissions**. It produces artifacts.
That is permanent, not a gap to close later, and it splits every piece of
evidence in this system into two tiers that must never be merged:

| | Tier 1, artifact | Tier 2, verified plume |
|---|---|---|
| Source | Sentinel-2, own pipeline | Carbon Mapper, GHGSat, aerial |
| Output | Anomaly cluster, likelihood band | Quantified rate in kg/hr |
| Units | none | kg/hr with stated uncertainty |
| Legal weight | screening only | opens a compliance obligation |

Anywhere the product shows a number with a physical unit, it came from Tier 2.
Anywhere it shows a colour or a likelihood, that is Tier 1. Any total that spans
the two is a defect.

MethaneIntel is therefore a **compliance workflow layer**, not a detection
company. Detection is commoditising. The defensible asset is the verifiable
record of what an obligated party did after they were notified, and the rules
engine that decides when that was due.

---

## What is in this repository

| Path | What it is | State |
|---|---|---|
| `compliance-clock/` | Python deadline engine. The authority for every date in the product. | Tested, 39 passing |
| `prototype/` | React concept prototype, nine screens | Concept, mock data |
| `widgets/` | Two standalone HTML pages, no build step | Working |
| `docs/` | Developer specification and executive POC PRD | Current |

### `compliance-clock/` — start here

The only part of this repository that is implementation grade. Stdlib only,
Python 3.9+, no dependencies.

```bash
cd compliance-clock
python3 compliance_clock.py          # worked example, full JSON output
python3 test_compliance_clock.py     # 39 passed, 0 failed
```

Read `compliance-clock/README.md` before changing anything in it. It documents
the six rules the engine enforces, the anchor semantics that differ between the
two California rule sets, the clock-hold behaviour, and two open regulatory
decisions that are deliberately unresolved in code.

### `prototype/MethaneIntel.jsx`

Nine screens with a persistent control panel and two developer toggles: REQ ID
overlays that trace each element to the requirements matrix, and inline
developer notes. Mock data generated in-browser.

This is a **design and logic reference, not production code**. The map is
hand-drawn SVG standing in for MapLibre, and the compliance clock computes
client side. Production computes clock state server side on a schedule, because
the audit trail needs an authoritative timestamp for every transition.

To run it:

```bash
npm create vite@latest methaneintel -- --template react
cd methaneintel && npm install
npm install recharts lucide-react
npm install -D tailwindcss @tailwindcss/vite
# add tailwindcss() to vite.config.js plugins
# add @import "tailwindcss"; to the top of src/index.css
# drop MethaneIntel.jsx into src/ and import it from App.jsx
npm run dev
```

### `widgets/`

Two self-contained HTML files. Open directly in a browser, no build step.

- `compliance-clock-model.html` — interactive clock simulator. Change the
  institution, sector, receipt date or operator posture and every deadline,
  segment, trace and the acknowledgment reminder ladder recomputes.
- `poc-acceptance-test.html` — twelve-step executive acceptance test for the
  POC, pooling verdicts into a go or no-go recommendation. Written for the
  hosted build, not for this repository.

### `docs/`

Binary `.docx`, so they do not diff. Treat the files as releases rather than
source, and change them through whoever owns the document rather than by
committing a new binary over the top.

---

## Two decisions that are open on purpose

Both live in the compliance clock, both are pinned by tests so neither can be
changed silently, and both need a regulatory position rather than an
engineering choice.

**1. Stage limits are modelled, not confirmed.** Limits in `rules.json` are
drawn from 17 CCR 95669.1, which is in force, and from reporting on the landfill
amendments. Pull exact limits from the adopted CARB rulemaking file before
production. Because the limits are data, that correction is a config change and
a vector regeneration, not a code change.

**2. Late acknowledgment moves the operator's own deadline.** Receipt prefers
acknowledgment over the deemed date with no upper bound, so an operator who sits
on a notice for nine days moves every downstream deadline by nine days and
records no breach. The acknowledgment reminder ladder is the operational control
for this; it is not the fix. The fix is capping receipt at notification plus the
deemed-receipt period.

---

## Not in this repository

The v1 React prototype is deliberately excluded. It displayed emission rates on
Sentinel-2 artifacts, which violates REQ-010, and keeping wrong code around
invites someone to build on it.

The field response loop, evidence packets with hash-chained custody, and the
community exposure modelling are specified in `docs/` but not built. They are
build stages three, four and six.
