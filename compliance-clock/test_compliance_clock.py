"""
Tests for the MethaneIntel compliance clock.

Owner: Gbemisola Adewuya, Big Data Rhino.
A failing Layer 1 assertion is a question for the owner, not a number to adjust.

Two layers, deliberately:

  LAYER 1, hand written assertions.
      Dates worked out by hand from the rule text and the calendar, written as
      literals. These fail when the arithmetic is wrong. They are the real test.

  LAYER 2, golden vector comparison.
      Every field of every scenario in test_vectors.json. These fail when
      anything changes at all. They catch the accidental, not the incorrect, so
      a diff here is a prompt to go and check Layer 1, never a reason to just
      regenerate the file.

Run with pytest, or standalone:

    pytest -q test_compliance_clock.py
    python3 test_compliance_clock.py
"""

from __future__ import annotations

import json
from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo
from pathlib import Path

from compliance_clock import (
    RuleRegistry, ObligationEvents, ClockHold, Schedule,
    compute_schedule, add_business_days, parse_ts,
    reminder_schedule, ReminderPlan,
    RuleResolutionError, InvalidEventError,
)

HERE = Path(__file__).parent
REG = RuleRegistry.load(HERE / "rules.json")
CA_HOL = REG.holiday_set("CA")
UTC = timezone.utc


def _seg(sched: Schedule, key: str):
    return next(s for s in sched.segments if s.key == key)


def _due(sched: Schedule, key: str) -> str:
    """Final due date as a civil date string, which is how a human checks it."""
    return _seg(sched, key).trace["final_due_local_date"]


def _run(sector, authority, resolve_on, now, **ev):
    holds = ev.pop("holds", ())
    rule = REG.resolve(sector, date.fromisoformat(resolve_on), authority=authority)
    events = ObligationEvents(holds=holds, **{k: parse_ts(v) for k, v in ev.items()})
    return compute_schedule(rule, events, parse_ts(now), REG)


# ===========================================================================
# LAYER 1, business day arithmetic
# ===========================================================================

def test_business_days_skip_weekends():
    # Fri 2027-03-05 + 1 business day is Mon 2027-03-08, not Sat the 6th.
    assert add_business_days(date(2027, 3, 5), 1, CA_HOL) == date(2027, 3, 8)


def test_business_days_skip_thanksgiving_week():
    # Sat 2027-11-20 + 7 business days.
    #   Mon 22 =1, Tue 23 =2, Wed 24 =3, Thu 25 HOLIDAY, Fri 26 HOLIDAY,
    #   Mon 29 =4, Tue 30 =5, Wed 12-01 =6, Thu 12-02 =7
    assert add_business_days(date(2027, 11, 20), 7, CA_HOL) == date(2027, 12, 2)
    # Without the holiday table it would land two days early. That gap is the bug.
    assert add_business_days(date(2027, 11, 20), 7, frozenset()) == date(2027, 11, 30)


def test_business_days_cross_new_year():
    # Tue 2027-12-28 + 7: 29=1, 30=2, 31=3, Mon 01-03 HOLIDAY, 04=4, 05=5, 06=6, 07=7
    assert add_business_days(date(2027, 12, 28), 7, CA_HOL) == date(2028, 1, 7)


def test_business_days_zero_is_identity():
    assert add_business_days(date(2027, 3, 5), 0, CA_HOL) == date(2027, 3, 5)


# ===========================================================================
# LAYER 1, timezone and DST
# ===========================================================================

def test_late_utc_timestamp_anchors_to_prior_california_day():
    # 2027-06-02T04:30Z is 2027-06-01 21:30 PDT. The statute counts CA days.
    s = _run("landfill", "CARB", "2027-06-01", "2027-06-08T17:00:00Z",
             received_at="2027-06-02T04:30:00Z")
    assert _seg(s, "notify").trace["anchor_local_date"] == "2027-06-01"
    # 06-01 Tue + 7 business days = 06-10 Thu
    assert _due(s, "notify") == "2027-06-10"


def test_deadline_expires_at_end_of_local_day():
    # Inspection at 23:30Z on the due date is 15:30 PST, comfortably inside it.
    s = _run("landfill", "CARB", "2027-12-01", "2027-12-20T17:00:00Z",
             received_at="2027-12-01T18:00:00Z",
             notified_at="2027-12-09T17:00:00Z",
             acknowledged_at="2027-12-09T18:00:00Z",
             inspected_at="2027-12-14T23:30:00Z")
    seg = _seg(s, "inspect")
    assert seg.trace["final_due_local_date"] == "2027-12-14"
    assert seg.breached is False


