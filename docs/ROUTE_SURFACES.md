# Route surfaces

## Connection and permission entry points

| Route | Owns | Shown as |
|---|---|---|
| `/onboarding/connect-your-apps` | Hub only. Links to the three owners below. | App connections |
| `/app-connections` | Installed Android apps: allowlist, per-action grants, aliases, dry-run. | Apps on this phone |
| `/connections` | OAuth sign-ins (Google, Slack), MCP servers and connection health. | Google, Slack & MCP |
| `/tool-permissions` | Per-agent tool allowlists and saved grants. | Tool permissions |
| `/permissions` | Pending approvals, active grants, activity and emergency stop. | Agent permissions |
| `/approvals` | The live consent queue (also shown as a dialog). | Tool approvals |

The hub is the only screen that links to all of them. Each destination has one
job and does not repeat another's list.

## Dead wrapper check

Every route under `src/app/(app)` was matched against literal path references
in `src/`. Routes with no literal reference are reachable indirectly and are
kept:

- Tab routes (`(tabs)/chat`, `(tabs)/tasks`, …) are configured by the bottom
  navigation state, not by a path string.
- Dynamic routes (`agents/[agentId]`, `agents/[agentId]/tools`,
  `plugins/[pluginId]`, `channels/[channelId]`, `task/[id]`) are pushed with
  template strings or navigation contributions.
- `/plugin/[pluginId]` is the validated deep link for plugin posts.

No unused wrapper route was found, so none were removed.
