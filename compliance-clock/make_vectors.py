"""
Generates test_vectors.json.

Owner: Gbemisola Adewuya, Big Data Rhino.
Regenerating after a rule change needs the owner's sign off on that change,
since the vectors are the record of what the deadlines are agreed to be.

Run this only when a scenario is added or a rule limit changes. The committed
vector file is the golden record. If a code change alters it, that diff is the
review: either the change is a fix and the vectors are regenerated deliberately,
or it is a regression and the diff is the evidence.

    python3 -I make_vectors.py
"""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path

from compliance_clock import (
    RuleRegistry, ObligationEvents, ClockHold, compute_schedule, parse_ts,
)

REG = RuleRegistry.load()


def S(name, why, sector, authority, on, now, **ev):
    holds = ev.pop("holds", ())
    rule = REG.resolve(sector, date.fromisoformat(on), authority=authority)
    events = ObligationEvents(
        holds=tuple(
            ClockHold(
                opened_at=parse_ts(h["opened_at"]),
                released_at=parse_ts(h["released_at"]) if h.get("released_at") else None,
                reason=h.get("reason", "attribution_dispute"),
                restores_time=h.get("restores_time", True),
            ) for h in holds
        ),
        **{k: parse_ts(v) for k, v in ev.items()},
    )
    sched = compute_schedule(rule, events, parse_ts(now), REG)
    return {
        "name": name,
        "why_this_case_exists": why,
        "input": {
            "sector": sector,
            "authority": authority,
            "resolve_on": on,
            "now": now,
            "events": {k: v for k, v in ev.items()},
            "holds": list(holds),
        },
        "expected": sched.to_dict(),
    }


