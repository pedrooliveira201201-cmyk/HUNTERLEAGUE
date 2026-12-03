<?php
/* Leads frios: listas de contatos que a equipe sobe por planilha (nome + telefone) para ligar.
   Ficam separados do funil: não têm parceiro nem bônus. Quem tiver interesse vira indicação pelo botão "+ Indicação". */
declare(strict_types=1);
require_once __DIR__ . '/_crm.php';   /* leitor de planilha (CSV/XLSX) e utilidades de texto */

const FRIOS_RES = ['em_contato' => 'Em contato', 'nao_atendeu' => 'Não atendeu', 'retornar' => 'Ligar depois', 'interessado' => 'Interessado',
  'nao_quer' => 'Não quer', 'numero_errado' => 'Número errado'];

function frios_migrar(): void {
  static $ok = false; if ($ok) return; $ok = true;
  $v = conf('frios_v', '');
  if ($v === '2') return;
  if ($v === '1') { /* v2: campo de observação em cada lead */
    try { db()->exec('ALTER TABLE leads_frios ADD COLUMN obs TEXT NULL'); } catch (Throwable $e) {}
    conf_set('frios_v', '2'); return;
  }
  $sq = db()->getAttribute(PDO::ATTR_DRIVER_NAME) === 'sqlite';
  $id = $sq ? 'INTEGER PRIMARY KEY AUTOINCREMENT' : 'INT UNSIGNED AUTO_INCREMENT PRIMARY KEY';
  $eng = $sq ? '' : ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
  db()->exec("CREATE TABLE IF NOT EXISTS leads_frios (
    id $id, nome VARCHAR(160) NOT NULL, tel VARCHAR(11) NOT NULL, extra VARCHAR(400) NULL, lote VARCHAR(120) NULL,
    resultado VARCHAR(20) NULL, obs TEXT NULL, tentativas INT NOT NULL DEFAULT 0, ultimo_em DATETIME NULL, ultimo_por VARCHAR(60) NULL,
    criado_em DATETIME NOT NULL, criado_por VARCHAR(60) NOT NULL
  )$eng");
  try { db()->exec('CREATE UNIQUE INDEX idx_frio_tel ON leads_frios (tel)'); } catch (Throwable $e) {}
  conf_set('frios_v', '2');
}

/* acha as colunas de nome, telefone e as que viram informação extra */
function frios_colunas(array $cab): array {
  $n = array_map(fn($c) => trim(preg_replace('/[^a-z0-9 ]/', ' ', crm_sem_acento((string)$c))), $cab);
  $acha = function (array $nomes) use ($n): ?int {
    foreach ($nomes as $nm) { $i = array_search($nm, $n, true); if ($i !== false) return $i; }
    foreach ($nomes as $nm) foreach ($n as $i => $c) if (strlen($nm) > 3 && str_contains($c, $nm) && !str_contains($c, 'fantasia') && !str_contains($c, 'razao')) return $i;
    return null;
  };
  return [
    'tel' => $acha(['telefone', 'telefones', 'celular', 'whatsapp', 'fone', 'tel', 'contato', 'telefone 1', 'numero de telefone']),
    'nome' => $acha(['nome', 'cliente', 'nome do cliente', 'nome completo', 'contato nome']),
    'fantasia' => $acha(['nome fantasia', 'fantasia']),
    'razao' => $acha(['razao social', 'razao', 'empresa']),
    'extra' => array_values(array_filter([$acha(['descricao da atividade principal', 'atividade', 'segmento', 'ramo']),
      $acha(['bairro']), $acha(['municipio', 'cidade'])], fn($i) => $i !== null)),
  ];
}

/* uma linha → [nome, [telefones], extra] */
function frios_linha(array $r, array $m, array $cab): array {
  $v = fn(?int $i) => $i === null ? '' : trim((string)($r[$i] ?? ''));
  $nome = $v($m['nome']) ?: $v($m['fantasia']) ?: $v($m['razao']);
  $nome = trim(preg_replace(['/^[\d.\-\/ ]{8,}/', '/[\s\d.\-\/]{9,}$/'], '', $nome));   /* razão de MEI vem com o CNPJ na frente ou o CPF do dono no fim: tira */
  $nome = crm_nome_proprio(crm_corta($nome, 160)) ?: 'Sem nome';
  $tels = [];
  foreach (preg_split('/[\/,;|]| e /', $v($m['tel'])) as $t) {
    $d = tel_normal($t);
    if (strlen($d) === 11 || strlen($d) === 10) $tels[] = $d;
  }
  $extra = implode(' · ', array_filter(array_map(fn($i) => crm_nome_proprio(crm_corta($v($i), 80)), $m['extra'])));
  return [$nome, array_values(array_unique($tels)), mb_substr($extra, 0, 400)];
}

/* "Parceiro" da casa: os leads frios que avançam entram no funil em nome da própria CallNet.
   Status 'interno': não aparece no ranking, não entra no app, não gera bônus nem aviso. */
const FRIOS_CASA = 'HL-CALLNET';
function frios_parceiro_casa(): int {
  $p = one('SELECT id FROM parceiros WHERE codigo = ?', [FRIOS_CASA]);
  if ($p) return (int)$p['id'];
  q('INSERT INTO parceiros (tipo, doc, nome, loja, whatsapp, cidade, codigo, status, senha_hash, termo_versao, termo_aceito_em, termo_ip, criado_em) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
    ['pj', '00000000000000', 'CallNet', 'CallNet · leads frios', so_digitos(conf('whatsapp', '553420281071')), 'Araguari - MG', FRIOS_CASA, 'interno',
     password_hash(bin2hex(random_bytes(16)), PASSWORD_DEFAULT), '-', agora(), '-', agora()]);
  return (int)one('SELECT id FROM parceiros WHERE codigo = ?', [FRIOS_CASA])['id'];
}
/* Em contato / Interessado: o contato sai da lista fria e entra no funil (Kanban) */
const FRIOS_PARA_FUNIL = ['em_contato' => 'Em contato', 'interessado' => 'Em negociação'];
function frios_para_funil(array $f, string $res, string $quem): array {
  if ($d = indicacao_valida('', (string)$f['tel'])) return ['erro' => 'Este telefone já está no funil (' . $d['status'] . '). Apague-o da lista ou trabalhe pelo funil.'];
  $pid = frios_parceiro_casa();
  q('INSERT INTO indicacoes (parceiro_id, cliente_nome, cliente_tel, status, origem, criado_em, criado_por, atualizado_em) VALUES (?,?,?,?,?,?,?,?)',
    [$pid, mb_substr((string)$f['nome'], 0, 120), (string)$f['tel'], FRIOS_PARA_FUNIL[$res], 'frio', agora(), $quem, agora()]);
  q('DELETE FROM leads_frios WHERE id = ?', [$f['id']]);
  auditar('admin:' . $quem, 'lead frio foi para o funil', FRIOS_CASA, primeiro_nome((string)$f['nome']) . ' · ' . FRIOS_PARA_FUNIL[$res] . (trim((string)($f['obs'] ?? '')) !== '' ? ' · obs: ' . mb_substr(trim((string)$f['obs']), 0, 400) : ''));
  return ['ok' => true, 'funil' => true, 'msg' => primeiro_nome((string)$f['nome']) . ' foi para o funil, na coluna ' . FRIOS_PARA_FUNIL[$res] . '.'];
}
