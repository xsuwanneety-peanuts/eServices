/** Settings of the Worker: [vars] in wrangler.toml, secrets set with `wrangler secret put`. */
export interface Env {
  // Public values (wrangler.toml)
  /** Web API key of the Firebase project (the same public value as in .env.production). */
  FIREBASE_API_KEY: string;
  FIREBASE_PROJECT_ID: string;
  /** Optional: another Claude model than claude-opus-5-5, e.g. claude-haiku-5-5. */
  CLAUDE_MODEL?: string;

  // Secrets (never in the repo)
  /** Claude API key from the Claude Console (company account). */
  ANTHROPIC_API_KEY: string;
  /** Security token Teams shows when the outgoing webhook is created. */
  TEAMS_HMAC_SECRET: string;
  /** The bot's own Firebase Authentication account, used to read the Knowledge Base and write Tickets. */
  BOT_EMAIL: string;
  /** The Firebase service-account key file (JSON) of FIREBASE_PROJECT_ID; the bot signs in with it. */
  FIREBASE_SERVICE_ACCOUNT: string;
  /**
   * Optional: URL of a Teams Workflow ("Post to a channel when a webhook request is received").
   * Answers that take longer than Teams' 5 seconds are posted there instead of being dropped.
   */
  TEAMS_WORKFLOW_URL?: string;
  /** Optional: enables POST /ask for other tools, called with "Authorization: Bearer <API_TOKEN>". */
  API_TOKEN?: string;
}
