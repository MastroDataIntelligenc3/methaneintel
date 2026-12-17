"""
MethaneIntel compliance clock.

Reference implementation of the obligation deadline engine. This module is the
single authority for every date in the product. The dashboard, the alert fan
out, the evidence packet and the scheduler all call into here. Nothing
recomputes a deadline on its own.

Owner:   Gbemisola Adewuya, Big Data Rhino
         Owns the deadline model, the rule registry contents, and the two open
         regulatory decisions recorded in the README. Changes to a stage limit,
         an anchor, or the receipt rule are hers to approve, because each is a
         regulatory interpretation rather than an engineering choice.

DESIGN RULES, in order of how badly they bite if broken
------------------------------------------------------
1.  Deadlines are civil dates in the jurisdiction's timezone, never UTC dates.
    A plume received at 23:30 UTC on Monday was received on Monday afternoon in
    California, and the statute counts California days.

2.  Agency windows count BUSINESS days. Operator windows count CALENDAR days.
    The basis comes from the rule row, never from the calling code.

3.  A deadline falls at the END of its civil day, 23:59:59.999999 local, which
    is then stored as a UTC instant. An operator who inspects at 16:00 on the
    due date is compliant.

4.  Every output carries the inputs that produced it. `trace` on each segment is
    written to the custody log so a deadline is reproducible years later from
    the stored row alone.

5.  The engine is pure. No clock reads, no database, no network. `now` is always
    passed in. This is what makes it testable against fixed vectors.

6.  Nothing here knows what an "artifact" is. Only verified plumes open
    obligations (REQ-010), and that constraint is enforced upstream at the API
    boundary, not here.

Stdlib only. Python 3.9+ for zoneinfo.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field, asdict
from datetime import datetime, date, time, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple
from zoneinfo import ZoneInfo

__all__ = [
    "Rule", "Stage", "ClockHold", "ObligationEvents", "Segment", "Schedule",
    "RuleRegistry", "compute_schedule", "add_business_days", "add_calendar_days",
    "ReminderStep", "ReminderPlan", "reminder_schedule", "parse_ts",
    "ClockError", "RuleResolutionError", "InvalidEventError",
]

__owner__ = "Gbemisola Adewuya"
__owner_org__ = "Big Data Rhino"
__version__ = "1.0.0"

UTC = timezone.utc


# ---------------------------------------------------------------------------
# errors
# ---------------------------------------------------------------------------

class ClockError(Exception):
    """Base for every error this module raises."""


class RuleResolutionError(ClockError):
    """No rule version, or more than one, matched the sector and date."""


class InvalidEventError(ClockError):
    """Recorded events are inconsistent, for example findings before inspection."""


# ---------------------------------------------------------------------------
# value types
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class Stage:
    key: str
    label: str
    owner: str            # "agency" | "operator"
    limit: int
    basis: str            # "business" | "calendar"
    anchor: str           # "received_at" | "receipt_at" | "prev_stage_end" | "exceedance_at"


@dataclass(frozen=True)
class Rule:
    id: str
    jurisdiction: str
    authority: str
    authority_full: str
    citation: str
    title: str
    sector_scope: Tuple[str, ...]
    effective_from: date
    effective_to: Optional[date]
    deemed_receipt_days: int
    deemed_receipt_basis: str
    accepted_inspection_methods: Tuple[str, ...]
    stages: Tuple[Stage, ...]

    def stage(self, key: str) -> Stage:
        for s in self.stages:
            if s.key == key:
                return s
        raise KeyError(f"rule {self.id} has no stage {key!r}")

    def covers(self, sector: str, on: date) -> bool:
        if sector not in self.sector_scope:
            return False
        if on < self.effective_from:
            return False
        if self.effective_to is not None and on > self.effective_to:
            return False
        return True


@dataclass(frozen=True)
class ClockHold:
    """
    A period during which the countdown does not advance.

    Raised by an operator attribution dispute. `released_at` is None while the
    dispute is open. A hold that resolves AGAINST the operator returns the held
    time to them, which is what `restores_time=True` means. A hold upheld in the
    operator's favour closes the obligation outright and never reaches here.
    """
    opened_at: datetime
    released_at: Optional[datetime] = None   # None means the hold is still open
    reason: str = "attribution_dispute"
    restores_time: bool = True


@dataclass
class ObligationEvents:
    """
    Timestamps actually recorded against the obligation. Every field except
    `received_at` is None until the corresponding thing happens.

    These are observations, not predictions. The engine never invents a date
    the operator or agency has not supplied.
    """
    received_at: datetime                       # verified_plume.received_at
    notified_at: Optional[datetime] = None      # notice delivered
    acknowledged_at: Optional[datetime] = None  # operator acknowledged
    inspected_at: Optional[datetime] = None     # field_record kind=inspection
    exceedance_at: Optional[datetime] = None    # threshold exceedance confirmed
    reported_at: Optional[datetime] = None      # findings / corrective initiated
    repaired_at: Optional[datetime] = None      # re-monitor below threshold
    holds: Tuple[ClockHold, ...] = ()
    reminders_sent: Tuple[datetime, ...] = ()   # acknowledgment chases actually sent

    def validate(self) -> None:
        seq = [
            ("received_at", self.received_at),
            ("notified_at", self.notified_at),
            ("acknowledged_at", self.acknowledged_at),
            ("inspected_at", self.inspected_at),
            ("reported_at", self.reported_at),
            ("repaired_at", self.repaired_at),
        ]
        present = [(n, t) for n, t in seq if t is not None]
        for (n1, t1), (n2, t2) in zip(present, present[1:]):
            if t2 < t1:
                raise InvalidEventError(f"{n2} ({t2.isoformat()}) precedes {n1} ({t1.isoformat()})")
        for h in self.holds:
            if h.released_at is not None and h.released_at < h.opened_at:
                raise InvalidEventError("clock hold released before it opened")


@dataclass
class Segment:
    """One stage of the obligation, with its deadline and outcome."""
    index: int
    key: str
    label: str
    owner: str
    basis: str
    limit: int
    anchor_field: str
    anchor_at: datetime
    due_at: datetime
    hold_days_applied: int
    completed_at: Optional[datetime]
    elapsed_days: Optional[int]
    days_remaining: Optional[int]      # vs `now` when open, vs completion when closed
    state: str                         # pending|on_track|approaching|due|breach|held|closed
    breached: bool
    overrun_days: int
    trace: Dict[str, Any] = field(default_factory=dict)


@dataclass
class Schedule:
    obligation_stage: str              # current FSM stage key, or CLOSED
    state: str                         # worst open state across segments
    rule_id: str
    jurisdiction: str
    timezone: str
    receipt_at: datetime
    receipt_basis: str                 # "acknowledged" | "deemed"
    segments: List[Segment]
    resolved_at: Optional[datetime]
    total_elapsed_days: Optional[int]
    agency_days: int
    operator_days: int
    held_days: int
    breach_count: int
    computed_at: datetime
    engine_version: str = "1.0.0"

    def to_dict(self) -> Dict[str, Any]:
        return _jsonify(asdict(self))


# ---------------------------------------------------------------------------
# calendar arithmetic
# ---------------------------------------------------------------------------

def _local_date(ts: datetime, tz: ZoneInfo) -> date:
    """Civil date of an instant in the jurisdiction. The statute counts these."""
    if ts.tzinfo is None:
        raise InvalidEventError("naive datetime, every timestamp must carry a timezone")
    return ts.astimezone(tz).date()


def _end_of_day(d: date, tz: ZoneInfo) -> datetime:
    """Last instant of a civil day, as UTC. A deadline expires at local midnight."""
    return datetime.combine(d, time(23, 59, 59, 999999), tzinfo=tz).astimezone(UTC)


def _is_business_day(d: date, holidays: frozenset) -> bool:
    return d.weekday() < 5 and d.isoformat() not in holidays


def add_calendar_days(d: date, n: int) -> date:
    return d + timedelta(days=n)


def add_business_days(d: date, n: int, holidays: frozenset) -> date:
    """
    Advance n business days from d. Day zero is d itself, so the count starts on
    the next day. Weekends and the jurisdiction holiday table are skipped.
    """
    if n < 0:
        raise ValueError("negative business day counts are not supported")
    cur, left = d, n
    guard = 0
    while left > 0:
        cur += timedelta(days=1)
        guard += 1
        if guard > 10_000:
            raise ClockError("business day walk did not terminate, check the holiday table")
        if _is_business_day(cur, holidays):
            left -= 1
    return cur


def _add(d: date, n: int, basis: str, holidays: frozenset) -> date:
    if basis == "calendar":
        return add_calendar_days(d, n)
    if basis == "business":
        return add_business_days(d, n, holidays)
    raise ValueError(f"unknown basis {basis!r}")


def _count_days(start: date, end: date, basis: str, holidays: frozenset) -> int:
    """Days between two civil dates in the given basis, exclusive of start."""
    if end <= start:
        return 0
    if basis == "calendar":
        return (end - start).days
    n, cur = 0, start
    while cur < end:
        cur += timedelta(days=1)
        if _is_business_day(cur, holidays):
            n += 1
    return n


# ---------------------------------------------------------------------------
# registry
# ---------------------------------------------------------------------------

class RuleRegistry:
    """Loads rules.json. In production this reads the rule_version table."""

    def __init__(self, payload: Dict[str, Any]):
        self._raw = payload
        self.timezones: Dict[str, str] = payload["timezones"]
        self.holidays: Dict[str, frozenset] = {
            k: frozenset(v) for k, v in payload["holiday_calendars"].items()
        }
        self.thresholds: Dict[str, int] = {
            k: v for k, v in payload["state_thresholds"].items() if not k.startswith("_")
        }
        self.rules: Dict[str, Rule] = {}
        for r in payload["rule_versions"]:
            rule = Rule(
                id=r["id"],
                jurisdiction=r["jurisdiction"],
                authority=r["authority"],
                authority_full=r["authority_full"],
                citation=r["citation"],
                title=r["title"],
                sector_scope=tuple(r["sector_scope"]),
                effective_from=date.fromisoformat(r["effective_from"]),
                effective_to=date.fromisoformat(r["effective_to"]) if r.get("effective_to") else None,
                deemed_receipt_days=r["deemed_receipt_days"],
                deemed_receipt_basis=r["deemed_receipt_basis"],
                accepted_inspection_methods=tuple(r["accepted_inspection_methods"]),
                stages=tuple(Stage(**s) for s in r["stages"]),
            )
            self.rules[rule.id] = rule

    @classmethod
    def load(cls, path: str | Path = None) -> "RuleRegistry":
        path = Path(path) if path else Path(__file__).with_name("rules.json")
        return cls(json.loads(path.read_text(encoding="utf-8")))

    def tz(self, jurisdiction: str) -> ZoneInfo:
        return ZoneInfo(self.timezones[jurisdiction])

    def holiday_set(self, jurisdiction: str) -> frozenset:
        return self.holidays.get(jurisdiction, frozenset())

    def resolve(self, sector: str, on: date, authority: Optional[str] = None) -> Rule:
        """
        Pick the rule in force for this sector on this date.

        `on` is the plume's received_at civil date, NOT today. An obligation
        opened under one rule version keeps that version for life, which is what
        makes an old evidence packet defensible.
        """
        hits = [r for r in self.rules.values()
                if r.covers(sector, on) and (authority is None or r.authority == authority)]
        if not hits:
            raise RuleResolutionError(
                f"no rule in force for sector={sector!r} on {on.isoformat()}"
                + (f" under authority={authority!r}" if authority else "")
            )
        if len(hits) > 1:
            raise RuleResolutionError(
                f"ambiguous: {[r.id for r in hits]} all cover sector={sector!r} on "
                f"{on.isoformat()}. Pass `authority` to disambiguate."
            )
        return hits[0]


# ---------------------------------------------------------------------------
# the calculation
# ---------------------------------------------------------------------------

def _receipt(events: ObligationEvents, rule: Rule, tz: ZoneInfo,
             holidays: frozenset) -> Tuple[Optional[datetime], str]:
    """
    When the operator is deemed to have received the notice. This is the anchor
    for every operator window, and it is the single most contested timestamp in
    the whole model.

    Acknowledged wins when present. Otherwise receipt is deemed N days after
    delivery, which is what makes the rule workable against closed and
    unstaffed landfills that have no monitored inbox.
    """
    if events.acknowledged_at is not None:
        return events.acknowledged_at, "acknowledged"
    if events.notified_at is not None:
        d = _add(_local_date(events.notified_at, tz),
                 rule.deemed_receipt_days, rule.deemed_receipt_basis, holidays)
        return _end_of_day(d, tz), "deemed"
    return None, "pending"


def _hold_days(holds: Sequence[ClockHold], stage_anchor: datetime,
               base_due: datetime, basis: str, tz: ZoneInfo,
               holidays: frozenset, now: datetime) -> int:
    """
    Days a stage's deadline moves out because the clock was held.

    The admission test is WHEN THE HOLD OPENED, not how it overlaps the window:

      opened on or before the unextended deadline -> accrues its full duration,
          to release, or to `now` while still open. An open dispute therefore
          keeps extending the deadline for as long as it stands, which is what
          "the clock is held" has to mean.

      opened after the deadline had already passed -> accrues nothing. A breach
          that already happened cannot be erased by filing a dispute afterwards.
          Without this, the dispute path becomes a retroactive amnesty button.

    Measured in the stage's own basis, so a hold across a weekend costs an
    agency window less than it costs an operator window.
    """
    total = 0
    for h in holds:
        if not h.restores_time:
            continue
        if h.opened_at > base_due:
            continue
        start = max(h.opened_at, stage_anchor)
        end = h.released_at or now
        if end <= start:
            continue
        total += _count_days(_local_date(start, tz), _local_date(end, tz), basis, holidays)
    return total


def _anchor_for(stage: Stage, events: ObligationEvents,
                receipt_at: Optional[datetime],
                prev_end: Optional[datetime]) -> Optional[datetime]:
    if stage.anchor == "received_at":
        return events.received_at
    if stage.anchor == "receipt_at":
        return receipt_at
    if stage.anchor == "prev_stage_end":
        return prev_end
    if stage.anchor == "exceedance_at":
        return events.exceedance_at or prev_end
    raise ValueError(f"unknown anchor {stage.anchor!r}")


_COMPLETION_FIELD = {
    "notify": "notified_at",
    "inspect": "inspected_at",
    "report": "reported_at",
    "repair": "repaired_at",
}


def compute_schedule(
    rule: Rule,
    events: ObligationEvents,
    now: datetime,
    registry: RuleRegistry,
) -> Schedule:
    """
    Compute every deadline and state for one obligation.

    Pure function. Same inputs always give the same outputs, which is the whole
    point: a scheduler tick, an API read and a packet export must never disagree
    about a date.
    """
    events.validate()
    if now.tzinfo is None:
        raise InvalidEventError("`now` must be timezone aware")

    tz = registry.tz(rule.jurisdiction)
    holidays = registry.holiday_set(rule.jurisdiction)
    th = registry.thresholds

    receipt_at, receipt_basis = _receipt(events, rule, tz, holidays)

    segments: List[Segment] = []
    prev_end: Optional[datetime] = None
    open_stage: Optional[str] = None

    for i, stage in enumerate(rule.stages):
        anchor_at = _anchor_for(stage, events, receipt_at, prev_end)

        # Stage not reachable yet: its anchor has not happened.
        if anchor_at is None:
            segments.append(Segment(
                index=i + 1, key=stage.key, label=stage.label, owner=stage.owner,
                basis=stage.basis, limit=stage.limit, anchor_field=stage.anchor,
                anchor_at=None, due_at=None, hold_days_applied=0,
                completed_at=None, elapsed_days=None, days_remaining=None,
                state="pending", breached=False, overrun_days=0,
                trace={"reason": f"anchor {stage.anchor} not yet set"},
            ))
            if open_stage is None:
                open_stage = stage.key
            prev_end = None
            continue

        anchor_d = _local_date(anchor_at, tz)
        base_due_d = _add(anchor_d, stage.limit, stage.basis, holidays)
        base_due = _end_of_day(base_due_d, tz)

        completed_at = getattr(events, _COMPLETION_FIELD[stage.key])

        held = _hold_days(events.holds, anchor_at, base_due,
                          stage.basis, tz, holidays, completed_at or now)
        due_d = _add(base_due_d, held, stage.basis, holidays) if held else base_due_d
        due_at = _end_of_day(due_d, tz)

        hold_open = completed_at is None and any(
            h.released_at is None and h.opened_at <= base_due for h in events.holds
        )

        if completed_at is not None:
            elapsed = _count_days(anchor_d, _local_date(completed_at, tz), "calendar", holidays)
            over = max(0, _count_days(due_d, _local_date(completed_at, tz), "calendar", holidays))
            state = "closed"
            breached = completed_at > due_at
            remaining = _count_days(_local_date(completed_at, tz), due_d, "calendar", holidays) \
                if completed_at <= due_at else -over
        else:
            elapsed = _count_days(anchor_d, _local_date(now, tz), "calendar", holidays)
            now_d = _local_date(now, tz)
            if now_d <= due_d:
                remaining = (due_d - now_d).days
                over = 0
                breached = False
            else:
                remaining = -((now_d - due_d).days)
                over = (now_d - due_d).days
                breached = True

            if hold_open:
                # A held clock cannot be in breach. The deadline is still moving.
                state = "held"
                breached = False
                over = 0
            elif breached:
                state = "breach"
            elif remaining <= th["due"]:
                state = "due"
            elif remaining <= th["approaching"]:
                state = "approaching"
            else:
                state = "on_track"
            if open_stage is None:
                open_stage = stage.key

        segments.append(Segment(
            index=i + 1, key=stage.key, label=stage.label, owner=stage.owner,
            basis=stage.basis, limit=stage.limit, anchor_field=stage.anchor,
            anchor_at=anchor_at, due_at=due_at, hold_days_applied=held,
            completed_at=completed_at, elapsed_days=elapsed, days_remaining=remaining,
            state=state, breached=breached, overrun_days=over,
            trace={
                "anchor_local_date": anchor_d.isoformat(),
                "base_due_local_date": base_due_d.isoformat(),
                "hold_days_applied": held,
                "final_due_local_date": due_d.isoformat(),
                "basis": stage.basis,
                "limit": stage.limit,
                "timezone": str(tz),
                "formula": f"add_{stage.basis}_days({anchor_d.isoformat()}, {stage.limit})"
                           + (f" + {held} held" if held else ""),
            },
        ))

        prev_end = completed_at
        if completed_at is None:
            break  # downstream stages cannot be evaluated until this one closes

    # fill any stages never reached
    for j in range(len(segments), len(rule.stages)):
        s = rule.stages[j]
        segments.append(Segment(
            index=j + 1, key=s.key, label=s.label, owner=s.owner, basis=s.basis,
            limit=s.limit, anchor_field=s.anchor, anchor_at=None, due_at=None,
            hold_days_applied=0, completed_at=None, elapsed_days=None,
            days_remaining=None, state="pending", breached=False, overrun_days=0,
            trace={"reason": "upstream stage still open"},
        ))

    resolved_at = events.repaired_at
    closed = resolved_at is not None
    obligation_stage = "CLOSED" if closed else (open_stage or rule.stages[0].key)

    # worst open state wins for the obligation headline
    order = ["breach", "due", "approaching", "held", "on_track", "pending", "closed"]
    open_states = [s.state for s in segments if s.state != "closed"]
    overall = "closed" if closed else min(open_states, key=order.index, default="closed")

    # ownership split, measured on civil dates
    recv_d = _local_date(events.received_at, tz)
    end_d = _local_date(resolved_at or now, tz)
    total_elapsed = _count_days(recv_d, end_d, "calendar", holidays)
    agency_days = _count_days(recv_d, _local_date(receipt_at, tz), "calendar", holidays) \
        if receipt_at else total_elapsed
    held_days = sum(s.hold_days_applied for s in segments if s.basis == "calendar")
    operator_days = max(0, total_elapsed - agency_days)

    return Schedule(
        obligation_stage=obligation_stage,
        state=overall,
        rule_id=rule.id,
        jurisdiction=rule.jurisdiction,
        timezone=str(tz),
        receipt_at=receipt_at,
        receipt_basis=receipt_basis,
        segments=segments,
        resolved_at=resolved_at,
        total_elapsed_days=total_elapsed,
        agency_days=agency_days,
        operator_days=operator_days,
        held_days=held_days,
        breach_count=sum(1 for s in segments if s.breached),
        computed_at=now,
    )


# ---------------------------------------------------------------------------
# acknowledgment reminders
# ---------------------------------------------------------------------------
#
# WHY THIS EXISTS, AND WHY IT IS NOT PART OF compute_schedule
#
# An operator who never acknowledges a notice is not merely unresponsive. Under
# `_receipt` above, acknowledgment is preferred over the deemed date with no
# upper bound, so every operator deadline moves with the acknowledgment. Chasing
# is therefore the operational control for a defect in the receipt rule (see the
# README). It is a workflow concern, not a statutory one: the statute says
# nothing about reminders.
#
# That separation is deliberate in the code too. Reminders are computed by their
# own function and never enter `Schedule`, so the deadline model stays exactly
# what the rule text supports. A chase is an action the platform suggests; a
# deadline is an obligation the law imposes. Merging them in one payload would
# invite a caller to treat one as the other.
#
# THE LADDER sits entirely inside the deemed-receipt window, because after that
# date chasing no longer changes anything the clock does: receipt is deemed, the
# operator's windows have begun, and a later acknowledgment only moves the
# deadlines further out. Step 1 lands the day after delivery, the last step on
# the deemed-receipt date itself, and for a longer window one step in between.
#
# A REMINDER IS NOT A NOTICE. The statutory notice was served once, at
# notified_at. These are operational chases, and nothing here may be worded or
# delivered so that it could be mistaken for service. That is why the platform
# builds the queue and a person sends: an automated message that reads as
# official creates an argument about what was actually served and when.

REMINDER_TARGETS = {
    1: ("operator_primary_contact",),
    2: ("operator_primary_contact", "site_supervisor"),
    3: ("operator_primary_contact", "site_supervisor", "agency_case_officer"),
}


@dataclass
class ReminderStep:
    step: int
    due_at: datetime
    due_local_date: str
    targets: Tuple[str, ...]
    state: str            # pending | due | overdue | sent | stood_down | lapsed
    sent_at: Optional[datetime]
    rationale: str

    def to_dict(self) -> Dict[str, Any]:
        return _jsonify(asdict(self))


@dataclass
class ReminderPlan:
    obligation_stage: str
    deemed_receipt_at: Optional[datetime]
    acknowledged: bool
    chase_window_closed: bool
    steps: List[ReminderStep]
    action_required: bool          # a step is due or overdue right now
    fallback_channel_required: bool
    computed_at: datetime

    def to_dict(self) -> Dict[str, Any]:
        return _jsonify(asdict(self))


def _ladder_offsets(window_days: int) -> List[int]:
    """
    Day offsets from delivery, inside the deemed-receipt window.

    3-day window -> 1, 2, 3.  5-day window -> 1, 3, 5.  A 1-day window -> 1.
    The last step always lands on the deemed-receipt date, because that is the
    final moment chasing can still change the outcome.
    """
    if window_days <= 0:
        return []
    if window_days == 1:
        return [1]
    if window_days == 2:
        return [1, 2]
    mid = (window_days + 1) // 2
    offsets = [1, mid, window_days]
    return sorted(set(o for o in offsets if 1 <= o <= window_days))


def reminder_schedule(
    rule: Rule,
    events: ObligationEvents,
    now: datetime,
    registry: RuleRegistry,
    site_is_unstaffed: bool = False,
) -> ReminderPlan:
    """
    The acknowledgment chase ladder for one obligation.

    Pure, like `compute_schedule`, and reads the same recorded events. Returns an
    empty plan when there is nothing to chase: no notice served yet, or the
    obligation already closed.

    `site_is_unstaffed` marks a closed or inactive site with no monitored inbox.
    The amended landfill rule reaches such sites, and email chasing cannot work
    there, so the fallback channel is raised at step 1 rather than at the end.
    """
    events.validate()
    if now.tzinfo is None:
        raise InvalidEventError("`now` must be timezone aware")

    tz = registry.tz(rule.jurisdiction)
    holidays = registry.holiday_set(rule.jurisdiction)

    if events.notified_at is None or events.repaired_at is not None:
        return ReminderPlan(
            obligation_stage="no_chase",
            deemed_receipt_at=None,
            acknowledged=events.acknowledged_at is not None,
            chase_window_closed=True,
            steps=[],
            action_required=False,
            fallback_channel_required=False,
            computed_at=now,
        )

    notified_d = _local_date(events.notified_at, tz)
    deemed_d = _add(notified_d, rule.deemed_receipt_days,
                    rule.deemed_receipt_basis, holidays)
    deemed_at = _end_of_day(deemed_d, tz)

    acknowledged = events.acknowledged_at is not None
    ack_d = _local_date(events.acknowledged_at, tz) if acknowledged else None
    now_d = _local_date(now, tz)
    window_closed = acknowledged or now_d > deemed_d

    sent = sorted(events.reminders_sent)
    steps: List[ReminderStep] = []

    for i, offset in enumerate(_ladder_offsets(rule.deemed_receipt_days), start=1):
        due_d = _add(notified_d, offset, rule.deemed_receipt_basis, holidays)
        due_at = _end_of_day(due_d, tz)
        sent_at = sent[i - 1] if len(sent) >= i else None

        if sent_at is not None:
            state = "sent"
            why = "chase recorded as sent"
        elif acknowledged and ack_d <= due_d:
            state = "stood_down"
            why = "operator acknowledged before this step came due"
        elif acknowledged:
            state = "stood_down"
            why = "acknowledgment received, ladder stopped"
        elif now_d > deemed_d:
            state = "lapsed"
            why = ("deemed receipt has passed, chasing no longer changes the clock")
        elif now_d > due_d:
            state = "overdue"
            why = "step was due and has not been sent"
        elif now_d == due_d:
            state = "due"
            why = "send today"
        else:
            state = "pending"
            why = "not yet due"

        targets = REMINDER_TARGETS.get(i, REMINDER_TARGETS[3])
        if site_is_unstaffed and i == 1:
            targets = targets + ("postal_fallback", "air_district_contact")

        steps.append(ReminderStep(
            step=i, due_at=due_at, due_local_date=due_d.isoformat(),
            targets=targets, state=state, sent_at=sent_at, rationale=why,
        ))

    return ReminderPlan(
        obligation_stage="chasing" if not window_closed else
                         ("acknowledged" if acknowledged else "window_closed"),
        deemed_receipt_at=deemed_at,
        acknowledged=acknowledged,
        chase_window_closed=window_closed,
        steps=steps,
        action_required=any(s.state in ("due", "overdue") for s in steps),
        fallback_channel_required=site_is_unstaffed and not acknowledged,
        computed_at=now,
    )


# ---------------------------------------------------------------------------
# serialisation
# ---------------------------------------------------------------------------

def _jsonify(obj: Any) -> Any:
    if isinstance(obj, dict):
        return {k: _jsonify(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_jsonify(v) for v in obj]
    if isinstance(obj, datetime):
        return obj.astimezone(UTC).isoformat().replace("+00:00", "Z")
    if isinstance(obj, date):
        return obj.isoformat()
    return obj


def parse_ts(s: str) -> datetime:
    """ISO 8601 with Z or offset. Naive strings are rejected on purpose."""
    d = datetime.fromisoformat(s.replace("Z", "+00:00"))
    if d.tzinfo is None:
        raise InvalidEventError(f"timestamp {s!r} has no timezone")
    return d


# ---------------------------------------------------------------------------
# cli, so an engineer can see output without writing a line of code
# ---------------------------------------------------------------------------

def _demo() -> None:
    reg = RuleRegistry.load()
    rule = reg.resolve("landfill", date(2027, 11, 20), authority="CARB")
    ev = ObligationEvents(
        received_at=parse_ts("2027-11-20T18:42:00Z"),
        notified_at=parse_ts("2027-12-02T17:00:00Z"),
        acknowledged_at=parse_ts("2027-12-03T16:10:00Z"),
        inspected_at=parse_ts("2027-12-07T23:30:00Z"),
    )
    sched = compute_schedule(rule, ev, parse_ts("2027-12-10T17:00:00Z"), reg)
    print(json.dumps(sched.to_dict(), indent=2))


if __name__ == "__main__":
    _demo()