def test_calendar_days_do_not_drift_across_spring_forward():
    # 2027-03-14 is a 23 hour civil day. Five calendar days from 03-12 is 03-17.
    s = _run("landfill", "CARB", "2027-03-10", "2027-03-18T17:00:00Z",
             received_at="2027-03-10T18:00:00Z",
             notified_at="2027-03-12T17:00:00Z",
             acknowledged_at="2027-03-12T18:00:00Z")
    assert _due(s, "inspect") == "2027-03-17"


def test_calendar_days_do_not_drift_across_fall_back():
    # 2027-11-07 is a 25 hour civil day. Five calendar days from 11-05 is 11-10.
    s = _run("landfill", "CARB", "2027-11-01", "2027-11-11T17:00:00Z",
             received_at="2027-11-01T18:00:00Z",
             notified_at="2027-11-05T17:00:00Z",
             acknowledged_at="2027-11-05T18:00:00Z")
    assert _due(s, "inspect") == "2027-11-10"


def test_naive_timestamps_are_rejected():
    rule = REG.resolve("landfill", date(2027, 3, 1), authority="CARB")
    ev = ObligationEvents(received_at=datetime(2027, 3, 1, 18, 0))  # no tzinfo
    try:
        compute_schedule(rule, ev, parse_ts("2027-03-10T17:00:00Z"), REG)
    except InvalidEventError:
        return
    raise AssertionError("a naive datetime must be refused, not silently assumed UTC")


# ===========================================================================
# LAYER 1, anchors
# ===========================================================================

def test_landfill_operator_windows_run_sequentially():
    # LMR anchors report and repair to the END of the previous stage.
    s = _run("landfill", "CARB", "2027-03-01", "2027-04-10T17:00:00Z",
             received_at="2027-03-01T18:42:00Z",
             notified_at="2027-03-09T17:00:00Z",
             acknowledged_at="2027-03-10T16:00:00Z",
             inspected_at="2027-03-13T20:00:00Z",
             reported_at="2027-03-15T20:00:00Z",
             repaired_at="2027-03-22T20:00:00Z")
    assert _seg(s, "report").anchor_field == "prev_stage_end"
    assert _due(s, "inspect") == "2027-03-15"   # receipt 03-10 + 5 calendar
    assert _due(s, "report") == "2027-03-16"    # inspect done 03-13 + 3 calendar
    assert _due(s, "repair") == "2027-03-25"    # report done 03-15 + 10 calendar


def test_oil_and_gas_operator_windows_run_concurrently():
    # CCR 95669.1 anchors every operator window to receipt, so they overlap.
    s = _run("oilgas", "CARB", "2027-03-01", "2027-04-10T17:00:00Z",
             received_at="2027-03-01T18:42:00Z",
             notified_at="2027-03-09T17:00:00Z",
             acknowledged_at="2027-03-09T20:00:00Z",
             inspected_at="2027-03-12T20:00:00Z",
             reported_at="2027-03-17T20:00:00Z",
             repaired_at="2027-03-22T20:00:00Z")
    for k in ("inspect", "report", "repair"):
        assert _seg(s, k).anchor_field == "receipt_at"
    assert _due(s, "inspect") == "2027-03-14"   # receipt 03-09 + 5
    assert _due(s, "report") == "2027-03-19"    # receipt 03-09 + 10
    assert _due(s, "repair") == "2027-03-23"    # receipt 03-09 + 14


def test_unreached_stages_are_pending_with_null_due_date():
    # A deadline that does not exist yet must be null, never zero and never today.
    s = _run("landfill", "CARB", "2027-02-01", "2027-02-04T17:00:00Z",
             received_at="2027-02-01T18:00:00Z")
    for k in ("inspect", "report", "repair"):
        seg = _seg(s, k)
        assert seg.state == "pending"
        assert seg.due_at is None
        assert seg.days_remaining is None


# ===========================================================================
# LAYER 1, receipt
# ===========================================================================

def test_acknowledgment_sets_receipt():
    s = _run("landfill", "CARB", "2027-05-03", "2027-05-25T17:00:00Z",
             received_at="2027-05-03T18:00:00Z",
             notified_at="2027-05-11T17:00:00Z",
             acknowledged_at="2027-05-12T17:00:00Z")
    assert s.receipt_basis == "acknowledged"
    assert _due(s, "inspect") == "2027-05-17"   # 05-12 + 5 calendar


