const askForSecrets = 'Ask the workspace owner or an admin to give you secrets access.';
const useSecretsKey = 'Use an API key with the secrets scope.';
const startWithSecrets = 'people with secrets access can start work on it.';
const secretHeld = 'This Hoppy has held a secret.';

export const CHAT_TEXT_REFUSAL = 'This Hoppy cannot keep its chat text safely because its secret settings history is incomplete or could not be read. Your message was not sent and you were not charged.';
export const SECRET_HISTORY_UNRECORDED = 'secret_history_unrecorded';

export const isScrubRefusalCode = (code: unknown) => code === 'scrub_unavailable' || code === SECRET_HISTORY_UNRECORDED;

export type SecretsAction = 'work' | 'answer' | 'access';
type SecretsRefusal = SecretsAction | 'trigger' | 'repeat' | 'legacy' | 'peer' | 'possible' | 'openDesktop' | 'download' | 'preview' | 'logs';

/** Explains a secrets refusal and how to proceed. Use possible where the refusal does not confirm secret history. */
export function secretsRefusalWords(action: SecretsRefusal, caller: 'member' | 'key' = 'member'): string {
  const work = `${secretHeld} Only ${startWithSecrets}`;
  const next = caller === 'member' ? askForSecrets : useSecretsKey;
  switch (action) {
    case 'work': return `${work} ${next}`;
    case 'answer': return `${secretHeld} Only people with secrets access can answer its permission questions. ${next}`;
    case 'access': return `${secretHeld} This action requires secrets access. ${next}`;
    case 'trigger': return `${work} Ask someone with secrets access to save a new copy of this schedule or webhook.`;
    case 'repeat': return `${work} Use chat with secrets access, or ask a member with secrets access to create a new schedule.`;
    case 'legacy': return `${work} Use chat with secrets access.`;
    case 'peer': return 'A Hoppy in this exchange has held a secret. Ask someone with secrets access to send the message directly in chat.';
    case 'openDesktop': return `Opening this desktop requires access to its owner's secrets. ${next}`;
    case 'download': return `Downloading this file requires access to the Hoppy and its secrets. ${next}`;
    case 'preview': return `This file may contain secrets. Only callers who can read this Hoppy's secrets can preview it. ${next}`;
    case 'logs': return `Logs can show secrets. ${caller === 'member' ? askForSecrets : 'Use an API key with the read and secrets scopes.'}`;
    case 'possible': return `If this Hoppy has held a secret, only ${startWithSecrets} ${askForSecrets}`;
  }
}

const triggerFailureWords = new Set([secretsRefusalWords('trigger'), secretsRefusalWords('repeat')]);

export function isTriggerSecretsRefusal(value: string): boolean {
  return triggerFailureWords.has(value);
}

const scopeRefusalWords = new Set(
  (['work', 'answer', 'access', 'openDesktop', 'download', 'preview', 'logs'] as const).flatMap(action =>
    [secretsRefusalWords(action), secretsRefusalWords(action, 'key')]),
);

export function isSecretsScopeRefusal(value: string): boolean {
  return scopeRefusalWords.has(value);
}
