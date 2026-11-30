<?php
/* Master vê o app de um parceiro como ele vê, sem a senha dele. Só leitura: nada é gravado daqui. */
declare(strict_types=1);
require __DIR__ . '/admin/_lib.php';
$a = admin_logado();
if (!$a) { header('Location: /admin/', true, 302); exit; }
if ($a['papel'] !== 'master') { http_response_code(403); exit('Só o master pode ver o app de um parceiro.'); }
$p = one('SELECT * FROM parceiros WHERE id = ?', [(int)($_GET['id'] ?? 0)]);
if (!$p) { http_response_code(404); exit('Parceiro não encontrado.'); }
if ($p['status'] !== 'ativo' || !$p['codigo']) { http_response_code(409); exit('Este parceiro ainda não está com o app ativo (cadastro em análise ou QR não ativado).'); }
auditar('admin:' . $a['usuario'], 'viu o app do parceiro', $p['codigo']);
$d = hl_dados($p);
$qr = $d['qr']; unset($d['qr']);
$html = file_get_contents(__DIR__ . '/app.tpl.html');
$json = json_encode($d, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT);
$aviso = json_encode('👁 Vendo como o parceiro: ' . ($p['loja'] ?: $p['nome']) . ' · ' . $p['codigo'] . ' · só leitura', JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT);
/* trava: nenhuma gravação sai desta página (indicar, saque, senha, sair) */
$trava = <<<JS
<script>(function(){var f=window.fetch;window.fetch=function(u,o){var m=((o&&o.method)||'GET').toUpperCase();if(m!=='GET'||String(u).indexOf('sair.php')>=0){alert('Visualização do admin: só leitura. Nada foi enviado.');return Promise.reject(new Error('somente leitura'));}return f.apply(this,arguments);};
document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[href*="sair.php"]');if(a){e.preventDefault();e.stopPropagation();window.close();}},true);
if('serviceWorker' in navigator){navigator.serviceWorker.register=function(){return Promise.reject(new Error('preview'));};}
addEventListener('DOMContentLoaded',function(){var b=document.createElement('div');b.textContent={$aviso};b.style.cssText='position:fixed;top:0;left:0;right:0;z-index:99999;padding:6px 10px;background:#FFC857;color:#050607;font:800 13px/1.3 system-ui,sans-serif;text-align:center';document.body.appendChild(b);});})();</script>
JS;
$html = str_replace(['__QR__', '__QRURL__', '<!--HL-DATA-->'], [$qr, h($d['link']), '<script>window.HL=' . $json . ';</script>' . $trava], $html);
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex');
header('X-Frame-Options: DENY');
header('Referrer-Policy: same-origin');
echo $html;