def test_deemed_receipt_starts_the_clock_on_an_unstaffed_site():
    # No acknowledgment. Receipt deemed 3 calendar days after delivery, so a
    # closed landfill with no monitored inbox is still clocked.
    s = _run("landfill", "CARB", "2027-05-03", "2027-05-17T17:00:00Z",
             received_at="2027-05-03T18:00:00Z",
             notified_at="2027-05-11T17:00:00Z")
    assert s.receipt_basis == "deemed"
    assert _due(s, "inspect") == "2027-05-19"   # notified 05-11 +3 = 05-14, +5


def test_KNOWN_DEFECT_late_acknowledgment_moves_the_operators_own_deadline():
    """
    Documented defect, not a passing behaviour.

    Operator windows anchor to receipt, and receipt prefers acknowledgment over
    the deemed date with no upper bound. An operator who sits on the notice for
    nine days moves every downstream deadline by nine days and records no
    breach. The deemed date is supposed to be a floor for unstaffed sites, but
    it is not acting as a ceiling for staffed ones.

    The fix is a one line change in `_receipt`: cap receipt at
    notified_at + deemed_receipt_days. It is NOT applied here because capping
    receipt is a regulatory interpretation, not an engineering choice, and it
    needs a decision from CARB or counsel before it goes in.

    This test pins the current behaviour so the defect cannot be fixed silently.
    """
    prompt = _run("landfill", "CARB", "2027-05-03", "2027-05-30T17:00:00Z",
                  received_at="2027-05-03T18:00:00Z",
                  notified_at="2027-05-11T17:00:00Z",
                  acknowledged_at="2027-05-12T17:00:00Z")
    slow = _run("landfill", "CARB", "2027-05-03", "2027-05-30T17:00:00Z",
                received_at="2027-05-03T18:00:00Z",
                notified_at="2027-05-11T17:00:00Z",
                acknowledged_at="2027-05-20T17:00:00Z",
                inspected_at="2027-05-24T20:00:00Z")
    assert _due(prompt, "inspect") == "2027-05-17"
    assert _due(slow, "inspect") == "2027-05-25"   # eight days of free time
    assert _seg(slow, "inspect").breached is False  # and no breach recorded


# ===========================================================================
# LAYER 1, holds
# ===========================================================================

_BASE = dict(received_at="2027-04-01T18:00:00Z",
             notified_at="2027-04-09T17:00:00Z",
             acknowledged_at="2027-04-09T18:00:00Z")


def test_no_hold_baseline():
    s = _run("landfill", "CARB", "2027-04-01", "2027-04-12T17:00:00Z", **_BASE)
    assert _due(s, "inspect") == "2027-04-14"   # receipt 04-09 + 5 calendar


def test_resolved_dispute_returns_exactly_the_held_time():
    # Opened 04-11, released 04-17, six calendar days. Deadline 04-14 -> 04-20.
    # An inspection on 04-20 is therefore compliant where it would otherwise breach.
    s = _run("landfill", "CARB", "2027-04-01", "2027-04-21T17:00:00Z",
             inspected_at="2027-04-20T20:00:00Z",
             holds=(ClockHold(opened_at=parse_ts("2027-04-11T17:00:00Z"),
                              released_at=parse_ts("2027-04-17T17:00:00Z")),),
             **_BASE)
    seg = _seg(s, "inspect")
    assert seg.hold_days_applied == 6
    assert seg.trace["base_due_local_date"] == "2027-04-14"
    assert seg.trace["final_due_local_date"] == "2027-04-20"
    assert seg.breached is False


def test_open_dispute_keeps_extending_and_is_never_in_breach():
    # Opened 04-11, still open at 04-22. Eleven days accrued so far, so the
    # deadline stands at 04-25 and the segment is held, not breached.
    s = _run("landfill", "CARB", "2027-04-01", "2027-04-22T17:00:00Z",
             holds=(ClockHold(opened_at=parse_ts("2027-04-11T17:00:00Z")),),
             **_BASE)
    seg = _seg(s, "inspect")
    assert seg.state == "held"
    assert seg.breached is False
    assert seg.hold_days_applied == 11
    assert seg.trace["final_due_local_date"] == "2027-04-25"


