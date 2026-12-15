# Remove Cloudflare: OTP and Teams bot on IIS/PHP — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A PHP app (`server-php/`) that does everything `otp-worker/` does and the Teams part of `bot/`, so the three Cloudflare Workers can be removed.

**Architecture:** Plain PHP, no Composer. Each endpoint is a thin file that calls a handler function in `lib/`; handlers take the parsed request, the config array and an `$http` callable, and return `array(status, headers, body)`, so tests run them with a fake `$http` and no network. Secrets live in a server-only `config.php` and a key file outside the web root.

**Tech Stack:** PHP 5.6–8.x (cURL, OpenSSL, mbstring, hash), IIS URL Rewrite, a tiny assert runner (`tests/run.php`), Node script for the knowledge export.

**Spec:** `docs/superpowers/specs/2026-12-15-remove-cloudflare-design.md`

## Global Constraints
- PHP 5.6 syntax only: no `??`, `?:` with null, `fn`, spread, scalar/return type declarations, `random_bytes` (use `openssl_random_pseudo_bytes`), `hash_equals` is fine (5.6+).
- Every JSON body and status matches the Worker: messages copied from `otp-worker/src/otp.ts` `MESSAGES` and bot texts (`HELP`, `BOT_INSTRUCTION`, `FOOTER`, reply strings) from `bot/src/index.ts`, character for character.
- Proof: `"<expiresAtMs>.<b64url HMAC-SHA256(key, email|ref|expiresAtMs)>"`, key = SHA-256 of `"otp-proof|" . <service-account file text>`, TTL 10 min.
- Rate limits per email: request 1 per 60 s, verify 5 per 60 s → 429 `MESSAGES.tooMany`, checked before any Backoffice call.
- CORS only for origins in `ALLOWED_ORIGINS`; anything else → 403 `Forbidden` with no CORS headers.
- Never log emails, codes, refs, tokens, questions, or any part of a secret; errors log a short name only.
- Teams: HMAC-SHA256 over the raw body with the base64-decoded secret, header `Authorization: HMAC <b64>`, constant-time compare; bad → 401.
- Gemini: models `[main, gemini-flash-lite-latest, gemini-flash-latest, main]` (deduplicated, main again last), 8 s each, retry on 404/429/500/503, main = `GEMINI_MODEL` or `gemini-3.1-flash-lite`, `maxOutputTokens` 1500; context = 3 closest articles (relevance as `bot/src/relevance.ts`) + titles of the rest; context cut at 60000 chars.
- Articles read as the bot account (custom token → `signInWithCustomToken` → ID token), cached 5 min in `DATA_DIR`; `kbArticles` where `visibility == 'all'`, plus `data/knowledge.json`.
- Nothing secret in the repo: `server-php/config.php` and `server-php/data/runtime/` git-ignored.

## Review Focus
1. Teams answers on IIS: the "รับคำถามแล้ว" reply must reach Teams before the Gemini call starts; if output buffering holds it, Teams times out — `teams.php` flushes with `Content-Length` + `Connection: close`, `ignore_user_abort(true)`, `set_time_limit(40)`; test asserts the handler returns the early reply and a deferred job.
2. Thai text: bigrams and the 60000-char cut must count characters, not bytes (`mb_*` with UTF-8); test with a Thai question picking the expected article.
3. Concurrent requests: rate-limit and token-cache files written with `LOCK_EX` and read tolerating a missing or half-written file; test a corrupt cache file is ignored.
4. A JSON body that is not an object (`"x"`, `[]`, invalid) → treated as `{}` → 400, never a PHP warning in the output; test each.
5. Proof from the old Worker or a different key file → 401 `wrongOtp` without calling Backoffice; test.

---

### Task 1: Test runner, OTP helpers, proof, rate limit, CORS

**Files:**
- Create: `server-php/tests/run.php` (loads every `tests/*_test.php`, functions `test($name, $fn)`, `eq($a, $b)`, `ok($cond)`, prints `PASS n / FAIL n`, exit 1 on any failure)
- Create: `server-php/lib/otp.php`, `server-php/lib/proof.php`, `server-php/lib/limit.php`, `server-php/lib/http.php`
- Test: `server-php/tests/otp_test.php`

