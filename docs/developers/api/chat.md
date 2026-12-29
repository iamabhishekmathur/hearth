# Chat & Sessions

Chat is the primary interface for interacting with the Hearth AI agent. Conversations are organized into sessions, which can be private or shared with the organization. Sessions support real-time collaboration, message attachments, and artifact references.

## Authentication

All endpoints require an authenticated session (HTTP-only cookie).

## Endpoints

### Sessions

#### POST /api/v1/chat/sessions

Create a new chat session.

**Request Body:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `title` | string | No | Session title. Auto-generated if omitted. |

**Response:** `201 Created`

```json
{
  "data": {
    "id": "session_abc123",
    "title": "New session",
    "visibility": "private",
    "createdAt": "2026-04-17T10:00:00Z",
    "updatedAt": "2026-04-17T10:00:00Z"
  }
}
```

---

#### GET /api/v1/chat/sessions

List all chat sessions owned by the current user.

**Response:** `200 OK`

```json
{
  "data": [
    {
      "id": "session_abc123",
      "title": "Project planning",
      "visibility": "private",
      "createdAt": "2026-04-17T10:00:00Z",
      "updatedAt": "2026-04-17T10:00:00Z"
    }
  ]
}
```

---

#### GET /api/v1/chat/sessions/shared

List all sessions visible to the organization.

**Response:** `200 OK`

```json
{
  "data": [
    {
      "id": "session_def456",
      "title": "Team standup notes",
      "visibility": "org",
      "createdAt": "2026-04-17T09:00:00Z",
      "updatedAt": "2026-04-17T09:30:00Z"
    }
  ]
}
```

---

#### GET /api/v1/chat/sessions/:id

Get a session with its messages and attachments.

**Path Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `id` | string | Session ID |

**Response:** `200 OK`

```json
{
  "data": {
    "id": "session_abc123",
    "title": "Project planning",
    "visibility": "private",
    "messages": [
      {
        "id": "msg_001",
        "role": "user",
        "content": "Help me plan the sprint",
        "attachments": [],
        "createdAt": "2026-04-17T10:01:00Z"
      },
      {
        "id": "msg_002",
        "role": "assistant",
        "content": "Here's a suggested sprint plan...",
        "attachments": [],
        "createdAt": "2026-04-17T10:01:05Z"
      }
    ],
    "createdAt": "2026-04-17T10:00:00Z",
    "updatedAt": "2026-04-17T10:01:05Z"
  }
}
```

---

#### PATCH /api/v1/chat/sessions/:id

Rename a chat session.

**Path Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `id` | string | Session ID |

**Request Body:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `title` | string | Yes | New session title |

**Response:** `200 OK`

```json
{
  "data": {
    "id": "session_abc123",
    "title": "Updated title",
    "visibility": "private",
    "createdAt": "2026-04-17T10:00:00Z",
    "updatedAt": "2026-04-17T10:05:00Z"
  }
}
```

---

#### PATCH /api/v1/chat/sessions/:id/visibility

Change session visibility between private and organization-wide.

**Path Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `id` | string | Session ID |

**Request Body:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `visibility` | string | Yes | `"private"` or `"org"` |

**Response:** `200 OK`

```json
{
  "data": {
    "id": "session_abc123",
    "title": "Project planning",
    "visibility": "org",
    "createdAt": "2026-04-17T10:00:00Z",
    "updatedAt": "2026-04-17T10:06:00Z"
  }
}
```

---

#### DELETE /api/v1/chat/sessions/:id

Archive a chat session. Archived sessions are soft-deleted and no longer appear in listings.

**Path Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `id` | string | Session ID |

**Response:** `200 OK`

```json
{
  "data": { "archived": true }
}
```

---

### Messages

#### POST /api/v1/chat/sessions/:id/messages

Send a message to a session and trigger the AI agent. The response is delivered asynchronously via WebSocket events.

**Path Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `id` | string | Session ID |