def test_dispute_filed_after_the_deadline_cannot_erase_the_breach():
    # Deadline 04-14. Dispute opened 04-20, six days too late. It accrues nothing.
    # Without this guard the dispute path is a retroactive amnesty button.
    s = _run("landfill", "CARB", "2027-04-01", "2027-04-30T17:00:00Z",
             holds=(ClockHold(opened_at=parse_ts("2027-04-20T17:00:00Z"),
                              released_at=parse_ts("2027-04-24T17:00:00Z")),),
             **_BASE)
    seg = _seg(s, "inspect")
    assert seg.hold_days_applied == 0
    assert seg.breached is True
    assert seg.state == "breach"


def test_hold_upheld_for_the_operator_restores_nothing():
    # restores_time=False is a dispute decided in the operator's favour. The
    # obligation closes on other grounds, so no time is handed back.
    s = _run("landfill", "CARB", "2027-04-01", "2027-04-22T17:00:00Z",
             holds=(ClockHold(opened_at=parse_ts("2027-04-11T17:00:00Z"),
                              released_at=parse_ts("2027-04-17T17:00:00Z"),
                              restores_time=False),),
             **_BASE)
    assert _seg(s, "inspect").hold_days_applied == 0


# ===========================================================================
# LAYER 1, states and totals
# ===========================================================================

def test_state_thresholds():
    cases = [("2027-04-10T17:00:00Z", "on_track"),     # 4 days out
             ("2027-04-11T17:00:00Z", "approaching"),  # 3 days out
             ("2027-04-13T17:00:00Z", "due"),          # 1 day out
             ("2027-04-15T17:00:00Z", "breach")]       # 1 day over
    for now, expected in cases:
        s = _run("landfill", "CARB", "2027-04-01", now, **_BASE)
        assert _seg(s, "inspect").state == expected, f"{now} should be {expected}"


def test_overrun_days_are_counted_from_the_deadline():
    s = _run("landfill", "CARB", "2027-04-01", "2027-04-30T17:00:00Z",
             inspected_at="2027-04-18T20:00:00Z", **_BASE)   # due 04-14
    assert _seg(s, "inspect").overrun_days == 4


def test_ownership_split_always_sums_to_total():
    for name in ("lmr_happy_path", "ccr_og_happy_path", "dispute_open_holds_clock",
                 "inspection_breach", "deemed_receipt_unstaffed_site"):
        c = _case(name)
        e = c["expected"]
        assert e["agency_days"] + e["operator_days"] == e["total_elapsed_days"], name


def test_segments_never_run_backwards():
    for c in _vectors()["cases"]:
        done = [s["completed_at"] for s in c["expected"]["segments"] if s["completed_at"]]
        assert done == sorted(done), f"{c['name']} has segments completing out of order"


# ===========================================================================
# LAYER 1, acknowledgment reminders
# ===========================================================================

def _plan(sector, authority, resolve_on, now, unstaffed=False, **ev):
    rule = REG.resolve(sector, date.fromisoformat(resolve_on), authority=authority)
    reminders = tuple(parse_ts(t) for t in ev.pop("reminders_sent", ()))
    events = ObligationEvents(reminders_sent=reminders,
                              **{k: parse_ts(v) for k, v in ev.items()})
    return reminder_schedule(rule, events, parse_ts(now), REG,
                             site_is_unstaffed=unstaffed)


_NOTICE = dict(received_at="2027-05-03T18:00:00Z",
               notified_at="2027-05-11T17:00:00Z")


def test_ladder_sits_inside_the_deemed_receipt_window():
    # CARB deemed receipt is 3 calendar days. Notice 05-11, so steps land
    # 05-12, 05-13, 05-14, and the last one IS the deemed receipt date.
    p = _plan("landfill", "CARB", "2027-05-03", "2027-05-11T18:00:00Z", **_NOTICE)
    assert [s.due_local_date for s in p.steps] == ["2027-05-12", "2027-05-13", "2027-05-14"]
    assert p.deemed_receipt_at.astimezone(ZoneInfo("America/Los_Angeles")).date() == date(2027, 5, 14)


def test_longer_federal_window_spaces_the_ladder():
    # EPA deemed receipt is 5 days, so the middle step moves out rather than
    # three chases landing on consecutive days.
    p = _plan("oilgas", "EPA", "2027-05-03", "2027-05-11T18:00:00Z",
              received_at="2027-05-03T18:00:00Z", notified_at="2027-05-11T17:00:00Z")
    assert [s.due_local_date for s in p.steps] == ["2027-05-12", "2027-05-14", "2027-05-16"]


