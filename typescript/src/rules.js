export const ACTIVE_SAVED_STATUSES = ['running', 'waiting', 'cancelling']         ;

export function isActiveSavedStatus(value         )          {
  return ACTIVE_SAVED_STATUSES.some(status => status === value);
}

export const LASTING_503 = ['control_plane_unreachable', 'control_plane_off', 'model_access_off', 'not_configured', 'sign_in_off', 'secret_history_unrecorded'];

export const STARTING = ['builder_starting', 'computer_starting'];

export const EVENTS_NEVER_SERVED                      = new Set(['key_chat_events_unavailable']);

export const RUN_STATUSES = ['queued', 'running', 'done', 'failed', 'cancelled', 'done_with_errors', 'stopped_budget', 'skipped_overlap', 'failed_no_room', 'folder_full']         ;

export const TEAM_REFUSAL_CODES = new Set([
  'account_suspended', 'agent_exited', 'agent_not_found', 'bad_json',
  'bad_request', 'boot_timeout', 'chat_not_running',
  'crew_harness_check_unsupported', 'crew_harness_mismatch', 'crew_off', 'crew_start_asleep',
  'crew_unavailable', 'exec_too_big', 'folder_outside_data', 'helpers_need_codex', 'hoppy_too_small',
  'insufficient_credit', 'internal', 'key_expired', 'member_removed', 'missing_scope',
  'no_capacity', 'not_found', 'not_isolated', 'not_placed', 'paused', 'payer_bound',
  'role_not_allowed', 'runtime_error', 'scrub_unavailable', 'secret_history_unrecorded', 'shutdown_pending', 'starter_gone', 'team_full',
  'too_large', 'unauthorized', 'unknown_harness', 'wake_pending',
  'worker_revoked', 'worker_unreachable', 'workflow_agent',
]);
