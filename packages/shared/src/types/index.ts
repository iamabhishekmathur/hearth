import type { StopReason } from './llm.js';
import type { KnowledgeChangeSource } from './memory.js';

export * from './llm.js';
export * from './agent.js';
export * from './user.js';
export * from './auth.js';
export * from './memory.js';
export * from './task.js';
export * from './compliance.js';
export * from './decision.js';
export * from './onboarding.js';
export * from './invitation.js';

export type ChatMessageRole = 'user' | 'assistant' | 'system' | 'tool';

export interface ChatAttachment {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  width?: number;
  height?: number;
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  role: ChatMessageRole;
  content: string;
  metadata: Record<string, unknown>;
  createdBy?: string | null;
  createdAt: string;
  attachments?: ChatAttachment[];
  respondingToMessageId?: string | null;
  reactions?: ReactionSummary[];
  producedTaskIds?: string[];
}

export interface MessageAuthor {
  id: string;
  name: string;
}

export interface SessionWithMessages extends ChatSession {
  messages: ChatMessage[];
  messageAuthors: Record<string, MessageAuthor>;
  lastReadMessageId?: string | null;
}

export type SessionVisibility = 'private' | 'org';
export type CollaboratorRole = 'viewer' | 'contributor';

export interface ChatSession {
  id: string;
  userId: string;
  title: string | null;
  status: 'active' | 'archived';
  visibility: SessionVisibility;
  createdAt: string;
  updatedAt: string;
}

export interface SessionCollaborator {
  id: string;
  sessionId: string;
  userId: string;
  role: CollaboratorRole;
  addedBy: string;
  createdAt: string;
}

export interface SharedSessionInfo extends ChatSession {
  ownerName?: string;
  collaboratorCount?: number;
}

export type PresenceState = 'active' | 'viewing' | 'idle';

export interface PresenceUser {
  userId: string;
  name: string;
  state?: PresenceState;
}

export interface ComposingUser {
  userId: string;
  name: string;
  charCount: number;
}

export interface CollaboratorAddedEvent {
  sessionId: string;
  sessionTitle: string | null;
  addedByName: string;
  role: CollaboratorRole;
}

export type NotificationType =
  | 'collaborator_added'
  | 'mention'
  | 'handoff'
  | 'governance_block'
  | 'comment_on_your_message'
  | 'reaction_on_your_message'
  | 'task_assigned'
  | 'routine_result'
  | 'digest';

/**
 * Per-person notification switches (stored in NotificationPreference.prefs).
 * Knowledge-loop switches only matter when the org's `knowledgeLoop` flag is on.
 */
export interface NotificationPreferences {
  /** Owner daily item "N proposals wait in Review" + the one 7-day reminder. */
  knowledgeSummary: boolean;
  /** Also email the knowledge summary (in-app always). */
  knowledgeEmail: boolean;
  /** Admins: the weekly knowledge summary (Activity page + Monday digest line). */
  adminWeeklySummary: boolean;
  /** Members: "Your input improved N things this week" on the Activity page. */
  knowledgeImpact: boolean;
}

export interface NotificationPreferencesResponse {
  prefs: NotificationPreferences;
  /** Whether the org's knowledge loop is on (the UI hides its switches when off). */
  knowledgeLoop: boolean;
}

