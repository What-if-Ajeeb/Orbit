# Orbit: 44 Tools + 33 Plugins (research-based catalog)

Sources studied: Claude Duet (Anthropic), Hermes Agent (Nous Research), n8n core nodes, ChatGPT apps, Grok / xAI tools.
Checked against the Orbit repo: `AGENTS.md` (Footprint Ladder + tool checklist), `src/lib/plugins/types.ts`, existing tools, skills and native plugins.

## 1. What the sources teach

| Source | What Orbit should learn from it |
|---|---|
| Claude Duet | Proactive agent: morning/evening brief, monitors apps, background tasks, Tasks tab for items needing input. Approval before sending, paying, signing, deleting. Hard limits: no trading, no moving money. Classifier against prompt injection and data leaks. Memory review. (No public API/SDK: design inspiration only.) |
| Hermes Agent | Tools grouped in toolsets (Orbit already copies this in `hermes/toolsets.ts`). Useful tools: web, file read/search/patch, execute_code, delegate_task, clarify, cronjob, vision/image/TTS, memory, session_search, MCP, plugins. |
| n8n core nodes | The best "utility belt": HTTP Request, Code, Edit Fields, Summarize, Aggregate, Sort, Limit, Remove Duplicates, Compare Datasets, Date & Time, Crypto, Compression, Convert/Extract File, HTML/XML/Markdown, Wait, Schedule, RSS. |
| ChatGPT apps | App permissions: "Important actions" default = read automatically, ask before anything with outside effect. Interactive results, deep research with citations, many app partners. |
| Grok / xAI | Built-in tools: web_search, x_search, code_execution, view_image, image generation, file/collections search, MCP, function calling. Citations on results. |

## 2. Orbit rules this catalog follows

- **Footprint Ladder** (AGENTS.md): skill first, plugin tool second, built-in tool last. Of 44 items: 9 skills, 6 built-ins, 29 plugin tools.
- **Built-in tools** need the full checklist: `tools.ts` registration, `DEFAULT_ALLOWED_TOOLS` or `INTENTIONALLY_NOT_DEFAULT`, rule in `policy.ts` (+ classifier/catalog), `TOOLSET_RULES`, test against a real DB.
- **Default allowed** only for local, read-only, no-network tools. Everything else is opt-in.
- **Approval always**: send message/email/post, anything with payment, signing, deleting, sharing outside the device.
- **Hard limits (never)**: trade securities, move money between accounts, make purchases from Orbit (hand off to the app).
- **Read automatic, writes ask** ("Important actions" model). Credentials only through `credentials.request`; never in prompts or logs.
- **Quiet UI**: background work stays silent; the user sees only Needs input / Ready / Couldn't finish.
- **No code execution (decision):** no tool, skill or plugin may run code. No eval/Function, no shell, no Python/JS interpreter tool, no script-based plugins (only declarative or reviewed native plugins), and MCP tools that expose shell/code execution are denied by policy. Dashboards and reports are declarative (cards, tables, charts), never scripts.
- Existing tools are NOT repeated here (tasks, calendar, artifacts, Gmail, Drive, Slack list, memory, web search, channels, file trash/restore/undo, plugin discover/request, agent_action_propose).

Legend. Impl: S = skill, P = plugin tool, B = built-in. Risk: R = read-only local, N = network/credentials, W = writes local data, A = asks first (external effect). Default: allow / opt-in.

## 3. The 44 tools

### Proactive and planning (6)
| # | Tool | What it does | Inspired by | Impl | Home | Risk | Default |
|---|---|---|---|---|---|---|---|
| T01 | morning_brief | Daily brief from calendar, tasks, mail, channels; one local notification | Duet, Hermes cronjob | S | P08 | R | opt-in |
| T02 | evening_report | End-of-day: what got done, what waits on you | Duet | S | P08 | R | opt-in |
| T03 | inbox_triage | Find unanswered mail, rank by urgency, draft replies (never sends) | Duet | S | P09 | R/W | opt-in |
| T04 | followup_tracker | Track sent mail awaiting reply and nudge | Duet | S | P09 | W | opt-in |
| T05 | meeting_prep | 2-minute prep before each meeting | Duet | S | P08 | R | opt-in |
| T06 | find_free_slots | Propose meeting times from the calendar | Duet, Calendly | P | P07 | R | allow |

