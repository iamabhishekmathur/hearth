import { describe, it, expect } from 'vitest';
import { isBulkApprovable } from './tool-verbs.js';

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
