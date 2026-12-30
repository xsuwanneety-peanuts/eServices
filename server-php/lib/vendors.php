<?php
// The vendor register: Accounting's suppliers and customers, to warn when a Vendor Master Request asks
// for one that is already there. It holds ID card numbers, so it is not a synced collection
// (lib/data_api.php): the web only asks POST /api/vendors/check and gets the matches, without
// tax ids or addresses, and POST /api/vendors/entry for the one the requester picks among them.
// Never logs names or numbers.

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

/** array(Thai, English) of a register item: an approved request keeps them as "Thai / English". */
function vendor_names($v)
{
    $name = $v['name'];
    $en = isset($v['nameEn']) ? $v['nameEn'] : '';
    if ($en !== '' && mb_substr($name, -mb_strlen(" / $en")) === " / $en") $name = mb_substr($name, 0, -mb_strlen(" / $en"));
    return preg_match('/\p{Thai}/u', $name) ? array($name, $en) : array('', $en !== '' ? $en : $name);
}

/**
 * The supplier (or, asked as such, the customer) with this code as the form's fields, when the query already finds it (its number or its
 * name was typed); null otherwise. A person's ID card number and address, and an address nobody can
 * tell is a company's, only for who typed that number.
 */
function vendors_entry($store, $query)
{
    $code = isset($query['code']) && is_string($query['code']) ? $query['code'] : '';
    $source = isset($query['source']) && $query['source'] === 'customer' ? 'customer' : 'supplier';
    $found = array_filter(vendors_match($store, $query), function ($m) use ($code, $source) {
        return $m['source'] === $source && $m['code'] === $code;
    });
    $row = $found ? $store->get('vendors', vendor_id($source, $code)) : null;
    if ($row === null) return null;
    $v = $row['data'];
    // A company's tax id starts with 0, a person's ID card number does not
    $type = $v['taxId'] === '' ? '' : ($v['taxId'][0] === '0' ? 'juristic' : 'individual');
    $open = $type === 'juristic' || ($v['taxId'] !== '' && $v['taxId'] === vendor_tax_id(isset($query['taxId']) ? $query['taxId'] : ''));
    list($th, $en) = vendor_names($v);
    return array(
        'code' => $v['code'], 'type' => $type, 'nameTh' => $th, 'nameEn' => $en,
        'taxId' => $open ? $v['taxId'] : '',
        'branch' => $v['branch'] === '00000' ? 'สำนักงานใหญ่' : $v['branch'],
        'address' => $open ? $v['address'] : '',
        'paymentTerm' => $v['paymentTerm'],
    );
}

/**
 * POST /api/vendors/check {taxId, branch, nameTh, nameEn} -> {matches}
 * POST /api/vendors/entry {source, code, and the same} -> {vendor}
 * POSTs, so no number lands in a URL or a log.
 */
function vendors_handle($method, $path, $rawBody, $ctx)
{
    $user = current_user(array('store' => $ctx['store'], 'config' => $ctx['config'], 'cookie' => $ctx['cookie'], 'nowMs' => $ctx['nowMs']));
    if ($user === null) return reply(401, array('error' => 'กรุณาเข้าสู่ระบบ'));
    if ($path !== '/api/vendors/check' && $path !== '/api/vendors/entry') return reply(404, array('error' => 'Not found'));
    if ($method !== 'POST') return reply(405, array('error' => 'Method not allowed'));
    if (!is_json_type(isset($ctx['content_type']) ? $ctx['content_type'] : '')) return reply(415, array('error' => 'Content-Type must be application/json'));
    $query = json_body($rawBody);
    if ($path === '/api/vendors/check') return reply(200, array('matches' => vendors_match($ctx['store'], $query)));
    $vendor = vendors_entry($ctx['store'], $query);
    return $vendor === null ? reply(404, array('error' => 'ไม่พบผู้ขายรายนี้ในทะเบียน')) : reply(200, array('vendor' => $vendor));
}

/** The Vendor Code Accounting gave in this Vendor Master Request; '' when there is none yet. */
function vendor_code_given($vm)
{
    $setup = isset($vm['review']['setup']) && is_array($vm['review']['setup']) ? $vm['review']['setup'] : array();
    $code = !empty($vm['maker']['vendorCode']) ? $vm['maker']['vendorCode'] : (isset($setup['vendorCode']) ? $setup['vendorCode'] : '');
    return is_string($code) ? trim($code) : '';
}

/** Who has this code in the register, the supplier before the customer; null when it is free. */
function vendor_with_code($store, $code)
{
    foreach (array('supplier', 'customer') as $source) {
        $row = $store->get('vendors', vendor_id($source, $code));
        if ($row !== null) return $row['data'];
    }
    return null;
}

/** A Vendor Master Request was approved: its Vendor Code joins the register, or is brought up to date. */
function vendors_on_approved($store, $request)
{
    $vm = isset($request['vendorMaster']) && is_array($request['vendorMaster']) ? $request['vendorMaster'] : array();
    $setup = isset($vm['review']['setup']) && is_array($vm['review']['setup']) ? $vm['review']['setup'] : array();
    $code = vendor_code_given($vm);
    if ($code === '') return;
    $get = function ($from, $k) {
        return isset($from[$k]) && is_string($from[$k]) ? trim($from[$k]) : '';
    };
    $th = $get($vm, 'nameTh');
    $en = $get($vm, 'nameEn');
    $current = vendor_with_code($store, $code);
    $source = $current !== null ? $current['source'] : 'supplier';
    $old = $current !== null ? $current : array();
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