CASES = [
    # ---------------------------------------------------------------- happy path
    S("lmr_happy_path",
      "Baseline. Landfill rule, every stage completed inside its window, no holds.",
      "landfill", "CARB", "2027-03-01", "2027-04-10T17:00:00Z",
      received_at="2027-03-01T18:42:00Z",
      notified_at="2027-03-09T17:00:00Z",
      acknowledged_at="2027-03-10T16:00:00Z",
      inspected_at="2027-03-13T20:00:00Z",
      reported_at="2027-03-15T20:00:00Z",
      repaired_at="2027-03-22T20:00:00Z"),

    S("ccr_og_happy_path",
      "Oil and gas rule. All operator windows anchor to receipt, so they run "
      "concurrently rather than sequentially. Contrast with lmr_happy_path.",
      "oilgas", "CARB", "2027-03-01", "2027-04-10T17:00:00Z",
      received_at="2027-03-01T18:42:00Z",
      notified_at="2027-03-09T17:00:00Z",
      acknowledged_at="2027-03-09T20:00:00Z",
      inspected_at="2027-03-12T20:00:00Z",
      reported_at="2027-03-17T20:00:00Z",
      repaired_at="2027-03-22T20:00:00Z"),

    # ------------------------------------------------------- holiday arithmetic
    S("thanksgiving_2027_business_days",
      "Receipt on Sat 2027-11-20, +7 business days. Thanksgiving 11-25 and the "
      "following Friday 11-26 are in the CA holiday table, so the notification "
      "deadline lands on 2027-12-02, not 2027-11-30. This is the single most "
      "likely place for an off-by-two error.",
      "landfill", "CARB", "2027-11-20", "2027-12-01T17:00:00Z",
      received_at="2027-11-20T18:42:00Z"),

    S("new_year_rollover_business_days",
      "Receipt 2027-12-28, +7 business days crosses New Year's Day 2028-01-01 "
      "and the observed holiday 2028-01-03. Deadline must land 2028-01-07.",
      "landfill", "CARB", "2027-12-28", "2028-01-05T17:00:00Z",
      received_at="2027-12-28T18:00:00Z"),

    # --------------------------------------------------------------- timezone
    S("late_utc_is_prior_california_day",
      "Received 2027-06-02T04:30Z, which is 2027-06-01 21:30 PDT. The statute "
      "counts California days, so the clock anchors to June 1, not June 2. "
      "Computing this in UTC loses the operator a day.",
      "landfill", "CARB", "2027-06-01", "2027-06-08T17:00:00Z",
      received_at="2027-06-02T04:30:00Z"),

    S("dst_spring_forward",
      "Inspection window spans the 2027-03-14 spring forward. Calendar day "
      "counting must not drift when the civil day is 23 hours long.",
      "landfill", "CARB", "2027-03-10", "2027-03-18T17:00:00Z",
      received_at="2027-03-10T18:00:00Z",
      notified_at="2027-03-12T17:00:00Z",
      acknowledged_at="2027-03-12T18:00:00Z",
      inspected_at="2027-03-17T22:00:00Z"),

    S("dst_fall_back",
      "Same, across the 2027-11-07 fall back, where the civil day is 25 hours.",
      "landfill", "CARB", "2027-11-01", "2027-11-11T17:00:00Z",
      received_at="2027-11-01T18:00:00Z",
      notified_at="2027-11-05T17:00:00Z",
      acknowledged_at="2027-11-05T18:00:00Z",
      inspected_at="2027-11-10T22:00:00Z"),

    # ---------------------------------------------------------- deemed receipt
    S("deemed_receipt_unstaffed_site",
      "Closed landfill, notice delivered but never acknowledged. Receipt is "
      "deemed 3 calendar days after delivery so the operator clock can start at "
      "all. Without this rule a site with no monitored inbox is permanently "
      "un-clocked, which is the loophole the LOOPHOLE case below exploits.",
      "landfill", "CARB", "2027-05-03", "2027-05-17T17:00:00Z",
      received_at="2027-05-03T18:00:00Z",
      notified_at="2027-05-11T17:00:00Z"),

    S("LOOPHOLE_late_acknowledgment_moves_own_deadline",
      "KNOWN DEFECT, documented deliberately. The operator acknowledges 9 days "
      "after delivery, and because operator windows anchor to receipt, every "
      "downstream deadline moves with it. No breach is recorded. Compare the "
      "resolved date here against deemed_receipt_unstaffed_site. Product "
      "decision required: cap receipt at notified_at + deemed_receipt_days "
      "even when a later acknowledgment exists.",
      "landfill", "CARB", "2027-05-03", "2027-05-30T17:00:00Z",
      received_at="2027-05-03T18:00:00Z",
      notified_at="2027-05-11T17:00:00Z",
      acknowledged_at="2027-05-20T17:00:00Z",
      inspected_at="2027-05-24T20:00:00Z"),

    # ------------------------------------------------------------------ breach
    S("inspection_breach",
      "Inspection completed 4 days past the deadline. Segment must report "
      "breached=true with overrun_days=4, and the obligation headline state "
      "must surface it.",
      "landfill", "CARB", "2027-04-01", "2027-04-30T17:00:00Z",
      received_at="2027-04-01T18:00:00Z",
      notified_at="2027-04-09T17:00:00Z",
      acknowledged_at="2027-04-09T18:00:00Z",
      inspected_at="2027-04-18T20:00:00Z"),

    S("open_and_overdue_now",
      "Nothing submitted and the inspection deadline has already passed. This "
      "is what the scheduler tick must flip to breach without any operator "
      "action occurring.",
      "landfill", "CARB", "2027-04-01", "2027-04-25T17:00:00Z",
      received_at="2027-04-01T18:00:00Z",
      notified_at="2027-04-09T17:00:00Z",
      acknowledged_at="2027-04-09T18:00:00Z"),

    # ------------------------------------------------------------------- holds
    S("dispute_open_holds_clock",
      "Attribution dispute filed and still open. State must be held, and the "
      "segment must not read as breached while the hold stands.",
      "landfill", "CARB", "2027-04-01", "2027-04-22T17:00:00Z",
      received_at="2027-04-01T18:00:00Z",
      notified_at="2027-04-09T17:00:00Z",
      acknowledged_at="2027-04-09T18:00:00Z",
      holds=[{"opened_at": "2027-04-11T17:00:00Z"}]),

    S("dispute_resolved_restores_time",
      "Dispute opened 2027-04-11 and released 2027-04-17, six calendar days. "
      "The inspection deadline must move out by exactly six days, so an "
      "inspection on 2027-04-20 is compliant where it would otherwise breach. "
      "A hold must never be usable to run out a clock, and must never consume "
      "one unfairly.",
      "landfill", "CARB", "2027-04-01", "2027-04-21T17:00:00Z",
      received_at="2027-04-01T18:00:00Z",
      notified_at="2027-04-09T17:00:00Z",
      acknowledged_at="2027-04-09T18:00:00Z",
      inspected_at="2027-04-20T20:00:00Z",
      holds=[{"opened_at": "2027-04-11T17:00:00Z",
              "released_at": "2027-04-17T17:00:00Z"}]),

    S("dispute_after_breach_does_not_rescue",
      "Dispute filed 2027-04-20, after the 2027-04-14 deadline had already "
      "passed. Hold overlap is clipped to the stage window, so the breach "
      "stands. Without clipping, an operator could file a late dispute to erase "
      "a breach retroactively.",
      "landfill", "CARB", "2027-04-01", "2027-04-30T17:00:00Z",
      received_at="2027-04-01T18:00:00Z",
      notified_at="2027-04-09T17:00:00Z",
      acknowledged_at="2027-04-09T18:00:00Z",
      holds=[{"opened_at": "2027-04-20T17:00:00Z",
              "released_at": "2027-04-24T17:00:00Z"}]),

    # ----------------------------------------------------- institution variants
    S("district_longer_notification",
      "Air district adds a local review step, 10 business days instead of 7. "
      "Districts are the day to day enforcer under MOU, and this extra window "
      "is the largest single driver of total elapsed time in the model.",
      "wastewater", "AIR_DISTRICT", "2027-03-01", "2027-03-12T17:00:00Z",
      received_at="2027-03-01T18:00:00Z"),

    S("epa_super_emitter",
      "Federal variant. Timings provisional, flagged in rules.json. Included so "
      "a federal change is caught by a failing vector rather than in production.",
      "oilgas", "EPA", "2027-03-01", "2027-03-08T17:00:00Z",
      received_at="2027-03-01T18:00:00Z",
      notified_at="2027-03-05T17:00:00Z",
      acknowledged_at="2027-03-05T18:00:00Z"),

    # ------------------------------------------------------------ not yet open
    S("awaiting_notification",
      "Plume received, no notice issued. Only the agency segment is live. Every "
      "operator segment must read pending with a null due date, never zero.",
      "landfill", "CARB", "2027-02-01", "2027-02-04T17:00:00Z",
      received_at="2027-02-01T18:00:00Z"),
]


def main() -> None:
    out = {
        "owner": "Gbemisola Adewuya",
        "owner_org": "Big Data Rhino",
        "_comment": [
            "Golden vectors for the MethaneIntel compliance clock.",
            "Owner: Gbemisola Adewuya, Big Data Rhino.",
            "Generated by make_vectors.py. Do not hand edit.",
            "Every `expected` block is the full Schedule the engine must produce.",
            "A diff here on an unrelated change is a regression, not noise.",
        ],
        "engine_version": "1.0.0",
        "rules_schema_version": "1.0.0",
        "cases": CASES,
    }
    Path("test_vectors.json").write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    print(f"wrote test_vectors.json, {len(CASES)} cases")


if __name__ == "__main__":
    main()
