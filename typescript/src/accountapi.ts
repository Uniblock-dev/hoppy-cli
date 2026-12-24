import type { CreditPurchaseAnswer, CreditPurchaseInput, CreditPurchaseStatusAnswer, CreditTermsAnswer } from './creditpurchase.ts';
import type { CreateGroup, Group, GroupDetail, GroupMember } from './groupchat.ts';
import type { AccountCredit, AccountTelemetry, ActivitySeen, ApiKey, AppAccount, AppConnectResult, AppTool, CatalogueApp, ChannelState, ConnectLink, Customer, CustomerScope, CustomerToken, FrontDoorMessage, GitHubInstallation, KeyExpiry, MemberStatus, Serving, Skill, SkillApplied, SlackDelivery, SlackInstallation, TelemetryChange, ToolServer, Tools, UsageZone } from './types.ts';
import { AgentHostError, type Inner, appAccountFields, appConnectFields, base64, connectorResponseFields, q, seg } from './wire.ts';
import type { Hoppy } from './index.ts';

export function accountApi(this: Hoppy, p: Inner) {
  const groups = {
    list: async () => (await this.request<{ groups: Group[] }>('GET', '/v1/groups')).groups,
    create: (input: CreateGroup) => this.request<Group>('POST', '/v1/groups', input),
    get: (id: string, opts: { limit?: number; before?: string } = {}) =>
      this.request<GroupDetail>('GET', `/v1/groups/${seg(id)}${q(opts)}`),
    addMember: (id: string, agentId: string) =>
      this.request<GroupMember>('POST', `/v1/groups/${seg(id)}/members`, { agentId }),
    removeMember: (id: string, agentId: string) =>
      this.request<null>('DELETE', `/v1/groups/${seg(id)}/members/${seg(agentId)}`),
    delete: (id: string) => this.request<null>('DELETE', `/v1/groups/${seg(id)}`),
  };

  const activity = {
    seen: (opts: { cursor?: string } = {}) =>
      this.request<ActivitySeen>('GET', `/v1/activity/seen${q(opts)}`),
    markSeen: async (itemId: string): Promise<void> => {
      await this.request<void>('PUT', '/v1/activity/seen', { itemId });
    },
  };

  const skills = {
    library: async () => (await this.request<{ skills: { name: string; description: string }[] }>('GET', '/v1/skills')).skills,
    list: async (agentId: string) => (await this.request<{ skills: Skill[] }>('GET', `/v1/agents/${seg(agentId)}/skills`)).skills,
    /** Replaces a named skill. Hoppy applies Markdown at next start or when idle with apply: true. */
    add: (agentId: string, skill: { name: string; text: string; apply?: boolean } | { name: string } | { zip: Uint8Array } | { text: string }) =>
      this.request<Skill & SkillApplied>('POST', `/v1/agents/${seg(agentId)}/skills`, typeof skill === 'object' && 'zip' in skill ? { zip: base64(skill.zip) } : skill),
    /** On Hoppy, applies at next start or once idle with apply: true. A standalone host restarts when idle. */
    remove: (agentId: string, name: string, opts: { apply?: boolean } = {}) =>
      this.request<({ name: string; removed: true } & SkillApplied) | null>('DELETE', `/v1/agents/${seg(agentId)}/skills/${seg(name)}${opts.apply ? '?apply=true' : ''}`),
  };

  const toolServers = {
    list: async (agentId: string) => (await this.request<{ servers: ToolServer[] }>('GET', `/v1/agents/${seg(agentId)}/tool-servers`)).servers,
    /** Checks that the server lists its tools before saving it. */
    add: (agentId: string, input: { name: string; url: string; headers?: Record<string, string> }) =>
      this.request<ToolServer>('POST', `/v1/agents/${seg(agentId)}/tool-servers`, input),
    remove: (agentId: string, serverId: string) => this.request<null>('DELETE', `/v1/agents/${seg(agentId)}/tool-servers/${seg(serverId)}`),
  };

  const tools = {
    list: (agentId: string) => this.request<Tools>('GET', `/v1/agents/${seg(agentId)}/tools`),
    /** The whole list of tools to turn off (up to 200); every other tool is on. */
    setOff: (agentId: string, off: string[]) => this.request<Tools>('PUT', `/v1/agents/${seg(agentId)}/tools`, { off }),
  };

  const channels = {
    kinds: async () => (await this.request<{ channels: Record<string, unknown>[] }>('GET', '/v1/channels')).channels,
    list: async (agentId: string) => (await this.request<{ channels: ChannelState[] }>('GET', `/v1/agents/${seg(agentId)}/channels`)).channels,
    get: (agentId: string, kind: string) => this.request<ChannelState>('GET', `/v1/agents/${seg(agentId)}/channels/${seg(kind)}`),
    connect: (agentId: string, kind: string, input: Record<string, unknown> & { allowed?: string[] }) =>
      this.request<ChannelState>('PUT', `/v1/agents/${seg(agentId)}/channels/${seg(kind)}`, input),
    disconnect: (agentId: string, kind: string) => this.request<ChannelState>('DELETE', `/v1/agents/${seg(agentId)}/channels/${seg(kind)}`),
    makeEmail: (agentId: string) => p.connectorReply(connectorResponseFields.makeEmailAddress,
      this.request<{ address: string }>('PUT', `/v1/agents/${seg(agentId)}/channels/email`)),
    releaseEmail: (agentId: string, address: string) => this.request<null>('DELETE', `/v1/agents/${seg(agentId)}/channels/email${q({ address })}`),
    /** Sends a verification code from the Hoppy's text number. Requires a workspace owner or admin. */
    startSmsSender: (agentId: string, number: string) =>
      p.connectorReply(connectorResponseFields.startSmsSender,
        this.request<{ number: string; expiresAt: string }>('POST', `/v1/agents/${seg(agentId)}/channels/sms/senders`, { number })),
    verifySmsSender: (agentId: string, number: string, code: string) =>
      p.connectorReply(connectorResponseFields.verifySmsSender,
        this.request<{ message: string } | null>('POST', `/v1/agents/${seg(agentId)}/channels/sms/senders/${seg(number)}/verify`, { code })),
    revokeSmsSender: (agentId: string, number: string) =>
      p.connectorReply(connectorResponseFields.revokeSmsSender,
        this.request<{ message: string } | null>('DELETE', `/v1/agents/${seg(agentId)}/channels/sms/senders/${seg(number)}`)),
    grantEmailSender: (agentId: string, personId: string, address: string) =>
      this.request<null>('PUT', `/v1/agents/${seg(agentId)}/channels/email/senders/${seg(personId)}${q({ address })}`),
    revokeEmailSender: (agentId: string, personId: string, address: string) =>
      this.request<null>('DELETE', `/v1/agents/${seg(agentId)}/channels/email/senders/${seg(personId)}${q({ address })}`),
  };

  const apps = {
    status: () => p.connectorReply({ available: true, unavailable: true, environment: true, provider: true },
      this.request<{ available: boolean; unavailable?: string; environment?: string }>('GET', '/v1/connectors')),
    search: (query = '', opts: { limit?: number; after?: string; refresh?: boolean } = {}) =>
      p.connectorReply(connectorResponseFields.searchApps,
        this.request<{ apps: CatalogueApp[]; total: number; next: string | null; readAt: string | null; stale?: boolean }>('GET',
          `/v1/connectors/apps${q({ q: query, limit: opts.limit, after: opts.after, refresh: opts.refresh ? 1 : undefined })}`)),
    get: (slug: string, opts: { refresh?: boolean } = {}) =>
      p.connectorReply(connectorResponseFields.getApp,
        this.request<CatalogueApp & { tools: AppTool[]; stale?: boolean }>('GET', `/v1/connectors/apps/${seg(slug)}${q({ refresh: opts.refresh ? 1 : undefined })}`)),
    accounts: async (opts: { includeLegacyGitHub?: boolean } = {}) => (await this.apps.accountPage(opts)).accounts,
    /** List connected accounts with the completeness flag when the brain provides it. */
    accountPage: (opts: { includeLegacyGitHub?: boolean } = {}) =>
      p.connectorReply({ accounts: [appAccountFields], complete: true },
        this.request<{ accounts: AppAccount[]; complete?: boolean }>('GET', `/v1/connectors/accounts${q({ includeLegacyGitHub: opts.includeLegacyGitHub ? 1 : undefined })}`)),
    /** Connects an app: a `ready` app is connected at once and answers its account; any other answers a sign-in link. */
    connect: (app: string, agentId?: string) =>
      p.connectorReply(appConnectFields, agentId
        ? this.request<AppConnectResult>('POST', `/v1/agents/${seg(agentId)}/connectors`, { app })
        : this.request<AppConnectResult>('POST', '/v1/connectors/accounts', { app })),
    /** A sign-in link, for apps whose `connect` is `link`. A `ready` app needs none: use `connect` for it. */
    connectLink: async (app: string, agentId?: string): Promise<ConnectLink> => {
      const made = await this.apps.connect(app, agentId);
      if (!('url' in made)) throw new Error('The app is connected already: it needs no sign-in link. Use apps.connect to get the account.');
      return made;
    },
    disconnect: (appAccountId: string) =>
      p.connectorReply({ status: true },
        this.request<{ status: 'removal_requested' } | null>('DELETE', `/v1/connectors/accounts/${seg(appAccountId)}`)),
    of: async (agentId: string) => (await p.connectorReply(connectorResponseFields.listAgentApps,
      this.request<{ accounts: AppAccount[] }>('GET', `/v1/agents/${seg(agentId)}/connectors`))).accounts,
    /** Grants an app to an agent. Connections that can make changes require a signed-in member. GitHub uses up to 20 repositories. */
    grant: (agentId: string, appAccountId: string, repositories?: string[]) =>
      p.connectorReply(connectorResponseFields.grantAppAccount,
        this.request<AppAccount & { repositories?: string[] }>('PUT', `/v1/agents/${seg(agentId)}/connectors/${seg(appAccountId)}`, repositories ? { repositories } : undefined)),
    revoke: (agentId: string, appAccountId: string) => this.request<null>('DELETE', `/v1/agents/${seg(agentId)}/connectors/${seg(appAccountId)}`),
    tools: async (agentId: string, appAccountId: string) => (await p.connectorReply(connectorResponseFields.listAppAccountTools,
      this.request<{ tools: AppTool[] }>('GET', `/v1/agents/${seg(agentId)}/connectors/${seg(appAccountId)}/tools`))).tools,
    /** @deprecated Connect the app in Hoppy to allow changes. */
    allowChanges: async (_appAccountId: string, _on: boolean): Promise<AppAccount & { allowChanges: boolean }> => {
      throw new AgentHostError(404, 'not_found', 'The app change switch has been removed. Connect the app in Hoppy to allow changes.');
    },
  };

  const github = {
    /** Reads live installation details, with up to 100 selected repositories and a repositoriesMore flag. */
    installations: () => p.connectorReply(connectorResponseFields.listGitHubInstallations,
      this.request<{ installations: GitHubInstallation[]; disconnected?: true }>('GET', '/v1/github/installations')),
    repositoryGrant: (installationId: number, agentId: string) =>
      this.request<{ repositories: string[]; writeRepositories: string[] }>('GET', `/v1/github/installations/${seg(String(installationId))}/grants/${seg(agentId)}`),
    /** Replaces a Hoppy's access for this installation. Empty lists remove access. Only members can save it. */
    setRepositoryGrant: (installationId: number, agentId: string, grant: { repositories: string[]; writeRepositories: string[] }) =>
      this.request<{ repositories: string[]; writeRepositories: string[] }>('PUT', `/v1/github/installations/${seg(String(installationId))}/grants/${seg(agentId)}`, grant),
    /** Opens GitHub to install the App or sign in to link an existing installation. */
    allowLink: (returnTo: string, options?: { mode: 'existing'; hint?: string }) =>
      this.request<{ url: string; expiresAt: string }>('POST', '/v1/github/installations', { returnTo, ...options }),
    /** Finishes the bind GitHub's return handed the page, in the session of the member who started it. */
    confirm: (bind: string, choice?: number) => this.request<unknown>('POST', '/v1/github/installations/confirm', { bind, choice }),
    remove: (installationId: number) => p.connectorReply(connectorResponseFields.removeGitHubInstallation,
      this.request<{ removed: number; uninstallUrl: string }>('DELETE', `/v1/github/installations/${seg(String(installationId))}`)),
  };

  const slack = {
    installations: () => p.connectorReply(connectorResponseFields.listSlackInstallations,
      this.request<{ installations: SlackInstallation[] }>('GET', '/v1/slack/installations')),
    installLink: (returnTo: string) => this.request<{ url: string; expiresAt: string }>('POST', '/v1/slack/installations', { returnTo }),
    /** Finishes the bind Slack's return handed the page, in the session of the member who started it. */
    confirm: (bind: string) => this.request<unknown>('POST', '/v1/slack/installations/confirm', { bind }),
    /** Revokes the displayed install with secrets scope. Omitting the revision also requires read. */
    remove: async (teamId: string, revision?: string): Promise<{ removed: string }> => {
      const selected = revision ?? (await this.slack.installations()).installations.find((row) => row.teamId === teamId)?.revision;
      return p.connectorReply(connectorResponseFields.removeSlackInstallation,
        this.request<{ removed: string }>('DELETE', `/v1/slack/installations/${seg(teamId)}${q({ revision: selected })}`));
    },
    deliveries: (signal?: AbortSignal) => this.request<{ deliveries: SlackDelivery[] }>('GET', '/v1/slack/deliveries', undefined, { signal }),
    retryDelivery: (id: string) => this.request<{ queued: boolean }>('POST', `/v1/slack/deliveries/${seg(id)}/retry`),
    link: (link: string, preview = false) => this.request<{ teamId: string; teamName: string; slackUser?: string; slackName?: string }>('POST', '/v1/slack/links', preview ? { link, preview } : { link }),
  };

  const keys = {
    list: async () => (await this.request<{ keys: ApiKey[] }>('GET', '/v1/keys')).keys,
    /** The answer carries the key, shown this once. A member session may give any scope its role holds; a key, only scopes it has. */
    create: (name: string, scopes: ('read' | 'agents' | 'secrets' | 'customers' | 'keys')[] = ['read'], expiry: KeyExpiry = {}) =>
      this.request<Omit<ApiKey, 'origin' | 'own'> & { key: string }>('POST', '/v1/keys', {
        name, scopes,
        ...(expiry.expiresInDays !== undefined && { expiresInDays: expiry.expiresInDays }),
        ...(expiry.expiresAt !== undefined && { expiresAt: expiry.expiresAt instanceof Date ? expiry.expiresAt.toISOString() : expiry.expiresAt }),
      }),
    revoke: (id: string) => this.request<null>('DELETE', `/v1/keys/${seg(id)}`),
  };

  const customers = {
    list: async () => {
      const endUsers: Customer[] = [];
      const seen = new Set<string>();
      let cursor: string | undefined;
      do {
        const page: { endUsers: Customer[]; cursor?: string } = await this.request('GET', `/v1/end-users${q({ cursor })}`);
        endUsers.push(...page.endUsers);
        cursor = page.cursor;
        if (cursor) {
          if (seen.has(cursor)) throw new Error('The customer list repeated a cursor.');
          seen.add(cursor);
        }
      } while (cursor);
      return endUsers;
    },
    get: (externalId: string) => this.request<Customer>('GET', `/v1/end-users/${seg(externalId)}`),
    set: (externalId: string, input: { displayName?: string | null; tokenCapMonthly?: number | null } = {}) =>
      this.request<Customer>('PUT', `/v1/end-users/${seg(externalId)}`, input),
    /** Their agents go with their files, and their tokens stop working. */
    delete: (externalId: string) => this.request<null>('DELETE', `/v1/end-users/${seg(externalId)}`),
    suspend: (externalId: string) => this.request<Customer>('POST', `/v1/end-users/${seg(externalId)}/suspend`),
    resume: (externalId: string) => this.request<Customer>('POST', `/v1/end-users/${seg(externalId)}/resume`),
    /** A token for the customer's browser: chat when no scopes are given, for ttlSeconds (30 to 3600, 900 by default). */
    token: (externalId: string, input: { scopes?: CustomerScope[]; ttlSeconds?: number } = {}) =>
      this.request<CustomerToken>('POST', `/v1/end-users/${seg(externalId)}/tokens`, input),
  };

  const frontDoor = {
    /** Sends to the customer's own agent. Reuse messageId for safe retries. timeoutMs bounds polling. */
    send: async (
      agentId: string,
      externalUserId: string,
      message: string,
      opts: { messageId?: string; waitSeconds?: number; pollMs?: number; timeoutMs?: number } = {}
    ): Promise<FrontDoorMessage> => {
      const deadline = p.clock().now() + (opts.timeoutMs ?? 600_000);
      const wait = opts.waitSeconds ?? 30;
      // The host holds this call up to wait seconds, so its timeout must outlast the hold.
      let r = await this.request<FrontDoorMessage>(
        'POST',
        `/v1/agents/${seg(agentId)}/messages`,
        { externalUserId, message, wait, ...(opts.messageId ? { messageId: opts.messageId } : {}) },
        { timeout: Math.max(p.timeout(), wait + 30) }
      );
      while (r.status === 'provisioning' || r.status === 'queued') {
        if (p.clock().now() >= deadline) throw new AgentHostError(202, 'message_timeout', `message ${r.messageId} is still ${r.status}; send it again with the same messageId, or get it, to keep waiting`);
        await p.clock().sleep(Math.min(opts.pollMs ?? 2000, Math.max(deadline - p.clock().now(), 0)));
        r = await this.request<FrontDoorMessage>('GET', `/v1/agents/${seg(agentId)}/messages/${seg(r.messageId)}`);
      }
      if (r.status === 'failed') throw new AgentHostError(200, 'message_failed', r.error ?? 'the agent failed to answer');
      return r;
    },
    get: (agentId: string, messageId: string) => this.request<FrontDoorMessage>('GET', `/v1/agents/${seg(agentId)}/messages/${seg(messageId)}`),
    serving: (agentId: string) => this.request<Serving>('GET', `/v1/agents/${seg(agentId)}/serving`),
    setServing: (agentId: string, input: { maxInstances?: number; warmPool?: number }) => this.request<Serving>('PUT', `/v1/agents/${seg(agentId)}/serving`, input),
  };

  const account = {
    status: () => this.request<{ members: MemberStatus[] }>('GET', '/v1/account/status'),
    telemetry: () => this.request<AccountTelemetry>('GET', '/v1/account/telemetry'),
    /** Whether viewers may read chat text in the workspace. The workspace owner or admin saves it in Hoppy. */
    viewerChats: () => this.request<{ viewers_read_chats: boolean }>('GET', '/v1/account/viewer-chats'),
    setTelemetry: (on: boolean) => this.request<AccountTelemetry>('PUT', '/v1/account/telemetry', { on }),
    telemetryChanges: () => this.request<{ changes: TelemetryChange[] }>('GET', '/v1/account/telemetry/changes'),
    members: () => this.request<unknown>('GET', '/v1/account/members'),
    /** The usage time zone that Today counts in: UTC until an admin saves one in Settings. */
    usageZone: () => this.request<UsageZone>('GET', '/v1/account/usage-zone'),
    /** Read workspace credit and automatic top up when available. Top up figures are exact decimal dollar strings. */
    credit: () => this.request<AccountCredit>('GET', '/v1/account/credit'),
    /** What each agent was charged this UTC month, split into its computer, texts and model calls. A viewer is refused (403). */
    creditByAgent: () => this.request<unknown>('GET', '/v1/account/credit/agents'),
    creditTerms: () => this.request<CreditTermsAnswer>('GET', '/v1/account/credit/purchase'),
    /** Opens a hosted Checkout session. Browsers supply the Origin header themselves. */
    startCreditPurchase: ({ credit, cancellationRightAcknowledged }: CreditPurchaseInput, origin?: string) =>
      this.request<CreditPurchaseAnswer>('POST', '/v1/account/credit/purchase', { credit, cancellationRightAcknowledged },
        origin === undefined ? {} : { headers: { Origin: origin } }),
    creditPurchaseStatus: (sessionId: string) =>
      this.request<CreditPurchaseStatusAnswer>('GET', `/v1/account/credit/purchase/${seg(sessionId)}`),
  };
  return { groups, activity, skills, toolServers, tools, channels, apps, github, slack, keys, customers, frontDoor, account };
}
