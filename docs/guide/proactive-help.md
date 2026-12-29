# Proactive Help

Applies to: Hearth Cloud and self-hosted Hearth.

With proactive help on, Hearth notices when someone asks you for something in Slack and proposes a task. Only you see it. Nothing starts until you accept it.

[[toc]]

## Turn it on

It is off by default and needs two switches.

1. An admin opens **Settings > Proactive help**, turns it on, and chooses the sources and teams. This offers it to people. It does not enroll them.
2. Each person opens **Settings > Profile** and turns on **Proactive help for my account**. Nobody can do this for someone else.

Either switch stops it at once.

While the organization's switch is on, routines and tasks must [ask before they act](/guide/approvals) in a connected tool, even if the `permissions` feature is off.

::: info Slack setup
The organization's Slack app needs extra scopes and event subscriptions. See [Integrations](/admin/integrations#slack-messages-for-proactive-help).
:::

## Which messages Hearth looks at

A message must pass every check before a model reads it:

| Check | If not |
|---|---|
| It mentions someone | It is ignored and not logged |
| The person mentioned is a Hearth member, matched by email | Nobody gets it |
| That person has proactive help on | It stops there. It does not go to a colleague instead |
| That person is in the channel | It stops there, so a private channel never reaches someone outside it |

If a message mentions several members, the first one is its owner. One message makes at most one task.

## See what was checked

Your profile lists what Hearth checked for you and why it did or did not propose a task. Admins see counts only. The log is kept for 30 days and never holds the message.
