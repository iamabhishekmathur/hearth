# Approvals

Applies to: Hearth Cloud and self-hosted Hearth.

**Approvals** in the sidebar lists what routines and tasks want to do or deliver for you. Nothing on this page happens until you approve it.

[[toc]]

## What shows up here

| Item | When |
|---|---|
| **An action** | A routine, task or sub-agent wants to use a tool that needs permission, such as sending an email or creating a ticket. |
| **A routine's output** | The routine has an [approval gate](/guide/routines#approval-gates). Its output is held before delivery. |

::: info Actions are turned on per organization
Actions appear only when the organization's `permissions` feature or [proactive help](/guide/proactive-help) is on. Both are off by default. When both are off, routines and tasks use their tools without asking.
:::

## How an action works

1. The agent calls a tool that needs permission. Hearth saves the call and does not run it.
2. The agent carries on with the rest of its work. Its result says the action is waiting.
3. You get a notification. The card shows exactly what will be sent.
4. **Approve and run** runs that exact call, once. **Reject** drops it.

An action expires after 7 days. If an admin blocks the tool or the integration is removed before you approve, the action does not run and the card says why.

## In chat

In chat you are there to answer, so Hearth asks in the conversation instead.

| Choice | Effect |
|---|---|
| **Allow once** | Runs this call. Hearth asks again next time. |
| **Allow always** | Runs this call. Hearth stops asking you about this tool in your own chats, whatever the tool is asked to do. |
| **Deny** | Does not run it. |

**Allow always** has limits:

- It does not apply to routines, tasks or sub-agents. Their actions still wait on this page.
- It does not unblock a tool that is blocked, and plan mode stays read-only.
- If an admin has locked a tool to always ask, Hearth keeps asking.
- In a shared session, only the session's owner can save it, and it applies only to messages the owner sends. From anyone else, **Allow always** counts as **Allow once**.

## Decide many at once

1. Filter by type if you want, then tick items or **Select all shown**.
2. Select **Review selected**. Hearth lists every recipient and change in full.
3. Approve or reject them all.

Items run one after another. Each one succeeds or fails by itself, and **Stop** leaves the rest waiting. An item that arrives after you select is never included.

Some actions have no checkbox and must be decided on their own: deletions, payments, access changes, running code, and any tool Hearth does not recognize.

## Which tools need permission

By default, a tool from a connected integration runs freely only when it clearly reads, such as a search. Anything else asks first. An organization rule can allow a tool, always ask, or block it.

## Who can approve

| Item | Who |
|---|---|
| Action of a personal routine or a task | Only the person it acts for |
| Action of a team or org routine | That person, and admins |
| A routine's held output | The routine's owner, and admins |
