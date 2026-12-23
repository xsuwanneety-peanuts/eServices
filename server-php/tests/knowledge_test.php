<?php
// Compares with what the TypeScript code gave (tests/fixtures/relevance.json, written once by the old
// export script) for the sample articles in tests/fixtures/knowledge.json (the articles that were built
// into the web until 2026-12-23; they are now ordinary articles on the server).

function sample_articles()
{
    return json_decode(file_get_contents(__DIR__ . '/fixtures/knowledge.json'), true);
}

function relevance_fixture()
{
    return json_decode(file_get_contents(__DIR__ . '/fixtures/relevance.json'), true);
}

function ids_of($articles)
{
    $ids = array();
    foreach ($articles as $a) $ids[] = $a['id'];
    return $ids;
}

function articles_by_id($ids)
{
    $picked = array();
    foreach ($ids as $id) {
        foreach (sample_articles() as $a) if ($a['id'] === $id) $picked[] = $a;
    }
    return $picked;
}

test('picks the same articles as the TypeScript bot for every sample question', function () {
    foreach (relevance_fixture()['picks'] as $case) {
        eq(ids_of(relevant_articles($case['question'], sample_articles())), $case['ids'], $case['question']);
    }
});

test('article_text matches the TypeScript text', function () {
    foreach (relevance_fixture()['texts'] as $case) {
        $found = articles_by_id(array($case['id']));
        eq(article_text($found[0]), $case['text'], $case['id']);
    }
});

test('build_context matches the TypeScript context', function () {
    $case = relevance_fixture()['context'];
    eq(build_context(articles_by_id($case['ids'])), $case['text']);
});

test('the context is cut by characters, not bytes', function () {
    $long = array('id' => 'x', 'title' => 'ก', 'summary' => str_repeat('ข', 70000), 'tags' => array(), 'sections' => array());
    $context = build_context(array($long));
    $snippet = substr($context, strpos($context, "\n") + 1);
    eq(mb_strlen($snippet, 'UTF-8'), MAX_CONTEXT_CHARS);
    ok(mb_check_encoding($context, 'UTF-8'), 'cut inside a Thai letter');
});

test('score weights match bot/src/relevance.ts', function () {
    $inHead = array('title' => 'VPN', 'summary' => '', 'tags' => array(), 'sections' => array());
    $inBody = array('title' => 'x', 'summary' => '', 'tags' => array(), 'sections' => array(),
        'body' => 'vpn');
    // English word: 6 in title/summary/tags, 3 in the body only
    eq(article_score(text_pieces('vpn'), $inHead), 6);
    eq(article_score(text_pieces('vpn'), $inBody), 3);
    // Thai pair of letters: 2 in the head, 1 in the body only
    $thaiHead = array('title' => 'ลา', 'summary' => '', 'tags' => array(), 'sections' => array());
    $thaiBody = array('title' => 'x', 'summary' => '', 'tags' => array(), 'sections' => array(), 'body' => 'ลา');
    eq(article_score(text_pieces('ลา'), $thaiHead), 2);
    eq(article_score(text_pieces('ลา'), $thaiBody), 1);
    // Equal scores keep the list order
    eq(ids_of(relevant_articles('vpn', array(array_merge($inBody, array('id' => 'b')), array_merge($inBody, array('id' => 'a'))))), array('b', 'a'));
});

test('no article is picked when nothing matches', function () {
    eq(relevant_articles('zz', sample_articles()), array());
});

test('article text adds the words read from each attached file, under its name', function () {
    $article = array('title' => 'ระเบียบการลา', 'summary' => 'สรุป', 'body' => 'เนื้อหาบทความ', 'sections' => array(),
        'attachments' => array(
            array('id' => 'f1', 'name' => 'ระเบียบ.pdf', 'text' => 'ลาป่วยเกิน 3 วันต้องมีใบรับรองแพทย์'),
            array('id' => 'f2', 'name' => 'รูป.png'),
        ));
    eq(article_text($article), "ระเบียบการลา\nสรุป\nเนื้อหาบทความ\n[ไฟล์แนบ: ระเบียบ.pdf]\nลาป่วยเกิน 3 วันต้องมีใบรับรองแพทย์");
});
