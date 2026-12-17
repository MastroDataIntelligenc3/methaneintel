# MethaneIntel compliance clock

**Owner: Gbemisola Adewuya, Big Data Rhino**

Reference implementation of the obligation deadline engine. This is the single
authority for every date in the product. The dashboard, the alert fan out, the
evidence packet and the scheduler all call into here. Nothing recomputes a
deadline on its own.

The owner holds the deadline model, the contents of the rule registry, and the
two open regulatory decisions in the section below. A change to a stage limit,
an anchor, or the receipt rule is a regulatory interpretation rather than an
engineering choice, so it goes to the owner for approval before it is merged.
Engine mechanics, performance and refactors do not.

Stdlib only, Python 3.9+. No dependencies, no database, no network.

```
rules.json                   rule registry, data not code
compliance_clock.py          the engine
test_vectors.json            17 golden scenarios, full expected output
test_compliance_clock.py     39 tests
make_vectors.py              regenerates the golden file, run deliberately
```

## Run it

```bash
python3 compliance_clock.py          # worked example, full JSON output
python3 test_compliance_clock.py     # 39 passed, 0 failed
pytest -q test_compliance_clock.py   # same, under pytest
```

## Use it

```python
from datetime import date
from compliance_clock import RuleRegistry, ObligationEvents, compute_schedule, parse_ts

reg  = RuleRegistry.load()
rule = reg.resolve("landfill", date(2027, 11, 20), authority="CARB")

events = ObligationEvents(
    received_at     = parse_ts("2027-11-20T18:42:00Z"),
    notified_at     = parse_ts("2027-12-02T17:00:00Z"),
    acknowledged_at = parse_ts("2027-12-03T16:10:00Z"),
    inspected_at    = parse_ts("2027-12-07T23:30:00Z"),
)

sched = compute_schedule(rule, events, now=parse_ts("2027-12-10T17:00:00Z"), registry=reg)
sched.state              # "due"
sched.obligation_stage   # "report"
sched.to_dict()          # the full API payload
```

## The six rules the engine enforces

1. **Deadlines are civil dates in the jurisdiction's timezone, never UTC dates.**
   A plume received at 04:30 UTC was received the previous afternoon in
   California, and the statute counts California days. Computing in UTC costs
   the operator a day.

2. **Agency windows count business days. Operator windows count calendar days.**
   The basis comes from the rule row, never from the calling code. The holiday
   table is load bearing: without it, a plume received the Saturday before
   Thanksgiving 2027 gets a notification deadline two days early.

3. **A deadline falls at the end of its civil day.** An operator who inspects at
   16:00 on the due date is compliant.

4. **Every output carries the inputs that produced it.** `segment.trace` holds
   the anchor date, the basis, the limit, the hold days and the formula. Write
   it to the custody log and a deadline stays reproducible years later from the
   stored row alone.

5. **The engine is pure.** `now` is always passed in. No clock reads, no I/O.
   This is what makes it testable against fixed vectors, and what lets a
   scheduler tick, an API read and a packet export agree on a date.

6. **The engine knows nothing about artifacts.** Only verified plumes open
   obligations (REQ-010). That constraint is enforced upstream at the API
   boundary, where the `422 tier_violation` response lives.

## Anchors

Each stage declares what its countdown starts from. The anchor changes between
stages, and getting it wrong is the most likely source of a wrong date.

| Anchor | Means |
|---|---|
| `received_at` | When the agency received the detection. Starts the agency window. |
| `receipt_at` | When the operator is deemed to have received the notice. |
| `prev_stage_end` | When the previous stage actually completed. |
| `exceedance_at` | When a threshold exceedance was confirmed. |

This is why the two California rules behave differently on identical inputs:

- **17 CCR 95669.1** anchors every operator window to `receipt_at`, so inspect,
  report and repair run **concurrently** from one date.
- **The amended landfill rule** anchors report and repair to `prev_stage_end`,
  so the windows run **sequentially** and each one's deadline depends on when
  the previous step finished.

Same state machine, different anchor semantics, materially different resolution
dates. `test_landfill_operator_windows_run_sequentially` and
`test_oil_and_gas_operator_windows_run_concurrently` pin both.

## Clock holds

An attribution dispute holds the clock. The admission test is **when the hold
opened**, not how it overlaps the window:

- Opened on or before the unextended deadline, it accrues its full duration, to
  release or to `now` while still open. An open dispute keeps extending the
  deadline for as long as it stands.
- Opened after the deadline had already passed, it accrues nothing. A breach
  that already happened cannot be erased by filing a dispute afterwards.
  Without this, the dispute path becomes a retroactive amnesty button.

A held segment is never in breach. The deadline is still moving.

## Acknowledgment reminders