### Safety and approvals (3)
| # | Tool | What it does | Inspired by | Impl | Home | Risk | Default |
|---|---|---|---|---|---|---|---|
| T07 | untrusted_content_check | Scan mail/web text for hidden instructions before acting on it | Duet injection defenses | B | core | R | allow |
| T08 | outbound_hold | Hold any outgoing message N seconds with Undo | Duet, ChatGPT | B | core | A | allow |
| T09 | sensitive_check | Detect secrets/PII/payment data in outgoing text; mask or block | Duet leak classifier | B | core | R | allow |

### Web and research (6)
| # | Tool | What it does | Inspired by | Impl | Home | Risk | Default |
|---|---|---|---|---|---|---|---|
| T10 | web_fetch | Read a URL as clean text with its source link | Grok, Hermes | P | P02 | N | opt-in |
| T11 | deep_research | Multi-step search and synthesis with citations into an artifact | ChatGPT, Grok | S | P02 | N | opt-in |
| T12 | social_search | Search X posts/threads with the user's own key | Grok x_search, Hermes | P | P10 | N | opt-in |
| T13 | news_digest | RSS/news digest for chosen topics | n8n RSS Read | P | P02 | N | opt-in |
| T14 | source_verify | Cross-check a claim against 2+ sources | Grok citations | S | P02 | N | opt-in |
| T15 | page_monitor | Watch a URL and alert on change | n8n Schedule+HTTP+Compare | P | P02 | N | opt-in |

### Data and flow utilities (10)
| # | Tool | What it does | Inspired by | Impl | Home | Risk | Default |
|---|---|---|---|---|---|---|---|
| T16 | http_request | GET/POST to any API; domain allowlist; ask for non-GET | n8n HTTP Request, Grok function calling | P | P03 | N/A | opt-in |
| T17 | json_transform | Pick, rename, filter, reshape JSON | n8n Code / Edit Fields | P | P01 | R | allow |
| T18 | table_summarize | Group, sum, sort, top-N on CSV/JSON | n8n Summarize/Aggregate/Sort/Limit | P | P01 | R | allow |
| T19 | dedupe_compare | Remove duplicates; diff two lists | n8n Remove Duplicates / Compare Datasets | P | P01 | R | allow |
| T20 | date_time_math | Date arithmetic, time zones, durations | n8n Date & Time | P | P01 | R | allow |
| T21 | text_extract | Extract text, links, tables from HTML/XML/Markdown | n8n HTML/XML/Markdown | P | P01 | R | allow |
| T22 | file_convert | CSV/XLSX/JSON/text to and from files | n8n Convert/Extract File | P | P04 | W | opt-in |
| T23 | file_zip | Zip/unzip files in the sandbox | n8n Compression | P | P04 | W | opt-in |
| T24 | hash_encode | Hash, HMAC, UUID, base64 | n8n Crypto | P | P01 | R | allow |
| T25 | task_wait | Pause a task until a time, event or approval, then resume | n8n Wait | B | core | W | allow |

### Files and device (8)
| # | Tool | What it does | Inspired by | Impl | Home | Risk | Default |
|---|---|---|---|---|---|---|---|
| T26 | file_search | Search text/files in the sandbox and picked folders | Hermes search_files | P | P04 | R | opt-in |
| T27 | file_patch | Edit a text file with a diff preview and undo | Hermes patch/write_file | P | P04 | A | opt-in |
| T28 | calculate | Exact math, percentages, unit conversion and formulas via a safe expression parser (no eval, no code run) | Grok/Hermes code-execution use case, done safely | P | P01 | R | allow |
| T29 | image_describe | Describe/analyze a photo or screenshot | Hermes vision, Grok view_image | P | P05 | R | opt-in |
| T30 | image_generate | Create/edit images via the user's provider | Hermes, Grok, ChatGPT Canva | P | P05 | N | opt-in |
| T31 | voice_transcribe | Turn a voice note/audio file into text | Hermes, Duet voice tasks | P | P05 | R | opt-in |
| T32 | ocr_scan | Read text from camera/photo (receipts, cards, whiteboards) | Hermes vision | P | P05 | R | opt-in |
| T33 | location_context | Coarse current place for local answers | ChatGPT local apps | P | P13 | R | opt-in |

