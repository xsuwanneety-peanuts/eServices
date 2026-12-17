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
    'SERVICE_ACCOUNT_FILE' => 'C:\\Secrets\\deskos-dev\\firebase-service-account.json',
    // Folder the server may write to (rate limits, token cache), outside the web folder
    'DATA_DIR' => 'C:\\Secrets\\deskos-dev\\data',

    // ---- Teams bot (UAT only; leave empty on dev) ----
    // Web API key of the Firebase project (public value, same as VITE_FIREBASE_API_KEY)
    'FIREBASE_API_KEY' => '',
    // The bot's own Firebase account
    'BOT_EMAIL' => 'teams-bot@jmi.local',
    // Claude API key for the Teams bot and the web Assistance page (Claude Console > API keys,
    // the company account; it needs credit). Keep secret.
    'ANTHROPIC_API_KEY' => '',
    // Optional: the bot's model, default claude-opus-5-5
    'CLAUDE_MODEL' => '',
    // Optional: the Assistance page's model, default claude-haiku-5-5 (its contexts are long)
    'ASSIST_MODEL' => '',
    // Security token Teams showed when the outgoing webhook was made
    'TEAMS_HMAC_SECRET' => '',
    // Teams Workflow "Post to a channel when a webhook request is received" (keep secret)
    'TEAMS_WORKFLOW_URL' => '',

    // ---- SQL Server (from Task 1; leave DB_SERVER empty until the database is ready) ----
    // host,port of the SQL Server; the database is DeskOS_Dev or DeskOS_UAT
    'DB_SERVER' => '',
    'DB_NAME' => 'DeskOS_Dev',
    // A SQL login for this app only (not sa); empty = Windows sign-in (IIS only)
    'DB_USER' => '',
    'DB_PASS' => '',
    // '1' accepts the server's own certificate; '0' once it has one from a trusted authority
    'DB_TRUST_CERT' => '1',

    // ---- Sign-in (Task 2) ----
    // 'firebase' (stage 1: /otp/* gives the web a Firebase token) or 'session' (the server's own sign-in, /api/*)
    'AUTH_MODE' => 'firebase',
    // Needed with 'session': a long random secret that signs the OTP proofs, e.g. from: openssl rand -hex 32
    'APP_SECRET' => '',
    // System admins, comma-separated (instead of the web's VITE_ADMIN_EMAILS)
    'ADMIN_EMAILS' => '',
    // "Remember me" lasts this many days; the web asks for changes every POLL_SECONDS seconds
    'REMEMBER_DAYS' => '30',
    'POLL_SECONDS' => '12',
);
