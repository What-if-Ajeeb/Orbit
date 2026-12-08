import type { ArtifactType } from '@/engine/artifacts/index';

/**
 * Starter deliverables shown in Make. A template is only a starting point:
 * creating one writes a normal versioned artifact, so every later edit keeps
 * the same history, export and approval rules as anything the agent makes.
 */
export type MakeTemplate = {
  id: string;
  title: string;
  description: string;
  type: ArtifactType;
  language?: string | null;
  /** Ionicons glyph name; kept as a string so this module stays UI-free. */
  icon: string;
  buildTitle: (date: Date) => string;
  buildContent: (date: Date) => string;
};

function longDate(date: Date): string {
  return date.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

function isoDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${date.getFullYear()}-${month}-${day}`;
}

function monthLabel(date: Date, offset: number): string {
  const next = new Date(date.getFullYear(), date.getMonth() + offset, 1);

  return next.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

const dailyPlan = (date: Date): string => `# Daily plan — ${longDate(date)}

## Top three

- [ ] The one thing that must happen today
- [ ] The next most important outcome
- [ ] A quick win that clears the way

## Schedule

| Time | Focus | Notes |
| --- | --- | --- |
| 09:00 | Deep work | Protect this block |
| 12:00 | Messages and admin | Batch replies |
| 15:00 | Follow-ups | Close open loops |

## Waiting on others

- [ ] Person — item — follow up on ${longDate(date)}

## Notes

Add decisions, blockers and anything to carry into tomorrow.
`;

const emailTriage = (date: Date): string => `# Email triage — ${isoDate(date)}

## Reply today

| From | Subject | Next action |
| --- | --- | --- |
|  |  |  |
|  |  |  |

## Waiting on someone else

| From | Subject | Waiting since | Chase on |
| --- | --- | --- | --- |
|  |  |  |  |

## Read later

- [ ] Newsletter or report — why it matters

## Archive or unsubscribe

- [ ] Sender — reason

## Draft replies

> Keep drafts short. State the decision, the owner and the next date.
`;

const researchBrief = (date: Date): string => `# Research brief — ${isoDate(date)}

## Question

What decision is this brief meant to support?

## Executive summary

Three sentences at most.

## Key findings

1. **Finding** — what the evidence shows.
2. **Finding** — where the evidence is strong or thin.
3. **Finding** — what changes if this is wrong.

## Evidence

- [Source](https://example.com) — what it supports, and how current it is.
- [Source](https://example.com) — conflicting view or caveat.

## Open questions

- [ ] What is still unknown?
- [ ] Who can answer it?

## Recommended next step

One action, one owner, one date.
`;

const slideDeck = (date: Date): string => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Deck — ${isoDate(date)}</title>
<style>
  :root { color-scheme: light; --ink: #1f1c18; --muted: #6b6258; --paper: #faf7f0; --accent: #c65f3c; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #e9e3d8; color: var(--ink); font-family: Inter, system-ui, sans-serif; }
  .deck { display: grid; gap: 24px; padding: 24px; max-width: 1100px; margin: 0 auto; }
  .slide { aspect-ratio: 16 / 9; background: var(--paper); border-radius: 18px; padding: 6%; display: flex; flex-direction: column; justify-content: center; box-shadow: 0 18px 50px rgba(31, 28, 24, 0.12); }
  .kicker { color: var(--accent); font-size: 0.8rem; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; margin: 0 0 1rem; }
  h1 { font-size: clamp(2rem, 5vw, 4rem); line-height: 1.05; margin: 0; }
  h2 { font-size: clamp(1.5rem, 3.4vw, 2.6rem); margin: 0 0 1.4rem; }
  ul { margin: 0; padding-left: 1.2em; font-size: clamp(1rem, 1.8vw, 1.4rem); line-height: 1.6; }
  li { margin-bottom: 0.6rem; }
  .notes { margin-top: auto; color: var(--muted); font-size: 0.85rem; border-top: 1px solid #ddd4c6; padding-top: 0.8rem; }
  .big { font-size: clamp(2.6rem, 7vw, 5rem); color: var(--accent); font-weight: 700; margin: 0 0 0.5rem; }
  @media print { body { background: #fff; } .deck { padding: 0; gap: 0; } .slide { box-shadow: none; border-radius: 0; page-break-after: always; } }
</style>
</head>
<body>
<main class="deck">
  <section class="slide">
    <p class="kicker">Prepared ${longDate(date)}</p>
    <h1>Deck title</h1>
    <p class="notes">Speaker notes: say who this is for and the decision you want.</p>
  </section>
  <section class="slide">
    <p class="kicker">The problem</p>
    <h2>What is happening now</h2>
    <ul>
      <li>One clear observation, with a number.</li>
      <li>Who feels the pain, and when.</li>
      <li>Why the current workaround is not enough.</li>
    </ul>
    <p class="notes">Speaker notes: keep this to 60 seconds.</p>
  </section>
  <section class="slide">
    <p class="kicker">The idea</p>
    <h2>What we should do instead</h2>
    <ul>
      <li>The change in one sentence.</li>
      <li>What stays the same.</li>
      <li>What becomes possible.</li>
    </ul>
    <p class="notes">Speaker notes: define the idea before the plan.</p>
  </section>
  <section class="slide">
    <p class="kicker">Evidence</p>
    <p class="big">42%</p>
    <h2>Replace this with the signal that matters</h2>
    <ul>
      <li>Source and date.</li>
      <li>How the number was measured.</li>
      <li>The caveat a skeptic will raise.</li>
    </ul>
    <p class="notes">Speaker notes: cite the source out loud.</p>
  </section>
  <section class="slide">
    <p class="kicker">Plan</p>
    <h2>Three steps, one owner each</h2>
    <ul>
      <li>Now — the reversible first step.</li>
      <li>Next — what unlocks after that.</li>
      <li>Later — what we deliberately postpone.</li>
    </ul>
    <p class="notes">Speaker notes: name the owner and the review date.</p>
  </section>
  <section class="slide">
    <p class="kicker">Decision</p>
    <h1>What we need from you</h1>
    <ul>
      <li>The exact approval requested.</li>
      <li>The cost of waiting.</li>
      <li>The date this becomes urgent.</li>
    </ul>
    <p class="notes">Speaker notes: end on the ask, not on questions.</p>
  </section>
</main>
</body>
</html>
`;

const financialModel = (date: Date): string => `# Financial model — ${isoDate(date)}

## Assumptions

| Input | Value | Basis |
| --- | --- | --- |
| Starting customers | 0 | Replace with your number |
| Monthly growth | 8% | Source or benchmark |
| Price per customer | $29 | Current plan |
| Gross margin | 78% | Last quarter |
| Monthly churn | 2.5% | Last quarter |

## Six-month projection

| Month | Customers | MRR | Gross profit | Operating cost | Net |
| --- | --- | --- | --- | --- | --- |
| ${monthLabel(date, 0)} |  |  |  |  |  |
| ${monthLabel(date, 1)} |  |  |  |  |  |
| ${monthLabel(date, 2)} |  |  |  |  |  |
| ${monthLabel(date, 3)} |  |  |  |  |  |
| ${monthLabel(date, 4)} |  |  |  |  |  |
| ${monthLabel(date, 5)} |  |  |  |  |  |

## Scenarios

| Scenario | Change | Result |
| --- | --- | --- |
| Base | Plan as written |  |
| Downside | Growth halves |  |
| Upside | Churn improves by 1 point |  |

## Decision this model supports

Write the decision, the threshold that changes it, and who owns the call.
`;

const whiteboard = (date: Date): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 700" width="1000" height="700" role="img" aria-label="Whiteboard — ${isoDate(date)}">
  <defs>
    <filter id="shadow" x="-10%" y="-10%" width="120%" height="120%">
      <feDropShadow dx="0" dy="6" stdDeviation="8" flood-color="#1f1c18" flood-opacity="0.12"/>
    </filter>
    <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M 0 0 L 10 5 L 0 10 z" fill="#8a7f72"/>
    </marker>
  </defs>
  <rect width="1000" height="700" fill="#f7f3ea"/>
  <text x="48" y="64" font-family="Inter, system-ui, sans-serif" font-size="15" font-weight="700" letter-spacing="2" fill="#c65f3c">WHITEBOARD · ${isoDate(date)}</text>
  <text x="48" y="112" font-family="Georgia, serif" font-size="34" font-weight="700" fill="#1f1c18">What are we deciding?</text>

  <g filter="url(#shadow)">
    <rect x="48" y="160" width="270" height="190" rx="14" fill="#f5d98b"/>
    <text x="72" y="204" font-family="Inter, system-ui, sans-serif" font-size="18" font-weight="700" fill="#3b3328">Now</text>
    <text x="72" y="238" font-family="Inter, system-ui, sans-serif" font-size="15" fill="#4d4335">The reversible first step.</text>
    <text x="72" y="266" font-family="Inter, system-ui, sans-serif" font-size="15" fill="#4d4335">Owner:</text>
    <text x="72" y="294" font-family="Inter, system-ui, sans-serif" font-size="15" fill="#4d4335">Date:</text>
  </g>

  <g filter="url(#shadow)">
    <rect x="365" y="160" width="270" height="190" rx="14" fill="#b9d8c2"/>
    <text x="389" y="204" font-family="Inter, system-ui, sans-serif" font-size="18" font-weight="700" fill="#23392b">Next</text>
    <text x="389" y="238" font-family="Inter, system-ui, sans-serif" font-size="15" fill="#2f4a39">What this unlocks.</text>
    <text x="389" y="266" font-family="Inter, system-ui, sans-serif" font-size="15" fill="#2f4a39">Owner:</text>
    <text x="389" y="294" font-family="Inter, system-ui, sans-serif" font-size="15" fill="#2f4a39">Date:</text>
  </g>

  <g filter="url(#shadow)">
    <rect x="682" y="160" width="270" height="190" rx="14" fill="#bcd3ef"/>
    <text x="706" y="204" font-family="Inter, system-ui, sans-serif" font-size="18" font-weight="700" fill="#1f3349">Later</text>
    <text x="706" y="238" font-family="Inter, system-ui, sans-serif" font-size="15" fill="#2c4259">Deliberately postponed.</text>
    <text x="706" y="266" font-family="Inter, system-ui, sans-serif" font-size="15" fill="#2c4259">Owner:</text>
    <text x="706" y="294" font-family="Inter, system-ui, sans-serif" font-size="15" fill="#2c4259">Date:</text>
  </g>

  <g filter="url(#shadow)">
    <rect x="48" y="420" width="420" height="210" rx="14" fill="#f0c6b8"/>
    <text x="72" y="464" font-family="Inter, system-ui, sans-serif" font-size="18" font-weight="700" fill="#45271f">Open questions</text>
    <text x="72" y="500" font-family="Inter, system-ui, sans-serif" font-size="15" fill="#5a352b">1.</text>
    <text x="72" y="530" font-family="Inter, system-ui, sans-serif" font-size="15" fill="#5a352b">2.</text>
    <text x="72" y="560" font-family="Inter, system-ui, sans-serif" font-size="15" fill="#5a352b">3.</text>
  </g>

  <g filter="url(#shadow)">
    <rect x="500" y="420" width="452" height="210" rx="14" fill="#ddd6f3"/>
    <text x="524" y="464" font-family="Inter, system-ui, sans-serif" font-size="18" font-weight="700" fill="#332a4a">Evidence and constraints</text>
    <text x="524" y="500" font-family="Inter, system-ui, sans-serif" font-size="15" fill="#41365c">- What do we know?</text>
    <text x="524" y="530" font-family="Inter, system-ui, sans-serif" font-size="15" fill="#41365c">- What is fixed?</text>
    <text x="524" y="560" font-family="Inter, system-ui, sans-serif" font-size="15" fill="#41365c">- What would change our mind?</text>
  </g>

  <line x1="318" y1="255" x2="365" y2="255" stroke="#8a7f72" stroke-width="3" marker-end="url(#arrow)"/>
  <line x1="635" y1="255" x2="682" y2="255" stroke="#8a7f72" stroke-width="3" marker-end="url(#arrow)"/>
  <line x1="258" y1="350" x2="258" y2="420" stroke="#8a7f72" stroke-width="3" marker-end="url(#arrow)"/>
</svg>
`;

const dashboard = (date: Date): string => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Dashboard — ${isoDate(date)}</title>
<style>
  :root { color-scheme: light; --ink: #1f1c18; --muted: #6b6258; --paper: #faf7f0; --card: #fffdf8; --accent: #c65f3c; --line: #e2dacd; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--paper); color: var(--ink); font-family: Inter, system-ui, sans-serif; }
  main { max-width: 1040px; margin: 0 auto; padding: 28px 20px 60px; }
  header { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 12px; margin-bottom: 24px; }
  h1 { font-family: Georgia, serif; font-size: clamp(1.8rem, 4vw, 2.6rem); margin: 0; }
  .date { color: var(--muted); font-size: 0.9rem; margin-top: 6px; }
  .filters { display: flex; gap: 8px; flex-wrap: wrap; }
  .filter-input { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
  .filters label { border: 1px solid var(--line); background: var(--card); color: var(--muted); border-radius: 999px; padding: 8px 14px; font-size: 0.85rem; cursor: pointer; }
  #filter-all:checked ~ .filters label[for="filter-all"],
  #filter-open:checked ~ .filters label[for="filter-open"],
  #filter-blocked:checked ~ .filters label[for="filter-blocked"],
  #filter-done:checked ~ .filters label[for="filter-done"] { border-color: var(--accent); background: #f8e9e1; color: var(--accent); font-weight: 700; }
  #filter-open:checked ~ .table-panel tbody tr:not([data-status="open"]),
  #filter-blocked:checked ~ .table-panel tbody tr:not([data-status="blocked"]),
  #filter-done:checked ~ .table-panel tbody tr:not([data-status="done"]) { display: none; }
  .metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 14px; margin-bottom: 22px; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 18px; }
  .label { color: var(--muted); font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.09em; }
  .value { font-size: 2rem; font-weight: 700; margin: 8px 0 4px; }
  .delta { color: #2f7a4f; font-size: 0.85rem; }
  .delta.down { color: #b3472f; }
  .panel { background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 18px; margin-bottom: 18px; }
  .panel h2 { font-size: 1rem; margin: 0 0 16px; }
  .bars { display: flex; align-items: flex-end; gap: 10px; height: 180px; padding-top: 10px; }
  .bar { flex: 1; min-width: 18px; background: linear-gradient(180deg, #d98262, #c65f3c); border-radius: 8px 8px 3px 3px; position: relative; }
  .bar span { position: absolute; bottom: -24px; left: 50%; transform: translateX(-50%); color: var(--muted); font-size: 0.72rem; white-space: nowrap; }
  table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
  th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid var(--line); }
  th { color: var(--muted); font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.08em; }
  .note { color: var(--muted); font-size: 0.8rem; margin-top: 22px; }
</style>
</head>
<body>
<main>
  <input class="filter-input" type="radio" name="work-filter" id="filter-all" checked>
  <input class="filter-input" type="radio" name="work-filter" id="filter-open">
  <input class="filter-input" type="radio" name="work-filter" id="filter-blocked">
  <input class="filter-input" type="radio" name="work-filter" id="filter-done">

  <header>
    <div>
      <h1>Operations dashboard</h1>
      <p class="date">${longDate(date)} · sample data until you connect a source</p>
    </div>
    <div class="filters" role="group" aria-label="Filter work items">
      <label for="filter-all">All</label>
      <label for="filter-open">Open</label>
      <label for="filter-blocked">Blocked</label>
      <label for="filter-done">Done</label>
    </div>
  </header>

  <section class="metrics">
    <div class="card"><p class="label">Open items</p><p class="value">12</p><p class="delta">3 due this week</p></div>
    <div class="card"><p class="label">Cycle time</p><p class="value">2.4d</p><p class="delta down">+0.3d vs last week</p></div>
    <div class="card"><p class="label">Blocked</p><p class="value">2</p><p class="delta down">Needs a decision</p></div>
    <div class="card"><p class="label">Done this week</p><p class="value">18</p><p class="delta">On track</p></div>
  </section>

  <section class="panel">
    <h2>Work completed</h2>
    <div class="bars">
      <div class="bar" style="height: 42%"><span>Mon</span></div>
      <div class="bar" style="height: 64%"><span>Tue</span></div>
      <div class="bar" style="height: 51%"><span>Wed</span></div>
      <div class="bar" style="height: 78%"><span>Thu</span></div>
      <div class="bar" style="height: 68%"><span>Fri</span></div>
      <div class="bar" style="height: 36%"><span>Sat</span></div>
      <div class="bar" style="height: 24%"><span>Sun</span></div>
    </div>
    <div style="height: 24px"></div>
  </section>

  <section class="panel table-panel">
    <h2>Work items</h2>
    <table>
      <thead><tr><th>Item</th><th>Owner</th><th>Status</th><th>Due</th></tr></thead>
      <tbody id="rows">
        <tr data-status="open"><td>Review onboarding copy</td><td>You</td><td>Open</td><td>Today</td></tr>
        <tr data-status="blocked"><td>Approve vendor contract</td><td>Legal</td><td>Blocked</td><td>Tomorrow</td></tr>
        <tr data-status="done"><td>Ship weekly brief</td><td>Orbit</td><td>Done</td><td>Yesterday</td></tr>
        <tr data-status="open"><td>Clean up task queue</td><td>You</td><td>Open</td><td>Friday</td></tr>
        <tr data-status="done"><td>Archive old channels</td><td>You</td><td>Done</td><td>Monday</td></tr>
      </tbody>
    </table>
  </section>

  <p class="note">This starter is a normal HTML artifact. Edit the numbers, rows and bars directly, or ask Orbit to update it in chat. Filters are CSS-only, and the preview has no network access.</p>
</main>
</body>
</html>
`;

export const MAKE_TEMPLATES: readonly MakeTemplate[] = [
  {
    id: 'daily-plan',
    title: 'Daily to-do',
    description: 'Top three, a time-blocked schedule and open loops.',
    type: 'markdown',
    icon: 'sunny-outline',
    buildTitle: (date) => `Daily plan — ${isoDate(date)}`,
    buildContent: dailyPlan,
  },
  {
    id: 'email-triage',
    title: 'Email triage',
    description: 'Reply today, waiting on others, archive, and draft replies.',
    type: 'markdown',
    icon: 'mail-outline',
    buildTitle: (date) => `Email triage — ${isoDate(date)}`,
    buildContent: emailTriage,
  },
  {
    id: 'research-brief',
    title: 'Research brief',
    description: 'Question, findings, evidence and the next decision.',
    type: 'markdown',
    icon: 'library-outline',
    buildTitle: (date) => `Research brief — ${isoDate(date)}`,
    buildContent: researchBrief,
  },
  {
    id: 'slide-deck',
    title: 'Slide deck',
    description: 'A six-slide story with speaker notes and print styles.',
    type: 'html',
    icon: 'easel-outline',
    buildTitle: (date) => `Deck — ${isoDate(date)}`,
    buildContent: slideDeck,
  },
  {
    id: 'financial-model',
    title: 'Financial model',
    description: 'Assumptions, six-month projection and scenarios.',
    type: 'markdown',
    icon: 'calculator-outline',
    buildTitle: (date) => `Financial model — ${isoDate(date)}`,
    buildContent: financialModel,
  },
  {
    id: 'whiteboard',
    title: 'Whiteboard',
    description: 'Now, next, later, open questions and constraints.',
    type: 'svg',
    icon: 'color-palette-outline',
    buildTitle: (date) => `Whiteboard — ${isoDate(date)}`,
    buildContent: whiteboard,
  },
  {
    id: 'dashboard',
    title: 'Dashboard',
    description: 'Metrics, a weekly bar chart and a filterable work table.',
    type: 'html',
    icon: 'grid-outline',
    buildTitle: (date) => `Dashboard — ${isoDate(date)}`,
    buildContent: dashboard,
  },
];

export function getMakeTemplate(id: string): MakeTemplate | null {
  return MAKE_TEMPLATES.find((template) => template.id === id) ?? null;
}