### Orchestration (5)
| # | Tool | What it does | Inspired by | Impl | Home | Risk | Default |
|---|---|---|---|---|---|---|---|
| T34 | delegate_task | Spawn a sub-agent with limited tools; return a summary | Hermes delegate_task | B | core | W | opt-in |
| T35 | ask_user | Structured question with options, shown as a Needs input card | Hermes clarify, Duet approvals | B | core | R | allow |
| T36 | recurring_job | Create/pause/resume/remove recurring agent jobs | Hermes cronjob, Duet | P | P07 | W | opt-in |
| T37 | watch_create | "Tell me when X" rule on mail/calendar/tasks, checked in background | Duet monitoring | P | P07 | W | opt-in |
| T38 | memory_edit | Review, edit, delete saved memories | Duet memory review, Hermes | P | P15 | W | opt-in |

### Business and make (6)
| # | Tool | What it does | Inspired by | Impl | Home | Risk | Default |
|---|---|---|---|---|---|---|---|
| T39 | contacts_lookup | Find a person or company in contacts | Duet CRM, ChatGPT | P | P11 | R | opt-in |
| T40 | expense_log | Capture an expense (from OCR) into a local ledger; export CSV | Duet QuickBooks/Gusto | P | P12 | W | opt-in |
| T41 | invoice_status | Unpaid invoices from Stripe/QuickBooks (read-only) | Duet | S | P27, P28 | N | opt-in |
| T42 | artifact_export | Export an artifact to PDF/MD/CSV and share | Duet deliverables, ChatGPT | P | P14 | A | opt-in |
| T43 | chart_make | Chart image from a table | Grok code interpreter, Duet dashboards | P | P14 | R | allow |
| T44 | make_dashboard | Build a declarative dashboard artifact (cards, tables, charts; no scripts) from connected data | Duet dashboards | S | P14 | W | opt-in |

(Note on T16 risk: N plus A for non-GET.)

## 4. The 33 plugins

### 14 bundle plugins (host the tools above)
| # | Plugin id | Name | Category | Hosts | Permissions | Inspired by |
|---|---|---|---|---|---|---|
| P01 | orbit.data-toolkit | Data Toolkit | tool | T17-T21, T24, T28 | none (pure) | n8n core nodes |
| P02 | orbit.web-research | Web Research | tool | T10, T11, T13, T14, T15 | network.access, background.execute | Grok, ChatGPT, n8n |
| P03 | orbit.http | HTTP Connector | integration | T16 | network.access, credentials.request | n8n HTTP Request |
| P04 | orbit.files-toolkit | Files Toolkit | tool | T22, T23, T26, T27 | files.read, files.write | Hermes, n8n |
| P05 | orbit.vision-voice | Vision and Voice | ai | T29-T32 | camera.access, microphone.access, files.read, ai.invoke | Hermes, Grok |
| P07 | orbit.scheduler-plus | Scheduler Plus | automation | T06, T36, T37 | calendar.read, background.execute, notifications.send | Duet, Hermes, n8n |
| P08 | orbit.briefings | Briefings | automation | T01, T02, T05 | calendar.read, background.execute, notifications.send | Duet |
| P09 | orbit.mail-assistant | Mail Assistant | automation | T03, T04 | credentials.request, background.execute | Duet |
| P10 | orbit.social-x | X Search | integration | T12 | network.access, credentials.request | Grok, Hermes |
| P11 | orbit.contacts | Contacts | tool | T39 | contacts.read | Duet, ChatGPT |
| P12 | orbit.expenses | Expenses | tool | T40 | storage.write, files.write | Duet |
| P13 | orbit.location | Location Context | tool | T33 | location.access | ChatGPT |
| P14 | orbit.reports | Reports and Dashboards | ui | T42, T43, T44 | files.write, ui.contribute | Duet, Grok |
| P15 | orbit.memory-review | Memory Review | ui | T38 | ui.contribute, storage.read | Duet |