**Request Body:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `content` | string | Yes | Message text |
| `model` | string | No | LLM model override |
| `providerId` | string | No | LLM provider override |
| `activeArtifactId` | string | No | Artifact currently open in the UI for context |
| `attachmentIds` | string[] | No | IDs of uploaded files to attach |
| `agentMode` | string | No | `plan` or `build` (requires the `planMode` feature flag). See [Plan → Build mode](#plan-build-mode-planmode). Ignored when the flag is off. |
| `regenerate` | boolean | No | `true` when this send regenerates the last answer. Hearth records a silent knowledge-loop signal on that answer; nothing changes in the response. |
| `regenerateOf` | string | No | With `regenerate`: the id of the answer being regenerated. Ignored unless it is an assistant message in this session; without it Hearth uses the session's latest answer. |

**Response:** `202 Accepted`

The agent processes the message asynchronously. Streaming responses and tool calls are delivered via WebSocket events on the session channel.

---

#### POST /api/v1/chat/sessions/:id/messages/:messageId/feedback

Rate an answer. The latest rating wins.

**Request Body:** `{ "rating": "positive" }` or `{ "rating": "negative" }`

Only the session owner or a contributor can rate; anyone else gets `404`. A negative rating on an assistant message records a silent knowledge-loop signal with the question it answered; switching to positive removes it.

**Response:** `200 OK` — `{ "data": { "messageId": "...", "rating": "negative" } }`

---

#### POST /api/v1/chat/sessions/:id/messages/:messageId/approve-build

Approve the structured plan on a plan-mode assistant message and start a Build run seeded with its steps ("Approve & Build"). Part of [Plan → Build mode](#plan-build-mode-planmode).

**Responses:**

| Status | Meaning |
|--------|---------|
| `202 Accepted` | Plan approved; a single Build run was started. |
| `200 OK` `{ alreadyApproved: true }` | Plan was already approved — idempotent; no second Build run is started (handles double-click / double-approve). |
| `409 PLAN_NOT_APPROVED` | The message has no actionable plan (empty/degenerate or absent) — nothing to build. |
| `403` | Caller is not the plan's owner (the user who sent the request that produced the plan). |
| `404` | Session or plan message not found / not visible to the caller. |

---

#### Plan → Build mode (`planMode`)

When the org has the `planMode` feature flag enabled, a chat message may carry `agentMode`:

- **`plan`** — the agent runs read-only. Write and side-effecting tools are denied by the built-in `plan` agent profile (enforced through the same per-tool permission policy as `permissions`; a denied write returns `blocked_by_policy` and never executes, so no side effect leaks). A read tool runs only when its whole name is clearly a read: `get_contact` runs, but `get_or_create_contact` and `search_and_replace` are denied. `submit_plan` and `clarify` are also allowed. The profile never relaxes a `deny`, so a tool the organization denies stays denied in plan mode, and this applies even when the `permissions` flag is off. The agent produces a numbered plan via a `submit_plan` tool; the plan is persisted on the assistant message's `metadata.plan` (`{ steps: [{ index, text }], summary?, approved }`) and the UI renders it with an "Approve & Build" button.
- **`build`** (default) — full tools, still subject to the `permissions` policy. A Build run started via **Approve & Build** is seeded with the approved plan in its system prompt.

Both the user and assistant messages record the mode in `metadata.agentMode`. When the flag is off, `agentMode` is ignored and runs use the single build-mode behavior.

---

#### POST /api/v1/chat/sessions/:id/permission

Reply to an interactive tool-permission prompt (per-tool permission policy). When the org has the `permissions` feature flag enabled and a tool call resolves to `ask`, the agent emits a `permission_request` WebSocket event (`{ callId, tool, input }`) and pauses the run until a decision arrives. This REST route is a fallback for the primary WebSocket transport (`permission_response`).

**Path Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `id` | string | Session ID |

**Request Body:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `callId` | string | Yes | The tool call id from the `permission_request` event |
| `decision` | string | Yes | One of `allow_once`, `allow_always`, `deny`. `allow_always` persists a user-scope allow rule so identical future calls auto-allow. |

**Response:** `202 Accepted` with `{ data: { resolved: boolean } }`. `resolved` is `false` (still 202, no error) when the run already finished or the `callId` is unknown — a safe no-op.

Permission to respond mirrors stop: the run initiator or a session owner/contributor. A pure viewer gets `403`. Every `ask` and `deny` decision writes an `audit_logs` row with `action: 'tool_permission_decision'`. Policy rules live in `tool_permission_policies` (org / agent-profile / user scope) and default to: reads/recall/get/search = allow; external side-effects (`slack_post_message`, `jira_create_issue`, `send_email`, `*_create`, `*_update`, MCP writes) = ask; destructive (`*_delete`, `integration_*`) = deny (non-overridable).

---

### Collaborators

#### GET /api/v1/chat/sessions/:id/collaborators

List collaborators on a session.

**Path Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `id` | string | Session ID |

**Response:** `200 OK`

```json
{
  "data": [
    {
      "userId": "user_abc",
      "displayName": "Alice",
      "role": "editor",
      "joinedAt": "2026-04-17T10:00:00Z"
    }
  ]
}
```

---

#### POST /api/v1/chat/sessions/:id/collaborators

Add a collaborator to a session.

**Path Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `id` | string | Session ID |

**Request Body:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `userId` | string | Yes | User ID to add |
| `role` | string | No | Collaborator role (default: `"viewer"`) |

**Response:** `201 Created`

```json
{
  "data": {
    "userId": "user_def",
    "displayName": "Bob",
    "role": "viewer",
    "joinedAt": "2026-04-17T10:10:00Z"
  }
}
```

---

#### DELETE /api/v1/chat/sessions/:id/collaborators/:userId

Remove a collaborator from a session.

**Path Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `id` | string | Session ID |
| `userId` | string | User ID to remove |

**Response:** `200 OK`

```json
{
  "data": { "removed": true }
}
```

---

#### POST /api/v1/chat/sessions/:id/join

Join an organization-visible session as a collaborator.

**Path Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `id` | string | Session ID (must have `"org"` visibility) |

**Response:** `200 OK`

```json
{
  "data": {
    "userId": "user_ghi",
    "displayName": "Charlie",
    "role": "viewer",
    "joinedAt": "2026-04-17T10:15:00Z"
  }
}
```

---

### Sharing

#### POST /api/v1/sharing/chat/sessions/:id/share

Create a shareable link for a session.

**Path Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `id` | string | Session ID |

**Request Body:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `contentFilter` | string | No | `"all"`, `"responses"`, or `"prompts"` (default: `"all"`) |
| `expiresAt` | string | No | ISO 8601 expiration timestamp |

**Response:** `201 Created`

```json
{
  "data": {
    "id": "share_xyz",
    "token": "abc123def456",
    "contentFilter": "all",
    "expiresAt": null,
    "url": "/shared/abc123def456",
    "createdAt": "2026-04-17T10:20:00Z"
  }
}
```

---

#### DELETE /api/v1/sharing/chat/sessions/:id/share

Revoke all share links for a session. Owner-only. After revocation, every public token for the session stops working (returns `404`).

**Path Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `id` | string | Session ID |

**Response:** `200 OK`

```json
{
  "data": { "revoked": 1 },
  "message": "Share links revoked"
}
```

Returns `404 Not Found` if the session does not exist or the caller is not the owner.

---

#### GET /api/v1/sharing/shared/:token

View a shared session via its public token. No authentication required.

The link is rejected with `404` if the token has been revoked, the link has expired, or the underlying session is no longer active (archived or deleted).

**Path Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `token` | string | Share link token |

**Response:** `200 OK`

```json
{
  "data": {
    "session": {
      "title": "Project planning",
      "messages": [...]
    },
    "contentFilter": "all"
  }
}
```

---

#### POST /api/v1/sharing/chat/sessions/:id/duplicate

Duplicate a session into a new private session.

**Path Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `id` | string | Session ID |

**Request Body:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `upToMessageId` | string | No | Copy messages up to and including this message ID |

**Response:** `201 Created`

```json
{
  "data": {
    "id": "session_new123",
    "title": "Project planning (copy)",
    "visibility": "private",
    "createdAt": "2026-04-17T10:25:00Z",
    "updatedAt": "2026-04-17T10:25:00Z"
  }
}
```

---

#### POST /api/v1/sharing/chat/sessions/:id/fork

Fork a session, creating an independent copy that diverges from the original.

**Path Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `id` | string | Session ID |

**Response:** `201 Created`

```json
{
  "data": {
    "id": "session_fork456",
    "title": "Project planning (fork)",
    "visibility": "private",
    "forkedFrom": "session_abc123",
    "createdAt": "2026-04-17T10:30:00Z",
    "updatedAt": "2026-04-17T10:30:00Z"
  }
}
```

---

### Slash Commands (`slashCommands`)

The `/` command menu in the composer. Built-in commands (`/task`, `/plan`,
`/model`, `/share`, `/new`, `/skill`) are dispatched client-side; org/user Skills
flagged `invocableAsCommand` with a unique `commandSlug` become their own
top-level commands. Gated behind the `slashCommands` org feature flag — when off
both endpoints behave as if no commands exist.

#### GET /api/v1/chat/commands

List the commands available for the `/` menu (built-ins + the org's invocable
skills). Returns an empty list when the flag is off.

**Response:** `200 OK`

```json
{
  "data": [
    { "slug": "task", "title": "/task", "description": "Open the task composer", "kind": "builtin", "action": "task" },
    { "slug": "standup", "title": "/standup", "description": "Run the \"Standup\" skill", "kind": "skill", "action": "skill", "skillId": "sk_123" }
  ]
}
```

#### POST /api/v1/chat/commands/resolve

Resolve a skill `/slug args` invocation server-side. Built-ins are handled in the
client and need not be resolved here. On success returns the expanded prompt the
client then sends as a normal message. On failure returns a structured inline
error (`422`) — a bad command is **never** forwarded to the agent as a prompt.

**Request Body:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `input` | string | Yes | The raw `/command args` string |

**Response:** `200 OK`

```json
{ "data": { "type": "skill", "skillId": "sk_123", "prompt": "Run the \"Standup\" skill...", "args": { "date": "2026-10-08" } } }
```

**Errors:** `422` with a `code` of `UNKNOWN_COMMAND`, `MISSING_PARAMS`, or
`MISSING_INTEGRATION` (the latter carries `details.provider`, e.g. `"jira"`, for
a "connect X first" prompt). Slug collisions are prevented at skill-save time by
a per-org unique constraint, so the menu never shows ambiguous entries.

### User Search

#### GET /api/v1/chat/users/search

Search for users by name or email. Used for adding collaborators.

**Query Parameters:**

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `q` | string | Yes | Search query (minimum 2 characters) |

**Response:** `200 OK`

```json
{
  "data": [
    {
      "id": "user_abc",
      "displayName": "Alice",
      "email": "alice@example.com"
    }
  ]
}
```

### Cognitive Profile (User)

#### GET /api/v1/chat/cognitive-profile/status

Get the current user's cognitive profile status, including whether the org feature is enabled and whether the user has opted in.

**Response:** `200 OK`

```json
{
  "data": {
    "orgEnabled": true,
    "userEnabled": true
  }
}
```

---

#### PUT /api/v1/chat/cognitive-profile/status

Toggle the current user's cognitive profile opt-in/out. Only works when the org feature is enabled.

**Request Body:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `enabled` | boolean | Yes | Whether to opt in to cognitive profiles |

**Response:** `200 OK`

```json
{
  "message": "Cognitive profile status updated"
}
```

---

### Sending a Cognitive Query (@mention)

To query a coworker's cognitive profile, include the `cognitiveQuery` field in the message request body:

#### POST /api/v1/chat/sessions/:id/messages (with cognitive query)

**Request Body:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `content` | string | Yes | Message content (e.g., `@sarah how would you approach this?`) |
| `cognitiveQuery` | object | No | Cognitive query metadata |
| `cognitiveQuery.subjectUserId` | string | Yes (if cognitiveQuery provided) | User ID of the person whose perspective to query |

**Response:** `202 Accepted`

The AI's response will include the subject's cognitive profile and relevant thought patterns in its system prompt context. The response streams through the normal WebSocket flow.

::: info
The `cognitiveQuery` field is ignored when the org's cognitive profiles feature is disabled, or when the subject user has opted out.
:::

## Types

```typescript
interface Session {
  id: string;
  title: string;
  visibility: "private" | "org";
  messages?: Message[];
  createdAt: string;
  updatedAt: string;
}

interface Message {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  attachments?: Attachment[];
  createdAt: string;
}

interface Collaborator {
  userId: string;
  displayName: string;
  role: string;
  joinedAt: string;
}

interface ShareLink {
  id: string;
  token: string;
  contentFilter: "all" | "responses" | "prompts";
  expiresAt: string | null;
  url: string;
  createdAt: string;
}
```
