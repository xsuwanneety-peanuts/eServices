<?php
// The vendor register and its duplicate check (lib/vendors.php). Made-up names and numbers only.

function ven_items()
{
    return array(
        array('source' => 'supplier', 'code' => 'C01A0001', 'name' => 'บจก. ทดสอบ โซลูชั่น', 'taxId' => '0105559999991', 'branch' => '00000', 'address' => 'กรุงเทพ', 'paymentTerm' => '30 DAYS'),
        array('source' => 'customer', 'code' => 'D01A0001', 'name' => 'บริษัท ทดสอบ โซลูชั่น จำกัด', 'taxId' => '0105559999991', 'branch' => ''),
        array('source' => 'supplier', 'code' => 'C01B0002', 'name' => 'นายสมมติ ตัวอย่าง', 'taxId' => ''),
    );
}

function ven_codes($matches)
{
    return array_map(function ($m) {
        return $m['code'] . ':' . $m['level'];
    }, $matches);
}

function ven_call($world, $who, $body, $method = 'POST', $type = 'application/json', $path = '/api/vendors/check')
{
    list($store, $config, $cookies) = $world;
    $reply = vendors_handle($method, $path, json_encode($body), array('store' => $store, 'config' => $config, 'cookie' => $who === null ? '' : $cookies[$who], 'content_type' => $type, 'nowMs' => DA_T0 + 1000));
    return array($reply[0], json_decode($reply[2], true), $reply[2]);
}

test('vendors: the name key ignores company words, titles, spaces and dots', function () {
    $key = vendor_name_key('บริษัท ทดสอบ โซลูชั่น จำกัด');
    foreach (array('บจก.  ทดสอบ โซลูชั่น', 'บจ. ทดสอบโซลูชั่น', 'บริษัททดสอบ โซลูชั่น จำกัด (มหาชน)', 'บมจ.ทดสอบ โซลูชั่น') as $name) eq(vendor_name_key($name), $key, $name);
    eq(vendor_name_key('ACME Trading Co., Ltd.'), vendor_name_key('Acme Trading Company Limited'));
    eq(vendor_name_key('นายสมมติ ตัวอย่าง'), vendor_name_key('สมมติ  ตัวอย่าง'));
    ok(vendor_name_key('Coltd Studio') !== vendor_name_key('Studio'), 'only whole words go');
});

test('vendors: branch and tax id are compared in one form', function () {
    foreach (array('', '00000', '0', 'สำนักงานใหญ่', 'Head Office') as $b) eq(vendor_branch($b), '00000', $b);
    eq(vendor_branch('12'), '00012');
    eq(vendor_branch('สาขา 00012'), '00012');
    eq(vendor_tax_id('0-1055-59999-99-1'), '0105559999991');
    eq(vendor_tax_id('12345'), '', 'not 13 digits');
});

test('vendors: import adds, runs again without doubling, and skips what a request updated', function () {
    $store = memory_store();
    eq(vendors_import($store, ven_items()), array('added' => 3, 'updated' => 0, 'kept' => 0, 'skipped' => 0));
    eq(vendors_import($store, ven_items()), array('added' => 0, 'updated' => 3, 'kept' => 0, 'skipped' => 0));
    eq(count($store->rows('vendors', 0)), 3);
    eq(vendors_import($store, array(array('source' => 'supplier', 'code' => '', 'name' => 'x'), array('source' => 'other', 'code' => 'A', 'name' => 'x'), 'bad')), array('added' => 0, 'updated' => 0, 'kept' => 0, 'skipped' => 3));
    $row = $store->get('vendors', 'supplier:C01A0001');
    $row['data']['requestCode'] = 'VMR-2026-00001';
    $row['data']['name'] = 'ชื่อใหม่';
    $store->put('vendors', array('id' => $row['id'], 'data' => $row['data']));
    eq(vendors_import($store, ven_items()), array('added' => 0, 'updated' => 2, 'kept' => 1, 'skipped' => 0));
    eq($store->get('vendors', 'supplier:C01A0001')['data']['name'], 'ชื่อใหม่');
});

