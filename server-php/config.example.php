<?php
// Copy to config.php ON THE SERVER and fill in. config.php is never put in git.
// Keep the key file and DATA_DIR OUTSIDE the web folder.

return array(
    // ---- OTP sign-in ----
    // Company Backoffice OTP API (sends and checks the codes)
    'OTP_API_URL' => 'https://backoffice.jaymartinsurance.co.th/page/login/service/getOTP.php',
    // Web pages allowed to call /otp/*, comma-separated.
    // dev: 'http://localhost:3000'   UAT: 'https://xsuwanneety-peanuts.github.io'
    'ALLOWED_ORIGINS' => 'http://localhost:3000',
    // Firebase service-account key file of the same project (dev or UAT), outside the web folder
    'SERVICE_ACCOUNT_FILE' => 'C:\\Secrets\\eservice-dev\\firebase-service-account.json',
    // Folder the server may write to (rate limits, token cache), outside the web folder
    'DATA_DIR' => 'C:\\Secrets\\eservice-dev\\data',

    // ---- Teams bot (UAT only; leave empty on dev) ----
    // Web API key of the Firebase project (public value, same as VITE_FIREBASE_API_KEY)
    'FIREBASE_API_KEY' => '',
    // The bot's own Firebase account
    'BOT_EMAIL' => 'teams-bot@jmi.local',
    // Which AI answers: 'gemini' (default) or 'claude' (draft: the team has not decided who pays yet)
    'AI_PROVIDER' => 'gemini',
    // Gemini API key from Google AI Studio
    'GEMINI_API_KEY' => '',
    // Optional: another model than the app's default (gemini-3.1-flash-lite)
    'GEMINI_MODEL' => '',
    // Only when AI_PROVIDER is 'claude': Claude API key (Claude Console > API keys; starts with sk-ant-;
    // the account needs credit). Keep secret.
    'ANTHROPIC_API_KEY' => '',
    // Optional: another Claude model than the default (claude-opus-5-5), e.g. claude-haiku-5-5
    'CLAUDE_MODEL' => '',
    // Security token Teams showed when the outgoing webhook was made
    'TEAMS_HMAC_SECRET' => '',
    // Teams Workflow "Post to a channel when a webhook request is received" (keep secret)
    'TEAMS_WORKFLOW_URL' => '',

    // ---- SQL Server (from Task 1; leave DB_SERVER empty until the database is ready) ----
    // host,port of the SQL Server; the database is EService_Dev or EService_UAT
    'DB_SERVER' => '',
    'DB_NAME' => 'EService_Dev',
    // A SQL login for this app only (not sa); empty = Windows sign-in (IIS only)
    'DB_USER' => '',
    'DB_PASS' => '',
    // '1' accepts the server's own certificate; '0' once it has one from a trusted authority
    'DB_TRUST_CERT' => '1',
);
