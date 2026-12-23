<?php
// Copy to config.php ON THE SERVER and fill in. config.php is never put in git.
// In Docker there is no config.php: the same names come from .env.prod (see .env.prod.example).
// Keep DATA_DIR OUTSIDE the web folder.

return array(
    // The web page allowed to call /assist, comma-separated (the site itself)
    'ALLOWED_ORIGINS' => 'https://deskos.jaymartinsurance.co.th',
    // Folder the server writes to (SQLite data, files, backups, rate limits), outside the web folder
    'DATA_DIR' => '/var/lib/deskos',

    // ---- Data ----
    // sqlite (DATA_DIR/deskos.sqlite) or sqlsrv; empty = sqlite unless DB_SERVER is set
    'DB_DRIVER' => 'sqlite',
    // SQL Server, when used: host,port; a SQL login for this app only (not sa)
    'DB_SERVER' => '',
    'DB_NAME' => 'DeskOS',
    'DB_USER' => '',
    'DB_PASS' => '',
    // '1' accepts the server's own certificate; '0' once it has one from a trusted authority
    'DB_TRUST_CERT' => '1',

    // ---- Sign-in ----
    // A long random secret, e.g. from: openssl rand -hex 32
    'APP_SECRET' => '',
    // System admins, comma-separated
    'ADMIN_EMAILS' => '',
    // "Remember me" lasts this many days; the web asks for changes every POLL_SECONDS seconds
    'REMEMBER_DAYS' => '30',
    'POLL_SECONDS' => '12',
    // OTP by JMI Core Email (company manual); see .env.prod.example for the full list
    'APP_ENV' => 'production',
    'ALLOWED_EMAIL_DOMAIN' => 'jaymartinsurance.co.th',
    'OTP_HMAC_SECRET' => '',
    'CORE_EMAIL_URL' => '',
    'CORE_EMAIL_TOKEN' => '',
    'CORE_EMAIL_SERVICE_NAME' => '',

    // ---- Claude: Teams bot and the web Assistance page ----
    // Claude API key (company account). Keep secret.
    'ANTHROPIC_API_KEY' => '',
    // Optional: the bot's model, default claude-opus-5-5
    'CLAUDE_MODEL' => '',
    // Optional: the Assistance page's model, default claude-haiku-5-5 (its contexts are long)
    'ASSIST_MODEL' => '',
    // Security token Teams showed when the outgoing webhook was made
    'TEAMS_HMAC_SECRET' => '',
    // Teams Workflow "Post to a channel when a webhook request is received" (keep secret)
    'TEAMS_WORKFLOW_URL' => '',
    // Teams bot answers through the JMT Bot API (น้องใจ-DeskOS) instead of Claude when this key is set
    'JMT_BOT_KEY' => '',
);
