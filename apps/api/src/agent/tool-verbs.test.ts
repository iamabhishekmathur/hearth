import { describe, it, expect } from 'vitest';
import { isBulkApprovable, isReadOnlyTool } from './tool-verbs.js';

describe('isBulkApprovable', () => {
  it.each([
    'gmail_send_email',
    'slack_post_message',
    'jira_create_issue',
    'addComment',
    'calendar_update_event',
  ])('%s can be approved with others', (name) => expect(isBulkApprovable(name)).toBe(true));

  it.each([
    'jira_delete_issue',
    'gmail_trash_message',
    'stripe_create_refund',
    'create_payment_link',
    'drive_share_file',
    'drive_update_permissions',
    'github_add_member',
    'addUserToGroup',
    'update_api_key',
    'execute_sql',
    'run_script',
    'send_and_delete',
    'do_the_thing', // unknown
    'gmail_search', // not a write at all
  ])('%s is decided on its own', (name) => expect(isBulkApprovable(name)).toBe(false));
});

describe('isReadOnlyTool', () => {
  it.each([
    'search_and_replace',
    'searchAndReplace',
    'get_or_init_workspace', // a compound name is never a clear read
    'gmail_mark_as_read',
    'list_unsubscribe',
    'getURLAndDelete',
  ])('%s is not a clear read', (name) => expect(isReadOnlyTool(name)).toBe(false));

  it.each(['searchIssues', 'getURLMetadata', 'gmail_list_labels', 'get_order'])(
    '%s is a clear read',
    (name) => expect(isReadOnlyTool(name)).toBe(true),
  );
});
