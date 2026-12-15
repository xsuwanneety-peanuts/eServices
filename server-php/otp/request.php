<?php
// POST /otp/request (web.config sends it here)
require_once dirname(__DIR__) . '/lib/bootstrap.php';
serve_otp('/otp/request');
