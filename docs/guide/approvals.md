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
Actions appear only when the organization's `permissions` feature is on. It is off by default. When it is off, routines and tasks use their tools without asking.
:::

## How an action works

1. The agent calls a tool that needs permission. Hearth saves the call and does not run it.
2. The agent carries on with the rest of its work. Its result says the action is waiting.
3. You get a notification. The card shows exactly what will be sent.
4. **Approve and run** runs that exact call, once. **Reject** drops it.

An action expires after 7 days. If an admin blocks the tool or the integration is removed before you approve, the action does not run and the card says why.

In chat you are there to answer, so Hearth asks in the conversation instead.

## Which tools need permission

By default, a tool from a connected integration runs freely only when it clearly reads, such as a search. Anything else asks first. An organization rule can allow a tool, always ask, or block it.

## Who can approve

| Item | Who |
|---|---|
| Action of a personal routine or a task | Only the person it acts for |
| Action of a team or org routine | That person, and admins |
| A routine's held output | The routine's owner, and admins |