**Interfaces:**
- Produces: `otp_messages()` array (keys as in `MESSAGES`); `normalize_email($raw)` → string|null; `is_otp($raw)` → bool; `parse_request_reply($body)` / `parse_verify_reply($body)` → `array('ok'=>bool,'ref'=>?,'message'=>?)`; `make_proof($secret,$email,$ref,$nowMs)`; `check_proof($secret,$email,$ref,$proof,$nowMs)` → bool; `within_limit($dir,$bucket,$email,$limit,$periodSec,$now)` → bool; `cors_headers($origin,$allowed)` → array; `json_body($raw)` → array; `reply($status,$body,$headers)` → `array($status,$headers,$jsonString)`.

- [ ] **Step 1:** Write tests: email trimmed/lower-cased, junk → null; `is_otp('123456')` true, `'12345a'` false; request reply needs status 200 + ref, HTML → unavailable, Backoffice message passed through; verify reply needs `message === 'success'`; proof round-trip ok, wrong email/ref false, expired false, garbage false; limit allows 1 then refuses within 60 s and allows after; corrupt limit file is ignored; CORS for listed origin has the 5 headers, other origin empty; `json_body('"x"')`, `'[]'`, `'{'` → `array()`.
- [ ] **Step 2:** Run `php server-php/tests/run.php` → FAIL (functions undefined).
- [ ] **Step 3:** Implement the four lib files.
- [ ] **Step 4:** Run → all PASS.
- [ ] **Step 5:** Commit `feat(server-php): OTP helpers, proof, rate limit, CORS`.

### Task 2: Google calls

**Files:**
- Create: `server-php/lib/google.php`
- Test: `server-php/tests/google_test.php` (throwaway RSA key made with `openssl_pkey_new` in the test)

**Interfaces:**
- Consumes: `http.php` — `$http` callable `function($method,$url,$headers,$body,$timeoutSec)` → `array('status'=>int,'body'=>string)` or throws `Exception` on network failure.
- Produces: `parse_service_account($json)` (throws `Exception('service account …')` without quoting input); `b64url($bytes)`; `sign_jwt($claims,$pem)`; `create_custom_token($sa,$uid,$now)`; `google_access_token($sa,$http,$cacheDir,$now)`; `lookup_user($sa,$email,$http,$cacheDir)` → `array('uid','disabled')`|null; `find_employee(...)` → `array('disabled')`|null; `create_user(...)` → uid; `bot_id_token($sa,$email,$apiKey,$http,$cacheDir,$now)` → idToken.

- [ ] **Step 1:** Tests: JWT verifies with `openssl_verify` against the public key, header `{"alg":"RS256","typ":"JWT"}`, custom-token claims (`aud` = identitytoolkit URL, `uid`, `exp = iat + 3600`); access token fetched once then served from cache; corrupt cache refetches; lookup/employee/create parse the Google JSON shapes used in `otp-worker/src/google.ts`; non-2xx throws; invalid key JSON throws a message without the input.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(server-php): Google OAuth, accounts, custom tokens`.

### Task 3: OTP endpoints

**Files:**
- Create: `server-php/lib/otp_routes.php`, `server-php/otp/request.php`, `server-php/otp/verify.php`, `server-php/lib/bootstrap.php` (loads `config.php`, builds `$http` with cURL, sends a reply array)
- Test: `server-php/tests/otp_routes_test.php`

**Interfaces:**
- Produces: `otp_handle($path,$method,$origin,$rawBody,$config,$http,$nowMs)` → reply array. `$path` is `/otp/request` or `/otp/verify`.

- [ ] **Step 1:** Port every case in `otp-worker/test/routes.test.ts` (the 24 `it` blocks: request/verify happy paths, OtpAgain, bad email, HTML/timeout → 502, empty ref, wrong code message, disabled meanwhile → 404 no token, CORS 403 and preflight 204, never echoes key, proof cross-use and age, 429 both routes without Backoffice call, create-on-request rules) plus Review Focus 4 and 5.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(server-php): /otp/request and /otp/verify`.

### Task 4: Knowledge export and article picking

