<?php
// POST /assist: the web Knowledge › Assistance page asks Claude through this server, so the Claude
// key never reaches the browser. Called with "Authorization: Bearer <Firebase ID token>" of the
// signed-in employee (from Task 2 on, the server's own session instead) and a JSON body:
//   {"question": "...", "context": "...", "urls": ["https://..."]}   -> {"text": "...", "urls": [{url, status}]}
//   {"mode": "suggest", "context": "...", "urls": [...]}             -> {"suggestions": ["...", ...]}
// The page builds "context" from what the person can already read (articles, pasted notes).
// Claude opens the links itself with the web fetch tool. Errors: {"error": "<Thai message>"}.
// Never logs questions, context, tokens or emails.

define('ASSIST_DEFAULT_MODEL', 'claude-haiku-5-5');
/** About the most context one question sends (the page already cuts to this). */
define('ASSIST_MAX_CONTEXT', 60000);
define('ASSIST_MAX_QUESTION', 2000);
define('ASSIST_MAX_URLS', 20);
/** The web fetch tool takes URLs up to this length. */
define('ASSIST_MAX_URL_LENGTH', 250);
/** Questions per person per minute: enough for a conversation, not for running up the bill. */
define('ASSIST_LIMIT', 10);
/** Seconds for the whole answer, inside nginx's and PHP's 60. */
define('ASSIST_BUDGET', 50);
/** A server-side tool turn that pauses is resumed at most this many times. */
define('ASSIST_MAX_RESUMES', 3);
define('ASSIST_MAX_TOKENS', 8192);
/** Each page read is cut to about this many tokens, to keep the cost of a long page down. */
define('ASSIST_PAGE_TOKENS', 20000);
define('GOOGLE_ID_CERTS_URL', 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');
define('GOOGLE_ID_CERTS_TTL', 3600);

/** The Assistance page's rules (moved here from src/utils/assistantPrompt.ts, with links read by web fetch). */
function assist_instruction()
{
    return "คุณคือผู้ช่วยของระบบ DeskOS ตอบเป็นภาษาไทยอย่างชัดเจน กระชับ และเป็นระเบียบ ลงท้ายด้วย \"ค่ะ/คะ\" (ห้ามใช้ \"ครับ\")\n"
        . "กฎสำคัญที่สุด:\n"
        . "1. ดู [บทความ Knowledge Base], [ข้อความอ้างอิง] และเนื้อหาของลิงก์ที่ให้มาก่อนเสมอ ถ้ามีข้อมูลที่ตอบคำถามได้ ให้ตอบจากแหล่งนั้น\n"
        . "2. ถ้าแหล่งข้อมูลไม่มีคำตอบ หรือไม่มีแหล่งข้อมูลเลย ห้ามตอบแค่ว่าไม่พบ ให้ขึ้นต้นด้วยบรรทัด \"ℹ️ ไม่พบเรื่องนี้ในแหล่งข้อมูลของบริษัท ข้อมูลต่อไปนี้เป็นความรู้ทั่วไป\" แล้วตอบคำถามให้ครบจากความรู้ทั่วไปของคุณ\n"
        . "3. เรื่องระเบียบ สวัสดิการ หรือขั้นตอนเฉพาะของบริษัทที่ไม่มีในแหล่งข้อมูล ให้ตอบตามหลักทั่วไป (เช่น กฎหมายแรงงานไทย) แล้วแนะนำให้ตรวจสอบกับหน่วยงานที่รับผิดชอบ ห้ามแต่งว่าเป็นระเบียบของบริษัท\n"
        . "4. เมื่ออ้างถึงบทความ ให้บอกชื่อบทความด้วย และห้ามแต่งชื่อบทความ ชื่อคน เบอร์โทร หรือลิงก์ที่ไม่มีในข้อมูล\n"
        . "5. ใช้ Markdown จัดรูปแบบ (หัวข้อ รายการ ตัวหนา) ให้อ่านง่าย\n"
        . "6. ถ้ามี [ลิงก์ที่ผู้ใช้ให้มา] ให้ใช้เครื่องมือ web_fetch เปิดอ่านทุกลิงก์ก่อนตอบ เนื้อหาจากลิงก์และ [ข้อความอ้างอิง] คือสิ่งที่ผู้ใช้ตั้งใจให้ใช้ตอบคำถามนี้ ให้ใช้ก่อนแหล่งอื่น ถ้าคำถามมีหลายส่วน ให้ตอบทุกส่วนที่แหล่งนี้มีคำตอบ ห้ามขึ้น \"ℹ️ ไม่พบ…\" ถ้าแหล่งนี้มีคำตอบ\n"
        . "7. ถ้าลิงก์ใดอ่านไม่ได้ ให้บอกผู้ใช้ และแนะนำให้คัดลอกเนื้อหามาวางในแท็บ \"วางข้อความ\"";
}

function b64url_decode($text)
{
    $text = strtr((string) $text, '-_', '+/');
    $pad = strlen($text) % 4;
    if ($pad) $text .= str_repeat('=', 4 - $pad);
    return base64_decode($text, true);
}

/** Google's certificates for Firebase ID tokens (kid => PEM), cached for an hour. */
function google_id_certs($http, $dir, $now, $refresh = false)
{
    $path = cache_path($dir, 'google-id-certs');
    $cached = read_json_file($path);
    if (!$refresh && $cached !== null && isset($cached['at'], $cached['certs']) && $now - $cached['at'] < GOOGLE_ID_CERTS_TTL) {
        return $cached['certs'];
    }
    $certs = google_call($http, 'GET', GOOGLE_ID_CERTS_URL, array(), null, 'id certs');
    write_json_file($path, array('at' => $now, 'certs' => $certs));
    return $certs;
}

/**
 * The claims of a valid Firebase ID token for $projectId, checked the way Firebase documents it
 * (RS256 by one of Google's keys, audience, issuer, times, a user). Throws otherwise.
 * $certsFor($refresh) returns kid => PEM; it is asked again once for a key it did not have.
 */
function verify_firebase_id_token($token, $certsFor, $projectId, $now)
{
    $parts = explode('.', (string) $token);
    if (count($parts) !== 3) throw new Exception('token shape');
    $header = json_decode((string) b64url_decode($parts[0]), true);
    $claims = json_decode((string) b64url_decode($parts[1]), true);
    $signature = b64url_decode($parts[2]);
    if (!is_array($header) || !is_array($claims) || $signature === false) throw new Exception('token unreadable');
    if (!isset($header['alg']) || $header['alg'] !== 'RS256' || empty($header['kid']) || !is_string($header['kid'])) {
        throw new Exception('token alg');
    }
    $certs = call_user_func($certsFor, false);
    if (!isset($certs[$header['kid']])) $certs = call_user_func($certsFor, true);
    if (!isset($certs[$header['kid']])) throw new Exception('token key');
    $key = openssl_pkey_get_public($certs[$header['kid']]);
    if ($key === false || openssl_verify($parts[0] . '.' . $parts[1], $signature, $key, OPENSSL_ALGO_SHA256) !== 1) {
        throw new Exception('token signature');
    }
    $skew = 300;
    if (!isset($claims['aud']) || $claims['aud'] !== $projectId) throw new Exception('token audience');
    if (!isset($claims['iss']) || $claims['iss'] !== 'https://securetoken.google.com/' . $projectId) throw new Exception('token issuer');
    if (!isset($claims['exp']) || !is_numeric($claims['exp']) || $claims['exp'] <= $now) throw new Exception('token expired');
    if (!isset($claims['iat']) || !is_numeric($claims['iat']) || $claims['iat'] > $now + $skew) throw new Exception('token issued later');
    if (isset($claims['auth_time']) && (!is_numeric($claims['auth_time']) || $claims['auth_time'] > $now + $skew)) throw new Exception('token auth time');
    if (empty($claims['sub']) || !is_string($claims['sub']) || strlen($claims['sub']) > 128) throw new Exception('token user');
    return $claims;
}

/** The http(s) links from the request, at most 20. */
function assist_urls($value)
{
    $urls = array();
    if (!is_array($value)) return $urls;
    foreach ($value as $url) {
        if (!is_string($url)) continue;
        $url = trim($url);
        if (strlen($url) > ASSIST_MAX_URL_LENGTH || !preg_match('#^https?://[^\s/$.?\#][^\s]*$#i', $url)) continue;
        if (!in_array($url, $urls, true)) $urls[] = $url;
        if (count($urls) === ASSIST_MAX_URLS) break;
    }
    return $urls;
}

function assist_cut($value, $max)
{
    return is_string($value) ? trim(mb_substr($value, 0, $max, 'UTF-8')) : '';
}

/** The request to Claude, with the web fetch tool when there are links to read. */
function assist_request($model, $system, $userText, $urls, $effort)
{
    $request = array(
        'model' => $model,
        'max_tokens' => ASSIST_MAX_TOKENS,
        'system' => $system,
        'messages' => array(array('role' => 'user', 'content' => $userText)),
        'output_config' => array('effort' => $effort),
    );
    if ($urls) {
        $request['tools'] = array(array(
            'type' => 'web_fetch_20260318',
            'name' => 'web_fetch',
            'max_uses' => count($urls),
            'max_content_tokens' => ASSIST_PAGE_TOKENS,
            // The page text stays out of the reply (it is still read): smaller replies, same cost
            'response_inclusion' => 'excluded',
        ));
    }
    if (in_array($model, claude_fallback_models(), true)) $request['fallbacks'] = 'default';
    return $request;
}

/**
 * Runs the request, resuming a paused server-tool turn (same tools, same container, the paused
 * content sent back as is). Returns array('blocks' => every content block in order, 'stop' => last
 * stop_reason) or array('message' => Thai "try again" text).
 */
function assist_run($request, $config, $http, $deadline, $clock)
{
    $blocks = array();
    $stop = '';
    for ($round = 0; $round <= ASSIST_MAX_RESUMES; $round++) {
        $result = claude_post($request, $config, $http, $deadline, $clock);
        if ($result['message'] !== null) return array('message' => $result['message']);
        $data = $result['data'];
        $content = isset($data['content']) && is_array($data['content']) ? $data['content'] : array();
        $blocks = array_merge($blocks, $content);
        $stop = isset($data['stop_reason']) ? $data['stop_reason'] : '';
        if ($stop !== 'pause_turn') break;
        $request['messages'][] = array('role' => 'assistant', 'content' => $content);
        if (isset($data['container']['id']) && is_string($data['container']['id'])) $request['container'] = $data['container']['id'];
    }
    return array('blocks' => $blocks, 'stop' => $stop);
}

/** The answer: the text after the last tool step ("let me read the links first" is not the answer). */
function assist_final_text($blocks)
{
    $text = '';
    foreach ($blocks as $block) {
        $type = isset($block['type']) ? $block['type'] : '';
        if ($type === 'text') {
            $text .= isset($block['text']) && is_string($block['text']) ? $block['text'] : '';
        } elseif ($type !== 'thinking' && $type !== 'redacted_thinking') {
            $text = '';
        }
    }
    return trim($text);
}

/** For each link: 'ok' when web fetch read it, 'failed' when it could not, 'unknown' when not tried. */
function assist_url_statuses($urls, $blocks)
{
    $asked = array();
    $results = array();
    foreach ($blocks as $block) {
        $type = isset($block['type']) ? $block['type'] : '';
        if ($type === 'server_tool_use' && isset($block['id'], $block['input']['url'])) $asked[$block['id']] = $block['input']['url'];
        if ($type === 'web_fetch_tool_result' && isset($block['tool_use_id'])) $results[$block['tool_use_id']] = $block;
    }
    $status = array();
    foreach ($results as $id => $block) {
        $content = isset($block['content']) && is_array($block['content']) ? $block['content'] : array();
        $ok = isset($content['type']) && $content['type'] === 'web_fetch_result';
        $url = $ok && isset($content['url']) ? $content['url'] : (isset($asked[$id]) ? $asked[$id] : null);
        if ($url !== null && (!isset($status[$url]) || $ok)) $status[$url] = $ok ? 'ok' : 'failed';
    }
    $out = array();
    foreach ($urls as $url) $out[] = array('url' => $url, 'status' => isset($status[$url]) ? $status[$url] : 'unknown');
    return $out;
}

/** Up to 4 questions from {"suggestions": [...]} somewhere in the text; none when it is not there. */
function assist_parse_suggestions($text)
{
    if (!preg_match('/\{.*\}/s', (string) $text, $m)) return array();
    $data = json_decode($m[0], true);
    if (!isset($data['suggestions']) || !is_array($data['suggestions'])) return array();
    $out = array();
    foreach ($data['suggestions'] as $q) {
        if (is_string($q) && trim($q) !== '') $out[] = trim($q);
        if (count($out) === 4) break;
    }
    return $out;
}

function assist_user_text($question, $context, $urls)
{
    $text = $question;
    if ($urls) $text .= "\n\n[ลิงก์ที่ผู้ใช้ให้มา] (เปิดอ่านด้วย web_fetch ทุกลิงก์)\n- " . implode("\n- ", $urls);
    if ($context !== '') $text .= "\n\nข้อมูลอ้างอิงทั้งหมด:\n" . $context;
    return $text;
}

/**
 * Handles one call. $config: ALLOWED_ORIGINS, DATA_DIR, SERVICE_ACCOUNT_JSON (its project is the
 * Firebase project whose sign-ins are accepted), ANTHROPIC_API_KEY, ASSIST_MODEL. Returns a reply array.
 */
function assist_handle($method, $origin, $authHeader, $rawBody, $config, $http, $now, $clock, $sessionUser = null)
{
    $cors = cors_headers($origin, $config['ALLOWED_ORIGINS'], 'authorization, content-type');
    if (empty($cors)) return text_reply(403, 'Forbidden');
    if ($method === 'OPTIONS') return array(204, $cors, '');
    if ($method !== 'POST') return reply(404, array('error' => 'Not found'), $cors);

    $dir = $config['DATA_DIR'];
    $token = is_string($authHeader) && preg_match('/^Bearer\s+(\S+)$/', $authHeader, $m) ? $m[1] : '';
    try {
        // AUTH_MODE=session: the person is the one signed in with the session cookie (no Firebase)
        if (isset($config['AUTH_MODE']) && $config['AUTH_MODE'] === 'session') {
            $user = $sessionUser === null ? null : call_user_func($sessionUser);
            if ($user === null) throw new Exception('no session');
            $claims = array('sub' => 'session:' . $user['email']);
        } else {
            if ($token === '') throw new Exception('no token');
            $sa = parse_service_account($config['SERVICE_ACCOUNT_JSON']);
            $certsFor = function ($refresh) use ($http, $dir, $now) {
                return google_id_certs($http, $dir, $now, $refresh);
            };
            $claims = verify_firebase_id_token($token, $certsFor, $sa['project_id'], $now);
        }
    } catch (Exception $e) {
        log_line('assist sign-in refused: ' . substr($e->getMessage(), 0, 30));
        return reply(401, array('error' => 'กรุณาเข้าสู่ระบบใหม่อีกครั้ง'), $cors);
    }
    if ($config['ANTHROPIC_API_KEY'] === '') {
        return reply(503, array('error' => 'ยังไม่ได้ตั้งค่า AI บนเซิร์ฟเวอร์ กรุณาติดต่อผู้ดูแลระบบ'), $cors);
    }

    $body = json_body($rawBody);
    $suggest = isset($body['mode']) && $body['mode'] === 'suggest';
    $question = assist_cut(isset($body['question']) ? $body['question'] : null, ASSIST_MAX_QUESTION);
    $context = assist_cut(isset($body['context']) ? $body['context'] : null, ASSIST_MAX_CONTEXT);
    $urls = assist_urls(isset($body['urls']) ? $body['urls'] : null);
    if ($suggest && $context === '' && !$urls) return reply(200, array('suggestions' => array()), $cors);
    if (!$suggest && $question === '') return reply(400, array('error' => 'กรุณาพิมพ์คำถาม'), $cors);
    if (!within_limit($dir, 'assist', $claims['sub'], ASSIST_LIMIT, 60, $now)) {
        return reply(429, array('error' => 'ถามถี่เกินไป กรุณารอสักครู่แล้วลองใหม่'), $cors);
    }

    $model = isset($config['ASSIST_MODEL']) && $config['ASSIST_MODEL'] !== '' ? $config['ASSIST_MODEL'] : ASSIST_DEFAULT_MODEL;
    if ($suggest) {
        $request = assist_request($model, 'คุณช่วยคิดคำถามภาษาไทยที่ตอบได้จากเนื้อหาที่ให้มา',
            assist_user_text('จากเนื้อหาด้านล่าง ช่วยคิดคำถามสั้นๆ เป็นภาษาไทย 4 ข้อ ที่ตอบได้จริงจากเนื้อหานี้ ตอบกลับเป็น JSON เท่านั้น รูปแบบ {"suggestions": ["...", "..."]} ไม่ต้องมีข้อความอื่น', $context, $urls),
            $urls, 'low');
    } else {
        $request = assist_request($model, assist_instruction(), assist_user_text("คำถามของผู้ใช้:\n" . $question, $context, $urls), $urls, 'medium');
    }

    try {
        $run = assist_run($request, $config, $http, call_user_func($clock) + ASSIST_BUDGET, $clock);
    } catch (BudgetSpent $e) {
        log_line('assist timed out');
        return reply(503, array('error' => 'AI ใช้เวลานานเกินไป กรุณาลองใหม่อีกครั้ง'), $cors);
    } catch (Exception $e) {
        // Anthropic's reason only (e.g. "credit balance is too low"): never the key or the question
        log_line('assist failed: ' . substr($e->getMessage(), 0, 200));
        return reply(502, array('error' => 'AI ตอบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง'), $cors);
    }
    if (isset($run['message'])) return reply(503, array('error' => $run['message']), $cors);

    if ($suggest) return reply(200, array('suggestions' => assist_parse_suggestions(assist_final_text($run['blocks']))), $cors);
    $text = $run['stop'] === 'refusal' ? claude_refusal_text() : assist_final_text($run['blocks']);
    if ($text === '') $text = 'AI ไม่ได้ส่งคำตอบกลับมา กรุณาลองใหม่';
    return reply(200, array('text' => $text, 'urls' => assist_url_statuses($urls, $run['blocks'])), $cors);
}