test('vendors: same tax id and branch is exact; another branch or the name alone is possible', function () {
    $store = memory_store();
    vendors_import($store, ven_items());
    eq(ven_codes(vendors_match($store, array('taxId' => '0105559999991', 'branch' => 'สำนักงานใหญ่'))), array('C01A0001:exact', 'D01A0001:exact'));
    eq(ven_codes(vendors_match($store, array('taxId' => '0105559999991', 'branch' => '00007'))), array('C01A0001:possible', 'D01A0001:possible'));
    eq(ven_codes(vendors_match($store, array('nameTh' => 'นาย สมมติ ตัวอย่าง'))), array('C01B0002:possible'));
    eq(vendors_match($store, array('nameTh' => 'บริษัท จำกัด', 'taxId' => '')), array(), 'nothing left to compare');
    eq(vendors_match($store, array('nameTh' => 'คนอื่น', 'taxId' => '1234567890123')), array());
});

test('vendors: the check needs a sign-in and JSON, and never returns a tax id or an address', function () {
    $w = da_world();
    vendors_import($w[0], ven_items());
    $q = array('taxId' => '0105559999991', 'branch' => '00000', 'nameTh' => '');
    eq(ven_call($w, null, $q)[0], 401);
    eq(ven_call($w, 'a', $q, 'GET')[0], 405);
    eq(ven_call($w, 'a', $q, 'POST', 'text/plain')[0], 415);
    list($status, $body, $raw) = ven_call($w, 'a', $q);
    eq($status, 200);
    eq(count($body['matches']), 2);
    eq(array_keys($body['matches'][0]), array('source', 'code', 'name', 'branch', 'status', 'level', 'by'));
    ok(strpos($raw, '0105559999991') === false, 'no tax id');
    eq(ven_call($w, 'a', array('taxId' => array('x'), 'nameTh' => 5))[1]['matches'], array(), 'odd input finds nothing');
});

test('vendors: one entry to fill the form with, only for who already named it', function () {
    $w = da_world();
    $person = array('source' => 'supplier', 'code' => 'C01P0003', 'name' => 'นางสาวตัวอย่าง สมมติ', 'taxId' => '1101700000001', 'address' => 'บ้านเลขที่ 1', 'paymentTerm' => '7 DAYS');
    $english = array('source' => 'supplier', 'code' => 'C01E0004', 'name' => 'Sample Foreign Ltd.', 'branch' => '00012');
    vendors_import($w[0], array_merge(ven_items(), array($person, $english)));
    $get = function ($who, $body) use ($w) {
        return ven_call($w, $who, $body, 'POST', 'application/json', '/api/vendors/entry');
    };
    $company = array('code' => 'C01A0001', 'taxId' => '0105559999991', 'branch' => '00000');
    eq($get(null, $company)[0], 401);
    list($status, $body) = $get('a', $company);
    eq($status, 200);
    eq($body['vendor'], array('code' => 'C01A0001', 'type' => 'juristic', 'nameTh' => 'บจก. ทดสอบ โซลูชั่น', 'nameEn' => '', 'taxId' => '0105559999991', 'branch' => 'สำนักงานใหญ่', 'address' => 'กรุงเทพ', 'paymentTerm' => '30 DAYS'));
    // A code alone gives nothing: the number or the name has to be known
    eq($get('a', array('code' => 'C01A0001'))[0], 404);
    eq($get('a', array('code' => 'C01A0001', 'taxId' => '1101700000001'))[0], 404);
    eq($get('a', array('code' => array('x'), 'taxId' => 5))[0], 404);
    // A customer only when asked as one: the two lists may use the same code
    $customer = array('code' => 'D01A0001', 'taxId' => '0105559999991');
    eq($get('a', $customer)[0], 404);
    list($status, $body) = $get('a', $customer + array('source' => 'customer'));
    eq(array($status, $body['vendor']['code'], $body['vendor']['nameTh'], $body['vendor']['paymentTerm']), array(200, 'D01A0001', 'บริษัท ทดสอบ โซลูชั่น จำกัด', ''));
    eq($get('a', array('code' => 'D01A0001', 'source' => 'customer'))[0], 404, 'still needs the number or the name');
    // A person's ID card number and address only for who typed that number
    list(, $body, $raw) = $get('a', array('code' => 'C01P0003', 'nameTh' => 'ตัวอย่าง สมมติ'));
    eq(array($body['vendor']['type'], $body['vendor']['taxId'], $body['vendor']['address']), array('individual', '', ''));
    ok(strpos($raw, '1101700000001') === false, 'no ID card number');
    list(, $body) = $get('a', array('code' => 'C01P0003', 'taxId' => '1-1017-00000-00-1'));
    eq(array($body['vendor']['taxId'], $body['vendor']['address']), array('1101700000001', 'บ้านเลขที่ 1'));
    // Without a number nobody can tell a person's address from a company's
    list(, $body) = $get('a', array('code' => 'C01B0002', 'nameTh' => 'สมมติ ตัวอย่าง'));
    eq(array($body['vendor']['type'], $body['vendor']['address']), array('', ''));
    list(, $body) = $get('a', array('code' => 'C01E0004', 'nameEn' => 'Sample Foreign'));
    eq(array($body['vendor']['nameTh'], $body['vendor']['nameEn'], $body['vendor']['branch']), array('', 'Sample Foreign Ltd.', '00012'));
});

