                                                                                                                                    
                                                                                   
                                                                                                                                                                                                                                                                                                                                                                                              
import { AgentHostError,             appAccountFields, appConnectFields, base64, connectorResponseFields, q, seg } from './wire.js';
                                        

export function accountApi(             p       ) {
  const groups = {
    list: async () => (await this.request                     ('GET', '/v1/groups')).groups,
    create: (input             ) => this.request       ('POST', '/v1/groups', input),
    get: (id        , opts                                      = {}) =>
      this.request             ('GET', `/v1/groups/${seg(id)}${q(opts)}`),
    addMember: (id        , agentId        ) =>
      this.request             ('POST', `/v1/groups/${seg(id)}/members`, { agentId }),
    removeMember: (id        , agentId        ) =>
      this.request      ('DELETE', `/v1/groups/${seg(id)}/members/${seg(agentId)}`),
    delete: (id        ) => this.request      ('DELETE', `/v1/groups/${seg(id)}`),
  };

  const activity = {
    seen: (opts                      = {}) =>
      this.request              ('GET', `/v1/activity/seen${q(opts)}`),
    markSeen: async (itemId        )                => {
      await this.request      ('PUT', '/v1/activity/seen', { itemId });
    },
  };

  const skills = {
    library: async () => (await this.request                                                     ('GET', '/v1/skills')).skills,
    list: async (agentId        ) => (await this.request                     ('GET', `/v1/agents/${seg(agentId)}/skills`)).skills,
    /** Replaces a named skill. Hoppy applies Markdown at next start or when idle with apply: true. */
    add: (agentId        , skill                                                                                                             ) =>
      this.request                      ('POST', `/v1/agents/${seg(agentId)}/skills`, typeof skill === 'object' && 'zip' in skill ? { zip: base64(skill.zip) } : skill),
    /** On Hoppy, applies at next start or once idle with apply: true. A standalone host restarts when idle. */
    remove: (agentId        , name        , opts                      = {}) =>
      this.request                                                         ('DELETE', `/v1/agents/${seg(agentId)}/skills/${seg(name)}${opts.apply ? '?apply=true' : ''}`),
  };

  const toolServers = {
    list: async (agentId        ) => (await this.request                           ('GET', `/v1/agents/${seg(agentId)}/tool-servers`)).servers,
    /** Checks that the server lists its tools before saving it. */
    add: (agentId        , input                                                                 ) =>
      this.request            ('POST', `/v1/agents/${seg(agentId)}/tool-servers`, input),
    remove: (agentId        , serverId        ) => this.request      ('DELETE', `/v1/agents/${seg(agentId)}/tool-servers/${seg(serverId)}`),
  };

  const tools = {
    list: (agentId        ) => this.request       ('GET', `/v1/agents/${seg(agentId)}/tools`),
    /** The whole list of tools to turn off (up to 200); every other tool is on. */
    setOff: (agentId        , off          ) => this.request       ('PUT', `/v1/agents/${seg(agentId)}/tools`, { off }),
  };

  const channels = {
    kinds: async () => (await this.request                                         ('GET', '/v1/channels')).channels,
    list: async (agentId        ) => (await this.request                              ('GET', `/v1/agents/${seg(agentId)}/channels`)).channels,
    get: (agentId        , kind        ) => this.request              ('GET', `/v1/agents/${seg(agentId)}/channels/${seg(kind)}`),
    connect: (agentId        , kind        , input                                                  ) =>
      this.request              ('PUT', `/v1/agents/${seg(agentId)}/channels/${seg(kind)}`, input),
    disconnect: (agentId        , kind        ) => this.request              ('DELETE', `/v1/agents/${seg(agentId)}/channels/${seg(kind)}`),
    makeEmail: (agentId        ) => p.connectorReply(connectorResponseFields.makeEmailAddress,
      this.request                     ('PUT', `/v1/agents/${seg(agentId)}/channels/email`)),
    releaseEmail: (agentId        , address        ) => this.request      ('DELETE', `/v1/agents/${seg(agentId)}/channels/email${q({ address })}`),
    /** Sends a verification code from the Hoppy's text number. Requires a workspace owner or admin. */
    startSmsSender: (agentId        , number        ) =>
      p.connectorReply(connectorResponseFields.startSmsSender,
        this.request                                       ('POST', `/v1/agents/${seg(agentId)}/channels/sms/senders`, { number })),
    verifySmsSender: (agentId        , number        , code        ) =>
      p.connectorReply(connectorResponseFields.verifySmsSender,
        this.request                            ('POST', `/v1/agents/${seg(agentId)}/channels/sms/senders/${seg(number)}/verify`, { code })),
    revokeSmsSender: (agentId        , number        ) =>
      p.connectorReply(connectorResponseFields.revokeSmsSender,
        this.request                            ('DELETE', `/v1/agents/${seg(agentId)}/channels/sms/senders/${seg(number)}`)),
    grantEmailSender: (agentId        , personId        , address        ) =>
      this.request      ('PUT', `/v1/agents/${seg(agentId)}/channels/email/senders/${seg(personId)}${q({ address })}`),
    revokeEmailSender: (agentId        , personId        , address        ) =>
      this.request      ('DELETE', `/v1/agents/${seg(agentId)}/channels/email/senders/${seg(personId)}${q({ address })}`),
  };

  const apps = {
    status: () => p.connectorReply({ available: true, unavailable: true, environment: true, provider: true },
      this.request                                                                    ('GET', '/v1/connectors')),
    search: (query = '', opts                                                        = {}) =>
      p.connectorReply(connectorResponseFields.searchApps,
        this.request                                                                                                      ('GET',
          `/v1/connectors/apps${q({ q: query, limit: opts.limit, after: opts.after, refresh: opts.refresh ? 1 : undefined })}`)),
    get: (slug        , opts                        = {}) =>
      p.connectorReply(connectorResponseFields.getApp,
        this.request                                                      ('GET', `/v1/connectors/apps/${seg(slug)}${q({ refresh: opts.refresh ? 1 : undefined })}`)),
    accounts: async (opts                                    = {}) => (await this.apps.accountPage(opts)).accounts,
    /** List connected accounts with the completeness flag when the brain provides it. */
    accountPage: (opts                                    = {}) =>
      p.connectorReply({ accounts: [appAccountFields], complete: true },
        this.request                                                ('GET', `/v1/connectors/accounts${q({ includeLegacyGitHub: opts.includeLegacyGitHub ? 1 : undefined })}`)),
    /** Connects an app: a `ready` app is connected at once and answers its account; any other answers a sign-in link. */
    connect: (app        , agentId         ) =>
      p.connectorReply(appConnectFields, agentId
        ? this.request                  ('POST', `/v1/agents/${seg(agentId)}/connectors`, { app })
        : this.request                  ('POST', '/v1/connectors/accounts', { app })),
    /** A sign-in link, for apps whose `connect` is `link`. A `ready` app needs none: use `connect` for it. */
    connectLink: async (app        , agentId         )                       => {
      const made = await this.apps.connect(app, agentId);
      if (!('url' in made)) throw new Error('The app is connected already: it needs no sign-in link. Use apps.connect to get the account.');
      return made;
    },
    disconnect: (appAccountId        ) =>
      p.connectorReply({ status: true },
        this.request                                        ('DELETE', `/v1/connectors/accounts/${seg(appAccountId)}`)),
    of: async (agentId        ) => (await p.connectorReply(connectorResponseFields.listAgentApps,
      this.request                            ('GET', `/v1/agents/${seg(agentId)}/connectors`))).accounts,
    /** Grants an app to an agent. Connections that can make changes require a signed-in member. GitHub uses up to 20 repositories. */
    grant: (agentId        , appAccountId        , repositories           ) =>
      p.connectorReply(connectorResponseFields.grantAppAccount,
        this.request                                          ('PUT', `/v1/agents/${seg(agentId)}/connectors/${seg(appAccountId)}`, repositories ? { repositories } : undefined)),
    revoke: (agentId        , appAccountId        ) => this.request      ('DELETE', `/v1/agents/${seg(agentId)}/connectors/${seg(appAccountId)}`),
    tools: async (agentId        , appAccountId        ) => (await p.connectorReply(connectorResponseFields.listAppAccountTools,
      this.request                      ('GET', `/v1/agents/${seg(agentId)}/connectors/${seg(appAccountId)}/tools`))).tools,
    /** @deprecated Connect the app in Hoppy to allow changes. */
    allowChanges: async (_appAccountId        , _on         )                                                  => {
      throw new AgentHostError(404, 'not_found', 'The app change switch has been removed. Connect the app in Hoppy to allow changes.');
    },
  };

  const github = {
    /** Reads live installation details, with up to 100 selected repositories and a repositoriesMore flag. */
    installations: () => p.connectorReply(connectorResponseFields.listGitHubInstallations,
      this.request                                                              ('GET', '/v1/github/installations')),
    repositoryGrant: (installationId        , agentId        ) =>
      this.request                                                         ('GET', `/v1/github/installations/${seg(String(installationId))}/grants/${seg(agentId)}`),
    /** Replaces a Hoppy's access for this installation. Empty lists remove access. Only members can save it. */
    setRepositoryGrant: (installationId        , agentId        , grant                                                         ) =>
      this.request                                                         ('PUT', `/v1/github/installations/${seg(String(installationId))}/grants/${seg(agentId)}`, grant),
    /** Opens GitHub to install the App or sign in to link an existing installation. */
    allowLink: (returnTo        , options                                      ) =>
      this.request                                    ('POST', '/v1/github/installations', { returnTo, ...options }),
    /** Finishes the bind GitHub's return handed the page, in the session of the member who started it. */
    confirm: (bind        , choice         ) => this.request         ('POST', '/v1/github/installations/confirm', { bind, choice }),
    remove: (installationId        ) => p.connectorReply(connectorResponseFields.removeGitHubInstallation,
      this.request                                           ('DELETE', `/v1/github/installations/${seg(String(installationId))}`)),
  };

  const slack = {
    installations: () => p.connectorReply(connectorResponseFields.listSlackInstallations,
      this.request                                        ('GET', '/v1/slack/installations')),
    installLink: (returnTo        ) => this.request                                    ('POST', '/v1/slack/installations', { returnTo }),
    /** Finishes the bind Slack's return handed the page, in the session of the member who started it. */
    confirm: (bind        ) => this.request         ('POST', '/v1/slack/installations/confirm', { bind }),
    /** Revokes the displayed install with secrets scope. Omitting the revision also requires read. */
    remove: async (teamId        , revision         )                               => {
      const selected = revision ?? (await this.slack.installations()).installations.find((row) => row.teamId === teamId)?.revision;
      return p.connectorReply(connectorResponseFields.removeSlackInstallation,
        this.request                     ('DELETE', `/v1/slack/installations/${seg(teamId)}${q({ revision: selected })}`));
    },
    deliveries: (signal              ) => this.request                                 ('GET', '/v1/slack/deliveries', undefined, { signal }),
    retryDelivery: (id        ) => this.request                     ('POST', `/v1/slack/deliveries/${seg(id)}/retry`),
    link: (link        , preview = false) => this.request                                                                              ('POST', '/v1/slack/links', preview ? { link, preview } : { link }),
  };

  const keys = {
    list: async () => (await this.request                    ('GET', '/v1/keys')).keys,
    /** The answer carries the key, shown this once. A member session may give any scope its role holds; a key, only scopes it has. */
    create: (name        , scopes                                                           = ['read'], expiry            = {}) =>
      this.request                                                  ('POST', '/v1/keys', {
        name, scopes,
        ...(expiry.expiresInDays !== undefined && { expiresInDays: expiry.expiresInDays }),
        ...(expiry.expiresAt !== undefined && { expiresAt: expiry.expiresAt instanceof Date ? expiry.expiresAt.toISOString() : expiry.expiresAt }),
      }),
    revoke: (id        ) => this.request      ('DELETE', `/v1/keys/${seg(id)}`),
  };

  const customers = {
    list: async () => {
      const endUsers             = [];
      const seen = new Set        ();
      let cursor                    ;
      do {
        const page                                            = await this.request('GET', `/v1/end-users${q({ cursor })}`);
        endUsers.push(...page.endUsers);
        cursor = page.cursor;
        if (cursor) {
          if (seen.has(cursor)) throw new Error('The customer list repeated a cursor.');
          seen.add(cursor);
        }
      } while (cursor);
      return endUsers;
    },
    get: (externalId        ) => this.request          ('GET', `/v1/end-users/${seg(externalId)}`),
    set: (externalId        , input                                                                   = {}) =>
      this.request          ('PUT', `/v1/end-users/${seg(externalId)}`, input),
    /** Their agents go with their files, and their tokens stop working. */
    delete: (externalId        ) => this.request      ('DELETE', `/v1/end-users/${seg(externalId)}`),
    suspend: (externalId        ) => this.request          ('POST', `/v1/end-users/${seg(externalId)}/suspend`),
    resume: (externalId        ) => this.request          ('POST', `/v1/end-users/${seg(externalId)}/resume`),
    /** A token for the customer's browser: chat when no scopes are given, for ttlSeconds (30 to 3600, 900 by default). */
    token: (externalId        , input                                                    = {}) =>
      this.request               ('POST', `/v1/end-users/${seg(externalId)}/tokens`, input),
  };

  const frontDoor = {
    /** Sends to the customer's own agent. Reuse messageId for safe retries. timeoutMs bounds polling. */
    send: async (
      agentId        ,
      externalUserId        ,
      message        ,
      opts                                                                                    = {}
    )                            => {
      const deadline = p.clock().now() + (opts.timeoutMs ?? 600_000);
      const wait = opts.waitSeconds ?? 30;
      // The host holds this call up to wait seconds, so its timeout must outlast the hold.
      let r = await this.request                  (
        'POST',
        `/v1/agents/${seg(agentId)}/messages`,
        { externalUserId, message, wait, ...(opts.messageId ? { messageId: opts.messageId } : {}) },
        { timeout: Math.max(p.timeout(), wait + 30) }
      );
      while (r.status === 'provisioning' || r.status === 'queued') {
        if (p.clock().now() >= deadline) throw new AgentHostError(202, 'message_timeout', `message ${r.messageId} is still ${r.status}; send it again with the same messageId, or get it, to keep waiting`);
        await p.clock().sleep(Math.min(opts.pollMs ?? 2000, Math.max(deadline - p.clock().now(), 0)));
        r = await this.request                  ('GET', `/v1/agents/${seg(agentId)}/messages/${seg(r.messageId)}`);
      }
      if (r.status === 'failed') throw new AgentHostError(200, 'message_failed', r.error ?? 'the agent failed to answer');
      return r;
    },
    get: (agentId        , messageId        ) => this.request                  ('GET', `/v1/agents/${seg(agentId)}/messages/${seg(messageId)}`),
    serving: (agentId        ) => this.request         ('GET', `/v1/agents/${seg(agentId)}/serving`),
    setServing: (agentId        , input                                              ) => this.request         ('PUT', `/v1/agents/${seg(agentId)}/serving`, input),
  };

  const account = {
    status: () => this.request                             ('GET', '/v1/account/status'),
    telemetry: () => this.request                  ('GET', '/v1/account/telemetry'),
    /** Whether viewers may read chat text in the workspace. The workspace owner or admin saves it in Hoppy. */
    viewerChats: () => this.request                                 ('GET', '/v1/account/viewer-chats'),
    setTelemetry: (on         ) => this.request                  ('PUT', '/v1/account/telemetry', { on }),
    telemetryChanges: () => this.request                                ('GET', '/v1/account/telemetry/changes'),
    members: () => this.request         ('GET', '/v1/account/members'),
    /** The usage time zone that Today counts in: UTC until an admin saves one in Settings. */
    usageZone: () => this.request           ('GET', '/v1/account/usage-zone'),
    /** Read workspace credit and automatic top up when available. Top up figures are exact decimal dollar strings. */
    credit: () => this.request               ('GET', '/v1/account/credit'),
    /** What each agent was charged this UTC month, split into its computer, texts and model calls. A viewer is refused (403). */
    creditByAgent: () => this.request         ('GET', '/v1/account/credit/agents'),
    creditTerms: () => this.request                   ('GET', '/v1/account/credit/purchase'),
    /** Opens a hosted Checkout session. Browsers supply the Origin header themselves. */
    startCreditPurchase: ({ credit, cancellationRightAcknowledged }                     , origin         ) =>
      this.request                      ('POST', '/v1/account/credit/purchase', { credit, cancellationRightAcknowledged },
        origin === undefined ? {} : { headers: { Origin: origin } }),
    creditPurchaseStatus: (sessionId        ) =>
      this.request                            ('GET', `/v1/account/credit/purchase/${seg(sessionId)}`),
  };
  return { groups, activity, skills, toolServers, tools, channels, apps, github, slack, keys, customers, frontDoor, account };
}