def test_no_notice_means_nothing_to_chase():
    p = _plan("landfill", "CARB", "2027-05-03", "2027-05-20T17:00:00Z",
              received_at="2027-05-03T18:00:00Z")
    assert p.steps == []
    assert p.action_required is False


def test_acknowledgment_stands_the_whole_ladder_down():
    p = _plan("landfill", "CARB", "2027-05-03", "2027-05-20T17:00:00Z",
              acknowledged_at="2027-05-12T17:00:00Z", **_NOTICE)
    assert all(s.state == "stood_down" for s in p.steps)
    assert p.action_required is False
    assert p.acknowledged is True


def test_step_is_due_on_its_day_and_overdue_after():
    due = _plan("landfill", "CARB", "2027-05-03", "2027-05-12T17:00:00Z", **_NOTICE)
    assert due.steps[0].state == "due"
    assert due.action_required is True

    over = _plan("landfill", "CARB", "2027-05-03", "2027-05-13T17:00:00Z", **_NOTICE)
    assert over.steps[0].state == "overdue"
    assert over.steps[1].state == "due"
    assert over.steps[2].state == "pending"


def test_sent_chases_are_recorded_in_order():
    p = _plan("landfill", "CARB", "2027-05-03", "2027-05-13T17:00:00Z",
              reminders_sent=("2027-05-12T16:00:00Z",), **_NOTICE)
    assert p.steps[0].state == "sent"
    assert p.steps[1].state == "due"


def test_chasing_lapses_once_deemed_receipt_passes():
    # After 05-14 a chase cannot change the clock: receipt is deemed, and a
    # later acknowledgment only pushes the deadlines further out.
    p = _plan("landfill", "CARB", "2027-05-03", "2027-05-18T17:00:00Z", **_NOTICE)
    assert all(s.state == "lapsed" for s in p.steps)
    assert p.action_required is False
    assert p.chase_window_closed is True


def test_unstaffed_site_raises_the_fallback_channel_at_step_one():
    # A closed landfill has no monitored inbox, so emailing three times and
    # then escalating wastes the entire window.
    p = _plan("landfill", "CARB", "2027-05-03", "2027-05-12T17:00:00Z",
              unstaffed=True, **_NOTICE)
    assert "postal_fallback" in p.steps[0].targets
    assert "air_district_contact" in p.steps[0].targets
    assert p.fallback_channel_required is True


def test_escalation_widens_at_each_step():
    p = _plan("landfill", "CARB", "2027-05-03", "2027-05-12T17:00:00Z", **_NOTICE)
    assert p.steps[0].targets == ("operator_primary_contact",)
    assert "site_supervisor" in p.steps[1].targets
    assert "agency_case_officer" in p.steps[2].targets


def test_KNOWN_DEFECT_a_full_ladder_still_does_not_stop_the_loophole():
    """
    The reminder feature is a control, not a fix.

    Every chase is sent, none is answered, and the operator acknowledges on day
    nine anyway. Because receipt prefers acknowledgment with no upper bound, the
    inspection deadline still slides to 05-25 instead of the 05-19 that deemed
    receipt would have produced. Three sent reminders buy nothing.

    This pins the limit of the chase ladder so nobody mistakes it for the fix.
    The fix is the receipt cap, and that needs a regulatory position.
    """
    ev = dict(received_at="2027-05-03T18:00:00Z",
              notified_at="2027-05-11T17:00:00Z",
              acknowledged_at="2027-05-20T17:00:00Z")
    p = _plan("landfill", "CARB", "2027-05-03", "2027-05-21T17:00:00Z",
              reminders_sent=("2027-05-12T16:00:00Z", "2027-05-13T16:00:00Z",
                              "2027-05-14T16:00:00Z"),
              **ev)
    assert [s.state for s in p.steps] == ["sent", "sent", "sent"]

    s = _run("landfill", "CARB", "2027-05-03", "2027-05-21T17:00:00Z", **ev)
    assert s.receipt_basis == "acknowledged"
    assert _due(s, "inspect") == "2027-05-25"   # not 2027-05-19


