<?php
// tools/upgrade-requests.php: requests stored before the access rules (lib/requests_api.php, requests_upgrade)

test('upgrade: old requests get their access and files, once', function () {
    $s = memory_store();
    foreach (array('r1', 'r2') as $i => $id) {
        $r = ra_request();
        unset($r['access']);
        $r['id'] = $id;
        $r['attachments'] = array(array('id' => "rqf-$i", 'name' => 'x'), array('name' => 'name only'));
        $s->put('requests', array('id' => $id, 'data' => $r, 'sort_order' => 7.0));
        $s->put('files', array('id' => "rqf-$i", 'data' => array('ownerKind' => 'request', 'ownerId' => '', 'uploadedBy' => 'Req@x.co')));
    }
    $steps = $s->get('requests', 'r1')['data']['steps'];
    eq(requests_upgrade($s), array('requests' => 2, 'files' => 2, 'skipped' => 0));
    $row = $s->get('requests', 'r1');
    eq(array($row['data']['steps'], $row['sort_order']), array($steps, 7.0), 'nothing else changes');
    eq($row['data']['access'], ra_request()['access']);
    eq($s->get('files', 'rqf-1')['data']['ownerId'], 'r2');
    $stamp = $row['updated_at'];
    eq(requests_upgrade($s), array('requests' => 0, 'files' => 0, 'skipped' => 0));
    eq($s->get('requests', 'r1')['updated_at'], $stamp);
});

test('upgrade: a file its requester did not upload is left alone and counted', function () {
    $s = memory_store();
    $r = ra_request();
    $r['attachments'] = array(array('id' => 'theirs'), array('id' => 'gone'), array('id' => 'other'));
    $s->put('requests', array('id' => 'r1', 'data' => $r));
    $s->put('files', array('id' => 'theirs', 'data' => array('ownerKind' => 'request', 'ownerId' => '', 'uploadedBy' => 'b@x.co')));
    $s->put('files', array('id' => 'other', 'data' => array('ownerKind' => 'request', 'ownerId' => 'r9', 'uploadedBy' => 'req@x.co')));
    eq(requests_upgrade($s), array('requests' => 0, 'files' => 0, 'skipped' => 3));
    eq($s->get('files', 'theirs')['data']['ownerId'], '');
    eq($s->get('files', 'other')['data']['ownerId'], 'r9');
});
