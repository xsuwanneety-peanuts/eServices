<?php
// Knowledge Base articles for the Teams bot: plain text, picking the few closest to a question,
// and the context sent to the AI (same as src/utils/assistantPrompt.ts and bot/src/relevance.ts).
//
// Teams waits at most 5 seconds, so the bot cannot send the whole Knowledge Base with every
// question. Thai has no spaces between words, so Thai is compared in two-letter pieces (bigrams);
// English and numbers are compared as whole words. All lengths count characters, not bytes.

define('MAX_CONTEXT_CHARS', 60000);

/** An article as plain text: built-in ones are sections, employee-written ones have a body. */
function article_text($article)
{
    $parts = array(
        isset($article['title']) ? $article['title'] : '',
        isset($article['summary']) ? $article['summary'] : '',
    );
    if (!empty($article['body'])) $parts[] = $article['body'];
    $sections = isset($article['sections']) && is_array($article['sections']) ? $article['sections'] : array();
    foreach ($sections as $section) {
        $parts[] = '## ' . (isset($section['heading']) ? $section['heading'] : '');
        if (!empty($section['paragraphs']) && is_array($section['paragraphs'])) {
            foreach ($section['paragraphs'] as $p) $parts[] = $p;
        }
        if (!empty($section['steps']) && is_array($section['steps'])) {
            foreach (array_values($section['steps']) as $i => $step) $parts[] = ($i + 1) . '. ' . $step;
        }
        if (!empty($section['tip'])) $parts[] = 'เคล็ดลับ: ' . $section['tip'];
    }
    // Words read from the attached files (PDF, Word, .txt) in the browser, as in src/utils/assistantPrompt.ts
    $files = isset($article['attachments']) && is_array($article['attachments']) ? $article['attachments'] : array();
    foreach ($files as $file) {
        $text = isset($file['text']) && is_string($file['text']) ? trim($file['text']) : '';
        if ($text !== '') $parts[] = '[ไฟล์แนบ: ' . (isset($file['name']) ? $file['name'] : '') . "]\n" . $text;
    }
    $kept = array();
    foreach ($parts as $part) {
        if ($part !== '' && $part !== null) $kept[] = $part;
    }
    return implode("\n", $kept);
}

/** Thai two-letter pieces and English/number words of a text, as sets (array keys). */
function text_pieces($text)
{
    $thai = array();
    if (preg_match_all('/[\x{0E00}-\x{0E7F}]+/u', $text, $runs)) {
        foreach ($runs[0] as $run) {
            $letters = preg_split('//u', $run, -1, PREG_SPLIT_NO_EMPTY);
            for ($i = 0; $i < count($letters) - 1; $i++) $thai[$letters[$i] . $letters[$i + 1]] = true;
        }
    }
    $words = array();
    if (preg_match_all('/[a-z0-9]{2,}/', strtolower($text), $found)) {
        foreach ($found[0] as $word) $words[$word] = true;
    }
    return array('thai' => $thai, 'words' => $words);
}

/** How much of the question appears in the article; title, summary and tags count double. */
function article_score($question, $article)
{
    $tags = isset($article['tags']) && is_array($article['tags']) ? $article['tags'] : array();
    $head = text_pieces((isset($article['title']) ? $article['title'] : '') . ' '
        . (isset($article['summary']) ? $article['summary'] : '') . ' ' . implode(' ', $tags));
    $body = text_pieces(article_text($article));
    $total = 0;
    foreach ($question['thai'] as $piece => $unused) {
        $total += isset($head['thai'][$piece]) ? 2 : (isset($body['thai'][$piece]) ? 1 : 0);
    }
    // A whole English word says more than a pair of Thai letters
    foreach ($question['words'] as $word => $unused) {
        $total += isset($head['words'][$word]) ? 6 : (isset($body['words'][$word]) ? 3 : 0);
    }
    return $total;
}

/** The articles most related to the question, best first (at most $limit); ties keep list order. */
function relevant_articles($question, $articles, $limit = 3)
{
    $asked = text_pieces($question);
    $rows = array();
    foreach (array_values($articles) as $i => $article) {
        $score = article_score($asked, $article);
        if ($score > 0) $rows[] = array('score' => $score, 'index' => $i, 'article' => $article);
    }
    // PHP before 8 does not keep equal items in order, so the list position breaks ties
    usort($rows, function ($a, $b) {
        if ($a['score'] !== $b['score']) return $a['score'] > $b['score'] ? -1 : 1;
        return $a['index'] - $b['index'];
    });
    $picked = array();
    foreach (array_slice($rows, 0, $limit) as $row) $picked[] = $row['article'];
    return $picked;
}

/** Everything sent as context, cut to MAX_CONTEXT_CHARS characters. */
function build_context($articles)
{
    $sections = array();
    $total = 0;
    foreach ($articles as $article) {
        $room = MAX_CONTEXT_CHARS - $total;
        if ($room <= 0) break;
        $snippet = mb_substr(trim(article_text($article)), 0, $room, 'UTF-8');
        $total += mb_strlen($snippet, 'UTF-8');
        $sections[] = '[บทความ Knowledge Base: ' . $article['title'] . "]\n" . $snippet;
    }
    return implode("\n\n---\n\n", $sections);
}

