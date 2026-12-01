export interface Env {
  DB: D1Database;
  CUSTOM_ITEMS_BUCKET?: R2Bucket;
  REVERB_API_TOKEN?: string;
  // eBay Sell APIs (src/ebay): production key set from developer.ebay.com (secrets). The RuName
  // is entered in Settings (ebay_settings.ru_name); EBAY_VERIFICATION_TOKEN is the token entered
  // for the Marketplace Account Deletion endpoint.
  EBAY_CLIENT_ID?: string;
  EBAY_CLIENT_SECRET?: string;
  EBAY_VERIFICATION_TOKEN?: string;
  // Sweetwater Gear Exchange Public API token (secret); GX_BASE_URL optionally points at the sandbox.
  GX_API_TOKEN?: string;
  GX_BASE_URL?: string;
  // Bearer token GX sends on webhook calls (we choose it; registered via /api/admin-v2/gx/webhook-config).
  GX_WEBHOOK_TOKEN?: string;
  APIFY_TOKEN: string;
  APIFY_FACEBOOK_ACTOR: string;
  APIFY_CRAIGSLIST_ACTOR: string;
  SITE_BASE_URL: string;
  MAX_IMAGES: string;
  AUTH_USER: string;
  AUTH_PASS: string;
  AUTH_SECRET: string;
  ASSOCIATE_MODE_TOKEN?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_WEBHOOK_SECRET_SANDBOX?: string;
  STRIPE_PUBLISHABLE_KEY?: string;
  STRIPE_CO_SALES_TAX_RATE_ID?: string;
  STRIPE_TERMINAL_READER_ID?: string;
  STRIPE_TERMINAL_READER_ID_SANDBOX?: string;
  // EasyPost shipping labels; sys_info.use_easypost_test picks which key is used.
  EASYPOST_API_KEY_TEST?: string;
  EASYPOST_API_KEY_PROD?: string;
  WEBHOOK_SECRET?: string;
  LISTING_JOBS: KVNamespace;
  GOOGLE_MAPS_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
  REPORT_QUEUE?: Queue<{ evaluationId: number }>;
  BROWSER?: Fetcher;
  // dncbudget — see dncbudget-spec.md. PLAID_ACCESS_TOKEN_TEST is a throwaway
  // single-token secret for the Stage 1 test buttons only; real per-Item
  // tokens move into D1 (dnc_budget_plaid_items) once that table exists.
  PLAID_CLIENT_ID?: string;
  PLAID_SECRET?: string;
  PLAID_ACCESS_TOKEN_TEST?: string;
  TEXTBELT_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  // CCG Eval connector (Claude custom connector). MCP_OWNER_PASSWORD is the secret the owner
  // types on the connector's sign-in page (separate from AUTH_PASS); MCP_HOST is its hostname.
  MCP_OWNER_PASSWORD?: string;
  MCP_HOST?: string;
  // "Eval in CCG" iOS share shortcut bearer token (secret). See src/eval/share.ts.
  SHARE_TOKEN?: string;
}
