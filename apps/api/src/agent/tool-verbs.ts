/**
 * Whether a tool reads or writes, judged from its name. Used by routine dry
 * runs (which hold back every write) and by the permission policy (which asks
 * before an integration tool that is not clearly a read).
 */
const READ_VERBS = new Set([
  'get',
  'list',
  'search',
  'read',
  'recall',
  'fetch',
  'find',
  'lookup',
  'query',
  'view',
]);

/** Any of these in a tool name marks it as a write, whatever else it says. */
const WRITE_VERBS = new Set([
  'send',
  'post',
  'create',
  'publish',
  'write',
  'add',
  'update',
  'edit',
  'comment',
  'delete',
  'remove',
  'schedule',
  'invite',
  'transition',
  'move',
  'merge',
  'close',
  'reply',
  'save',
  'set',
  'put',
  'patch',
  'upload',
  'execute',
  'run',
  'delegate',
  'propose',
  'capture',
  'submit',
  'note',
  'approve',
  'reject',
  'assign',
  'archive',
  'share',
  'state',
  'react',
  'forward',
  'label',
  'trash',
  'draft',
]);

function wordsOf(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2') // custom MCP servers often use camelCase
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * Fail-closed: a tool is read-only only when its name has a read verb and no
 * write verb. Unknown tools (code execution, sub-agents, "clarify", …) are
 * held back. Examples: recall_memory, web_search, read_file, slack_list_channels and
 * jira_get_issue pass; slack_post_message, gmail_send_email,
 * jira_create_issue, create_routine, update_routine, save_memory and
 * routine_state do not.
 */
export function isReadOnlyTool(name: string): boolean {
  const words = wordsOf(name);
  if (words.some((w) => WRITE_VERBS.has(w))) return false;
  return words.some((w) => READ_VERBS.has(w));
}

/** Everyday writes a person can sensibly approve several of at once. */
const BULK_VERBS = new Set([
  'send',
  'post',
  'create',
  'write',
  'add',
  'update',
  'edit',
  'comment',
  'schedule',
  'transition',
  'reply',
  'save',
  'upload',
  'note',
  'assign',
  'react',
  'forward',
  'label',
  'draft',
]);

/** Deletions, money, access and code. Any of these means one at a time. */
const ONE_AT_A_TIME =
  /^(delete|remove|trash|destroy|purge|erase|wipe|drop|clear|cancel|revoke|void|archive|close|merge|deploy|execute|run|sql|script|code|command|webhook|pay|payment|payout|refund|charge|transfer|invoice|purchase|order|checkout|subscription|billing|bank|card|share|invite|grant|permission|access|role|member|admin|owner|user|group|acl|token|secret|password|credential|key)s?$/;

/**
 * Whether a tool call may be approved together with others. Fail-closed: the
 * name must have an everyday write verb and nothing that deletes, pays, changes
 * access or runs code. An unknown tool is approved on its own.
 */
export function isBulkApprovable(name: string): boolean {
  const words = wordsOf(name);
  return words.some((w) => BULK_VERBS.has(w)) && !words.some((w) => ONE_AT_A_TIME.test(w));
}