### 19 integration plugins (MCP/connector-backed; their tools appear at runtime, not counted in the 44)
| # | Plugin id | Service | Inspired by | Scope for v1 |
|---|---|---|---|---|
| P06 | orbit.int.airtable | Airtable (replaces the removed Code Runner slot) | n8n | tables read, add record (ask) |
| P16 | orbit.int.notion | Notion | n8n, Hermes MCP | search, read, create page (ask) |
| P17 | orbit.int.github | GitHub | n8n, Hermes MCP | issues/PRs read, create issue (ask) |
| P18 | orbit.int.google-sheets | Google Sheets | n8n | read, append row (ask) |
| P19 | orbit.int.outlook | Outlook mail + calendar | n8n, Duet | read, draft, never auto-send |
| P20 | orbit.int.telegram | Telegram | n8n, Hermes gateway | read channel digests, send (ask) |
| P21 | orbit.int.discord | Discord | Hermes Discord tools | read, post (ask) |
| P22 | orbit.int.linear | Linear | Hermes MCP example | issues read, create (ask) |
| P23 | orbit.int.todoist | Todoist | n8n | import/sync tasks |
| P24 | orbit.int.dropbox | Dropbox | n8n | search, read |
| P25 | orbit.int.calendly | Calendly | Duet | availability, scheduling links |
| P26 | orbit.int.hubspot | HubSpot | Duet | contacts/deals read |
| P27 | orbit.int.quickbooks | QuickBooks | Duet | invoices read-only |
| P28 | orbit.int.stripe | Stripe | Duet | invoices/payments status read-only, no payments |
| P29 | orbit.int.docusign | DocuSign | Duet | envelope status; signing always by the user |
| P30 | orbit.int.shopify | Shopify | Duet | orders/inventory read |
| P31 | orbit.int.spotify | Spotify | ChatGPT apps | search, create playlist (ask) |
| P32 | orbit.int.home-assistant | Home Assistant | Hermes | read states; actions ask |
| P33 | orbit.int.travel | Booking / Expedia style search | ChatGPT apps | search and itinerary only; booking hands off to the app |

## 5. Build waves (small PRs, never one giant PR)

1. **Foundation (built-ins):** T07, T08, T09, T25, T35 with the full checklist and real-DB tests.
2. **Utility belt:** P01 Data Toolkit, P02 Web Research, P08 Briefings.
3. **Device:** P04 Files, P05 Vision and Voice, P13 Location.
4. **Automation:** P07 Scheduler Plus, P09 Mail Assistant, P15 Memory Review, P14 Reports, P11 Contacts, P12 Expenses, P03 HTTP, P10 X Search, T34 delegate_task.
5. **Productivity integrations:** P06, P16-P24.
6. **Business and life integrations:** P25-P33.
Max about 5 tools or 3 plugins per PR.

## 6. Legal and quality cautions

- Claude Duet has no public API/SDK; ChatGPT and Grok are products/APIs. Use them for ideas and behavior, not code or branding. Use Orbit's own names and copy.
- n8n is source-available (fair-code license) and Hermes Agent has its own license: reimplement behavior from the public docs; do not copy their code without checking the license.
- Third-party MCP servers: prefer official ones, check license and permissions, run only after the plugin permission dialog.
- Hermes `execute_code` and Grok `code_execution` were studied but deliberately NOT adopted. Existing Orbit sandbox/code plugins are not removed by this catalog; audit them and report, do not change without approval.
- Verify every tool name against `listAgentTools()` before creating it (some Hermes-style names such as search_files or sandbox reads may already exist in Orbit).