test('vendors: a name kept as Thai / English comes back as two', function () {
    eq(vendor_names(array('name' => 'บริษัท ก จำกัด / A Co., Ltd.', 'nameEn' => 'A Co., Ltd.')), array('บริษัท ก จำกัด', 'A Co., Ltd.'));
    eq(vendor_names(array('name' => 'บริษัท ก จำกัด', 'nameEn' => '')), array('บริษัท ก จำกัด', ''));
    eq(vendor_names(array('name' => 'A Co., Ltd.', 'nameEn' => 'A Co., Ltd.')), array('', 'A Co., Ltd.'));
});

test('vendors: the register is not part of the synced data', function () {
    $w = da_world();
    vendors_import($w[0], ven_items());
    list(, $body) = da_changes($w, 'admin');
    ok(!isset($body['changes']['vendors']));
    eq(da_call($w, 'admin', 'PUT', '/api/data/vendors/x', array('data' => array('id' => 'x')))[0], 404);
});

/** A Vendor request as the web stores it. */
function ven_request($status, $vm, $code = 'C01N0009')
{
    return array('id' => 'req-1', 'code' => 'VMR-2026-00009', 'status' => $status, 'vendorMaster' => $vm + array(
        'action' => 'create', 'vendorType' => 'juristic', 'nameTh' => 'บริษัท รายใหม่ จำกัด', 'nameEn' => 'New One Co., Ltd.',
        'taxId' => '0105558888881', 'branch' => 'สำนักงานใหญ่', 'address' => 'x', 'paymentTerm' => '', 'oldVendorCode' => '',
        'review' => array('setup' => array('vendorCode' => $code, 'status' => 'Active', 'paymentTerm' => '30 วัน')),
    ));
}

test('vendors: an approved request joins the register, only at approval', function () {
    $w = rq_world();
    $vm = ven_request('in_review', array())['vendorMaster'];
    rq_put($w, 'a', 'req-1', rq_vendor(array('vendorMaster' => $vm)));
    foreach (array(1 => 'head', 2 => 'comp') as $i => $who) rq_act($w, $who, 'req-1', 'approve', rq_record($i));
    rq_act($w, 'staff', 'req-1', 'approve', array('record' => array('review' => $vm['review'])));
    eq(count($w[0]->rows('vendors', 0)), 0);
    eq(rq_act($w, 'acc', 'req-1', 'approve')[0], 200);
    $v = $w[0]->get('vendors', 'supplier:C01N0009')['data'];
    eq(array($v['name'], $v['taxId'], $v['branch'], $v['requestCode']), array('บริษัท รายใหม่ จำกัด / New One Co., Ltd.', '0105558888881', '00000', $w[0]->get('requests', 'req-1')['data']['code']));
    eq(ven_codes(vendors_match($w[0], array('nameEn' => 'NEW ONE company limited'))), array('C01N0009:possible'), 'found by the English name too');
});

