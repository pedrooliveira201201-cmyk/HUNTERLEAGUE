<?php
/* Leads frios: listas de contatos que a equipe sobe por planilha (nome + telefone) para ligar.
   Ficam separados do funil: não têm parceiro nem bônus. Quem tiver interesse vira indicação pelo botão "+ Indicação". */
declare(strict_types=1);
require_once __DIR__ . '/_crm.php';   /* leitor de planilha (CSV/XLSX) e utilidades de texto */

const FRIOS_RES = ['nao_atendeu' => 'Não atendeu', 'retornar' => 'Ligar depois', 'interessado' => 'Interessado',
  'nao_quer' => 'Não quer', 'numero_errado' => 'Número errado'];

function frios_migrar(): void {
  static $ok = false; if ($ok) return; $ok = true;
  if (conf('frios_v', '') === '1') return;
  $sq = db()->getAttribute(PDO::ATTR_DRIVER_NAME) === 'sqlite';
  $id = $sq ? 'INTEGER PRIMARY KEY AUTOINCREMENT' : 'INT UNSIGNED AUTO_INCREMENT PRIMARY KEY';
  $eng = $sq ? '' : ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
  db()->exec("CREATE TABLE IF NOT EXISTS leads_frios (
    id $id, nome VARCHAR(160) NOT NULL, tel VARCHAR(11) NOT NULL, extra VARCHAR(400) NULL, lote VARCHAR(120) NULL,
    resultado VARCHAR(20) NULL, tentativas INT NOT NULL DEFAULT 0, ultimo_em DATETIME NULL, ultimo_por VARCHAR(60) NULL,
    criado_em DATETIME NOT NULL, criado_por VARCHAR(60) NOT NULL
  )$eng");
  try { db()->exec('CREATE UNIQUE INDEX idx_frio_tel ON leads_frios (tel)'); } catch (Throwable $e) {}
  q("INSERT INTO config (chave, valor) VALUES ('frios_v', '1')");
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
