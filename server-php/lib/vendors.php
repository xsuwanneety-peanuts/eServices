<?php
// The vendor register: Accounting's suppliers and customers, to warn when a Vendor Master Request asks
// for one that is already there. It holds ID card numbers, so it is not a synced collection
// (lib/data_api.php): the web only asks POST /api/vendors/check and gets the matches, without
// tax ids or addresses. Never logs names or numbers.

/** 13 digits, or '' when the value is not a tax id / ID card number. */
function vendor_tax_id($value)
{
    $digits = is_scalar($value) ? preg_replace('/[-\s]/u', '', (string) $value) : '';
    // One digit 13 times is a placeholder: vendors holding it are not the same vendor
    return preg_match('/^\d{13}$/', (string) $digits) && !preg_match('/^(\d)\1+$/', $digits) ? $digits : '';
}

/** "00000" for the head office (or nothing said), "00012" for a numbered branch, else the text. */
function vendor_branch($value)
{
    $text = is_scalar($value) ? trim((string) $value) : '';
    if ($text === '' || preg_match('/สำนักงานใหญ่|head\s*office|^สนญ\.?$|^h\.?o\.?$/iu', $text)) return '00000';
    if (preg_match('/^(?:สาขา(?:ที่)?\s*)?(\d{1,5})$/u', $text, $m)) return str_pad($m[1], 5, '0', STR_PAD_LEFT);
    return mb_strtolower($text);
}

/** A name without company words, titles, spaces and punctuation, so two spellings of one name are equal. */
function vendor_name_key($name)
{
    $s = is_string($name) ? mb_strtolower(trim($name)) : '';
    // Text copied from a PDF often has ำ as two characters
    $s = str_replace("\u{0E4D}\u{0E32}", "\u{0E33}", $s);
    $s = preg_replace('/\(?\s*สำนักงานใหญ่\s*\)?/u', ' ', $s);
    $person = $s;
    $s = preg_replace('/^\s*(?:(?:บมจ|บจก|หจก|หสน|บจ)\s*\.?|บ\s*\.)\s*/u', '', $s);
    $s = preg_replace('/ห้างหุ้นส่วนจำกัด|ห้างหุ้นส่วนสามัญ|บริษัท|มหาชน|จำกัด/u', ' ', $s);
    $s = preg_replace('/\b(company|co|limited|ltd|public|pcl|plc)\b/u', ' ', $s);
    // Only a person has a title: "บริษัท นางรอง ขนส่ง จำกัด" keeps its name
    if ($s === $person) $s = preg_replace('/^\s*(นางสาว|น\s*\.?\s*ส\s*\.|นาง|นาย|(mr|mrs|ms|miss)\b\.?)\s*/u', '', $s);
    $key = preg_replace('/[^\p{L}\p{M}\p{N}]+/u', '', (string) $s);
    return $key === null || mb_strlen($key) < 2 ? '' : $key;
}

/** One register item from its fields; the keys the check looks up are kept with it. */
function vendor_item($fields)
{
    $text = function ($k) use ($fields) {
        return isset($fields[$k]) && is_scalar($fields[$k]) ? trim((string) $fields[$k]) : '';
    };
    $name = $text('name');
    $nameEn = $text('nameEn');
    return array(
        'id' => vendor_id($text('source'), $text('code')),
        'source' => $text('source'),
        'code' => $text('code'),
        'name' => $name,
        'nameEn' => $nameEn,
        'nameKey' => vendor_name_key($name),
        'nameKeyEn' => vendor_name_key($nameEn),
        'taxId' => vendor_tax_id($text('taxId')),
        'branch' => vendor_branch($text('branch')),
        'address' => $text('address'),
        'paymentTerm' => $text('paymentTerm'),
        'status' => $text('status'),
    );
}

function vendor_id($source, $code)
{
    // An id is at most 100 characters (store_id): a code is far shorter. c01a0001 is C01A0001
    return $source . ':' . mb_substr(mb_strtoupper(preg_replace('/\s+/u', '', $code)), 0, 60);
}

/**
 * Loads the workbook's items (tools/import-vendors.php). Running it again updates and never doubles.
 * A vendor an approved request has updated since is newer than the workbook, so it is kept.
 */
function vendors_import($store, $items)
{
    $count = array('added' => 0, 'updated' => 0, 'kept' => 0, 'skipped' => 0);
    foreach ($items as $fields) {
        $item = is_array($fields) ? vendor_item($fields) : null;
        if ($item === null || $item['code'] === '' || $item['name'] === '' || !in_array($item['source'], array('supplier', 'customer'), true)) {
            $count['skipped']++;
            continue;
        }
        $current = $store->get('vendors', $item['id']);
        if ($current !== null && !empty($current['data']['requestCode'])) {
            $count['kept']++;
            continue;
        }
        $store->put('vendors', array('id' => $item['id'], 'data' => $item));
        $count[$current === null ? 'added' : 'updated']++;
    }
    return $count;
}

/**
 * The vendors that may be the one asked about. level 'exact': same tax id and branch; 'possible': same
 * tax id in another branch, or the same name. Exact ones first.
 */