test('vendors: a new vendor cannot take a code that is already in the register', function () {
    $entry = function ($source, $code) {
        return array('id' => vendor_id($source, $code), 'data' => vendor_item(array('source' => $source, 'code' => $code, 'name' => 'บริษัท เจ้าของเดิม จำกัด')));
    };
    $review = function ($code) {
        return array('record' => array('review' => array('setup' => array('vendorCode' => $code, 'status' => 'Active'))));
    };
    $w = rq_vendor_at(3);
    $w[0]->put('vendors', $entry('supplier', 'C01A0002'));
    $w[0]->put('vendors', $entry('customer', 'D01A0003'));
    foreach (array('C01A0002', ' c01a0002 ', 'D01A0003') as $code) {
        list($status, $body) = rq_act($w, 'staff', 'r1', 'approve', $review($code));
        eq(array($status, $body['reason']), array(400, 'code_taken'), $code);
        ok(strpos($body['error'], 'บริษัท เจ้าของเดิม จำกัด') !== false, 'says whose code it is');
        eq($w[0]->get('requests', 'r1')['data']['currentStepIndex'], 3, 'still at Accounting');
    }
    eq(rq_act($w, 'staff', 'r1', 'approve', $review('C01N0009'))[0], 200, 'a free code passes');
    // Another request got the code while this one waited for the head of accounting
    $w[0]->put('vendors', $entry('supplier', 'C01N0009'));
    eq(rq_act($w, 'acc', 'r1', 'approve')[1]['reason'], 'code_taken');
    eq($w[0]->get('vendors', 'supplier:C01N0009')['data']['name'], 'บริษัท เจ้าของเดิม จำกัด', 'the owner stays as it was');
});

test('vendors: a change may name any code', function () {
    $w = rq_world();
    rq_put($w, 'a', 'r1', rq_vendor(array('vendorMaster' => array('docNo' => 'VMR-2027-00001', 'action' => 'change', 'nameTh' => 'ทดสอบ', 'oldVendorCode' => 'C01A0002'))));
    $w[0]->put('vendors', array('id' => 'supplier:C01A0002', 'data' => vendor_item(array('source' => 'supplier', 'code' => 'C01A0002', 'name' => 'ทดสอบ'))));
    foreach (array(1 => 'head', 2 => 'comp') as $i => $who) rq_act($w, $who, 'r1', 'approve', rq_record($i));
    eq(rq_act($w, 'staff', 'r1', 'approve', array('record' => array('review' => array('setup' => array('vendorCode' => 'C01A0002')))))[0], 200);
    eq(rq_act($w, 'acc', 'r1', 'approve')[0], 200);
});

test('vendors: the payment term the requester gave is kept; Accounting is not asked for it again', function () {
    $store = memory_store();
    $r = ven_request('approved', array('paymentTerm' => '45 วัน'));
    unset($r['vendorMaster']['review']['setup']['paymentTerm']);
    vendors_on_approved($store, $r);
    eq($store->get('vendors', 'supplier:C01N0009')['data']['paymentTerm'], '45 วัน');
});

test('vendors: changing a suspended vendor does not open it again', function () {
    $store = memory_store();
    $r = ven_request('approved', array('action' => 'suspend'));
    $r['vendorMaster']['review']['setup']['status'] = 'Suspended';
    vendors_on_approved($store, $r);
    $r = ven_request('approved', array('action' => 'change', 'address' => 'ใหม่'));
    $r['vendorMaster']['review']['setup']['status'] = '';
    vendors_on_approved($store, $r);
    $v = $store->get('vendors', 'supplier:C01N0009')['data'];
    eq(array($v['address'], $v['status']), array('ใหม่', 'Suspended'));
});

