import React, { useState, useMemo, useEffect, useRef } from "react";
import {
  Home, Map as MapIcon, Building2, ShieldCheck, Users, Bell, FileText,
  Settings, Lightbulb, Clock, AlertTriangle, CheckCircle2, Circle,
  Play, Pause, Wind, Cloud, Layers, Info, X, Download, Lock, Repeat,
  ChevronRight, Radio, Activity
} from "lucide-react";
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  CartesianGrid, LineChart, Line, Legend, AreaChart, Area
} from "recharts";

/* ============================================================
   MethaneIntel
   Methane Intelligence & Compliance Dashboard
   Interactive prototype and developer reference build
   Big Data Rhino

   THE ONE THING THAT CHANGED IN THIS REVISION
   REQ-010 states the pipeline detects potential methane plumes
   but cannot quantify their emissions. It identifies artifacts.

   That single line reshapes the product. Two data tiers now
   exist and they must never be mixed:

     TIER 1  ARTIFACT (Sentinel-2, own pipeline)
             Screening grade. Anomaly cluster. No emission rate.
             Carries a likelihood, not a measurement.
             Cannot trigger an enforcement action on its own.

     TIER 2  VERIFIED PLUME (Carbon Mapper and equivalent)
             Enforcement grade. Quantified. Attributable.
             This is what a compliance obligation attaches to.

   Anywhere the UI shows a number with a unit, it must come
   from Tier 2. Anywhere it shows a colour, a cluster, or a
   likelihood, it is Tier 1. Blurring the two is the fastest
   way to lose an agency contract.
   ============================================================ */

const NOW = new Date("2026-08-05T09:00:00");

/* ---------- requirement registry, drives the REQ tag overlay ---------- */
const REQ = {
  nav: "REQ-001",
  home: "REQ-001.2",
  map: "REQ-001.3",
  operators: "REQ-001.4",
  compliance: "REQ-001.5",
  communities: "REQ-001.6",
  alerts: "REQ-001.7",
  reports: "REQ-001.8",
  admin: "REQ-001.9",
  plumeOverlay: "REQ-001.11",
  heatmap: "REQ-001.12",
  boundary: "REQ-001.13",
  timeSlider: "REQ-001.14",
  totalDetections: "REQ-001.16",
  highRisk: "REQ-001.17",
  nonCompliance: "REQ-001.18",
  exposureIndex: "REQ-001.19",
  rankedOperators: "REQ-001.21",
  vsLegalLimits: "REQ-001.22",
  selfVsSat: "REQ-001.23",
  riskScore: "REQ-001.24",
  affectedZips: "REQ-001.26",
  vulnerable: "REQ-001.27",
  exposureDuration: "REQ-001.28",
  mitigation: "REQ-001.29",
  ingest: "REQ-004",
  autoDetect: "REQ-005",
  geoReg: "REQ-006",
  cloudFilter: "REQ-007",
  quantify: "REQ-010",
  anomaly: "REQ-011",
  attribution: "REQ-012",
  predictive: "REQ-013",
  trend: "REQ-017",
  epaLimits: "REQ-019",
  carbThresholds: "REQ-020",
  stateRules: "REQ-021",
  selfReported: "REQ-022",
  plumeMovement: "REQ-024",
  windVectors: "REQ-025",
  popDensity: "REQ-026",
  ejLayers: "REQ-027",
  sensitiveSites: "REQ-028",
  emergency: "REQ-032",
  violationTimeline: "REQ-015",
  leakGuidance: "REQ-022b",
  equipFailure: "REQ-023",
  communitySafety: "REQ-024b",
  policyRec: "REQ-025",
};

/* ---------- rules registry ---------- */
const RULE_SETS = {
  "CCR-95669.1": {
    label: "17 CCR 95669.1, remotely detected emission plumes (oil and gas)",
    status: "In force since April 2024",
    stages: [
      { key: "notify", label: "Agency notifies operator", limit: 7, unit: "business days from data receipt", actor: "CARB" },
      { key: "inspect", label: "Operator inspects, OGI or Method 21", limit: 5, unit: "calendar days from notification", actor: "Operator" },
      { key: "report", label: "Findings reported", limit: 10, unit: "calendar days from notification", actor: "Operator" },
      { key: "repair", label: "Repair completed and documented", limit: 14, unit: "calendar days from notification", actor: "Operator" },
    ],
  },
  "LMR-2027": {
    label: "CARB Landfill Methane Regulation, amended November 2025",
    status: "Effective January 1, 2027",
    stages: [
      { key: "notify", label: "Agency notifies operator of remote plume", limit: 7, unit: "business days from data receipt", actor: "CARB" },
      { key: "inspect", label: "Targeted SEM at plume coordinates", limit: 5, unit: "calendar days from notification", actor: "Operator" },
      { key: "report", label: "Corrective action initiated", limit: 3, unit: "calendar days from exceedance", actor: "Operator" },
      { key: "repair", label: "Re-monitor affected area", limit: 10, unit: "calendar days from corrective action", actor: "Operator" },
    ],
  },
};

const SECTORS = [
  { id: "all", label: "All sectors" },
  { id: "landfill", label: "MSW landfill" },
  { id: "oilgas", label: "Oil and gas" },
  { id: "storage", label: "Gas storage" },
  { id: "wastewater", label: "Wastewater" },
  { id: "dairy", label: "Dairy and ag" },
];

/* ---------- facilities, synthetic sample data ---------- */
const FACILITIES = [
  { id: "F-101", name: "Vista Verde Landfill", operator: "Inland Waste Systems", sector: "landfill", county: "Riverside", zips: ["92503", "92504"], lat: 33.94, lon: -117.31, x: 232, y: 399, rule: "LMR-2027", activity: 0.85, selfReported: 2140, permit: 2500, priorNOV: 1, popWithin5km: 41200, sensitive: ["Arlington Elementary", "Riverside Community Clinic"], ejPercentile: 88 },
  { id: "F-102", name: "Coyote Mesa Landfill", operator: "Coastal Resource Group", sector: "landfill", county: "Kern", zips: ["93307"], lat: 35.32, lon: -119.02, x: 178, y: 331, rule: "LMR-2027", activity: 0.55, selfReported: 1610, permit: 2000, priorNOV: 0, popWithin5km: 12800, sensitive: ["Mesa View School"], ejPercentile: 76 },
  { id: "F-103", name: "Salt Fork Battery 14", operator: "Sierra Basin Energy", sector: "oilgas", county: "Kern", zips: ["93301"], lat: 35.41, lon: -119.42, x: 170, y: 322, rule: "CCR-95669.1", activity: 0.9, selfReported: 880, permit: 1000, priorNOV: 2, popWithin5km: 6400, sensitive: [], ejPercentile: 71 },
  { id: "F-104", name: "Kettle Ridge Compressor", operator: "Sierra Basin Energy", sector: "oilgas", county: "Fresno", zips: ["93706"], lat: 36.62, lon: -119.85, x: 150, y: 281, rule: "CCR-95669.1", activity: 0.4, selfReported: 640, permit: 900, priorNOV: 0, popWithin5km: 9100, sensitive: ["Kettle Ridge Head Start"], ejPercentile: 82 },
  { id: "F-105", name: "Aliso Ridge Storage Field", operator: "Pacific Gas Holdings", sector: "storage", county: "Los Angeles", zips: ["91326", "91311"], lat: 34.31, lon: -118.56, x: 196, y: 391, rule: "CCR-95669.1", activity: 0.95, selfReported: 3020, permit: 3200, priorNOV: 3, popWithin5km: 88400, sensitive: ["Porter Ranch Middle School", "Northridge Medical Center", "Chatsworth Senior Center"], ejPercentile: 64 },
  { id: "F-106", name: "Delta Flats Landfill", operator: "Central Valley Sanitation", sector: "landfill", county: "San Joaquin", zips: ["95206"], lat: 37.94, lon: -121.29, x: 126, y: 216, rule: "LMR-2027", activity: 0.45, selfReported: 1330, permit: 1800, priorNOV: 0, popWithin5km: 22600, sensitive: ["Delta Flats Elementary"], ejPercentile: 91 },
  { id: "F-107", name: "North Bay Water Reclamation", operator: "North Bay Sanitary District", sector: "wastewater", county: "Alameda", zips: ["94545"], lat: 37.72, lon: -122.14, x: 96, y: 231, rule: "CCR-95669.1", activity: 0.35, selfReported: 410, permit: 700, priorNOV: 0, popWithin5km: 34900, sensitive: ["Hayward Health Pavilion"], ejPercentile: 79 },
  { id: "F-108", name: "Willow Creek Dairy Digester", operator: "Willow Creek Farms", sector: "dairy", county: "Tulare", zips: ["93257"], lat: 36.21, lon: -119.34, x: 158, y: 297, rule: "CCR-95669.1", activity: 0.5, selfReported: 520, permit: 800, priorNOV: 0, popWithin5km: 4300, sensitive: [], ejPercentile: 85 },
  { id: "F-109", name: "Harbor Bluffs Landfill", operator: "Coastal Resource Group", sector: "landfill", county: "San Diego", zips: ["92154"], lat: 32.79, lon: -117.02, x: 216, y: 428, rule: "LMR-2027", activity: 0.7, selfReported: 1890, permit: 2200, priorNOV: 1, popWithin5km: 51300, sensitive: ["Otay Mesa Elementary", "South Bay Family Clinic"], ejPercentile: 93 },
];

const COUNTIES = ["All counties", ...Array.from(new Set(FACILITIES.map((f) => f.county))).sort()];

/* ---------- seeded generator for scan history ---------- */
function lcg(seed) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
}

const SCAN_DATES = Array.from({ length: 14 }, (_, i) => {
  const dt = new Date("2026-06-01T00:00:00");
  dt.setDate(dt.getDate() + i * 5);
  return dt.toISOString().slice(0, 10);
});

const DETECTIONS = (() => {
  const rnd = lcg(20260805);
  const out = [];
  FACILITIES.forEach((f, fi) => {
    SCAN_DATES.forEach((date, di) => {
      const cloud = Math.round(rnd() * 45);
      if (cloud > 20) {
        out.push({ id: `S-${f.id}-${di}-skip`, facilityId: f.id, date, layer: "skipped", cloud });
        return;
      }
      const n = rnd() < f.activity ? 1 + Math.floor(rnd() * 3) : 0;
      for (let k = 0; k < n; k++) {
        const score = 0.35 + rnd() * 0.62;
        out.push({
          id: `S-${f.id}-${di}-${k}`,
          facilityId: f.id, date, layer: "sentinel",
          dx: (rnd() - 0.5) * 1.7, dy: (rnd() - 0.5) * 1.7,
          anomalyScore: score,
          clusterPx: 4 + Math.floor(rnd() * 26),
          likelihood: score > 0.78 ? "High" : score > 0.58 ? "Medium" : "Low",
          windDir: Math.round(rnd() * 360),
          windSpeed: +(2 + rnd() * 7).toFixed(1),
          cloud,
          upwindRejected: false,
        });
      }
      if (rnd() < f.activity * 0.22) {
        out.push({
          id: `CM-${f.id}-${di}`,
          facilityId: f.id, date, layer: "carbonmapper",
          dx: (rnd() - 0.5) * 1.2, dy: (rnd() - 0.5) * 1.2,
          rateKgHr: Math.round(180 + rnd() * 3200),
          confidence: +(0.72 + rnd() * 0.26).toFixed(2),
          windDir: Math.round(rnd() * 360),
          windSpeed: +(2 + rnd() * 7).toFixed(1),
          cloud,
        });
      }
    });
  });
  return out;
})();

