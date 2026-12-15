<?php
// GET /: health check (no settings or secrets are read).
header('Content-Type: application/json; charset=utf-8');
echo json_encode(array('ok' => true, 'service' => 'JMI E-Service Teams bot'));