`reminder_schedule()` returns the chase ladder for one obligation. It is a
separate function and never enters `Schedule`, on purpose: a chase is an action
the platform suggests, a deadline is an obligation the law imposes, and putting
them in one payload invites a caller to treat one as the other.

```python
plan = reminder_schedule(rule, events, now=parse_ts("2027-05-13T17:00:00Z"),
                         registry=reg, site_is_unstaffed=True)
plan.action_required            # a step is due or overdue right now
plan.steps[0].state             # pending | due | overdue | sent | stood_down | lapsed
```

The ladder sits entirely inside the deemed-receipt window, because after that
date chasing changes nothing the clock does. Step 1 lands the day after
delivery, the last step on the deemed-receipt date, and a longer window gets one
step in between: a 3-day window gives 1, 2, 3 and a 5-day federal window gives
1, 3, 5. Escalation widens at each step, from the operator contact to the site
supervisor to the agency case officer.

Two behaviours matter more than the schedule:

**An unstaffed site raises the fallback channel at step 1, not at the end.**
A closed or inactive landfill has no monitored inbox, and the amended rule
reaches such sites. Emailing three times and escalating afterwards burns the
whole window on a channel nobody is reading.

**A reminder is not a notice.** The statutory notice was served once, at
`notified_at`. Nothing here may be worded or delivered so it could be mistaken
for service. The platform builds the queue and a person sends it, because an
automated message that reads as official creates an argument about what was
actually served, and when.

### The ladder does not fix the receipt defect

Pinned by `test_KNOWN_DEFECT_a_full_ladder_still_does_not_stop_the_loophole`.
Every chase sent, none answered, operator acknowledges on day nine anyway, and
the inspection deadline still slides to 05-25 rather than the 05-19 deemed
receipt would have produced. Three sent reminders buy nothing on their own.
The fix is the receipt cap in the section below, and that is a regulatory
position. Reminders are the operational control while that position is pending,
not a substitute for it.

## Two things that need a decision before this ships

**1. Late acknowledgment moves the operator's own deadline.**
Pinned by `test_KNOWN_DEFECT_late_acknowledgment_moves_the_operators_own_deadline`.

Operator windows anchor to receipt, and receipt prefers acknowledgment over the
deemed date with no upper bound. An operator who sits on a notice for nine days
moves every downstream deadline by nine days and records no breach. The deemed
date was meant as a floor for unstaffed sites; it is not acting as a ceiling for
staffed ones.

The fix is one line in `_receipt`: cap receipt at
`notified_at + deemed_receipt_days`. It is deliberately **not applied**, because
capping receipt is a regulatory interpretation, not an engineering choice. It
needs a position from CARB or counsel. The test pins the current behaviour so
the defect cannot be fixed silently in either direction.

**2. Every stage limit in `rules.json` is modelled, not confirmed.**
They are drawn from 17 CCR 95669.1, which is in force, and from the amended
landfill rule as reported. Pull the exact limits from the adopted CARB
rulemaking file before production. Because the limits are data, that correction
is a config change and a vector regeneration, not a code change.

The EPA rows carry a `_warning` field for the same reason. Federal timings moved
repeatedly through 2025 and 2026, so they are provisional.

## Adding a rule

Add a row to `rule_versions` in `rules.json`. Never edit an existing row that
obligations already reference: close it with `effective_to` and add a new
version with a new `id`. An obligation keeps its `rule_version_id` for life,
which is what makes an old evidence packet defensible.

`resolve()` refuses to guess. If two rules cover the same sector on the same
date, it raises `RuleResolutionError` and demands an `authority`. That is
intentional, since landfills in 2027 are covered by both the CARB rule and a
delegated district rule, and silently picking one would be a compliance failure
the product caused.

## Tests

Two layers, deliberately.

**Layer 1, hand written assertions.** Dates worked out by hand from the rule text
and the calendar, written as literals. These fail when the arithmetic is wrong.
They are the real test.

**Layer 2, golden vectors.** Every field of all 17 scenarios. These fail when
anything changes at all. They catch the accidental, not the incorrect.

A Layer 2 failure is a prompt to go and read Layer 1, never a reason to just run
`make_vectors.py`. Regenerating to turn a red test green is how a deadline bug
reaches production wearing a passing suite.

Scenario coverage: happy paths for both California rules, Thanksgiving and New
Year business day boundaries, a late UTC timestamp that resolves to the prior
California day, both DST transitions, deemed receipt on an unstaffed site, the
late acknowledgment defect, completed and open breaches, three dispute cases,
the district and EPA variants, and an obligation awaiting notification.

`make_vectors.py` is deterministic. Regeneration without a code change produces
a byte identical file, so any diff is signal.