test('vendors: a change updates the old code and keeps what the request left blank', function () {
    $store = memory_store();
    vendors_import($store, ven_items());
    vendors_on_approved($store, ven_request('approved', array('action' => 'suspend', 'nameTh' => 'บริษัท ทดสอบ โซลูชั่น จำกัด', 'nameEn' => '', 'taxId' => '0105559999991', 'address' => ''), 'C01A0001'));
    $v = $store->get('vendors', 'supplier:C01A0001')['data'];
    eq(array($v['address'], $v['requestCode']), array('กรุงเทพ', 'VMR-2026-00009'));
    vendors_on_approved($store, ven_request('approved', array('action' => 'change'), 'D01A0001'));
    ok($store->get('vendors', 'supplier:D01A0001') === null, 'a customer code stays a customer');
    eq($store->get('vendors', 'customer:D01A0001')['data']['requestCode'], 'VMR-2026-00009');
    vendors_on_approved($store, ven_request('approved', array(), ''));
    eq(count($store->rows('vendors', 0)), 3, 'no code, nothing to add');
});

test('vendors: spellings that are the same, and names that only look alike', function () {
    $key = vendor_name_key('บริษัท ทดสอบ จำกัด');
    foreach (array('บ. ทดสอบ จำกัด', "บริษัท ทดสอบ จ\u{0E4D}\u{0E32}กัด", 'บจ.ทดสอบ') as $name) eq(vendor_name_key($name), $key, $name);
    eq(vendor_name_key('นส. ตัวอย่าง ทดสอบ'), vendor_name_key('น.ส.ตัวอย่าง ทดสอบ'));
    ok(vendor_name_key('คุณภาพการพิมพ์') !== vendor_name_key('ภาพการพิมพ์'));
    ok(vendor_name_key('บริษัท นางรอง ขนส่ง จำกัด') !== vendor_name_key('บริษัท รอง ขนส่ง จำกัด'), 'a title only comes before a person');
});

test('vendors: only a branch number is read as a branch', function () {
    foreach (array('สนญ.', 'HO', 'HEAD OFFICE (HO)', 'สำนักงานใหญ่ 00000') as $b) eq(vendor_branch($b), '00000', $b);
    foreach (array('สาขาที่ 3' => '00003', 'สาขา 00012' => '00012') as $b => $n) eq(vendor_branch($b), $n);
    foreach (array('อาคาร 12 ชั้น 3', '123456', 'สาขาสีลม') as $b) ok(!preg_match('/^\d{5}$/', vendor_branch($b)), $b);
    eq(vendor_tax_id('0000000000000'), '', 'a placeholder is not a tax id');
});

test('vendors: the code finds its entry whatever the letter case, and the supplier before the customer', function () {
    $store = memory_store();
    vendors_import($store, array_merge(ven_items(), array(array('source' => 'customer', 'code' => 'C01A0001', 'name' => 'x'))));
    $request = ven_request('approved', array('action' => 'suspend'), 'c01a0001');
    $request['vendorMaster']['review']['setup']['status'] = 'Suspended';
    vendors_on_approved($store, $request);
    eq(count($store->rows('vendors', 0)), 4, 'no second entry');
    $v = $store->get('vendors', 'supplier:C01A0001')['data'];
    eq(array($v['code'], $v['status']), array('C01A0001', 'Suspended'));
});

test('vendors: a request with only an English name keeps the Thai one', function () {
    $store = memory_store();
    vendors_import($store, ven_items());
    vendors_on_approved($store, ven_request('approved', array('action' => 'change', 'nameTh' => ''), 'C01A0001'));
    eq($store->get('vendors', 'supplier:C01A0001')['data']['name'], 'บจก. ทดสอบ โซลูชั่น');
    ok(in_array('C01A0001:possible', ven_codes(vendors_match($store, array('nameTh' => 'ทดสอบ โซลูชั่น'))), true), 'found by the Thai name');
    ok(in_array('C01A0001:possible', ven_codes(vendors_match($store, array('nameEn' => 'New One'))), true), 'and by the English one');
});