/* ---------- obligations attach to verified plumes only ---------- */
const OBLIGATIONS = [
  { id: "LMR-2026-0412", facilityId: "F-101", rule: "LMR-2027", detected: "2026-07-28", notified: "2026-08-03", stage: "inspect", rateKgHr: 480, recurrence: 3, source: "Carbon Mapper (Tanager-1)", corroborated: ["Sentinel-2 artifact cluster, same coordinates", "Prior aerial pass 2026-03"] },
  { id: "GS-2026-0061", facilityId: "F-105", rule: "CCR-95669.1", detected: "2026-07-30", notified: "2026-07-31", stage: "report", rateKgHr: 3480, recurrence: 4, source: "Carbon Mapper (Tanager-1)", corroborated: ["Aerial survey 2026-08-01", "Community sensor spike"] },
  { id: "OG-2026-1188", facilityId: "F-103", rule: "CCR-95669.1", detected: "2026-08-01", notified: "2026-08-04", stage: "inspect", rateKgHr: 1240, recurrence: 2, source: "GHGSat C-series", corroborated: ["Carbon Mapper same-week pass"] },
  { id: "LMR-2026-0416", facilityId: "F-109", rule: "LMR-2027", detected: "2026-07-25", notified: "2026-07-29", stage: "inspect", rateKgHr: 540, recurrence: 2, source: "Carbon Mapper (Tanager-1)", corroborated: ["Sentinel-2 artifact cluster, partial overlap"] },
  { id: "LMR-2026-0407", facilityId: "F-102", rule: "LMR-2027", detected: "2026-07-22", notified: "2026-07-27", stage: "repair", rateKgHr: 310, recurrence: 1, source: "Carbon Mapper (aerial)", corroborated: ["Ground SEM confirmed 2026-07-30"] },
  { id: "LMR-2026-0398", facilityId: "F-106", rule: "LMR-2027", detected: "2026-07-10", notified: "2026-07-16", stage: "closed", rateKgHr: 620, recurrence: 2, source: "Carbon Mapper (aerial)", corroborated: ["Ground SEM confirmed", "Cover repair logged"] },
  { id: "OG-2026-1174", facilityId: "F-104", rule: "CCR-95669.1", detected: "2026-07-19", notified: "2026-07-24", stage: "closed", rateKgHr: 210, recurrence: 1, source: "Carbon Mapper (Tanager-1)", corroborated: ["Operator OGI, no leak found, attributed offsite"] },
  { id: "WW-2026-0033", facilityId: "F-107", rule: "CCR-95669.1", detected: "2026-08-02", notified: null, stage: "notify", rateKgHr: 220, recurrence: 1, source: "Carbon Mapper (Tanager-1)", corroborated: [] },
];

/* ---------- helpers ---------- */
const d = (s) => (s ? new Date(s + "T09:00:00") : null);
const daysBetween = (a, b) => Math.round((b - a) / 86400000);
const fac = (id) => FACILITIES.find((f) => f.id === id);

function clockFor(ob) {
  const rules = RULE_SETS[ob.rule];
  if (ob.stage === "closed") return { state: "closed", days: null, label: "Closed" };
  if (!ob.notified) return { state: "pre", days: daysBetween(d(ob.detected), NOW), label: "Awaiting agency notification" };
  const stage = rules.stages.find((s) => s.key === ob.stage) || rules.stages[1];
  const due = new Date(d(ob.notified).getTime() + stage.limit * 86400000);
  const left = daysBetween(NOW, due);
  return {
    state: left < 0 ? "breach" : left <= 1 ? "critical" : left <= 3 ? "warn" : "ok",
    days: left, label: stage.label, due, limit: stage.limit,
  };
}

