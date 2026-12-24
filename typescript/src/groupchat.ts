export type Group = { id: string; title: string; createdAt: string; createdByPersonId: string | null };
export type GroupMember = { agentId: string; addedAt: string; addedByPersonId: string | null; leftAt: string | null };
export type CreateGroup = { agentIds: string[]; title?: string };
export type AddGroupMember = { agentId: string };

export type GroupMessage = {
  agentId: string;
  messageId: string;
  role: 'user' | 'agent';
  text: string;
  status: 'done' | 'failed';
  at: string;
  files: { path: string; size: number; modifiedAt: string }[];
  stopped?: boolean;
  declinedQuestion?: 'live' | 'reply';
  author?: { kind: 'agent'; agentId: string } | { kind: 'member'; personId?: string; name?: string };
};

export type GroupTurn = {
  agentId: string;
  messageId: string;
  status: 'running' | 'waiting' | 'done' | 'failed';
  at: string;
  messages: GroupMessage[];
};

export type GroupDetail = {
  group: Group;
  members: GroupMember[];
  messages: GroupMessage[];
  nextCursor: string | null;
  turns: GroupTurn[];
};
