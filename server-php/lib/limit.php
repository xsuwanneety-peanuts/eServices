<?php
// Per-email rate limits and small caches, kept as files in DATA_DIR (outside the web folder).
// File names are hashes, so no email appears on disk.

/** Reads a JSON file; a missing, locked-out or half-written file counts as nothing. */
function read_json_file($path)
{
    if (!is_file($path)) return null;
    $text = @file_get_contents($path);
    if ($text === false || $text === '') return null;
    $data = json_decode($text, true);
    return is_array($data) ? $data : null;
}

/** Writes a JSON file whole (temporary file, then rename), so a reader never sees half of it. */
function write_json_file($path, $data)
{
    $dir = dirname($path);
    if (!is_dir($dir)) @mkdir($dir, 0700, true);
    $tmp = $path . '.' . bin2hex(openssl_random_pseudo_bytes(4)) . '.tmp';
    if (@file_put_contents($tmp, json_encode($data), LOCK_EX) === false) return false;
    // Windows will not rename over an existing file
    if (is_file($path)) @unlink($path);
    if (!@rename($tmp, $path)) {
        @unlink($tmp);
        return false;
    }
    return true;
}

/**
 * True when this email may make another call in this bucket ('request' or 'verify'): at most
 * $limit calls in $periodSec seconds. Counts the call when it is allowed.
 */
function within_limit($dir, $bucket, $email, $limit, $periodSec, $now)
{
    $path = rtrim($dir, '/\\') . '/limits/' . $bucket . '-' . hash('sha256', $email) . '.json';
    if (!is_dir(dirname($path))) @mkdir(dirname($path), 0700, true);
    $handle = @fopen($path . '.lock', 'c');
    if ($handle !== false) flock($handle, LOCK_EX);
    $data = read_json_file($path);
    $times = array();
    if ($data !== null && isset($data['times']) && is_array($data['times'])) {
        foreach ($data['times'] as $t) {
            if (is_numeric($t) && $t > $now - $periodSec) $times[] = (int) $t;
        }
    }
    $allowed = count($times) < $limit;
    if ($allowed) {
        $times[] = (int) $now;
        write_json_file($path, array('times' => $times));
    }
    if ($handle !== false) {
        flock($handle, LOCK_UN);
        fclose($handle);
    }
    return $allowed;
}