const STATE_STYLE = {
  breach: { text: "text-rose-300", dot: "bg-rose-500", chip: "bg-rose-500/15 text-rose-300 ring-rose-500/40" },
  critical: { text: "text-orange-300", dot: "bg-orange-500", chip: "bg-orange-500/15 text-orange-300 ring-orange-500/40" },
  warn: { text: "text-amber-300", dot: "bg-amber-500", chip: "bg-amber-500/15 text-amber-300 ring-amber-500/40" },
  ok: { text: "text-teal-300", dot: "bg-teal-500", chip: "bg-teal-500/15 text-teal-200 ring-teal-500/40" },
  pre: { text: "text-slate-300", dot: "bg-slate-400", chip: "bg-slate-500/15 text-slate-300 ring-slate-500/40" },
  closed: { text: "text-emerald-300", dot: "bg-emerald-500", chip: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/40" },
};

/* likelihood colour spectrum, REQ-001.12 and REQ-001.17 */
const likeColor = (s) => (s > 0.78 ? "#dc2626" : s > 0.58 ? "#f97316" : "#facc15");
const CM_COLOR = "#22d3ee";

/* ============================================================
   shared UI
   ============================================================ */
const Ctx = React.createContext({ dev: false, reqs: false });

function Req({ id }) {
  const { reqs } = React.useContext(Ctx);
  if (!reqs) return null;
  return (
    <span className="ml-1.5 inline-block rounded bg-violet-500/15 px-1 py-px align-middle font-mono text-[9px] text-violet-300 ring-1 ring-violet-500/30">
      {id}
    </span>
  );
}

function Note({ children, title = "Developer note" }) {
  const { dev } = React.useContext(Ctx);
  if (!dev) return null;
  return (
    <div className="my-3 rounded border-l-4 border-sky-400 bg-sky-950/40 p-3 text-[12px] leading-relaxed text-sky-100">
      <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-sky-300">
        <Info size={12} /> {title}
      </div>
      {children}
    </div>
  );
}

function Panel({ title, sub, req, right, children, className = "" }) {
  return (
    <section className={"rounded-lg border border-slate-800 bg-slate-900/60 " + className}>
      {(title || right) && (
        <header className="flex items-start justify-between gap-4 border-b border-slate-800 px-4 py-3">
          <div>
            <h3 className="text-sm font-semibold tracking-tight text-slate-100">
              {title}{req && <Req id={req} />}
            </h3>
            {sub && <p className="mt-0.5 text-[11px] text-slate-400">{sub}</p>}
          </div>
          {right}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

function TierBadge({ tier }) {
  return tier === "verified" ? (
    <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-cyan-300 ring-1 ring-cyan-500/30">
      Verified plume
    </span>
  ) : (
    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-amber-300 ring-1 ring-amber-500/30">
      Artifact, screening only
    </span>
  );
}

/* ---------- orbital KPI, reusable house template ---------- */
function OrbitalKPI({ center, satellites }) {
  const cx = 260, cy = 150, R = 96;
  const pts = [{ x: cx - 80, y: cy - 78 }, { x: cx + 80, y: cy - 78 }, { x: cx, y: cy + 108 }];
  return (
    <div className="relative overflow-hidden rounded-lg border border-slate-800 bg-gradient-to-br from-slate-100 to-slate-300">
      <div className="absolute left-0 top-0 h-full w-1.5 bg-sky-600" />
      <svg viewBox="0 0 520 300" className="w-full">
        <defs>
          <filter id="mi-shadow" x="-50%" y="-50%" width="200%" height="200%">
            <feDropShadow dx="0" dy="3" stdDeviation="4" floodOpacity="0.28" />
          </filter>
        </defs>
        <circle cx={cx} cy={cy} r={R + 34} fill="none" stroke="#0f766e" strokeOpacity="0.35" strokeWidth="1.5" strokeDasharray="5 6" />
        <path d={`M${pts[0].x},${pts[0].y} L${pts[1].x},${pts[1].y}`} stroke="#5eead4" strokeWidth="3" />
        {pts.map((p, i) => <line key={i} x1={cx} y1={cy} x2={p.x} y2={p.y} stroke="#0f766e" strokeOpacity="0.3" strokeWidth="1.5" />)}
        <circle cx={cx} cy={cy} r={R * 0.62} fill="#134e4a" filter="url(#mi-shadow)" />
        <text x={cx} y={cy - 12} textAnchor="middle" fill="#99f6e4" fontSize="11" letterSpacing="1.2">{center.label.toUpperCase()}</text>
        <text x={cx} y={cy + 20} textAnchor="middle" fill="#ffffff" fontSize="30" fontWeight="700">{center.value}</text>
        {pts.map((p, i) => (
          <g key={i} filter="url(#mi-shadow)">
            <circle cx={p.x} cy={p.y} r="40" fill="#0f766e" />
            <text x={p.x} y={p.y - 6} textAnchor="middle" fill="#ccfbf1" fontSize="9.5">{satellites[i].label}</text>
            <text x={p.x} y={p.y + 14} textAnchor="middle" fill="#ffffff" fontSize="16" fontWeight="700">{satellites[i].value}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}

/* ============================================================
   HOME  REQ-001.2, real-time metrics REQ-001.15
   ============================================================ */
function HomeScreen({ facilities, dets, setScreen }) {
  const obs = OBLIGATIONS.filter((o) => facilities.some((f) => f.id === o.facilityId));
  const open = obs.filter((o) => o.stage !== "closed");
  const late = open.filter((o) => (clockFor(o).days ?? 9) < 0).length;
  const artifacts = dets.filter((x) => x.layer === "sentinel");
  const clusters = artifacts.length;
  const highRisk = artifacts.filter((a) => a.likelihood === "High").length;
  const exposure = Math.round(
    facilities.reduce((a, f) => a + f.popWithin5km * (f.ejPercentile / 100), 0) / 1000
  );

  const metrics = [
    { k: "Artifact clusters detected", v: clusters, req: REQ.totalDetections, tone: "text-slate-100", note: "Sentinel-2, current window" },
    { k: "High likelihood artifacts", v: highRisk, req: REQ.highRisk, tone: "text-rose-300", note: "Screening only, not measurements" },
    { k: "Open non-compliance alerts", v: open.length, req: REQ.nonCompliance, tone: "text-amber-300", note: `${late} past statutory deadline` },
    { k: "Community exposure index", v: exposure + "k", req: REQ.exposureIndex, tone: "text-sky-300", note: "Population weighted by EJ percentile" },
  ];

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {metrics.map((m) => (
          <div key={m.k} className="rounded-lg border border-slate-800 bg-slate-900/60 p-4">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              {m.k}<Req id={m.req} />
            </div>
            <div className={"mt-1 text-3xl font-bold tabular-nums " + m.tone}>{m.v}</div>
            <div className="mt-0.5 text-[10px] text-slate-500">{m.note}</div>
          </div>
        ))}
      </div>

      <Note title="Read this before wiring the header metrics">
        The first two numbers and the last two numbers come from different systems and mean different things.
        Artifact counts come from the Sentinel-2 anomaly pipeline and carry no units. Alerts come from the
        compliance engine and are driven by verified plumes. Never total them together, never put them on a
        shared axis, and never let a user filter across them as if they were one dataset.
      </Note>

      <div className="grid gap-4 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <OrbitalKPI
            center={{ label: "Median days to close", value: "11.4" }}
            satellites={[
              { label: "Notify lag", value: "5.2d" },
              { label: "Inspect", value: "2.1d" },
              { label: "Repair", value: "4.1d" },
            ]}
          />
        </div>
        <div className="lg:col-span-2">
          <Panel title="Pipeline health" sub="Daily automated rerun" req={REQ.autoDetect}>
            <div className="space-y-2.5 text-[12px]">
              {[
                ["Last successful run", "2026-08-05 04:12 UTC", true],
                ["Scenes ingested", "2.35 per hour", true],
                ["Scenes rejected, cloud over 20%", "31% of window", false],
                ["Upwind hotspots filtered", "18 rejected", true],
                ["Facility attribution rate", "84% of clusters", true],
              ].map(([k, v, ok]) => (
                <div key={k} className="flex items-center justify-between border-b border-slate-800 pb-2 last:border-0">
                  <span className="text-slate-400">{k}</span>
                  <span className={"font-mono " + (ok ? "text-teal-300" : "text-amber-300")}>{v}</span>
                </div>
              ))}
            </div>
            <button onClick={() => setScreen("admin")} className="mt-3 w-full rounded bg-slate-800 py-1.5 text-[11px] text-slate-300 hover:bg-slate-700">
              Open pipeline admin
            </button>
          </Panel>
        </div>
      </div>

      <Panel title="Where the two data tiers meet" sub="This diagram is the product in one picture">
        <TierDiagram />
      </Panel>
    </div>
  );
}

function TierDiagram() {
  return (
    <div className="space-y-3">
      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded border border-amber-800/60 bg-amber-950/20 p-3">
          <div className="mb-2 flex items-center gap-2">
            <TierBadge tier="artifact" />
            <span className="text-[10px] text-slate-500">Own pipeline</span>
          </div>
          <ul className="space-y-1 text-[11px] text-slate-300">
            <li>Sentinel-2 bands B11 and B12<Req id={REQ.ingest} /></li>
            <li>Cloud cover under 20%, upwind rejected<Req id={REQ.cloudFilter} /></li>
            <li>Isolation Forest anomaly, DBSCAN clustering<Req id={REQ.anomaly} /></li>
            <li>Wind based operator attribution<Req id={REQ.attribution} /></li>
            <li className="text-amber-300">No emission rate is produced<Req id={REQ.quantify} /></li>
          </ul>
          <div className="mt-2 rounded bg-slate-900/60 px-2 py-1.5 text-[10px] text-slate-400">
            Output: a cluster, a likelihood, a location, a timestamp. Use for triage and trend, never for enforcement.
          </div>
        </div>
        <div className="rounded border border-cyan-800/60 bg-cyan-950/20 p-3">
          <div className="mb-2 flex items-center gap-2">
            <TierBadge tier="verified" />
            <span className="text-[10px] text-slate-500">Third party</span>
          </div>
          <ul className="space-y-1 text-[11px] text-slate-300">
            <li>Carbon Mapper, GHGSat, aerial surveys</li>
            <li>Quantified rate in kg per hour</li>
            <li>Agency accepted for notification</li>
            <li>Carries redistribution licence terms</li>
            <li className="text-cyan-300">Only this tier can open an obligation</li>
          </ul>
          <div className="mt-2 rounded bg-slate-900/60 px-2 py-1.5 text-[10px] text-slate-400">
            Output: a measurement an attorney can defend. Use for notices, packets, and enforcement.
          </div>
        </div>
      </div>
      <div className="rounded border border-teal-800 bg-teal-950/30 p-3">
        <div className="text-[11px] font-semibold text-teal-200">The bridge is the whole business</div>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
          A Sentinel-2 artifact that repeats at the same coordinates raises the priority for a targeted verified
          pass. A verified plume that lines up with a prior artifact cluster gains corroboration and closes faster.
          Big Data Rhino owns neither sensor, and owns the join between them plus the clock that runs afterwards.
        </p>
      </div>
    </div>
  );
}

/* ============================================================
   METHANE MAP  REQ-001.3 and children
   ============================================================ */
const CA_PATH = "M40,30 L215,30 L215,196 L300,398 L300,432 L214,447 L198,430 L172,402 L156,356 L122,332 L112,292 L76,252 L80,202 L56,152 L58,96 Z";

function MethaneMap({ facilities, dets, layer, selectedFacility, setSelectedFacility }) {
  const byFac = useMemo(() => {
    const m = {};
    dets.forEach((x) => {
      if (x.layer === "skipped") return;
      (m[x.facilityId] = m[x.facilityId] || []).push(x);
    });
    return m;
  }, [dets]);

  const sel = facilities.find((f) => f.id === selectedFacility);

  return (
    <div className="grid gap-4 lg:grid-cols-5">
      <Panel className="lg:col-span-3" title="Methane map" req={REQ.map}
        sub="California. Colour spectrum encodes anomaly strength, not concentration.">
        <div className="rounded bg-slate-950 p-2">
          <svg viewBox="0 0 340 470" className="w-full">
            <path d={CA_PATH} fill="#0f172a" stroke="#334155" strokeWidth="1.5" />
            {facilities.map((f) => {
              const list = byFac[f.id] || [];
              const active = selectedFacility === f.id;
              const ob = OBLIGATIONS.find((o) => o.facilityId === f.id && o.stage !== "closed");
              const late = ob && (clockFor(ob).days ?? 9) < 0;
              return (
                <g key={f.id} className="cursor-pointer" onClick={() => setSelectedFacility(f.id)}>
                  {/* 5 km monitoring box, not to scale at state zoom */}
                  <rect x={f.x - 7} y={f.y - 7} width={14} height={14} fill="none"
                    stroke={active ? "#5eead4" : "#475569"} strokeWidth={active ? 1.4 : 0.8}
                    strokeDasharray="2 2" />
                  {list.map((x, i) => {
                    if (x.layer === "carbonmapper" && layer === "sentinel") return null;
                    if (x.layer === "sentinel" && layer === "carbonmapper") return null;
                    const cx = f.x + x.dx * 3.2, cy = f.y + x.dy * 3.2;
                    const col = x.layer === "carbonmapper" ? CM_COLOR : likeColor(x.anomalyScore);
                    const r = x.layer === "carbonmapper" ? 3.4 : 1.4 + x.clusterPx / 14;
                    return (
                      <circle key={i} cx={cx} cy={cy} r={r} fill={col}
                        fillOpacity={x.layer === "carbonmapper" ? 0.9 : 0.62}
                        stroke={x.layer === "carbonmapper" ? "#0e7490" : "none"} strokeWidth="0.7" />
                    );
                  })}
                  {late && <circle cx={f.x} cy={f.y} r="11" fill="none" stroke="#f43f5e" strokeWidth="1.2" />}
                </g>
              );
            })}
          </svg>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[10px] text-slate-400">
          <span className="font-semibold uppercase tracking-wider text-slate-500">Legend<Req id={REQ.riskScore} /></span>
          {[["#dc2626", "High likelihood methane"], ["#f97316", "Medium"], ["#facc15", "Low"], [CM_COLOR, "Carbon Mapper verified plume"]].map(([c, l]) => (
            <span key={l} className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: c }} />{l}</span>
          ))}
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 border border-dashed border-slate-500" />5 km monitoring box<Req id={REQ.boundary} /></span>
        </div>
        <Note>
          The 5 km box is drawn oversized at state zoom so it stays visible. In production, render it at true scale
          and let it disappear below a zoom threshold, otherwise analysts will misread the footprint. The box is
          also the spatial join key for attribution, so store it as a real geometry on the facility record, not as
          a rendering constant.
        </Note>
      </Panel>

      <div className="lg:col-span-2">
        {sel ? <FacilityInset f={sel} dets={byFac[sel.id] || []} layer={layer} onClose={() => setSelectedFacility(null)} />
          : <Panel title="Facility detail" sub="Select a monitoring box">
            <div className="flex h-72 flex-col items-center justify-center gap-2 text-slate-500">
              <Radio size={28} /><p className="text-[12px]">No facility selected.</p>
            </div>
          </Panel>}
      </div>
    </div>
  );
}

function FacilityInset({ f, dets, layer, onClose }) {
  const S = 260;
  const artifacts = dets.filter((x) => x.layer === "sentinel");
  const verified = dets.filter((x) => x.layer === "carbonmapper");
  const meanWind = artifacts.length ? artifacts[artifacts.length - 1] : verified[0];
  const ob = OBLIGATIONS.find((o) => o.facilityId === f.id);

  return (
    <Panel title={f.name} sub={`${f.operator}, ${f.county} County`}
      right={<button onClick={onClose} className="text-slate-500 hover:text-slate-300"><X size={16} /></button>}>
      <div className="rounded bg-slate-950 p-2">
        <svg viewBox={`0 0 ${S} ${S}`} className="w-full">
          <rect x="10" y="10" width={S - 20} height={S - 20} fill="#0b1220" stroke="#475569" strokeDasharray="3 3" />
          <text x="16" y="24" fill="#64748b" fontSize="9">5 km x 5 km monitoring box</text>
          {[1, 2, 3].map((i) => (
            <line key={"h" + i} x1="10" y1={10 + (i * (S - 20)) / 4} x2={S - 10} y2={10 + (i * (S - 20)) / 4} stroke="#1e293b" />
          ))}
          {[1, 2, 3].map((i) => (
            <line key={"v" + i} x1={10 + (i * (S - 20)) / 4} y1="10" x2={10 + (i * (S - 20)) / 4} y2={S - 10} stroke="#1e293b" />
          ))}
          {/* wind vector REQ-025 */}
          {meanWind && (() => {
            const rad = (meanWind.windDir * Math.PI) / 180;
            const cx = S / 2, cy = S / 2;
            const ex = cx + Math.sin(rad) * 78, ey = cy - Math.cos(rad) * 78;
            return (
              <g>
                <path d={`M${cx},${cy} L${ex},${ey}`} stroke="#38bdf8" strokeWidth="1.6" strokeDasharray="4 3" />
                <circle cx={ex} cy={ey} r="3" fill="#38bdf8" />
                <text x={ex + 6} y={ey} fill="#38bdf8" fontSize="9">{meanWind.windSpeed} m/s</text>
              </g>
            );
          })()}
          {/* facility centroid */}
          <rect x={S / 2 - 9} y={S / 2 - 9} width="18" height="18" fill="#134e4a" stroke="#5eead4" strokeWidth="1" />
          {dets.map((x, i) => {
            if (x.layer === "carbonmapper" && layer === "sentinel") return null;
            if (x.layer === "sentinel" && layer === "carbonmapper") return null;
            const cx = S / 2 + x.dx * 62, cy = S / 2 + x.dy * 62;
            const col = x.layer === "carbonmapper" ? CM_COLOR : likeColor(x.anomalyScore);
            const r = x.layer === "carbonmapper" ? 7 : 3 + x.clusterPx / 7;
            return (
              <g key={i}>
                <circle cx={cx} cy={cy} r={r} fill={col} fillOpacity={x.layer === "carbonmapper" ? 0.35 : 0.28} />
                <circle cx={cx} cy={cy} r={r / 2.4} fill={col} />
              </g>
            );
          })}
        </svg>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
        {[
          ["Artifact clusters in window", artifacts.length],
          ["Verified plumes in window", verified.length],
          ["Self reported, tonnes CO2e", f.selfReported],
          ["Permit limit", f.permit],
          ["Population within 5 km", f.popWithin5km.toLocaleString()],
          ["EJ percentile", f.ejPercentile],
        ].map(([k, v]) => (
          <div key={k}><dt className="text-slate-500">{k}</dt><dd className="font-mono text-slate-200">{v}</dd></div>
        ))}
      </dl>

      {verified.length === 0 && artifacts.length > 0 && (
        <div className="mt-3 rounded bg-amber-950/40 px-2.5 py-2 text-[11px] text-amber-300">
          Artifacts present with no verified plume in this window. Eligible for a targeted verified pass request,
          not for a notice.
        </div>
      )}
      {ob && (
        <div className="mt-3 rounded border border-slate-800 bg-slate-800/40 px-2.5 py-2">
          <div className="text-[10px] uppercase tracking-wider text-slate-500">Linked obligation</div>
          <div className="font-mono text-[11px] text-slate-200">{ob.id}</div>
          <div className={"text-[11px] " + STATE_STYLE[clockFor(ob).state].text}>{clockFor(ob).label}</div>
        </div>
      )}
      <Note>
        This inset is the only place a user should form an opinion about a specific site. State zoom is for
        triage. Attribution logic lives here: cluster position relative to the centroid, corrected by wind
        bearing, is what turns a hotspot into a named operator<Req id={REQ.attribution} />. Log the wind source
        and timestamp with every attribution decision, because attribution will be disputed.
      </Note>
    </Panel>
  );
}

/* ============================================================
   OPERATORS  REQ-001.4, emissions panel REQ-001.20
   ============================================================ */
function Operators({ facilities, dets }) {
  const ops = useMemo(() => {
    const m = {};
    facilities.forEach((f) => {
      m[f.operator] = m[f.operator] || { name: f.operator, facilities: [], sectors: new Set() };
      m[f.operator].facilities.push(f);
      m[f.operator].sectors.add(f.sector);
    });
    return Object.values(m).map((o) => {
      const ids = o.facilities.map((f) => f.id);
      const a = dets.filter((x) => ids.includes(x.facilityId) && x.layer === "sentinel");
      const v = dets.filter((x) => ids.includes(x.facilityId) && x.layer === "carbonmapper");
      const obs = OBLIGATIONS.filter((ob) => ids.includes(ob.facilityId));
      const overdue = obs.filter((ob) => (clockFor(ob).days ?? 9) < 0).length;
      const recur = Math.max(1, ...obs.map((ob) => ob.recurrence));
      const nov = Math.max(0, ...o.facilities.map((f) => f.priorNOV));
      const highA = a.filter((x) => x.likelihood === "High").length;
      const score = Math.round(
        30 * Math.min(recur / 4, 1) + 25 * Math.min(highA / 12, 1) +
        25 * Math.min(overdue / 2, 1) + 20 * Math.min(nov / 3, 1)
      );
      return { ...o, artifacts: a.length, highA, verified: v.length, obs, overdue, recur, nov, score };
    }).sort((x, y) => y.score - x.score);
  }, [facilities, dets]);

  const [sel, setSel] = useState(ops[0]?.name);
  useEffect(() => { if (!ops.find((o) => o.name === sel)) setSel(ops[0]?.name); }, [ops, sel]);
  const op = ops.find((o) => o.name === sel) || ops[0];
  if (!op) return <Panel title="No operators in this filter"><p className="text-[12px] text-slate-400">Widen the filters.</p></Panel>;

  const compare = op.facilities.map((f) => ({
    name: f.name.split(" ").slice(0, 2).join(" "),
    selfReported: f.selfReported,
    permit: f.permit,
    artifacts: dets.filter((x) => x.facilityId === f.id && x.layer === "sentinel").length,
  }));

  const timeline = SCAN_DATES.map((dt) => ({
    d: dt.slice(5),
    artifacts: dets.filter((x) => x.date === dt && x.layer === "sentinel" && op.facilities.some((f) => f.id === x.facilityId)).length,
    verified: dets.filter((x) => x.date === dt && x.layer === "carbonmapper" && op.facilities.some((f) => f.id === x.facilityId)).length,
  }));

  const comps = [
    { label: "Repeat verified detections", weight: 30, raw: Math.min(op.recur / 4, 1), cite: "Recurrence is the escalation trigger the regulator cites" },
    { label: "High likelihood artifact volume", weight: 25, raw: Math.min(op.highA / 12, 1), cite: "Screening signal, weighted lower than verified evidence" },
    { label: "Obligations past deadline", weight: 25, raw: Math.min(op.overdue / 2, 1), cite: "Missed statutory response window" },
    { label: "Prior enforcement history", weight: 20, raw: Math.min(op.nov / 3, 1), cite: "Notices of violation on file" },
  ];

  return (
    <div className="grid gap-4 lg:grid-cols-4">
      <Panel className="lg:col-span-1" title="Ranked operators" req={REQ.rankedOperators} sub="Sorted by compliance exposure">
        <div className="space-y-1">
          {ops.map((o) => (
            <button key={o.name} onClick={() => setSel(o.name)}
              className={"flex w-full items-center justify-between rounded px-2.5 py-2 text-left text-[12px] transition " +
                (sel === o.name ? "bg-teal-900/50 text-teal-100 ring-1 ring-teal-700" : "text-slate-300 hover:bg-slate-800")}>
              <span>
                <span className="block">{o.name}</span>
                <span className="text-[10px] text-slate-500">{o.facilities.length} sites, {o.artifacts} artifacts</span>
              </span>
              <span className={"ml-2 rounded px-1.5 py-0.5 text-[10px] font-bold " +
                (o.score > 60 ? "bg-rose-500/20 text-rose-300" : o.score > 35 ? "bg-amber-500/20 text-amber-300" : "bg-teal-500/20 text-teal-300")}>
                {o.score}
              </span>
            </button>
          ))}
        </div>
      </Panel>

      <div className="space-y-4 lg:col-span-3">
        <Panel title={op.name} sub={`${op.facilities.length} facilities, ${op.obs.length} obligations on file`}>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Compliance exposure score<Req id={REQ.riskScore} />
              </div>
              <div className="flex items-end gap-2">
                <span className={"text-5xl font-bold " + (op.score > 60 ? "text-rose-400" : op.score > 35 ? "text-amber-400" : "text-teal-400")}>{op.score}</span>
                <span className="pb-1.5 text-[11px] text-slate-500">of 100</span>
              </div>
              <div className="mt-3 space-y-2">
                {comps.map((c) => (
                  <div key={c.label}>
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-300">{c.label}</span>
                      <span className="tabular-nums text-slate-500">{Math.round(c.weight * c.raw)} / {c.weight}</span>
                    </div>
                    <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded bg-slate-800">
                      <div className="h-full bg-teal-500" style={{ width: c.raw * 100 + "%" }} />
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-600">{c.cite}</div>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Detection trend<Req id={REQ.trend} />
              </div>
              <div className="mt-2 h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={timeline} margin={{ top: 6, right: 8, left: -26, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                    <XAxis dataKey="d" tick={{ fill: "#94a3b8", fontSize: 9 }} axisLine={{ stroke: "#1e293b" }} tickLine={false} />
                    <YAxis tick={{ fill: "#94a3b8", fontSize: 10 }} axisLine={false} tickLine={false} allowDecimals={false} />
                    <Tooltip contentStyle={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 6, fontSize: 11, color: "#e2e8f0" }} />
                    <Legend wrapperStyle={{ fontSize: 10 }} />
                    <Area type="monotone" dataKey="artifacts" name="Artifacts" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.18} strokeWidth={2} />
                    <Area type="monotone" dataKey="verified" name="Verified" stroke={CM_COLOR} fill={CM_COLOR} fillOpacity={0.2} strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                Rising artifacts with flat verified passes means the site is under-observed, not necessarily
                improving<Req id={REQ.predictive} />.
              </p>
            </div>
          </div>
        </Panel>

        <Panel title="Self reported against observation" req={REQ.selfVsSat}
          sub="Reported tonnage sits beside artifact counts. These are different units and must not be subtracted.">
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={compare} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                <XAxis dataKey="name" tick={{ fill: "#94a3b8", fontSize: 9 }} axisLine={{ stroke: "#1e293b" }} tickLine={false} />
                <YAxis yAxisId="l" tick={{ fill: "#94a3b8", fontSize: 10 }} axisLine={false} tickLine={false} />
                <YAxis yAxisId="r" orientation="right" tick={{ fill: "#f59e0b", fontSize: 10 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 6, fontSize: 11, color: "#e2e8f0" }} />
                <Legend wrapperStyle={{ fontSize: 10 }} />
                <Bar yAxisId="l" dataKey="selfReported" name="Self reported, t CO2e" fill="#0d9488" radius={[2, 2, 0, 0]} />
                <Bar yAxisId="l" dataKey="permit" name="Permit limit, t CO2e" fill="#334155" radius={[2, 2, 0, 0]} />
                <Bar yAxisId="r" dataKey="artifacts" name="Artifact count" fill="#f59e0b" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <Note>
            Two axes on purpose. The original wireframe asked for satellite verified against self reported, which
            implies a like for like comparison. The pipeline cannot produce that<Req id={REQ.quantify} />. Showing
            an artifact count on its own axis is honest. Putting it on the tonnage axis would invent a measurement
            and would be indefensible in a hearing. If a true comparison is required, it has to come from the
            verified tier and be labelled with the vendor and method.
          </Note>
        </Panel>

        <Panel title="Violation history" req={REQ.violationTimeline} sub="Recurrence at the same coordinates">
          <div className="space-y-2">
            {op.obs.length ? op.obs.map((ob) => {
              const c = clockFor(ob); const s = STATE_STYLE[c.state]; const f = fac(ob.facilityId);
              return (
                <div key={ob.id} className="flex flex-wrap items-center gap-3 rounded border border-slate-800 bg-slate-800/30 px-3 py-2">
                  <span className={"h-2 w-2 rounded-full " + s.dot} />
                  <span className="font-mono text-[11px] text-slate-400">{ob.id}</span>
                  <span className="flex-1 text-[12px] text-slate-200">{f?.name}</span>
                  {ob.recurrence > 1 && (
                    <span className="flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                      <Repeat size={10} />{ob.recurrence} in 12 months
                    </span>
                  )}
                  <span className="text-[11px] tabular-nums text-cyan-300">{ob.rateKgHr} kg/hr</span>
                  <span className={"text-[11px] " + s.text}>{c.state === "closed" ? "Closed" : c.label}</span>
                </div>
              );
            }) : <p className="text-[12px] text-slate-500">No obligations on file.</p>}
          </div>
        </Panel>
      </div>
    </div>
  );
}

/* ============================================================
   COMPLIANCE  REQ-001.5, the clock
   ============================================================ */
function Compliance({ facilities }) {
  const rows = OBLIGATIONS
    .filter((o) => facilities.some((f) => f.id === o.facilityId))
    .map((o) => ({ ...o, clock: clockFor(o), f: fac(o.facilityId) }))
    .sort((a, b) => {
      const rank = { breach: 0, critical: 1, warn: 2, ok: 3, pre: 4, closed: 5 };
      return rank[a.clock.state] - rank[b.clock.state] || (a.clock.days ?? 99) - (b.clock.days ?? 99);
    });

  const latency = [
    { sensor: "Carbon Mapper", detectToNotify: 4.6, notifyToInspect: 2.1 },
    { sensor: "GHGSat", detectToNotify: 3.1, notifyToInspect: 1.8 },
    { sensor: "Aerial", detectToNotify: 6.1, notifyToInspect: 1.4 },
    { sensor: "Sentinel-2 own", detectToNotify: null, notifyToInspect: null },
  ];

  return (
    <div className="space-y-4">
      <Panel title="Compliance clock" req={REQ.compliance}
        sub="One row per statutory obligation. Only verified plumes appear here."
        right={<span className="rounded bg-slate-800 px-2 py-1 text-[10px] uppercase tracking-wider text-slate-400">Sorted by exposure</span>}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[12px]">
            <thead>
              <tr className="border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                <th className="pb-2 pr-3 font-medium">Obligation</th>
                <th className="pb-2 pr-3 font-medium">Facility</th>
                <th className="pb-2 pr-3 font-medium">Current stage</th>
                <th className="pb-2 pr-3 font-medium">Clock</th>
                <th className="pb-2 font-medium">Evidence tier</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {rows.map((r) => {
                const s = STATE_STYLE[r.clock.state];
                const pct = r.clock.limit ? Math.max(0, Math.min(100, ((r.clock.limit - (r.clock.days ?? 0)) / r.clock.limit) * 100)) : 100;
                return (
                  <tr key={r.id} className="hover:bg-slate-800/40">
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-2">
                        <span className={"h-2 w-2 shrink-0 rounded-full " + s.dot} />
                        <span className="font-mono text-[11px] text-slate-300">{r.id}</span>
                      </div>
                      <div className="ml-4 text-[10px] text-slate-500">{r.rule}</div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="text-slate-200">{r.f?.name}</div>
                      <div className="text-[10px] text-slate-500">{r.f?.operator}, {r.f?.county} County</div>
                    </td>
                    <td className="py-2.5 pr-3 text-slate-300">{r.clock.label}</td>
                    <td className="w-44 py-2.5 pr-3">
                      {r.clock.state === "closed" ? <span className="text-emerald-400">Closed</span>
                        : r.clock.state === "pre" ? <span className="text-slate-400">Day {r.clock.days} since detection</span>
                          : (<>
                            <div className={"font-semibold tabular-nums " + s.text}>
                              {r.clock.days < 0 ? `${Math.abs(r.clock.days)} days past due` : `${r.clock.days} days left`}
                            </div>
                            <div className="mt-1 h-1.5 w-full overflow-hidden rounded bg-slate-800">
                              <div className={"h-full " + s.dot} style={{ width: pct + "%" }} />
                            </div>
                          </>)}
                    </td>
                    <td className="py-2.5">
                      <TierBadge tier="verified" />
                      <div className="mt-1 text-[10px] text-slate-500">{r.source}, {r.rateKgHr} kg/hr</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Note>
          Model this as a state machine, not a status string.
          <code className="text-sky-300"> obligation(id, facility_id, detection_id, rule_version_id, stage, stage_entered_at, stage_due_at, state)</code>.
          Recompute state server side on a schedule so every transition has an authoritative timestamp. Agency
          notification windows count business days, operator response windows count calendar days, so a holiday
          calendar table is required. A one day error here is a compliance failure the product caused.
        </Note>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Threshold reference" req={REQ.carbThresholds} sub="Toggleable rule sets applied to the map and alerts">
          <div className="space-y-2">
            {Object.entries(RULE_SETS).map(([k, v]) => (
              <div key={k} className="rounded border border-slate-800 bg-slate-800/30 p-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] text-teal-300">{k}</span>
                  <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-400">{v.status}</span>
                </div>
                <div className="mt-1 text-[11px] text-slate-300">{v.label}</div>
                <div className="mt-2 space-y-1">
                  {v.stages.map((s) => (
                    <div key={s.key} className="flex items-start gap-2 text-[10px]">
                      <ChevronRight size={11} className="mt-0.5 shrink-0 text-slate-600" />
                      <span className="text-slate-400">{s.label}, {s.limit} {s.unit}, owner {s.actor}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            <div className="rounded border border-slate-800 bg-slate-800/20 p-3 text-[11px] text-slate-400">
              EPA thresholds<Req id={REQ.epaLimits} /> and air district variations<Req id={REQ.stateRules} /> load
              from the same registry. Federal deadlines shifted repeatedly through 2025 and 2026, so the registry
              must be versioned by effective date rather than hardcoded.
            </div>
          </div>
        </Panel>

        <Panel title="Notification latency by source" sub="Days from detection to notification, then to first inspection">
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={latency} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                <XAxis dataKey="sensor" tick={{ fill: "#94a3b8", fontSize: 9 }} axisLine={{ stroke: "#1e293b" }} tickLine={false} />
                <YAxis tick={{ fill: "#94a3b8", fontSize: 10 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 6, fontSize: 11, color: "#e2e8f0" }} />
                <Legend wrapperStyle={{ fontSize: 10 }} />
                <Bar dataKey="detectToNotify" name="Detect to notify" fill="#0d9488" radius={[2, 2, 0, 0]} />
                <Bar dataKey="notifyToInspect" name="Notify to inspect" fill="#38bdf8" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-1 text-[11px] text-slate-400">
            The Sentinel-2 tier shows no bar because it cannot open an obligation. That empty column is the
            clearest way to teach the two tier model in a demo.
          </p>
        </Panel>
      </div>
    </div>
  );
}

/* ============================================================
   COMMUNITIES  REQ-001.6
   ============================================================ */
function Communities({ facilities, dets }) {
  const [sel, setSel] = useState(facilities[0]?.id);
  useEffect(() => { if (!facilities.find((f) => f.id === sel)) setSel(facilities[0]?.id); }, [facilities, sel]);
  const f = facilities.find((x) => x.id === sel) || facilities[0];
  if (!f) return <Panel title="No facilities in this filter"><p className="text-[12px] text-slate-400">Widen the filters.</p></Panel>;

  const list = dets.filter((x) => x.facilityId === f.id && x.layer !== "skipped");
  const latest = list[list.length - 1];
  const dir = latest?.windDir ?? 45;
  const speed = latest?.windSpeed ?? 4;
  const exposureHours = Math.max(1, Math.round(12 / Math.max(speed, 1) * 3));
  const idx = Math.round((f.popWithin5km / 1000) * (f.ejPercentile / 100));

  const dirName = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(dir / 45) % 8];

  return (
    <div className="grid gap-4 lg:grid-cols-5">
      <Panel className="lg:col-span-2" title="Affected counties and ZIP codes" req={REQ.affectedZips}
        sub="Select a facility to model downwind exposure">
        <div className="space-y-1">
          {facilities.map((x) => (
            <button key={x.id} onClick={() => setSel(x.id)}
              className={"w-full rounded px-2.5 py-2 text-left transition " + (sel === x.id ? "bg-teal-900/50 ring-1 ring-teal-700" : "hover:bg-slate-800")}>
              <div className="text-[12px] text-slate-200">{x.name}</div>
              <div className="text-[10px] text-slate-500">{x.county} County, ZIP {x.zips.join(", ")}</div>
            </button>
          ))}
        </div>
      </Panel>

      <div className="space-y-4 lg:col-span-3">
        <Panel title={`Downwind exposure, ${f.name}`} req={REQ.plumeMovement}
          sub={`Wind bearing ${dir} degrees toward ${dirName} at ${speed} m/s`}>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded bg-slate-950 p-2">
              <svg viewBox="0 0 240 240" className="w-full">
                <circle cx="120" cy="120" r="100" fill="none" stroke="#1e293b" />
                <circle cx="120" cy="120" r="66" fill="none" stroke="#1e293b" />
                <circle cx="120" cy="120" r="33" fill="none" stroke="#1e293b" />
                {(() => {
                  const rad = (dir * Math.PI) / 180;
                  const spread = 0.36;
                  const p = (a, r) => `${120 + Math.sin(a) * r},${120 - Math.cos(a) * r}`;
                  return (
                    <path d={`M120,120 L${p(rad - spread, 108)} A108,108 0 0,1 ${p(rad + spread, 108)} Z`}
                      fill="#38bdf8" fillOpacity="0.16" stroke="#38bdf8" strokeOpacity="0.5" />
                  );
                })()}
                <rect x="112" y="112" width="16" height="16" fill="#134e4a" stroke="#5eead4" />
                {f.sensitive.map((s, i) => {
                  const a = ((dir - 22 + i * 22) * Math.PI) / 180;
                  const r = 52 + i * 26;
                  return (
                    <g key={s}>
                      <circle cx={120 + Math.sin(a) * r} cy={120 - Math.cos(a) * r} r="4" fill="#f43f5e" />
                      <text x={120 + Math.sin(a) * r + 7} y={120 - Math.cos(a) * r + 3} fill="#fda4af" fontSize="7.5">{s}</text>
                    </g>
                  );
                })}
                <text x="120" y="16" textAnchor="middle" fill="#475569" fontSize="8">N</text>
              </svg>
              <div className="mt-1 flex gap-3 text-[9px] text-slate-500">
                <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-rose-500" />Sensitive site<Req id={REQ.sensitiveSites} /></span>
                <span className="flex items-center gap-1"><span className="h-2 w-2 bg-sky-400/40" />Downwind cone<Req id={REQ.windVectors} /></span>
              </div>
            </div>

            <div className="space-y-2.5">
              {[
                ["Exposure risk index", idx, REQ.exposureIndex, "text-sky-300"],
                ["Population within 5 km", f.popWithin5km.toLocaleString(), REQ.popDensity, "text-slate-100"],
                ["CalEnviroScreen percentile", f.ejPercentile, REQ.ejLayers, f.ejPercentile > 80 ? "text-rose-300" : "text-amber-300"],
                ["Estimated exposure duration", exposureHours + " hours", REQ.exposureDuration, "text-slate-100"],
                ["Sensitive sites downwind", f.sensitive.length, REQ.sensitiveSites, "text-rose-300"],
              ].map(([k, v, r, tone]) => (
                <div key={k} className="rounded border border-slate-800 bg-slate-800/30 px-3 py-2">
                  <div className="text-[10px] uppercase tracking-wider text-slate-500">{k}<Req id={r} /></div>
                  <div className={"text-xl font-bold tabular-nums " + tone}>{v}</div>
                </div>
              ))}
            </div>
          </div>

          <Note>
            This cone is a screening tool, not a dispersion model. It uses a single wind bearing and a fixed spread
            angle. Label it as such in the UI and in any exported report. If a community group or an attorney treats
            this as a modelled exposure estimate and it is wrong, the reputational damage lands on Big Data Rhino,
            not on the wind data provider. A real Gaussian plume or AERMOD run is a phase two decision with its own
            validation burden.
          </Note>
        </Panel>

        <Panel title="Recommended mitigation actions" req={REQ.mitigation} sub="Carried through into the exported report">
          <div className="space-y-2">
            {[
              { t: "Targeted verified pass request", b: `Request a Carbon Mapper or aerial tasking over ${f.name}. Artifact clustering alone cannot support a notice.`, tag: "Detection" },
              { t: "Gas collection system check at working face", b: "Recent waste placement areas are the most common source of large plumes and are often excluded from routine monitoring.", tag: "Operations", req: REQ.leakGuidance },
              { t: "Advance notice to downwind sensitive sites", b: f.sensitive.length ? `Notify ${f.sensitive.join(", ")} if a verified plume is confirmed.` : "No sensitive sites currently downwind in this configuration.", tag: "Community", req: REQ.communitySafety },
              { t: "Wellfield component review", b: "Recurring artifacts at consistent coordinates suggest a component trending toward failure rather than a transient event.", tag: "Predictive", req: REQ.equipFailure },
              { t: "District coordination", b: `Notify the delegated air district for ${f.county} County ahead of the January 2027 effective date.`, tag: "Policy", req: REQ.policyRec },
            ].map((r) => (
              <div key={r.t} className="rounded border border-slate-800 bg-slate-800/30 p-3">
                <div className="flex items-start justify-between gap-3">
                  <span className="text-[12px] font-semibold text-slate-100">{r.t}{r.req && <Req id={r.req} />}</span>
                  <span className="shrink-0 rounded bg-teal-900/50 px-1.5 py-0.5 text-[9px] uppercase tracking-wider text-teal-300">{r.tag}</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">{r.b}</p>
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}

/* ============================================================
   ALERTS  REQ-001.7
   ============================================================ */
function Alerts({ facilities, dets }) {
  const items = useMemo(() => {
    const out = [];
    OBLIGATIONS.filter((o) => facilities.some((f) => f.id === o.facilityId)).forEach((o) => {
      const c = clockFor(o); const f = fac(o.facilityId);
      if (c.state === "closed") return;
      out.push({
        sev: c.state === "breach" ? 1 : c.state === "critical" ? 2 : c.state === "warn" ? 3 : 4,
        tier: "verified", when: o.notified || o.detected,
        title: c.state === "breach" ? `Statutory deadline missed at ${f.name}` : `${c.label} due at ${f.name}`,
        body: `${o.id}, ${o.rule}. ${c.days < 0 ? Math.abs(c.days) + " days past due" : c.days + " days remaining"}. Source ${o.source}, ${o.rateKgHr} kg/hr.`,
        req: REQ.nonCompliance,
      });
    });
    const byFac = {};
    dets.filter((x) => x.layer === "sentinel" && x.likelihood === "High").forEach((x) => {
      byFac[x.facilityId] = (byFac[x.facilityId] || 0) + 1;
    });
    Object.entries(byFac).filter(([, n]) => n >= 4).forEach(([fid, n]) => {
      const f = fac(fid);
      out.push({
        sev: 3, tier: "artifact", when: SCAN_DATES[SCAN_DATES.length - 1],
        title: `Repeat high likelihood artifacts at ${f.name}`,
        body: `${n} high likelihood clusters in the current window. Screening signal only. Recommend requesting a verified pass, not issuing a notice.`,
        req: REQ.highRisk,
      });
    });
    dets.filter((x) => x.layer === "skipped").slice(0, 2).forEach((x) => {
      out.push({
        sev: 5, tier: "system", when: x.date,
        title: `Scene rejected at ${fac(x.facilityId)?.name}`,
        body: `Cloud cover ${x.cloud}% exceeds the 20% threshold. No coverage for this pass. Gap logged.`,
        req: REQ.cloudFilter,
      });
    });
    return out.sort((a, b) => a.sev - b.sev);
  }, [facilities, dets]);

  const sevStyle = { 1: "border-rose-700 bg-rose-950/30", 2: "border-orange-700 bg-orange-950/25", 3: "border-amber-700 bg-amber-950/20", 4: "border-teal-800 bg-teal-950/20", 5: "border-slate-700 bg-slate-800/30" };
  const sevLabel = { 1: "Critical", 2: "Urgent", 3: "Elevated", 4: "Routine", 5: "System" };

  return (
    <Panel title="Alerts" req={REQ.alerts} sub="Compliance alerts, screening signals, and coverage gaps are separated by tier">
      <div className="space-y-2">
        {items.map((a, i) => (
          <div key={i} className={"rounded border p-3 " + sevStyle[a.sev]}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-slate-900/70 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-slate-300">{sevLabel[a.sev]}</span>
              {a.tier !== "system" && <TierBadge tier={a.tier} />}
              <span className="ml-auto font-mono text-[10px] text-slate-500">{a.when}</span>
            </div>
            <div className="mt-1.5 text-[12px] font-semibold text-slate-100">{a.title}<Req id={a.req} /></div>
            <p className="mt-0.5 text-[11px] text-slate-400">{a.body}</p>
          </div>
        ))}
      </div>
      <Note>
        Coverage gaps are alerts. If a facility had no usable scene for three consecutive passes because of cloud,
        the analyst needs to know that absence of detection is not evidence of absence. No competitor surfaces
        this, and an agency will ask about it in the first technical review.
      </Note>
    </Panel>
  );
}

/* ============================================================
   REPORTS  REQ-001.8, evidence packet
   ============================================================ */
function Reports({ facilities }) {
  const cands = OBLIGATIONS.filter((o) => o.notified && facilities.some((f) => f.id === o.facilityId));
  const [sel, setSel] = useState(cands[0]?.id);
  useEffect(() => { if (!cands.find((c) => c.id === sel)) setSel(cands[0]?.id); }, [cands, sel]);
  const ob = cands.find((c) => c.id === sel) || cands[0];
  if (!ob) return <Panel title="No notified obligations in this filter"><p className="text-[12px] text-slate-400">Widen the filters.</p></Panel>;
  const f = fac(ob.facilityId);

  const items = [
    { k: "Emission ID number", v: ob.id, ok: true, src: "Agency notification" },
    { k: "Plume visualisation", v: "Georeferenced raster, 30 m resolution", ok: true, src: ob.source },
    { k: "Estimated origin coordinates", v: `${f.lat}, ${f.lon}`, ok: true, src: ob.source },
    { k: "Detection date and time", v: ob.detected + " 18:42 UTC", ok: true, src: ob.source },
    { k: "Notification receipt", v: ob.notified + ", delivered and acknowledged", ok: true, src: "CARB" },
    { k: "Corroborating artifact clusters", v: ob.corroborated.length ? ob.corroborated.join("; ") : "None", ok: true, src: "Sentinel-2 pipeline" },
    { k: "Inspection record", v: ["notify", "inspect"].includes(ob.stage) ? "Not yet performed" : "OGI survey, technician certification on file, GPS track attached", ok: !["notify", "inspect"].includes(ob.stage), src: "Operator field app" },
    { k: "Findings", v: ob.stage === "closed" ? "Cover seam, 780 ppm at surface" : "Pending", ok: ob.stage === "closed", src: "Operator" },
    { k: "Corrective action and date", v: ob.stage === "closed" ? "Soil cover re-compacted, 2026-07-19" : "Pending", ok: ob.stage === "closed", src: "Operator" },
    { k: "Re-monitoring result", v: ob.stage === "closed" ? "Below threshold, 2026-07-27" : "Pending", ok: ob.stage === "closed", src: "Operator" },
    { k: "Rule version in force at notice date", v: RULE_SETS[ob.rule].label, ok: true, src: "Rules registry" },
    { k: "Recommended mitigation actions", v: "5 actions attached", ok: true, src: "Recommendations engine" },
    { k: "Chain of custody log", v: "14 entries, hash sealed", ok: true, src: "MethaneIntel" },
  ];
  const ready = items.every((i) => i.ok);

  return (
    <div className="grid gap-4 lg:grid-cols-5">
      <Panel className="lg:col-span-2" title="Select obligation" sub="Reports assemble per emission ID">
        <div className="space-y-1">
          {cands.map((c) => (
            <button key={c.id} onClick={() => setSel(c.id)}
              className={"w-full rounded px-2.5 py-2 text-left transition " + (sel === c.id ? "bg-teal-900/50 ring-1 ring-teal-700" : "hover:bg-slate-800")}>
              <div className="font-mono text-[11px] text-slate-300">{c.id}</div>
              <div className="text-[12px] text-slate-200">{fac(c.facilityId)?.name}</div>
            </button>
          ))}
        </div>
      </Panel>

      <Panel className="lg:col-span-3" title="Report and evidence packet" req={REQ.reports}
        sub="Assembled to the elements the rule actually names, plus recommended next steps"
        right={
          <button disabled={!ready}
            className={"flex items-center gap-1.5 rounded px-3 py-1.5 text-[11px] font-medium transition " +
              (ready ? "bg-teal-600 text-white hover:bg-teal-500" : "cursor-not-allowed bg-slate-800 text-slate-500")}>
            <Download size={12} />{ready ? "Export sealed PDF" : "Incomplete"}
          </button>
        }>
        <div className="divide-y divide-slate-800">
          {items.map((i) => (
            <div key={i.k} className="flex items-start gap-3 py-2">
              {i.ok ? <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-500" /> : <Circle size={14} className="mt-0.5 shrink-0 text-slate-600" />}
              <div className="flex-1">
                <div className="text-[12px] text-slate-200">{i.k}</div>
                <div className={"text-[11px] " + (i.ok ? "text-slate-400" : "text-slate-600")}>{i.v}</div>
              </div>
              <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 text-[9px] uppercase tracking-wider text-slate-500">{i.src}</span>
            </div>
          ))}
        </div>

        <div className="mt-4 rounded border border-slate-800 bg-slate-950 p-3">
          <div className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            <Lock size={11} /> Chain of custody, last four entries
          </div>
          <div className="space-y-1 font-mono text-[10px] text-slate-400">
            <div>2026-08-04 09:14:02Z  ingest.verified.created   src=carbonmapper  sha=8f3a…c21d</div>
            <div>2026-08-04 09:14:03Z  rules.matched             rule={ob.rule} v3   sha=1b09…7e44</div>
            <div>2026-08-04 09:14:05Z  artifact.corroboration    sentinel n=3      sha=90a2…5b17</div>
            <div>2026-08-05 08:31:17Z  obligation.stage.changed  notify to inspect sha=42de…9f30</div>
          </div>
        </div>

        <Note>
          Append only, hash chained to the previous row, so an exported packet verifies independently years later.
          Store the plume raster by content hash, because the image an operator saw on day one must be provably
          the same image at a hearing on day four hundred. Note that Carbon Mapper and commercial aerial data carry
          redistribution terms. Confirm before embedding a purchased raster in a packet that will be shared with a
          third party or published.
        </Note>
      </Panel>
    </div>
  );
}

/* ============================================================
   ADMIN  REQ-001.9
   ============================================================ */
function Admin() {
  const roles = [
    { r: "Regulatory analyst", who: "CARB, EPA, air districts", can: ["View all operators and obligations", "Trigger inspection workflow", "Generate enforcement reports", "Export sealed packets"], cannot: ["Edit operator field records"] },
    { r: "Operator compliance manager", who: "Landfill and facility operators", can: ["View own facilities only", "Submit inspection and repair records", "Dispute attribution", "Receive mitigation recommendations"], cannot: ["View other operators", "Alter the custody log"] },
    { r: "Community leader", who: "Neighbourhood and EJ organisations", can: ["View aggregated exposure by county and ZIP", "Access health and safety guidance", "Track trend over time"], cannot: ["View unverified artifacts", "See operator identifying detail below county level"] },
    { r: "Policymaker", who: "State and local government", can: ["View regional aggregates", "Identify persistent hotspots", "Export trend summaries"], cannot: ["Access individual field records"] },
  ];
  return (
    <div className="space-y-4">
      <Panel title="Roles and access" req={REQ.admin} sub="Four roles, each with an explicit deny list">
        <div className="grid gap-3 md:grid-cols-2">
          {roles.map((x) => (
            <div key={x.r} className="rounded border border-slate-800 bg-slate-800/30 p-3">
              <div className="text-[12px] font-semibold text-slate-100">{x.r}</div>
              <div className="text-[10px] text-slate-500">{x.who}</div>
              <ul className="mt-2 space-y-0.5">
                {x.can.map((c) => (
                  <li key={c} className="flex items-start gap-1.5 text-[11px] text-slate-300">
                    <CheckCircle2 size={11} className="mt-0.5 shrink-0 text-teal-400" />{c}
                  </li>
                ))}
                {x.cannot.map((c) => (
                  <li key={c} className="flex items-start gap-1.5 text-[11px] text-slate-500">
                    <X size={11} className="mt-0.5 shrink-0 text-rose-500" />{c}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <Note>
          The community role deny list matters more than the allow list. Publishing unverified artifact locations
          tied to a named operator is a defamation exposure, and it is also the fastest way to lose operator
          customers. Community views should show verified plumes and aggregated trend only.
        </Note>
      </Panel>

      <Panel title="Pipeline configuration" req={REQ.autoDetect} sub="Values here change what appears on every other screen">
        <div className="grid gap-3 md:grid-cols-2">
          {[
            ["Source imagery", "Copernicus Sentinel-2 L2A, bands B11 and B12", REQ.ingest],
            ["Rerun cadence", "Daily, 04:00 UTC", REQ.autoDetect],
            ["Cloud cover ceiling", "20%, scenes above are rejected and logged", REQ.cloudFilter],
            ["Upwind filter", "Hotspots upwind of the facility centroid are discarded", REQ.cloudFilter],
            ["Anomaly method", "Isolation Forest on spectral signature", REQ.anomaly],
            ["Clustering", "DBSCAN, epsilon and min samples configurable", REQ.anomaly],
            ["Attribution", "Wind bearing plus 5 km facility box spatial join", REQ.attribution],
            ["Quantification", "Not produced by this pipeline", REQ.quantify],
          ].map(([k, v, r]) => (
            <div key={k} className="rounded border border-slate-800 bg-slate-800/30 px-3 py-2">
              <div className="text-[10px] uppercase tracking-wider text-slate-500">{k}<Req id={r} /></div>
              <div className={"text-[11px] " + (k === "Quantification" ? "text-amber-300" : "text-slate-200")}>{v}</div>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}

/* ============================================================
   BUILD NOTES
   ============================================================ */
function BuildNotes() {
  const oversights = [
    { t: "The requirements promise quantification the pipeline cannot deliver", b: "REQ-001.22 asks for emissions against legal limits and REQ-001.23 asks for self reported against satellite verified, but REQ-010 states the pipeline cannot quantify. Legal limits are expressed in tonnes and concentrations. An artifact count cannot be compared to them. Either the verified tier supplies the number, or those two requirements are rewritten as trend and corroboration rather than comparison." },
    { t: "Risk score means two different things in the same document", b: "REQ-001.24 defines risk score as the likelihood an artifact is really methane. REQ-016 and the operator panel define it as compliance risk. These are unrelated scales and users will conflate them. Rename one. Detection likelihood and compliance exposure should never share a colour ramp." },
    { t: "The clock does not start at detection", b: "Nothing in the matrix models the notification event, yet the regulation triggers on notification, not detection. Two timestamps, two owners, and the gap between them is where operators get caught. Add notification as a first class entity." },
    { t: "Cloud rejection creates blind windows that nobody is told about", b: "REQ-007 rejects scenes above 20% cloud. In practice that removes a large share of passes, especially in winter. Absence of detection will be read as absence of emissions unless coverage gaps are surfaced as alerts. This is the most likely way the product misleads a good faith user." },
    { t: "Wind based attribution will be disputed and there is no dispute path", b: "REQ-012 turns a hotspot into a named operator using wind direction. In dense areas with a landfill beside a dairy beside a pipeline, that call will be contested. The matrix has no disputed state, no alternative source panel, and no operator rebuttal workflow. Design the disagreement before the model." },
    { t: "Community features carry the highest liability and the least specification", b: "Exposure duration, vulnerable populations, and emergency response guidance are single line requirements. Publishing an exposure estimate near a school based on a single wind bearing and an unquantified artifact is the highest risk thing in this product. Gate all community outputs on the verified tier." },
    { t: "Federal thresholds are a moving target", b: "REQ-019 assumes stable EPA limits. Through 2025 and 2026 the waste emissions charge was pushed to 2034, super emitter deadlines were extended, and the endangerment finding was repealed. Hardcoding EPA numbers guarantees rework. Version the rules registry by effective date." },
    { t: "Air districts are absent from the role model", b: "Twenty two California air districts implement the landfill rule under MOUs with CARB, and South Coast has already raised capacity concerns. They are neither regulator nor operator in the current role list, yet they are the day to day enforcer. Add them as a role." },
    { t: "Closed and inactive sites still carry obligations", b: "The amended landfill rule reaches active, inactive, and closed landfills. Facility records cannot assume staff on site or a monitored inbox. Notification delivery and acknowledgment need a fallback path." },
    { t: "Business days against calendar days", b: "Agency notification windows run in business days, operator response windows run in calendar days. This needs a holiday calendar table and an explicit definition of receipt. A one day error is a compliance failure the product caused." },
    { t: "Data licensing limits what can be redistributed", b: "Carbon Mapper and commercial aerial data carry redistribution terms that differ from Sentinel-2 open data. The product cannot assume a purchased raster can be embedded in a packet shared with a third party. Tag every detection with its licence at ingest." },
  ];

  const edge = [
    { t: "Own the clock, not the camera", b: "Detection is commoditising and consolidating, with Kayrros acquired in March 2026 and Insight M in February 2026. Sensors get cheaper and more numerous. The scarce asset is the defensible record of what an obligated party did after they were told." },
    { t: "Be the only honest reader of your own data", b: "Publishing the artifact against verified distinction, coverage gaps, and rejected scenes is unusual and it is exactly what an agency technical reviewer looks for. Most vendors present a single confident number. Presenting the uncertainty correctly wins the review that decides procurement." },
    { t: "Free screening tier feeding a paid workflow tier", b: "Sentinel-2 is open data. The artifact map can be given away to build coverage and pipeline, while the compliance clock, evidence packets, and field workflow are the paid product. No detection vendor can match a free tier because their imagery has marginal cost." },
    { t: "Sensor agnostic by design", b: "Every detection vendor wants their own dashboard. An operator with three data sources cannot run three dashboards against one deadline. The neutral layer that accepts all of them is a position no detection vendor can take without cannibalising itself." },
    { t: "Evidence packets that survive a hearing", b: "Hash chained custody, signed exports, rule version stamping. Most competitors produce a PDF. A verifiable record is a different product and a much higher switching cost." },
    { t: "The rules registry compounds", b: "Versioned, dated, machine readable rule sets covering the oil and gas rule, the amended landfill rule, and air district variations. Once a jurisdiction lives in the registry, every downstream customer inherits it." },
    { t: "Sell the January 1, 2027 date", b: "One hundred eighty eight California municipal solid waste landfills face a fixed date with a new response obligation and no existing workflow tool. Lead every conversation with the calendar, not the technology." },
  ];

  return (
    <div className="space-y-4">
      <Panel title="Architecture" sub="What to build, what to buy, what never to claim">
        <div className="grid gap-2 md:grid-cols-4">
          {[
            { title: "Sources (buy or ingest)", tone: "border-slate-700 bg-slate-800/40", items: ["Sentinel-2 L2A, open", "Carbon Mapper, licensed", "GHGSat, aerial, drone", "Handheld SEM and OGI", "Wind and met data"] },
            { title: "Screening pipeline (built)", tone: "border-amber-800/60 bg-amber-950/20", items: ["Cloud and upwind filtering", "Isolation Forest anomaly", "DBSCAN clustering", "Wind based attribution", "No quantification"] },
            { title: "Compliance core (moat)", tone: "border-teal-800 bg-teal-950/30", items: ["Rules registry, versioned", "Obligation state machine", "Business day calendar", "Corroboration join", "Custody log, append only"] },
            { title: "Surfaces", tone: "border-sky-800 bg-sky-950/30", items: ["Home metrics", "Map and facility inset", "Operators and compliance", "Communities and alerts", "Reports and admin"] },
          ].map((c, i) => (
            <div key={c.title} className="relative">
              <div className={"h-full rounded border p-3 " + c.tone}>
                <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">{c.title}</div>
                <ul className="space-y-1">{c.items.map((it) => <li key={it} className="text-[11px] text-slate-300">{it}</li>)}</ul>
              </div>
              {i < 3 && <ChevronRight size={16} className="absolute -right-2.5 top-1/2 hidden -translate-y-1/2 text-slate-600 md:block" />}
            </div>
          ))}
        </div>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Oversights in the requirements matrix" sub="Gaps between the REQ list, the PRDs, and the regulation as adopted">
          <ol className="space-y-3">
            {oversights.map((o, i) => (
              <li key={i} className="flex gap-3">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded bg-rose-900/50 text-[10px] font-bold text-rose-300">{i + 1}</span>
                <div>
                  <div className="text-[12px] font-semibold text-slate-100">{o.t}</div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">{o.b}</p>
                </div>
              </li>
            ))}
          </ol>
        </Panel>

        <Panel title="Where Big Data Rhino wins" sub="Defensible positions, ranked by durability">
          <ol className="space-y-3">
            {edge.map((o, i) => (
              <li key={i} className="flex gap-3">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded bg-teal-900/60 text-[10px] font-bold text-teal-300">{i + 1}</span>
                <div>
                  <div className="text-[12px] font-semibold text-slate-100">{o.t}</div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">{o.b}</p>
                </div>
              </li>
            ))}
          </ol>
        </Panel>
      </div>

      <Panel title="Core data model" sub="Seven tables carry the product">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11px]">
            <thead>
              <tr className="border-b border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                <th className="pb-2 pr-4 font-medium">Table</th>
                <th className="pb-2 pr-4 font-medium">Key fields</th>
                <th className="pb-2 font-medium">Why it exists</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-slate-300">
              {[
                ["facility", "id, name, operator_id, sector, centroid, monitor_box (5km geom), county, zips, status, district_id", "Obligations attach to a site. The box is the attribution join key."],
                ["artifact", "id, facility_id (nullable), scene_id, captured_at, geom, anomaly_score, cluster_px, likelihood, wind_dir, wind_speed, cloud_pct", "Screening tier. No rate column, by design."],
                ["verified_plume", "id, facility_id, vendor, captured_at, geom, rate_kg_hr, confidence, raster_hash, licence_id", "Enforcement tier. Only this opens an obligation."],
                ["scene_coverage", "id, facility_id, date, usable (bool), reject_reason", "Makes blind windows visible. Absence of data is not absence of emissions."],
                ["obligation", "id, facility_id, verified_plume_id, rule_version_id, stage, stage_entered_at, stage_due_at, state", "The unit of work. Every compliance screen queries this."],
                ["rule_version", "id, jurisdiction, citation, effective_from, effective_to, stages_json", "A packet must cite the rule as it stood on the notice date."],
                ["custody_log", "id, obligation_id, actor, action, occurred_at, payload_hash, prev_hash", "Append only. Makes the export independently verifiable."],
              ].map(([a, b, c]) => (
                <tr key={a}>
                  <td className="py-2 pr-4 font-mono text-teal-300">{a}</td>
                  <td className="py-2 pr-4 font-mono text-[10px] text-slate-400">{b}</td>
                  <td className="py-2 text-slate-400">{c}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Note>
          Note that artifact and verified_plume are separate tables rather than one table with a type column.
          That is deliberate. A shared table invites a shared query, a shared chart, and eventually a summed
          total that means nothing. Separate tables make the wrong join hard to write by accident.
        </Note>
      </Panel>
    </div>
  );
}

/* ============================================================
   SHELL with left control panel  REQ-001
   ============================================================ */
export default function MethaneIntel() {
  const [screen, setScreen] = useState("home");
  const [sector, setSector] = useState("all");
  const [county, setCounty] = useState("All counties");
  const [operator, setOperator] = useState("All operators");
  const [layer, setLayer] = useState("both");
  const [dev, setDev] = useState(true);
  const [reqs, setReqs] = useState(true);
  const [selectedFacility, setSelectedFacility] = useState(null);
  const [tIdx, setTIdx] = useState(SCAN_DATES.length - 1);
  const [win, setWin] = useState(4);
  const [playing, setPlaying] = useState(false);
  const timer = useRef(null);

  useEffect(() => {
    if (!playing) return;
    timer.current = setInterval(() => setTIdx((i) => (i + 1) % SCAN_DATES.length), 700);
    return () => clearInterval(timer.current);
  }, [playing]);

  const facilities = useMemo(
    () => FACILITIES.filter((f) =>
      (sector === "all" || f.sector === sector) &&
      (county === "All counties" || f.county === county) &&
      (operator === "All operators" || f.operator === operator)
    ),
    [sector, county, operator]
  );

  const operatorOptions = useMemo(
    () => ["All operators", ...Array.from(new Set(FACILITIES.filter((f) => sector === "all" || f.sector === sector).map((f) => f.operator))).sort()],
    [sector]
  );

  const dets = useMemo(() => {
    const lo = Math.max(0, tIdx - win + 1);
    const window = SCAN_DATES.slice(lo, tIdx + 1);
    const ids = facilities.map((f) => f.id);
    return DETECTIONS.filter((x) => ids.includes(x.facilityId) && window.includes(x.date));
  }, [facilities, tIdx, win]);

  const NAV = [
    { id: "home", label: "Home", icon: Home, req: REQ.home },
    { id: "map", label: "Methane Map", icon: MapIcon, req: REQ.map },
    { id: "operators", label: "Operators", icon: Building2, req: REQ.operators },
    { id: "compliance", label: "Compliance", icon: ShieldCheck, req: REQ.compliance },
    { id: "communities", label: "Communities", icon: Users, req: REQ.communities },
    { id: "alerts", label: "Alerts", icon: Bell, req: REQ.alerts },
    { id: "reports", label: "Reports", icon: FileText, req: REQ.reports },
    { id: "admin", label: "Admin", icon: Settings, req: REQ.admin },
    { id: "notes", label: "Build notes", icon: Lightbulb },
  ];

  return (
    <Ctx.Provider value={{ dev, reqs }}>
      <div className="min-h-screen bg-slate-950 font-sans text-slate-200">
        <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-950/95 backdrop-blur">
          <div className="flex flex-wrap items-center gap-3 px-4 py-2.5">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded bg-teal-600">
                <ShieldCheck size={16} className="text-white" />
              </div>
              <div>
                <div className="text-[13px] font-bold leading-tight tracking-tight">MethaneIntel</div>
                <div className="text-[9px] uppercase tracking-widest text-teal-500">Compliance workflow layer</div>
              </div>
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-3">
              <span className="rounded bg-amber-500/15 px-2 py-1 text-[10px] uppercase tracking-wider text-amber-400 ring-1 ring-amber-500/30">Sample data</span>
              <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-400">
                <input type="checkbox" checked={reqs} onChange={(e) => setReqs(e.target.checked)} className="h-3.5 w-3.5 accent-violet-500" />
                REQ tags
              </label>
              <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-400">
                <input type="checkbox" checked={dev} onChange={(e) => setDev(e.target.checked)} className="h-3.5 w-3.5 accent-sky-500" />
                Developer notes
              </label>
            </div>
          </div>
        </header>

        <div className="flex">
          {/* LEFT CONTROL PANEL, REQ-001 */}
          <nav className="sticky top-[52px] hidden h-[calc(100vh-52px)] w-60 shrink-0 overflow-y-auto border-r border-slate-800 p-3 md:block">
            <div className="mb-1 text-[9px] font-semibold uppercase tracking-widest text-slate-600">
              Control panel<Req id={REQ.nav} />
            </div>
            <div className="space-y-0.5">
              {NAV.map((n) => {
                const Icon = n.icon;
                return (
                  <button key={n.id} onClick={() => setScreen(n.id)}
                    className={"flex w-full items-center gap-2.5 rounded px-2.5 py-1.5 text-left text-[12px] transition " +
                      (screen === n.id ? "bg-teal-900/60 font-medium text-teal-100 ring-1 ring-teal-800" : "text-slate-400 hover:bg-slate-900 hover:text-slate-200")}>
                    <Icon size={14} />{n.label}
                  </button>
                );
              })}
            </div>

            {/* filters */}
            <div className="mt-4 space-y-3 border-t border-slate-800 pt-3">
              <div>
                <label className="text-[9px] font-semibold uppercase tracking-widest text-slate-600">Sector</label>
                <select value={sector} onChange={(e) => { setSector(e.target.value); setOperator("All operators"); }}
                  className="mt-1 w-full rounded border border-slate-800 bg-slate-900 px-2 py-1.5 text-[11px] text-slate-200">
                  {SECTORS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                </select>
              </div>
              <div>
                <label className="text-[9px] font-semibold uppercase tracking-widest text-slate-600">County<Req id={REQ.affectedZips} /></label>
                <select value={county} onChange={(e) => setCounty(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-800 bg-slate-900 px-2 py-1.5 text-[11px] text-slate-200">
                  {COUNTIES.map((c) => <option key={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="text-[9px] font-semibold uppercase tracking-widest text-slate-600">Operator<Req id={REQ.operators} /></label>
                <select value={operator} onChange={(e) => setOperator(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-800 bg-slate-900 px-2 py-1.5 text-[11px] text-slate-200">
                  {operatorOptions.map((o) => <option key={o}>{o}</option>)}
                </select>
              </div>

              <div>
                <label className="flex items-center gap-1 text-[9px] font-semibold uppercase tracking-widest text-slate-600">
                  <Layers size={10} />Layers<Req id={REQ.selfVsSat} />
                </label>
                <div className="mt-1 grid grid-cols-3 gap-1">
                  {[["sentinel", "Artifact"], ["carbonmapper", "Verified"], ["both", "Both"]].map(([k, l]) => (
                    <button key={k} onClick={() => setLayer(k)}
                      className={"rounded px-1 py-1 text-[10px] transition " + (layer === k ? "bg-teal-700 text-white" : "bg-slate-900 text-slate-400 hover:bg-slate-800")}>
                      {l}
                    </button>
                  ))}
                </div>
              </div>

              {/* time slider REQ-001.14 */}
              <div>
                <label className="flex items-center justify-between text-[9px] font-semibold uppercase tracking-widest text-slate-600">
                  <span>Timeline<Req id={REQ.timeSlider} /></span>
                  <button onClick={() => setPlaying((p) => !p)} className="rounded bg-slate-800 p-1 text-slate-300 hover:bg-slate-700">
                    {playing ? <Pause size={10} /> : <Play size={10} />}
                  </button>
                </label>
                <input type="range" min={0} max={SCAN_DATES.length - 1} value={tIdx}
                  onChange={(e) => { setPlaying(false); setTIdx(+e.target.value); }}
                  className="mt-1.5 w-full accent-teal-500" />
                <div className="flex justify-between font-mono text-[9px] text-slate-500">
                  <span>{SCAN_DATES[0]}</span><span className="text-teal-400">{SCAN_DATES[tIdx]}</span>
                </div>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <span className="text-[9px] text-slate-600">Trail</span>
                  {[1, 2, 4, 8].map((w) => (
                    <button key={w} onClick={() => setWin(w)}
                      className={"rounded px-1.5 py-0.5 text-[9px] " + (win === w ? "bg-slate-700 text-slate-100" : "bg-slate-900 text-slate-500 hover:bg-slate-800")}>
                      {w * 5}d
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded border border-slate-800 bg-slate-900/50 p-2.5">
                <div className="flex items-center gap-1 text-[9px] font-semibold uppercase tracking-widest text-slate-600">
                  <Cloud size={10} />Coverage<Req id={REQ.cloudFilter} />
                </div>
                <div className="mt-1 text-[10px] text-slate-400">
                  {dets.filter((x) => x.layer === "skipped").length} scenes rejected in window, cloud over 20%.
                </div>
              </div>
            </div>

            <div className="mt-4 rounded border border-slate-800 bg-slate-900/50 p-3">
              <div className="text-[9px] font-semibold uppercase tracking-widest text-slate-600">Regulatory horizon</div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-amber-400">
                {daysBetween(NOW, new Date("2027-01-01T00:00:00"))}
              </div>
              <p className="text-[10px] leading-snug text-slate-400">
                days until the amended CARB Landfill Methane Regulation takes effect, January 1, 2027.
                188 California MSW landfills in scope.
              </p>
            </div>
          </nav>

          {/* mobile nav */}
          <div className="fixed bottom-0 left-0 right-0 z-20 flex overflow-x-auto border-t border-slate-800 bg-slate-950 md:hidden">
            {NAV.map((n) => {
              const Icon = n.icon;
              return (
                <button key={n.id} onClick={() => setScreen(n.id)}
                  className={"flex min-w-[64px] flex-1 flex-col items-center gap-0.5 py-2 text-[8px] " + (screen === n.id ? "text-teal-400" : "text-slate-500")}>
                  <Icon size={15} />{n.label.split(" ")[0]}
                </button>
              );
            })}
          </div>

          <main className="min-w-0 flex-1 p-4 pb-20 md:pb-4">
            {screen === "home" && <HomeScreen facilities={facilities} dets={dets} setScreen={setScreen} />}
            {screen === "map" && <MethaneMap facilities={facilities} dets={dets} layer={layer} selectedFacility={selectedFacility} setSelectedFacility={setSelectedFacility} />}
            {screen === "operators" && <Operators facilities={facilities} dets={dets} />}
            {screen === "compliance" && <Compliance facilities={facilities} />}
            {screen === "communities" && <Communities facilities={facilities} dets={dets} />}
            {screen === "alerts" && <Alerts facilities={facilities} dets={dets} />}
            {screen === "reports" && <Reports facilities={facilities} />}
            {screen === "admin" && <Admin />}
            {screen === "notes" && <BuildNotes />}

            <footer className="mt-8 border-t border-slate-800 pt-3 text-[10px] leading-relaxed text-slate-600">
              MethaneIntel prototype, Big Data Rhino. Facility names, operators, and detections are synthetic sample
              data for design purposes and do not represent real compliance status. Sentinel-2 outputs are artifact
              clusters and carry no emission rate, per REQ-010. Regulatory stage timings are modelled on 17 CCR
              95669.1 (in force) and the CARB Landfill Methane Regulation amendments (effective January 1, 2027).
              Confirm final adopted language against the CARB rulemaking file before implementing deadline logic.
            </footer>
          </main>
        </div>
      </div>
    </Ctx.Provider>
  );
}