def test_reminders_do_not_change_any_deadline():
    base = dict(received_at="2027-05-03T18:00:00Z",
                notified_at="2027-05-11T17:00:00Z",
                acknowledged_at="2027-05-12T17:00:00Z")
    without = _run("landfill", "CARB", "2027-05-03", "2027-05-20T17:00:00Z", **base)
    rule = REG.resolve("landfill", date(2027, 5, 3), authority="CARB")
    with_rem = compute_schedule(
        rule,
        ObligationEvents(reminders_sent=(parse_ts("2027-05-12T16:00:00Z"),),
                         **{k: parse_ts(v) for k, v in base.items()}),
        parse_ts("2027-05-20T17:00:00Z"), REG)
    assert without.to_dict() == with_rem.to_dict()


# ===========================================================================
# LAYER 1, rule resolution
# ===========================================================================

def test_rule_resolves_on_the_plume_date_not_today():
    # The amended landfill rule is not in force in 2026. An obligation opened
    # before it takes effect must never silently adopt it.
    try:
        REG.resolve("landfill", date(2026, 6, 1), authority="CARB")
    except RuleResolutionError:
        return
    raise AssertionError("LMR-2027 must not apply to a plume received in 2026")


def test_ambiguous_sector_requires_an_authority():
    # Landfill is covered by both the CARB rule and a district rule from 2027.
    try:
        REG.resolve("landfill", date(2027, 6, 1))
    except RuleResolutionError as e:
        assert "ambiguous" in str(e)
        return
    raise AssertionError("overlapping rules must refuse to guess an authority")


def test_out_of_order_events_are_rejected():
    rule = REG.resolve("landfill", date(2027, 3, 1), authority="CARB")
    ev = ObligationEvents(received_at=parse_ts("2027-03-01T18:00:00Z"),
                          notified_at=parse_ts("2027-03-09T17:00:00Z"),
                          inspected_at=parse_ts("2027-03-05T17:00:00Z"))  # before notice
    try:
        compute_schedule(rule, ev, parse_ts("2027-03-20T17:00:00Z"), REG)
    except InvalidEventError:
        return
    raise AssertionError("an inspection before the notice must be refused")


# ===========================================================================
# LAYER 2, golden vectors
# ===========================================================================

_V = None


def _vectors():
    global _V
    if _V is None:
        _V = json.loads((HERE / "test_vectors.json").read_text(encoding="utf-8"))
    return _V


def _case(name):
    return next(c for c in _vectors()["cases"] if c["name"] == name)


def test_golden_vectors():
    """
    Replays every scenario and compares the whole Schedule, field by field.

    A failure here means output changed. Go and read the Layer 1 tests before
    regenerating this file. Regenerating to make a red test green is how a
    deadline bug reaches production wearing a passing suite.
    """
    failures = []
    for c in _vectors()["cases"]:
        inp = c["input"]
        rule = REG.resolve(inp["sector"], date.fromisoformat(inp["resolve_on"]),
                           authority=inp["authority"])
        events = ObligationEvents(
            holds=tuple(
                ClockHold(
                    opened_at=parse_ts(h["opened_at"]),
                    released_at=parse_ts(h["released_at"]) if h.get("released_at") else None,
                    reason=h.get("reason", "attribution_dispute"),
                    restores_time=h.get("restores_time", True),
                ) for h in inp["holds"]
            ),
            **{k: parse_ts(v) for k, v in inp["events"].items()},
        )
        got = compute_schedule(rule, events, parse_ts(inp["now"]), REG).to_dict()
        if got != c["expected"]:
            for k in sorted(set(got) | set(c["expected"])):
                if k == "segments":
                    for i, (g, e) in enumerate(zip(got["segments"], c["expected"]["segments"])):
                        for sk in sorted(set(g) | set(e)):
                            if g.get(sk) != e.get(sk):
                                failures.append(
                                    f"{c['name']} segment[{i}].{sk}: "
                                    f"expected {e.get(sk)!r}, got {g.get(sk)!r}")
                elif got.get(k) != c["expected"].get(k):
                    failures.append(
                        f"{c['name']}.{k}: expected {c['expected'].get(k)!r}, got {got.get(k)!r}")
    assert not failures, "golden vector drift:\n  " + "\n  ".join(failures)


# ===========================================================================
# standalone runner
# ===========================================================================

def _main() -> int:
    tests = [(n, f) for n, f in sorted(globals().items())
             if n.startswith("test_") and callable(f)]
    passed, failed = 0, []
    for name, fn in tests:
        try:
            fn()
            passed += 1
            print(f"  pass  {name}")
        except Exception as exc:
            failed.append((name, exc))
            print(f"  FAIL  {name}\n          {exc}")
    print(f"\n{passed} passed, {len(failed)} failed, {len(tests)} total")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(_main())