export interface NotificationItem {
  id: string;
  type: NotificationType | string;
  title: string;
  body: string | null;
  entityType: string | null;
  entityId: string | null;
  sessionId: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface TaskCreatedFromChatEvent {
  taskId: string;
  title: string;
  status: string;
  sessionId: string;
  originatingMessageId: string | null;
  messageCount: number;
  existing: boolean;
}

export interface TaskSuggestionEvent {
  id: string;
  sessionId: string;
  messageId: string;
  proposedTitle: string;
  proposedDescription: string | null;
  suggestedContextMessageIds: string[];
  confidence: number;
  createdAt: string;
}

export interface TaskSuggestionResolvedEvent {
  suggestionId: string;
  status: 'accepted' | 'dismissed' | 'expired';
  acceptedTaskId?: string;
}

// NOTE: this UI-facing event union has historically diverged from the live
// server `ChatEvent` (packages/shared/src/types/llm.ts). The variants below are
// additive alignment so the client has a typed home for everything the server
// now actually streams (W2 stop/warning, W3 permission prompts) without
// breaking the pre-existing artifact/file_created consumers. A full unification
// of AgentEvent ↔ ChatEvent is tracked as follow-up contract debt.
export type AgentEvent =
  | { type: 'thinking'; content: string }
  | { type: 'text_delta'; content: string }
  | { type: 'tool_call_start'; tool: string; input: Record<string, unknown> }
  | { type: 'tool_call_delta'; id: string; input: string }
  | { type: 'tool_call_end'; id: string }
  | { type: 'tool_call_result'; tool: string; output: Record<string, unknown> }
  | { type: 'tool_progress'; toolCallId: string; toolName: string; status: 'started' | 'completed' | 'failed'; durationMs?: number }
  | { type: 'side_effect'; toolName: string; provider: string }
  // W3: interactive per-tool permission prompt (server → client).
  | { type: 'permission_request'; callId: string; tool: string; input: Record<string, unknown> }
  // W2: non-fatal mid-run notice (doom-loop break, budget warning).
  | { type: 'warning'; message: string }
  | { type: 'file_created'; path: string; mime_type: string }
  | { type: 'error'; message: string }
  // W2: stopReason distinguishes normal completion from interrupted/capped runs.
  | { type: 'done'; usage: { input_tokens: number; output_tokens: number }; stopReason?: StopReason }
  | { type: 'artifact_create'; artifact: Artifact }
  | { type: 'artifact_update'; artifactId: string; content: string; title: string; version: number };

export interface ApiResponse<T = unknown> {
  data?: T;
  error?: string;
  message?: string;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CursorPaginatedResponse<T> {
  data: T[];
  cursor: string | null;
  hasMore: boolean;
}

export interface HealthResponse {
  status: 'ok' | 'error';
  timestamp: string;
  version: string;
}

// ── Routines ──

export type RoutineRunStatus = 'success' | 'failed' | 'running' | 'awaiting_approval';
export type RoutineScope = 'personal' | 'team' | 'org';
export type TriggerStatus = 'active' | 'paused' | 'error';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'auto_approved' | 'auto_rejected' | 'edited';

// Feature 1: State config
export interface RoutineStateConfig {
  previousRunCount?: number;   // default 3, max 10
  trackDeltas?: boolean;       // default false
  maxContextChars?: number;    // default 4000
}

// Feature 4: Parameterized Routines
export type RoutineParameterType = 'string' | 'number' | 'boolean' | 'enum' | 'date' | 'date_range';

export interface RoutineParameter {
  name: string;
  type: RoutineParameterType;
  label: string;
  description?: string;
  required: boolean;
  default?: unknown;
  options?: string[];  // enum type only
}

// Feature 2: Event-Driven Triggers
export interface NormalizedEvent {
  provider: string;
  eventType: string;
  actor?: string;
  resource?: { type: string; id: string; title?: string; url?: string };
  payload: Record<string, unknown>;
  receivedAt: string;
}

export interface WebhookEndpoint {
  id: string;
  orgId: string;
  integrationId: string | null;
  provider: string;
  urlToken: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RoutineTrigger {
  id: string;
  routineId: string;
  webhookEndpointId: string;
  eventType: string;
  filters: Record<string, unknown>;
  parameterMapping: Record<string, string>;
  status: TriggerStatus;
  lastTriggeredAt: string | null;
  createdAt: string;
}

// Feature 5: Approval Gates
export interface ApproverPolicy {
  type: 'creator' | 'role' | 'user_ids';
  roles?: string[];
  userIds?: string[];
}

export interface ApprovalCheckpointDef {
  name: string;
  description?: string;
  position: number;
  approverPolicy: ApproverPolicy;
  timeoutMinutes?: number;
  timeoutAction?: 'approve' | 'reject';
}

export interface ApprovalRequest {
  id: string;
  runId: string;
  checkpointId: string;
  status: ApprovalStatus;
  agentOutput: string | null;
  editedOutput: string | null;
  reviewerId: string | null;
  reviewerComment: string | null;
  timeoutAt: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

/** A tool call an unattended run wanted to make, waiting for a person. */
export interface ToolActionRequest {
  id: string;
  source: 'routine' | 'task' | 'chat' | 'other';
  /** Name of the routine or task that asked, when it still exists. */
  sourceName: string | null;
  toolName: string;
  /** Provider of the integration it goes to (e.g. "slack"), if any. */
  provider: string | null;
  /** Exactly what will be sent. */
  input: Record<string, unknown>;
  status: 'pending' | 'executing' | 'done' | 'failed' | 'rejected';
  error: string | null;
  /** False for deletions, payments, access changes and unknown tools: one at a time. */
  bulkApprovable: boolean;
  createdAt: string;
  expiresAt: string;
}

// Proactive help

/** Sources Hearth can watch in the background. */
export const PROACTIVE_SOURCES = ['slack'] as const;
export type ProactiveSource = (typeof PROACTIVE_SOURCES)[number];

/** What an admin chose for the organization. */
export interface OrgProactivitySettings {
  enabled: boolean;
  sources: ProactiveSource[];
  /** Teams that may use it; null means every team. */
  teamIds: string[] | null;
}

/** Why a background check ended the way it did. */
export type ProactiveOutcome =
  | 'task_created'
  | 'not_actionable'
  | 'duplicate'
  | 'no_access'
  | 'owner_off'
  | 'no_owner'
  | 'failed';

export interface OrgProactivityOverview extends OrgProactivitySettings {
  people: { enabled: number; eligible: number };
  /** Background checks in the last 7 days, by outcome. Counts only. */
  recent: Partial<Record<ProactiveOutcome, number>>;
}

/** One person's view of it. */
export interface UserProactivityStatus {
  /** The admin turned it on and this person's team may use it. */
  available: boolean;
  enabled: boolean;
  sources: ProactiveSource[];
}

/** One background check made for a person. Never holds the message itself. */
export interface ProactiveEvent {
  id: string;
  source: ProactiveSource;
  outcome: ProactiveOutcome;
  task: { id: string; title: string } | null;
  createdAt: string;
}

// Feature 6: Delivery Rules
export interface DeliveryCondition {
  type: 'always' | 'contains' | 'not_contains' | 'agent_tag';
  value?: string;
}

export interface DeliveryTarget {
  channel: 'in_app' | 'slack' | 'notion' | 'jira' | 'email';
  config: Record<string, unknown>;
  template?: string;
}

export interface DeliveryRule {
  condition: DeliveryCondition;
  targets: DeliveryTarget[];
}

// Feature 7: Cross-Routine Chaining
export interface RoutineChain {
  id: string;
  sourceRoutineId: string;
  targetRoutineId: string;
  condition: 'on_success' | 'on_failure' | 'always';
  parameterMapping: Record<string, string>;
  enabled: boolean;
  createdAt: string;
}

export interface PipelineRun {
  id: string;
  rootRunId: string;
  status: 'running' | 'completed' | 'failed' | 'partial';
  runIds: string[];
  startedAt: string;
  completedAt: string | null;
}

// Feature 8: Observability
export interface RoutineHealthAlert {
  id: string;
  orgId: string;
  routineId: string;
  alertType: 'consecutive_failures' | 'missed_schedule' | 'high_cost';
  threshold: Record<string, unknown>;
  enabled: boolean;
  lastFiredAt: string | null;
  createdAt: string;
}

export interface RoutineAnalytics {
  routineId: string;
  routineName: string;
  totalRuns: number;
  successRate: number;
  avgDurationMs: number;
  totalTokens: number;
  lastRunAt: string | null;
}

export interface Routine {
  id: string;
  userId: string;
  name: string;
  description: string | null;
  prompt: string;
  schedule: string | null;
  context: Record<string, unknown>;
  delivery: Record<string, unknown>;
  enabled: boolean;
  lastRunAt: string | null;
  lastRunStatus: RoutineRunStatus | null;
  createdVia: string;
  createdAt: string;
  updatedAt: string;
  // Feature 1: State
  state?: Record<string, unknown>;
  stateConfig?: RoutineStateConfig;
  // Feature 3: Scoping
  scope?: RoutineScope;
  teamId?: string | null;
  orgId?: string | null;
  // Feature 4: Parameters
  parameters?: RoutineParameter[];
  // Feature 5: Checkpoints
  checkpoints?: ApprovalCheckpointDef[];
  // Knowledge loop: current version and explicit owner (null = default owner)
  version?: number;
  ownerId?: string | null;
  // Relations
  runs?: RoutineRun[];
  triggers?: RoutineTrigger[];
  chainsFrom?: RoutineChain[];
  chainsTo?: RoutineChain[];
}

/** The versioned part of a routine. Run state and enable/disable are not versioned. */
export interface RoutineSnapshot {
  name: string;
  description: string | null;
  prompt: string;
  schedule: string | null;
  context: Record<string, unknown>;
  delivery: Record<string, unknown>;
  stateConfig: RoutineStateConfig | Record<string, unknown>;
  scope: RoutineScope;
  teamId: string | null;
  parameters: RoutineParameter[];
  checkpoints: ApprovalCheckpointDef[];
}

export interface RoutineVersion {
  id: string;
  routineId: string;
  version: number;
  snapshot: RoutineSnapshot;
  changeSource: KnowledgeChangeSource;
  changedById: string | null;
  restoredFrom: number | null;
  createdAt: string;
  /** Who made the change (absent for system changes or deleted users). */
  changedBy?: KnowledgeAuthor | null;
}

/** A person shown next to a knowledge change or as an owner. */
export interface KnowledgeAuthor {
  id: string;
  name: string;
}

// ── Knowledge loop, Phase 4: routines as factories ─────────────────────────

/** Who owns a routine, as the routine page shows it. */
export interface RoutineOwnership {
  scope: RoutineScope;
  /** Plain label for the default owners, e.g. "Admins" or "Engineering leads and admins". */
  defaultOwnerLabel: string;
  /** The named owner, when an admin set one. Added to the default owners. */
  owner: KnowledgeAuthor | null;
  /** May the caller restore versions, edit test cases and dry run? */
  isOwner: boolean;
  /** May the caller name a different owner? (admins, team/org routines) */
  canChangeOwner: boolean;
  /** People an admin may pick (only sent to admins). */
  candidates?: Array<KnowledgeAuthor & { role: string }>;
}

export type RoutineTestCaseSource = 'proposal' | 'manual';

export interface RoutineTestCase {
  id: string;
  routineId: string;
  proposalId: string | null;
  description: string;
  /** Phrases the prompt must keep and a dry-run output must contain. */
  mustContain: string[];
  source: RoutineTestCaseSource;
  createdById: string | null;
  lastStatus: 'passed' | 'failed' | null;
  lastCheckedAt: string | null;
  /** Phrases the output was missing at the last check. */
  lastMissing: string[] | null;
  createdAt: string;
  updatedAt: string;
}

/** Why a prompt change was blocked: it drops a phrase a test case needs. */
export interface RoutineTestFailure {
  testCaseId: string;
  description: string;
  missing: string[];
  reason: string;
}

export interface RoutineTestResult {
  testCaseId: string;
  description: string;
  passed: boolean;
  missing: string[];
}

export type RoutineDryRunStatus = 'running' | 'success' | 'failed';

export interface RoutineDryRun {
  id: string;
  routineId: string;
  kind: 'dry_run' | 'tests';
  status: RoutineDryRunStatus;
  /** The prompt tried, when it was not the saved one. */
  candidatePrompt: string | null;
  routineVersion: number;
  /** The past run whose input was replayed. */
  sourceRun: {
    id: string;
    status: string;
    startedAt: string;
    error: string | null;
  } | null;
  lastOutput: string | null;
  output: string | null;
  error: string | null;
  testResults: RoutineTestResult[] | null;
  /** Tools held back because they write or send. */
  blockedTools: string[];
  durationMs: number | null;
  createdAt: string;
  completedAt: string | null;
  expiresAt: string;
}

export interface RoutineRun {
  id: string;
  routineId: string;
  status: RoutineRunStatus;
  output: Record<string, unknown> | null;
  error: string | null;
  tokenCount: number | null;
  durationMs: number | null;
  startedAt: string;
  completedAt: string | null;
  // Feature 1
  summary: string | null;
  // Feature 2
  triggerId?: string | null;
  triggerEvent?: NormalizedEvent | null;
  // Feature 4
  parameterValues?: Record<string, unknown> | null;
  triggeredBy?: string | null;
  // Feature 5
  approvalRequests?: ApprovalRequest[];
}

export interface CreateRoutineRequest {
  name: string;
  description?: string;
  prompt: string;
  schedule?: string;
  context?: Record<string, unknown>;
  delivery?: Record<string, unknown>;
  stateConfig?: RoutineStateConfig;
  scope?: RoutineScope;
  teamId?: string;
  parameters?: RoutineParameter[];
  checkpoints?: ApprovalCheckpointDef[];
}

export interface UpdateRoutineRequest {
  name?: string;
  description?: string;
  prompt?: string;
  schedule?: string;
  context?: Record<string, unknown>;
  delivery?: Record<string, unknown>;
  stateConfig?: RoutineStateConfig;
  state?: Record<string, unknown>;
  scope?: RoutineScope;
  teamId?: string;
  parameters?: RoutineParameter[];
  checkpoints?: ApprovalCheckpointDef[];
  /** Knowledge loop, Phase 4: owners only — save even if it breaks a test case. */
  overrideTests?: boolean;
}

// ── Skill Recommendations ──

export interface SkillRecommendation {
  skillId: string;
  name: string;
  description: string | null;
  score: number;
  reasons: string[];
}

// ── Activity Feed ──

export const FEED_WORTHY_ACTIONS = [
  'task_completed', 'skill_published', 'skill_install', 'routine_run', 'session_created', 'governance_violation', 'decision_captured',
] as const;
export type FeedAction = (typeof FEED_WORTHY_ACTIONS)[number];

export const REACTION_EMOJIS = ['fire', 'thumbsup', 'heart', 'eyes', 'rocket'] as const;
export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];

export interface ReactionSummary {
  emoji: string;
  count: number;
  userIds: string[];
}

export interface ActivityEvent {
  id: string;
  userId: string | null;
  userName: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  details: Record<string, unknown>;
  createdAt: string;
  reactions?: ReactionSummary[];
  metrics?: {
    installCount?: number;
    totalRuns?: number;
    timeSavedMs?: number;
  };
}

export interface ActivityGroup {
  action: string;
  events: ActivityEvent[];
  collapsed: boolean;
}

export interface ProactiveSignal {
  id: string;
  type: 'stale_routine' | 'skill_recommendation' | 'trending_skill' | 'idle_task' | 'stale_decision' | 'contradicting_decision';
  title: string;
  description: string;
  entityType: string;
  entityId: string;
  actionLabel: string;
  actionUrl: string;
}

// ── Artifacts ──

export type ArtifactType = 'code' | 'document' | 'diagram' | 'table' | 'html' | 'image';

export interface Artifact {
  id: string;
  sessionId: string;
  type: ArtifactType;
  title: string;
  content: string;
  language: string | null;
  version: number;
  createdBy: string;
  createdByName?: string;
  parentMessageId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateArtifactRequest {
  type: ArtifactType;
  title: string;
  content: string;
  language?: string;
  parentMessageId?: string;
}

export interface UpdateArtifactRequest {
  title?: string;
  content?: string;
  language?: string;
}

export interface ArtifactVersion {
  id: string;
  artifactId: string;
  version: number;
  content: string;
  title: string;
  editedBy: string;
  editedByName?: string;
  createdAt: string;
}

// ── Governance ──

export type GovernanceSeverity = 'info' | 'warning' | 'critical';
export type GovernanceRuleType = 'keyword' | 'regex' | 'llm_evaluation';
export type GovernanceEnforcement = 'monitor' | 'warn' | 'block';
export type GovernanceCategory = 'data_privacy' | 'ip_protection' | 'compliance' | 'custom';
export type GovernanceViolationStatus = 'open' | 'acknowledged' | 'dismissed' | 'escalated';

export interface GovernancePolicy {
  id: string;
  orgId: string;
  name: string;
  description: string | null;
  category: GovernanceCategory;
  severity: GovernanceSeverity;
  ruleType: GovernanceRuleType;
  ruleConfig: Record<string, unknown>;
  enforcement: GovernanceEnforcement;
  scope: Record<string, unknown>;
  enabled: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  violationCount?: number;
}

export interface GovernanceViolation {
  id: string;
  orgId: string;
  policyId: string;
  policyName?: string;
  userId: string;
  userName?: string;
  sessionId: string;
  messageId: string | null;
  messageRole: string;
  severity: GovernanceSeverity;
  contentSnippet: string;
  matchDetails: Record<string, unknown>;
  enforcement: GovernanceEnforcement;
  status: GovernanceViolationStatus;
  reviewedBy: string | null;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface GovernanceSettings {
  enabled: boolean;
  checkUserMessages: boolean;
  checkAiResponses: boolean;
  notifyAdmins: boolean;
  monitoringBanner: boolean;
}

// ── Cognitive Profiles (Digital Co-Worker) ──

export type ThoughtPatternCategory = 'decision' | 'preference' | 'expertise' | 'reaction' | 'value' | 'process';

export interface OrgCognitiveSettings {
  enabled: boolean;
}

export interface CognitiveProfileExpertise {
  domain: string;
  depth: 'novice' | 'intermediate' | 'expert' | 'authority';
  confidence: number;
  evidence: string;
  lastObserved: string;
}

export interface CognitiveProfileData {
  communicationStyle: {
    formality: 'casual' | 'neutral' | 'formal';
    verbosity: 'concise' | 'balanced' | 'detailed';
    preferredFormats: string[];
  };
  decisionStyle: {
    approach: string;
    riskTolerance: 'conservative' | 'moderate' | 'aggressive';
    tendencies: string[];
  };
  expertise: CognitiveProfileExpertise[];
  values: string[];
  antiPatterns: string[];
  version: number;
  lastUpdatedAt: string;
  observationCount: number;
}

export interface ThoughtPatternRecord {
  id: string;
  pattern: string;
  category: ThoughtPatternCategory;
  sourceExcerpt: string;
  confidence: number;
  observationCount: number;
  lastReinforced: string;
}

export interface CognitiveProfileResponse {
  enabled: boolean;
  profile: CognitiveProfileData | null;
  patternCount: number;
}

export interface GovernanceStats {
  totalViolations: number;
  openViolations: number;
  bySeverity: Record<GovernanceSeverity, number>;
  byDay: Array<{ date: string; count: number }>;
  topPolicies: Array<{ policyId: string; policyName: string; count: number }>;
}
