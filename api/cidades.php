<?php
declare(strict_types=1);
require __DIR__ . '/_boot.php';
header('Cache-Control: public, max-age=3600');
$lib = array_flip(cidades_liberadas());
json_out(['cidades' => array_keys($lib),
  'lista' => array_values(array_map(fn($c) => [$c[0], $c[1], cidade_promo($c[0] . ' - ' . $c[1]) ? 1 : 0], array_filter(CIDADES_NIO, fn($c) => isset($lib[$c[0] . ' - ' . $c[1]]))))]);