function vendors_match($store, $query)
{
    $found = array();
    $taxId = vendor_tax_id(isset($query['taxId']) ? $query['taxId'] : '');
    $branch = vendor_branch(isset($query['branch']) ? $query['branch'] : '');
    if ($taxId !== '') {
        foreach ($store->find('vendors', 'tax_id', $taxId) as $row) {
            $found[$row['id']] = array($row['data'], $row['data']['branch'] === $branch ? 'exact' : 'possible', 'taxId');
        }
    }
    foreach (array('nameTh', 'nameEn') as $field) {
        $key = vendor_name_key(isset($query[$field]) ? $query[$field] : '');
        if ($key === '') continue;
        foreach (array('name_key', 'name_key_en') as $column) {
            foreach ($store->find('vendors', $column, $key) as $row) {
                if (!isset($found[$row['id']])) $found[$row['id']] = array($row['data'], 'possible', 'name');
            }
        }
    }
    $out = array('exact' => array(), 'possible' => array());
    // Suppliers first (a Vendor request asks for one), then by code
    uasort($found, function ($a, $b) {
        $bySource = strcmp($b[0]['source'], $a[0]['source']);
        return $bySource !== 0 ? $bySource : strcmp($a[0]['code'], $b[0]['code']);
    });
    foreach ($found as $f) {
        list($v, $level, $by) = $f;
        $out[$level][] = array(
            'source' => $v['source'], 'code' => $v['code'], 'name' => $v['name'], 'branch' => $v['branch'],
            'status' => isset($v['status']) ? $v['status'] : '', 'level' => $level, 'by' => $by,
        );
    }
    return array_merge($out['exact'], $out['possible']);
}

/** POST /api/vendors/check {taxId, branch, nameTh, nameEn} -> {matches}. A POST, so no number lands in a URL or a log. */
function vendors_handle($method, $path, $rawBody, $ctx)
{
    $user = current_user(array('store' => $ctx['store'], 'config' => $ctx['config'], 'cookie' => $ctx['cookie'], 'nowMs' => $ctx['nowMs']));
    if ($user === null) return reply(401, array('error' => 'กรุณาเข้าสู่ระบบ'));
    if ($path !== '/api/vendors/check') return reply(404, array('error' => 'Not found'));
    if ($method !== 'POST') return reply(405, array('error' => 'Method not allowed'));
    if (!is_json_type(isset($ctx['content_type']) ? $ctx['content_type'] : '')) return reply(415, array('error' => 'Content-Type must be application/json'));
    return reply(200, array('matches' => vendors_match($ctx['store'], json_body($rawBody))));
}

/** A Vendor Master Request was approved: its Vendor Code joins the register, or is brought up to date. */
function vendors_on_approved($store, $request)
{
    $vm = isset($request['vendorMaster']) && is_array($request['vendorMaster']) ? $request['vendorMaster'] : array();
    $setup = isset($vm['review']['setup']) && is_array($vm['review']['setup']) ? $vm['review']['setup'] : array();
    $code = !empty($vm['maker']['vendorCode']) ? $vm['maker']['vendorCode'] : (isset($setup['vendorCode']) ? $setup['vendorCode'] : '');
    $code = is_string($code) ? trim($code) : '';
    if ($code === '') return;
    $get = function ($from, $k) {
        return isset($from[$k]) && is_string($from[$k]) ? trim($from[$k]) : '';
    };
    $th = $get($vm, 'nameTh');
    $en = $get($vm, 'nameEn');
    $source = 'supplier';
    $current = $store->get('vendors', vendor_id('supplier', $code));
    if ($current === null && ($customer = $store->get('vendors', vendor_id('customer', $code))) !== null) {
        $source = 'customer';
        $current = $customer;
    }
    $old = $current !== null ? $current['data'] : array();
    $new = array(
        // With only an English name the Thai one already there stays
        'name' => $th !== '' && $en !== '' ? "$th / $en" : ($th !== '' || empty($old['name']) ? $th . $en : ''),
        'nameEn' => $en,
        'taxId' => $get($vm, 'taxId'),
        'address' => $get($vm, 'address'),
        'paymentTerm' => $get($setup, 'paymentTerm') !== '' ? $get($setup, 'paymentTerm') : $get($vm, 'paymentTerm'),
        'status' => $get($setup, 'status'),
    );
    // What the request left blank (a suspend request may) stays as it was
    $item = vendor_item(array_merge($old, array_filter($new, 'strlen'), array(
        'source' => $source,
        'code' => isset($old['code']) ? $old['code'] : $code,
        'branch' => $get($vm, 'branch') !== '' || !isset($old['branch']) ? $get($vm, 'branch') : $old['branch'],
    )));
    if ($th !== '') $item['nameKey'] = vendor_name_key($th);
    elseif (isset($old['nameKey'])) $item['nameKey'] = $old['nameKey'];
    $item['requestCode'] = $get($request, 'code');
    $store->put('vendors', array('id' => $item['id'], 'data' => $item));
}