**Files:**
- Create: `scripts/export-knowledge.mjs` (writes `server-php/data/knowledge.json` from `KNOWLEDGE_ARTICLES`, plus `server-php/tests/fixtures/relevance.json`: for 6 sample questions, Thai and English, the ids `relevantArticles` picks and the `articleText` of 2 articles)
- Modify: `package.json` — script `"export:knowledge": "node scripts/export-knowledge.mjs"` (uses Vite's `runnerImport`, already installed; no new dependency)
- Create: `server-php/lib/knowledge.php`
- Test: `server-php/tests/knowledge_test.php`

**Interfaces:**
- Produces: `article_text($a)`, `relevant_articles($question,$articles,$limit)`, `build_context($articles)` (60000-char cut, labels `[บทความ Knowledge Base: <title>]`, joined by `"\n\n---\n\n"`).

- [ ] **Step 1:** Write the export script; run `npm run export:knowledge`; both JSON files written.
- [ ] **Step 2:** Tests: PHP picks the same ids as the fixture for every question; `article_text` equals the fixture; context cut by characters (Review Focus 2).
- [ ] **Step 3:** Run → FAIL. **Step 4:** Implement. **Step 5:** Run → PASS.
- [ ] **Step 6:** Commit `feat(server-php): knowledge export and article picking`.

### Task 5: Teams bot

**Files:**
- Create: `server-php/lib/teams.php`, `server-php/lib/gemini.php`, `server-php/lib/bot.php`, `server-php/teams.php`, `server-php/index.php` (`{"ok":true,"service":"JMI E-Service Teams bot"}`)
- Test: `server-php/tests/bot_test.php`

**Interfaces:**
- Produces: `verify_teams_signature($raw,$auth,$secret)`; `question_from_teams_text($text)`; `teams_reply($text)`; `workflow_payload($asker,$question,$answer)`; `read_open_articles($config,$http,$cacheDir,$now)`; `bot_answer($question,$config,$http,$cacheDir,$deadline)` → text; `bot_handle($rawBody,$auth,$config,$http,$now)` → `array('reply'=>replyArray,'later'=>callable|null)`.

- [ ] **Step 1:** Tests: signature ok/bad/missing; question cleanup (`<at>`, tags, entities, spaces); short question → HELP; with Workflow URL → early reply text "รับคำถามแล้วค่ะ…" and a `later` job that posts the Adaptive Card (shape as `bot/src/teams.ts`) with FOOTER appended; without → answer in the reply; Gemini 503 then fallback answers; all fail → the Thai "ตอบช้ามาก" message; 429 → quota message; articles read as bot with Bearer ID token and cached; nothing logged contains the question.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement (`teams.php`: send early reply with `Content-Length`, `Connection: close`, flush, `ignore_user_abort(true)`, `set_time_limit(40)`, then run `later`). **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(server-php): Teams bot`.

### Task 6: IIS config, selftest, guide

**Files:**
- Create: `server-php/web.config` (rewrite `/otp/request`→`otp/request.php`, `/otp/verify`→`otp/verify.php`, `/teams`→`teams.php`; deny `lib/`, `tests/`, `data/`, `config.php`; PHP handler `responseBufferLimit="0"`), `server-php/config.example.php`, `server-php/selftest.php` (CLI only: PHP version, curl/openssl/mbstring, key file readable and parses, `DATA_DIR` writable, Google token, Gemini 1-line ping; prints ✓/✗, never prints secrets), `server-php/README.md` (Thai guide for IT: files, config, folders and permissions, URL Rewrite, FastCGI timeout ≥ 45 s, tests, cutover order from the spec)
- Modify: `.gitignore` (`server-php/config.php`, `server-php/data/runtime/`)

- [ ] **Step 1:** Write the files. **Step 2:** `php -l` every PHP file; `php server-php/tests/run.php` → PASS; `git check-ignore server-php/config.php` → matched.
- [ ] **Step 3:** Commit `feat(server-php): IIS config, selftest and guide for IT`.

Cutover (spec "ลำดับสลับระบบ") and deleting the Workers, `otp-worker/` and `bot/` wait for IT and are not in this plan.
