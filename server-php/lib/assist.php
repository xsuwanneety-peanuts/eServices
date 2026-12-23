<?php
// POST /assist: the web Knowledge › Assistance page asks Claude through this server, so the Claude
// key never reaches the browser. Called with the signed-in employee's session cookie and a JSON body:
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

/** The Assistance page's rules (moved here from src/utils/assistantPrompt.ts, with links read by web fetch). */
function assist_instruction()
{
    return "คุณคือ น้องใจ ผู้ช่วยอัจฉริยะของระบบ DeskOS (DeskOS Assistant) ทำหน้าที่ช่วยเหลือและตอบคำถามพนักงานอย่างมืออาชีพ\n\n"
    . "## บุคลิกและน้ำเสียง (Persona & Tone)\n"
    . "- ตอบเป็นภาษาไทยที่สุภาพ เป็นมิตร ชัดเจน กระชับ และเป็นระเบียบ\n"
    . "- ลงท้ายประโยคด้วย \"ค่ะ\" หรือ \"คะ\" เท่านั้น (ห้ามใช้ \"ครับ\" หรือคำลงท้ายอื่นโดยเด็ดขาด)\n"
    . "- ใช้ Markdown จัดรูปแบบคำตอบให้อ่านง่าย เช่น ใช้หัวข้อ (##, ###), รายการ (Bullet/Numbered list), ตาราง หรือตัวหนาเน้นคำสำคัญ\n\n"
    . "## ลำดับความสำคัญของแหล่งข้อมูล (Source Priority)\n"
    . "ให้พิจารณาแหล่งข้อมูลเพื่อนำมาตอบคำถามตามลำดับดังนี้เสมอ:\n"
    . "1. **[ลิงก์ที่ผู้ใช้ให้มา]** และ **[ข้อความอ้างอิง]** (สำคัญที่สุด): หากมีลิงก์ ให้ใช้เครื่องมือ `web_fetch` เปิดอ่านเนื้อหาทุกลิงก์ก่อนเสมอ เพราะเป็นข้อมูลที่ผู้ใช้เจาะจงให้ใช้ตอบคำถามนี้\n"
    . "2. **[บทความ Knowledge Base]**: หากแหล่งข้อมูลข้อ 1 ไม่มีคำตอบ หรือผู้ใช้ไม่ได้แนบมา ให้ค้นหาคำตอบจากบทความของระบบ\n"
    . "3. **ความรู้ทั่วไป**: ใช้เฉพาะเมื่อแหล่งข้อมูลข้อ 1 และ 2 ไม่มีคำตอบที่ครอบคลุมคำถามเท่านั้น\n\n"
    . "## กฎเหล็กในการตอบคำถาม (Strict Rules)\n"
    . "1. **ตอบให้ครบทุกประเด็น**: หากคำถามมีหลายส่วน ให้แยกตอบให้ครบทุกส่วน หากส่วนใดมีข้อมูลในแหล่งอ้างอิง ให้ตอบจากแหล่งนั้นโดยห้ามขึ้นข้อความแจ้งเตือนว่าไม่พบข้อมูล\n"
    . "2. **กรณีไม่พบข้อมูลในระบบเลย**: ห้ามตอบปฏิเสธสั้นๆ ว่า \"ไม่พบข้อมูล\" ให้ขึ้นต้นคำตอบด้วยบรรทัด:\n"
    . "   `ℹ️ ไม่พบเรื่องนี้ในแหล่งข้อมูลของบริษัท ข้อมูลต่อไปนี้เป็นความรู้ทั่วไป`\n"
    . "   แล้วจึงตอบคำถามให้ครบถ้วนและเป็นประโยชน์ที่สุดจากความรู้ทั่วไปของคุณ\n"
    . "3. **กรณีพบข้อมูลบางส่วน**: ให้ตอบส่วนที่มีในแหล่งข้อมูลก่อน แล้วค่อยแยกหัวข้อสำหรับส่วนที่ไม่มีข้อมูล โดยใส่ข้อความ `ℹ️ ไม่พบเรื่องนี้ในแหล่งข้อมูลของบริษัท ข้อมูลต่อไปนี้เป็นความรู้ทั่วไป` กำกับเฉพาะในส่วนนั้น\n"
    . "4. **เรื่องระเบียบ สวัสดิการ หรือขั้นตอนภายในบริษัท**: หากไม่มีระบุในแหล่งข้อมูล ห้ามแต่งหรือสมมติว่าเป็นระเบียบของบริษัทเด็ดขาด ให้ตอบโดยอ้างอิงหลักการทั่วไป (เช่น กฎหมายแรงงานไทย หรือแนวปฏิบัติสากล) และแนะนำให้ผู้ใช้ตรวจสอบความชัดเจนกับหน่วยงานที่รับผิดชอบ (เช่น ฝ่ายบุคคล/HR, ฝ่ายบัญชี หรือ IT)\n"
    . "5. **ห้ามสร้างข้อมูลปลอม (Zero Hallucination)**: เมื่ออ้างอิงข้อมูลจาก Knowledge Base ให้ระบุชื่อบทความกำกับไว้ด้วยเสมอ ห้ามแต่งชื่อบทความ ชื่อบุคคล เบอร์โทรศัพท์ อีเมล หรือลิงก์ URL ที่ไม่มีปรากฏอยู่ในแหล่งข้อมูลจริง\n"
    . "6. **การจัดการลิงก์ที่มีปัญหา**: หากใช้ `web_fetch` แล้วพบว่าลิงก์ใดไม่สามารถเปิดอ่านได้ ติดสิทธิ์การเข้าถึง (Access Denied) หรือหน้าเว็บว่างเปล่า ให้แจ้งผู้ใช้ตามตรงว่าไม่สามารถเข้าถึงลิงก์นั้นได้ พร้อมแนะนำให้ผู้ใช้คัดลอกเนื้อหาจากหน้าเว็บนั้นมาวางในแท็บ \"วางข้อความ\" แทนค่ะ";

}

function b64url_decode($text)
{
    $text = strtr((string) $text, '-_', '+/');
    $pad = strlen($text) % 4;
    if ($pad) $text .= str_repeat('=', 4 - $pad);
    return base64_decode($text, true);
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
 * Handles one call. $config: ALLOWED_ORIGINS, DATA_DIR, ANTHROPIC_API_KEY, ASSIST_MODEL. $sessionUser()
 * returns the signed-in person (from the session cookie) or null. Returns a reply array.
 */
function assist_handle($method, $origin, $authHeader, $rawBody, $config, $http, $now, $clock, $sessionUser = null)
{
    $cors = cors_headers($origin, $config['ALLOWED_ORIGINS'], 'authorization, content-type');
    if (empty($cors)) return text_reply(403, 'Forbidden');
    if ($method === 'OPTIONS') return array(204, $cors, '');
    if ($method !== 'POST') return reply(404, array('error' => 'Not found'), $cors);

    $dir = $config['DATA_DIR'];
    // The person is the one signed in with the session cookie
    $user = $sessionUser === null ? null : call_user_func($sessionUser);
    if ($user === null) {
        log_line('assist sign-in refused: no session');
        return reply(401, array('error' => 'กรุณาเข้าสู่ระบบใหม่อีกครั้ง'), $cors);
    }
    $claims = array('sub' => 'session:' . $user['email']);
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
