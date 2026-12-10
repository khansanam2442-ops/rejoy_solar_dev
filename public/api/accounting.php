<?php
/**
 * Rejoy Solar ERP - Accounting & Finance PHP API Handler
 * Mirrors server/services/accountingService.ts for production Hostinger PHP runtime.
 */

if (
    isset($_SERVER['SCRIPT_FILENAME']) &&
    realpath(__FILE__) &&
    realpath($_SERVER['SCRIPT_FILENAME']) &&
    realpath(__FILE__) === realpath($_SERVER['SCRIPT_FILENAME'])
) {
    header('Content-Type: application/json; charset=UTF-8');
    http_response_code(404);
    echo json_encode(['success' => false, 'error' => 'Accounting API endpoint not found']);
    exit;
}

function accRound2($val) {
    return round(floatval($val), 2);
}

function accRoundQty4Php($val) {
    $f = floatval($val);
    if (!is_finite($f)) return 0.0;
    return round($f + 1e-12, 4);
}

function accRandHex($bytes = 3) {
    return bin2hex(random_bytes($bytes));
}

function accRandDigits($digits = 4) {
    $min = (int)pow(10, $digits - 1);
    $max = (int)pow(10, $digits) - 1;
    return (string)random_int($min, $max);
}

function accTodaySql() {
    return date('Y-m-d');
}

function accToSqlDate($val) {
    if (empty($val)) return null;
    $s = trim((string)$val);
    if ($s === '') return null;
    if (strpos($s, 'T') !== false) return explode('T', $s)[0];
    return strlen($s) >= 10 ? substr($s, 0, 10) : $s;
}

function accEnsureTableColumnsPhp($pdo, $table, $colDefs) {
    if (empty($colDefs)) return;
    try {
        $colsRes = $pdo->query("SHOW COLUMNS FROM `{$table}`")->fetchAll(PDO::FETCH_ASSOC) ?: [];
        $existing = [];
        foreach ($colsRes as $cr) {
            if (isset($cr['Field'])) {
                $existing[strtolower((string)$cr['Field'])] = true;
            }
        }
        foreach ($colDefs as $col => $def) {
            if (!isset($existing[strtolower((string)$col)])) {
                try {
                    $pdo->exec("ALTER TABLE `{$table}` ADD COLUMN `{$col}` {$def}");
                    $existing[strtolower((string)$col)] = true;
                } catch (Exception $e) {
                    error_log("Notice adding {$table}.{$col}: " . $e->getMessage());
                }
            }
        }
    } catch (Exception $e) {
        error_log("Notice inspecting {$table}: " . $e->getMessage());
    }
}

function accEnsureColumnTypePhp($pdo, $table, $col, $expectedTypeMarker, $def) {
    try {
        $colsRes = $pdo->query("SHOW COLUMNS FROM `{$table}`")->fetchAll(PDO::FETCH_ASSOC) ?: [];
        foreach ($colsRes as $cr) {
            if (isset($cr['Field']) && strcasecmp((string)$cr['Field'], (string)$col) === 0) {
                $currentType = strtolower((string)($cr['Type'] ?? ''));
                if ($currentType !== '' && strpos($currentType, strtolower((string)$expectedTypeMarker)) === false) {
                    $pdo->exec("ALTER TABLE `{$table}` MODIFY COLUMN `{$col}` {$def}");
                }
                break;
            }
        }
    } catch (Exception $e) {}
}

function accAddColumnIfMissing($pdo, $table, $col, $def) {
    accEnsureTableColumnsPhp($pdo, $table, [$col => $def]);
}

function accGetTableColumnsPhp($pdo, $table) {
    try {
        $rows = $pdo->query("SHOW COLUMNS FROM `{$table}`")->fetchAll(PDO::FETCH_ASSOC);
        if (!$rows) return null;
        $cols = [];
        foreach ($rows as $r) {
            if (isset($r['Field'])) $cols[strtolower((string)$r['Field'])] = true;
        }
        return $cols;
    } catch (Exception $e) {
        return null;
    }
}

function accGetValidMasterGroupsPhp() {
    return ['ACCOUNT_TYPE', 'REGISTER_TYPE', 'ENTRY_TYPE', 'ASSET_CATEGORY'];
}

function accGetDefaultMasterOptionsPhp() {
    return [
        ['id' => 'mo-acc-asset', 'option_group' => 'ACCOUNT_TYPE', 'code' => 'ASSET', 'label' => 'Asset', 'metadata' => ['baseGroup' => 'ASSET', 'normalBalance' => 'DEBIT']],
        ['id' => 'mo-acc-liability', 'option_group' => 'ACCOUNT_TYPE', 'code' => 'LIABILITY', 'label' => 'Liability', 'metadata' => ['baseGroup' => 'LIABILITY', 'normalBalance' => 'CREDIT']],
        ['id' => 'mo-acc-equity', 'option_group' => 'ACCOUNT_TYPE', 'code' => 'EQUITY', 'label' => 'Equity', 'metadata' => ['baseGroup' => 'EQUITY', 'normalBalance' => 'CREDIT']],
        ['id' => 'mo-acc-revenue', 'option_group' => 'ACCOUNT_TYPE', 'code' => 'REVENUE', 'label' => 'Revenue', 'metadata' => ['baseGroup' => 'REVENUE', 'normalBalance' => 'CREDIT']],
        ['id' => 'mo-acc-expense', 'option_group' => 'ACCOUNT_TYPE', 'code' => 'EXPENSE', 'label' => 'Expense', 'metadata' => ['baseGroup' => 'EXPENSE', 'normalBalance' => 'DEBIT']],
        ['id' => 'mo-reg-bank', 'option_group' => 'REGISTER_TYPE', 'code' => 'BANK', 'label' => 'Bank Account', 'metadata' => ['baseBehavior' => 'BANK', 'accountGroup' => 'ASSET']],
        ['id' => 'mo-reg-cash', 'option_group' => 'REGISTER_TYPE', 'code' => 'CASH', 'label' => 'Cash Register', 'metadata' => ['baseBehavior' => 'CASH', 'accountGroup' => 'ASSET']],
        ['id' => 'mo-reg-overdraft', 'option_group' => 'REGISTER_TYPE', 'code' => 'OVERDRAFT', 'label' => 'Overdraft / OD Account', 'metadata' => ['baseBehavior' => 'OVERDRAFT', 'accountGroup' => 'LIABILITY', 'coaSubType' => 'Loans & Borrowings']],
        ['id' => 'mo-ent-direct', 'option_group' => 'ENTRY_TYPE', 'code' => 'DIRECT_EXPENSE', 'label' => 'Direct Expense', 'metadata' => ['requiresEmployee' => false, 'requireApproval' => false]],
        ['id' => 'mo-ent-reimb', 'option_group' => 'ENTRY_TYPE', 'code' => 'REIMBURSEMENT', 'label' => 'Employee Reimbursement', 'metadata' => ['requiresEmployee' => true, 'requireApproval' => true]],
        ['id' => 'mo-ast-tools', 'option_group' => 'ASSET_CATEGORY', 'code' => 'TOOLS_TESTING_EQUIPMENT', 'label' => 'Tools & Testing Equipment', 'metadata' => new stdClass()],
        ['id' => 'mo-ast-vehicles', 'option_group' => 'ASSET_CATEGORY', 'code' => 'VEHICLES_LOGISTICS', 'label' => 'Vehicles & Logistics', 'metadata' => new stdClass()],
        ['id' => 'mo-ast-it', 'option_group' => 'ASSET_CATEGORY', 'code' => 'IT_COMPUTERS', 'label' => 'IT & Computers', 'metadata' => new stdClass()],
        ['id' => 'mo-ast-machinery', 'option_group' => 'ASSET_CATEGORY', 'code' => 'MACHINERY_PLANT', 'label' => 'Machinery & Plant', 'metadata' => new stdClass()],
        ['id' => 'mo-ast-furniture', 'option_group' => 'ASSET_CATEGORY', 'code' => 'OFFICE_FURNITURE_FIXTURES', 'label' => 'Office Furniture & Fixtures', 'metadata' => new stdClass()],
    ];
}

function accGetOverdraftExplicitCodesPhp() {
    return ['OVERDRAFT', 'OD', 'OD_ACCOUNT', 'BANK_OD', 'BANK_OVERDRAFT', 'OVERDRAFT_ACCOUNT', 'CC_OD', 'OD_FACILITY'];
}

function accIsOverdraftTextPatternPhp($value) {
    $s = trim((string)($value ?? ''));
    if ($s === '') return false;
    return preg_match('/\b(overdraft|od\s*a\/c|od\s*account|od\s*facility|bank\s*od|cc\s*\/?\s*od|od)\b/i', $s) === 1;
}

function accIsOverdraftCodePatternPhp($code, $label = '', $metadata = []) {
    $normCode = strtoupper(trim((string)($code ?? '')));
    if (in_array($normCode, accGetOverdraftExplicitCodesPhp(), true)) return true;
    if (is_array($metadata) && strtoupper(trim((string)($metadata['baseBehavior'] ?? ''))) === 'OVERDRAFT') return true;
    if (is_array($metadata) && strtoupper(trim((string)($metadata['accountGroup'] ?? ''))) === 'LIABILITY') return true;
    if ($normCode !== '' && strpos($normCode, 'OVERDRAFT') !== false) return true;
    if ($label !== '' && accIsOverdraftTextPatternPhp($label)) return true;
    return false;
}

function accMapMasterOptionRowPhp($r) {
    $metadata = [];
    if (!empty($r['metadata_json'])) {
        $decoded = json_decode((string)$r['metadata_json'], true);
        if (is_array($decoded)) $metadata = $decoded;
    }
    return [
        'id' => $r['id'],
        'optionGroup' => $r['option_group'],
        'code' => $r['code'],
        'label' => $r['label'],
        'metadata' => empty($metadata) ? new stdClass() : $metadata,
        'isSystem' => !empty($r['is_system']),
        'isActive' => intval($r['is_active'] ?? 1) !== 0,
        'createdBy' => $r['created_by'] ?? '',
        'createdAt' => $r['created_at'] ?? null,
        'updatedAt' => $r['updated_at'] ?? null,
    ];
}

function accGetMasterOptionsPhp($pdo, $optionGroup = '') {
    ensureAccountingTablesPhp($pdo);
    $cleanGroup = strtoupper(trim((string)($optionGroup ?? '')));
    if ($cleanGroup !== '') {
        if (!in_array($cleanGroup, accGetValidMasterGroupsPhp(), true)) {
            throw new Exception('Invalid finance master option group.', 400);
        }
        $stmt = $pdo->prepare('SELECT * FROM `solar_acc_master_options` WHERE `option_group` = ? AND `is_active` = 1 ORDER BY `is_system` DESC, `label` ASC');
        $stmt->execute([$cleanGroup]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
    } else {
        $rows = $pdo->query('SELECT * FROM `solar_acc_master_options` WHERE `is_active` = 1 ORDER BY `option_group` ASC, `is_system` DESC, `label` ASC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    }
    return array_map('accMapMasterOptionRowPhp', $rows);
}

function accCreateMasterOptionPhp($pdo, $data, $actor) {
    ensureAccountingTablesPhp($pdo);
    $optionGroup = strtoupper(trim((string)($data['optionGroup'] ?? '')));
    if (!in_array($optionGroup, accGetValidMasterGroupsPhp(), true)) {
        throw new Exception('Invalid master option group requested.', 400);
    }

    $label = preg_replace('/\s+/', ' ', trim((string)($data['label'] ?? '')));
    if ($label === '' || strlen($label) < 2) {
        throw new Exception('Name / Label is required (at least 2 characters).', 400);
    }
    if (strlen($label) > 100) {
        throw new Exception('Name / Label must be 100 characters or fewer.', 400);
    }

    if (strtoupper(trim((string)($data['code'] ?? ''))) === '__CREATE_NEW__') {
        throw new Exception('Reserved code cannot be used.', 400);
    }

    $rawBase = trim((string)($data['code'] ?? ''));
    if ($rawBase === '') $rawBase = $label;
    $rawCodeInput = substr(trim(preg_replace('/[^A-Z0-9]+/', '_', strtoupper($rawBase)), '_'), 0, 60);

    if ($rawCodeInput === '' || !preg_match('/^[A-Z0-9][A-Z0-9_]*$/', $rawCodeInput)) {
        throw new Exception('Code must contain alphanumeric characters.', 400);
    }
    if ($rawCodeInput === '__CREATE_NEW__') {
        throw new Exception('Reserved code cannot be used.', 400);
    }

    $exStmt = $pdo->prepare('SELECT `id`, `code`, `label` FROM `solar_acc_master_options` WHERE `option_group` = ?');
    $exStmt->execute([$optionGroup]);
    $existingRows = $exStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $lowerLabel = strtolower($label);
    foreach ($existingRows as $ex) {
        if (strtoupper((string)($ex['code'] ?? '')) === $rawCodeInput) {
            throw new Exception("Code \"{$rawCodeInput}\" already exists in this list.", 409);
        }
        if (strtolower(trim((string)($ex['label'] ?? ''))) === $lowerLabel) {
            throw new Exception("\"{$label}\" already exists in this list.", 409);
        }
    }

    if ($optionGroup === 'ASSET_CATEGORY') {
        $catStmt = $pdo->prepare('SELECT DISTINCT `category` FROM `solar_acc_fixed_assets` WHERE LOWER(TRIM(`category`)) = ? LIMIT 1');
        $catStmt->execute([$lowerLabel]);
        if ($catStmt->fetch(PDO::FETCH_ASSOC)) {
            throw new Exception("Asset category \"{$label}\" already exists.", 409);
        }
    }

    $rawMeta = (isset($data['metadata']) && is_array($data['metadata'])) ? $data['metadata'] : [];
    $metadata = [];
    if ($optionGroup === 'ACCOUNT_TYPE') {
        $baseGroup = strtoupper(trim((string)($rawMeta['baseGroup'] ?? 'EXPENSE')));
        if (!in_array($baseGroup, ['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'], true)) {
            throw new Exception('Account classification group must be ASSET, LIABILITY, EQUITY, REVENUE, or EXPENSE.', 400);
        }
        if (accIsOverdraftCodePatternPhp($rawCodeInput, $label, $rawMeta) && $baseGroup !== 'LIABILITY') {
            throw new Exception('Overdraft / OD account types must be classified under LIABILITY (Credit normal balance), never under ASSET.', 400);
        }
        $defaultNormal = ($baseGroup === 'ASSET' || $baseGroup === 'EXPENSE') ? 'DEBIT' : 'CREDIT';
        $reqNorm = strtoupper(trim((string)($rawMeta['normalBalance'] ?? '')));
        $normalBalance = ($reqNorm === 'DEBIT' || $reqNorm === 'CREDIT') ? $reqNorm : $defaultNormal;
        if (accIsOverdraftCodePatternPhp($rawCodeInput, $label, $rawMeta) && $normalBalance !== 'CREDIT') {
            throw new Exception('Overdraft / OD accounts must have a CREDIT normal balance.', 400);
        }
        $metadata = ['baseGroup' => $baseGroup, 'normalBalance' => $normalBalance];
    } elseif ($optionGroup === 'REGISTER_TYPE') {
        $rawBehav = strtoupper(trim((string)($rawMeta['baseBehavior'] ?? '')));
        if ($rawBehav === 'OVERDRAFT' || accIsOverdraftCodePatternPhp($rawCodeInput, $label, $rawMeta)) {
            $metadata = ['baseBehavior' => 'OVERDRAFT', 'accountGroup' => 'LIABILITY', 'coaSubType' => 'Loans & Borrowings'];
        } else {
            $baseBehavior = ($rawBehav === 'CASH') ? 'CASH' : 'BANK';
            $metadata = ['baseBehavior' => $baseBehavior, 'accountGroup' => 'ASSET'];
        }
    } elseif ($optionGroup === 'ENTRY_TYPE') {
        $metadata = [
            'requiresEmployee' => !empty($rawMeta['requiresEmployee']),
            'requireApproval' => !empty($rawMeta['requireApproval']),
        ];
    } elseif ($optionGroup === 'ASSET_CATEGORY') {
        $metadata = [
            'description' => substr(trim((string)($rawMeta['description'] ?? '')), 0, 200),
        ];
    }

    $id = 'mo-' . strtolower(substr($optionGroup, 0, 4)) . '-' . round(microtime(true) * 1000) . '-' . strtolower(accRandHex(2));
    $actorName = (string)($actor['name'] ?? $actor['email'] ?? 'Admin');
    $ins = $pdo->prepare("INSERT INTO `solar_acc_master_options` (`id`, `option_group`, `code`, `label`, `metadata_json`, `is_system`, `is_active`, `created_by`) VALUES (?, ?, ?, ?, ?, 0, 1, ?)");
    $ins->execute([$id, $optionGroup, $rawCodeInput, $label, json_encode($metadata), $actorName]);

    accLogAuditPhp(
        $pdo,
        $actor,
        'MASTER_OPTIONS',
        'CREATE_' . $optionGroup,
        $id,
        $rawCodeInput,
        'Created ' . strtolower(str_replace('_', ' ', $optionGroup)) . ": {$label} ({$rawCodeInput})"
    );

    $sel = $pdo->prepare('SELECT * FROM `solar_acc_master_options` WHERE `id` = ? LIMIT 1');
    $sel->execute([$id]);
    $created = $sel->fetch(PDO::FETCH_ASSOC);
    return accMapMasterOptionRowPhp($created);
}

function accGetRegisterBaseBehaviorPhp($pdo, $accountType) {
    $norm = strtoupper(trim((string)($accountType ?? 'BANK')));
    if ($norm === 'CASH') return 'CASH';
    if (in_array($norm, accGetOverdraftExplicitCodesPhp(), true) || strpos($norm, 'OVERDRAFT') !== false) return 'OVERDRAFT';
    if ($norm === 'BANK' || $norm === '') return 'BANK';
    try {
        $stmt = $pdo->prepare("SELECT `code`, `label`, `metadata_json` FROM `solar_acc_master_options` WHERE `option_group` = 'REGISTER_TYPE' AND `code` = ? LIMIT 1");
        $stmt->execute([$norm]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if ($row) {
            $meta = !empty($row['metadata_json']) ? json_decode((string)$row['metadata_json'], true) : [];
            if (!is_array($meta)) $meta = [];
            $behav = strtoupper(trim((string)($meta['baseBehavior'] ?? 'BANK')));
            if ($behav === 'OVERDRAFT' || accIsOverdraftCodePatternPhp($row['code'] ?? '', $row['label'] ?? '', $meta)) {
                return 'OVERDRAFT';
            }
            if ($behav === 'CASH') {
                return 'CASH';
            }
        }
    } catch (Exception $e) {}
    return 'BANK';
}

function accResolveAccountBaseGroupPhp($pdo, $accountType) {
    $norm = strtoupper(trim((string)($accountType ?? '')));
    if ($norm === 'ASSET' || $norm === 'EXPENSE') return ['baseGroup' => $norm, 'isDebitNormal' => true];
    if ($norm === 'LIABILITY' || $norm === 'EQUITY' || $norm === 'REVENUE') return ['baseGroup' => $norm, 'isDebitNormal' => false];
    try {
        $stmt = $pdo->prepare("SELECT `metadata_json` FROM `solar_acc_master_options` WHERE `option_group` = 'ACCOUNT_TYPE' AND `code` = ? LIMIT 1");
        $stmt->execute([$norm]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        $meta = (!empty($row['metadata_json'])) ? json_decode((string)$row['metadata_json'], true) : [];
        if (!is_array($meta)) $meta = [];
        $bg = strtoupper(trim((string)($meta['baseGroup'] ?? 'EXPENSE')));
        if (!in_array($bg, ['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'], true)) $bg = 'EXPENSE';
        $nb = strtoupper(trim((string)($meta['normalBalance'] ?? '')));
        $isDr = ($nb === 'DEBIT' || $nb === 'CREDIT') ? ($nb === 'DEBIT') : ($bg === 'ASSET' || $bg === 'EXPENSE');
        return ['baseGroup' => $bg, 'isDebitNormal' => $isDr];
    } catch (Exception $e) {}
    return ['baseGroup' => 'EXPENSE', 'isDebitNormal' => true];
}

function accAllocateOverdraftCoaCodePhp($pdo) {
    $rows = $pdo->query('SELECT `code` FROM `solar_acc_accounts`')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $used = [];
    foreach ($rows as $r) {
        $c = trim((string)($r['code'] ?? ''));
        if ($c !== '') $used[$c] = true;
    }
    for ($n = 2051; $n <= 2099; $n++) {
        $cand = (string)$n;
        if (!isset($used[$cand])) return $cand;
    }
    for ($n = 2401; $n <= 2999; $n++) {
        $cand = (string)$n;
        if (!isset($used[$cand])) return $cand;
    }
    return '20' . accRandDigits(3);
}

function accMigrateOverdraftAccountsPhp($pdo) {
    $changed = false;

    $regOpts = $pdo->query("SELECT * FROM `solar_acc_master_options` WHERE `option_group` = 'REGISTER_TYPE'")->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $odRegCodes = [];
    foreach (accGetOverdraftExplicitCodesPhp() as $ec) $odRegCodes[$ec] = true;

    $updMo = $pdo->prepare('UPDATE `solar_acc_master_options` SET `metadata_json` = ? WHERE `id` = ?');
    foreach ($regOpts as $opt) {
        $meta = !empty($opt['metadata_json']) ? json_decode((string)$opt['metadata_json'], true) : [];
        if (!is_array($meta)) $meta = [];
        if (accIsOverdraftCodePatternPhp($opt['code'] ?? '', $opt['label'] ?? '', $meta)) {
            $odRegCodes[strtoupper(trim((string)($opt['code'] ?? '')))] = true;
            if (strtoupper((string)($meta['baseBehavior'] ?? '')) !== 'OVERDRAFT' || strtoupper((string)($meta['accountGroup'] ?? '')) !== 'LIABILITY') {
                $nextMeta = array_merge($meta, ['baseBehavior' => 'OVERDRAFT', 'accountGroup' => 'LIABILITY', 'coaSubType' => 'Loans & Borrowings']);
                $updMo->execute([json_encode($nextMeta), $opt['id']]);
                $changed = true;
            }
        }
    }

    $accOpts = $pdo->query("SELECT * FROM `solar_acc_master_options` WHERE `option_group` = 'ACCOUNT_TYPE'")->fetchAll(PDO::FETCH_ASSOC) ?: [];
    foreach ($accOpts as $opt) {
        $meta = !empty($opt['metadata_json']) ? json_decode((string)$opt['metadata_json'], true) : [];
        if (!is_array($meta)) $meta = [];
        if (accIsOverdraftCodePatternPhp($opt['code'] ?? '', $opt['label'] ?? '', []) && strtoupper((string)($meta['baseGroup'] ?? '')) === 'ASSET') {
            $nextMeta = array_merge($meta, ['baseGroup' => 'LIABILITY', 'normalBalance' => 'CREDIT']);
            $updMo->execute([json_encode($nextMeta), $opt['id']]);
            $changed = true;
        }
    }

    $bankRows = $pdo->query('SELECT * FROM `solar_acc_bank_accounts`')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $coaRows = $pdo->query('SELECT * FROM `solar_acc_accounts`')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $coaById = [];
    foreach ($coaRows as $c) $coaById[$c['id']] = $c;

    $nonOdCoaIds = [];
    $odBanks = [];
    foreach ($bankRows as $b) {
        $code = strtoupper(trim((string)($b['account_type'] ?? '')));
        if (isset($odRegCodes[$code]) || accIsOverdraftTextPatternPhp($b['account_name'] ?? '')) {
            $odBanks[] = $b;
        } elseif (!empty($b['coa_account_id'])) {
            $nonOdCoaIds[$b['coa_account_id']] = true;
        }
    }
    $coreAssetCoaIds = ['acc-1010' => true, 'acc-1020' => true, 'acc-1090' => true, 'acc-1100' => true, 'acc-1150' => true, 'acc-1200' => true, 'acc-1500' => true, 'acc-1590' => true];

    foreach ($odBanks as $b) {
        $curType = strtoupper(trim((string)($b['account_type'] ?? '')));
        if (!isset($odRegCodes[$curType])) {
            $pdo->prepare("UPDATE `solar_acc_bank_accounts` SET `account_type` = 'OVERDRAFT' WHERE `id` = ?")->execute([$b['id']]);
            $changed = true;
        }
        $currentCoaId = trim((string)($b['coa_account_id'] ?? ''));
        $linkedCoa = ($currentCoaId !== '' && isset($coaById[$currentCoaId])) ? $coaById[$currentCoaId] : null;
        $isSharedOrMissing = (!$linkedCoa || isset($coreAssetCoaIds[$currentCoaId]) || isset($nonOdCoaIds[$currentCoaId]));

        if ($isSharedOrMissing) {
            $cleanSuffix = substr(preg_replace('/[^a-zA-Z0-9_-]/', '', (string)$b['id']), 0, 48);
            $dedicatedCoaId = substr('acc-od-' . $cleanSuffix, 0, 64);
            $existingDedicated = $coaById[$dedicatedCoaId] ?? null;
            if (!$existingDedicated) {
                $newCode = accAllocateOverdraftCoaCodePhp($pdo);
                $coaName = trim((string)($b['account_name'] ?? 'Overdraft Account'));
                $openingLiability = accRound2(-floatval($b['opening_balance'] ?? 0));
                $currentLiability = accRound2(-floatval($b['current_balance'] ?? 0));
                $pdo->prepare("INSERT INTO `solar_acc_accounts` (`id`,`code`,`name`,`account_type`,`sub_type`,`description`,`opening_balance`,`current_balance`,`is_system`,`is_active`) VALUES (?,?,?,'LIABILITY','Loans & Borrowings',?,?,?,0,?)")
                    ->execute([
                        $dedicatedCoaId,
                        $newCode,
                        $coaName,
                        "Auto-migrated Overdraft / OD borrowing ledger for {$coaName}",
                        $openingLiability,
                        $currentLiability,
                        (isset($b['is_active']) && intval($b['is_active']) === 0) ? 0 : 1
                    ]);
                $existingDedicated = ['id' => $dedicatedCoaId, 'code' => $newCode, 'name' => $coaName, 'account_type' => 'LIABILITY', 'sub_type' => 'Loans & Borrowings'];
                $coaById[$dedicatedCoaId] = $existingDedicated;
                $changed = true;
            }
            if ($currentCoaId !== $dedicatedCoaId) {
                $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `coa_account_id` = ? WHERE `id` = ?')->execute([$dedicatedCoaId, $b['id']]);
                $changed = true;
            }
            if ($currentCoaId !== '') {
                $u1 = $pdo->prepare('UPDATE `solar_acc_journal_lines` SET `account_id` = ?, `account_code` = ?, `account_name` = ? WHERE `account_id` = ? AND `bank_account_id` = ?');
                $u1->execute([$dedicatedCoaId, $existingDedicated['code'], $existingDedicated['name'], $currentCoaId, $b['id']]);
                if ($u1->rowCount() > 0) $changed = true;

                $sourceQueries = [
                    ['CUSTOMER_RECEIPT', 'solar_payments', 'bank_account_id'],
                    ['VENDOR_PAYMENT', 'solar_acc_vendor_payments', 'bank_account_id'],
                    ['VENDOR_SALES_RECEIPT', 'solar_vendor_sales_payments', 'bank_account_id'],
                    ['EXPENSE_PAYMENT', 'solar_expenses', 'bank_account_id'],
                    ['ASSET_PURCHASE', 'solar_acc_fixed_assets', 'payment_bank_account_id'],
                    ['SALES_RETURN_REFUND', 'solar_sales_returns', 'bank_account_id'],
                    ['PURCHASE_RETURN_REFUND', 'solar_purchase_returns', 'bank_account_id'],
                    ['SUSPENSE_TRANSFER', 'solar_acc_suspense_transfers', 'bank_account_id'],
                ];
                $jeIdsToMove = [];
                foreach ($sourceQueries as $sq) {
                    try {
                        $qs = $pdo->prepare("SELECT je.`id` FROM `solar_acc_journal_entries` je INNER JOIN `{$sq[1]}` src ON src.`id` = je.`reference_id` WHERE je.`reference_type` = ? AND src.`{$sq[2]}` = ?");
                        $qs->execute([$sq[0], $b['id']]);
                        foreach ($qs->fetchAll(PDO::FETCH_ASSOC) ?: [] as $sr) {
                            if (!empty($sr['id'])) $jeIdsToMove[$sr['id']] = true;
                        }
                    } catch (Exception $e) {}
                }
                if (!empty($jeIdsToMove)) {
                    $idList = array_keys($jeIdsToMove);
                    $ph = implode(', ', array_fill(0, count($idList), '?'));
                    $legStmt = $pdo->prepare("UPDATE `solar_acc_journal_lines` SET `account_id` = ?, `account_code` = ?, `account_name` = ?, `bank_account_id` = ? WHERE `account_id` = ? AND `journal_id` IN ({$ph}) AND (`bank_account_id` IS NULL OR `bank_account_id` = '')");
                    $legStmt->execute(array_merge([$dedicatedCoaId, $existingDedicated['code'], $existingDedicated['name'], $b['id'], $currentCoaId], $idList));
                    if ($legStmt->rowCount() > 0) $changed = true;
                }

                try {
                    $trs = $pdo->prepare('SELECT `id`, `from_account_id`, `to_account_id` FROM `solar_acc_bank_transfers` WHERE `from_account_id` = ? OR `to_account_id` = ?');
                    $trs->execute([$b['id'], $b['id']]);
                    foreach ($trs->fetchAll(PDO::FETCH_ASSOC) ?: [] as $tr) {
                        if ($tr['to_account_id'] === $b['id']) {
                            $uIn = $pdo->prepare("UPDATE `solar_acc_journal_lines` l INNER JOIN `solar_acc_journal_entries` je ON je.`id` = l.`journal_id` SET l.`account_id` = ?, l.`account_code` = ?, l.`account_name` = ?, l.`bank_account_id` = ? WHERE je.`reference_type` = 'CONTRA_TRANSFER' AND je.`reference_id` = ? AND l.`account_id` = ? AND l.`debit` > 0 AND (l.`bank_account_id` IS NULL OR l.`bank_account_id` = '')");
                            $uIn->execute([$dedicatedCoaId, $existingDedicated['code'], $existingDedicated['name'], $b['id'], $tr['id'], $currentCoaId]);
                            if ($uIn->rowCount() > 0) $changed = true;
                        }
                        if ($tr['from_account_id'] === $b['id']) {
                            $uOut = $pdo->prepare("UPDATE `solar_acc_journal_lines` l INNER JOIN `solar_acc_journal_entries` je ON je.`id` = l.`journal_id` SET l.`account_id` = ?, l.`account_code` = ?, l.`account_name` = ?, l.`bank_account_id` = ? WHERE je.`reference_type` = 'CONTRA_TRANSFER' AND je.`reference_id` = ? AND l.`account_id` = ? AND l.`credit` > 0 AND (l.`bank_account_id` IS NULL OR l.`bank_account_id` = '')");
                            $uOut->execute([$dedicatedCoaId, $existingDedicated['code'], $existingDedicated['name'], $b['id'], $tr['id'], $currentCoaId]);
                            if ($uOut->rowCount() > 0) $changed = true;
                        }
                    }
                } catch (Exception $e) {}
            }
        } elseif ($linkedCoa) {
            $cls = accResolveAccountBaseGroupPhp($pdo, $linkedCoa['account_type'] ?? '');
            $needsSubType = strtolower(trim((string)($linkedCoa['sub_type'] ?? ''))) !== 'loans & borrowings';
            if ($cls['baseGroup'] !== 'LIABILITY' || $needsSubType) {
                $nextOb = $cls['isDebitNormal']
                    ? accRound2(-floatval($linkedCoa['opening_balance'] ?? 0))
                    : accRound2(floatval($linkedCoa['opening_balance'] ?? 0));
                $pdo->prepare("UPDATE `solar_acc_accounts` SET `account_type` = 'LIABILITY', `sub_type` = 'Loans & Borrowings', `opening_balance` = ? WHERE `id` = ?")
                    ->execute([$nextOb, $linkedCoa['id']]);
                $changed = true;
            }
        }
    }

    $nonSysCoas = $pdo->query('SELECT * FROM `solar_acc_accounts` WHERE `is_system` = 0')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    foreach ($nonSysCoas as $c) {
        if (isset($coreAssetCoaIds[$c['id']])) continue;
        if (!accIsOverdraftTextPatternPhp($c['name'] ?? '') && !in_array(strtoupper(trim((string)($c['account_type'] ?? ''))), accGetOverdraftExplicitCodesPhp(), true)) continue;
        $cls = accResolveAccountBaseGroupPhp($pdo, $c['account_type'] ?? '');
        if ($cls['baseGroup'] === 'ASSET') {
            $nextOb = $cls['isDebitNormal']
                ? accRound2(-floatval($c['opening_balance'] ?? 0))
                : accRound2(floatval($c['opening_balance'] ?? 0));
            $pdo->prepare("UPDATE `solar_acc_accounts` SET `account_type` = 'LIABILITY', `sub_type` = 'Loans & Borrowings', `opening_balance` = ? WHERE `id` = ?")
                ->execute([$nextOb, $c['id']]);
            $changed = true;
        }
    }

    if ($changed) {
        accRecalcBalancesPhp($pdo);
        try {
            accLogAuditPhp($pdo, ['id' => 'system', 'name' => 'System Migration', 'role' => 'Admin'], 'ACCOUNTS', 'MIGRATE_OVERDRAFT_CLASSIFICATION', 'acc-2050', 'OVERDRAFT', 'Automatically reclassified Overdraft / OD accounts from Assets to Liabilities (Loans & Borrowings)');
        } catch (Exception $e) {}
    }
}

function ensureAccountingTablesPhp($pdo, $force = false) {
    static $accReady = false;
    if ($accReady && !$force) return;

    global $dbConfig;
    $accStampVersion = md5(
        __FILE__ . '|' .
        (file_exists(__FILE__) ? filemtime(__FILE__) : 0) . '|' .
        ($dbConfig['host'] ?? '') . '|' .
        ($dbConfig['name'] ?? '')
    );
    $accStampPath = rtrim(sys_get_temp_dir(), '/\\') . '/rejoy_acc_schema_ready_' . $accStampVersion . '.flag';

    if (!$force && file_exists($accStampPath)) {
        try {
            $pdo->query("SELECT 1 FROM `solar_acc_master_options` LIMIT 1");
            $pdo->query("SELECT 1 FROM `solar_acc_creditors` LIMIT 1");
            $pdo->query("SELECT 1 FROM `solar_acc_suspense_entries` LIMIT 1");
            $pdo->query("SELECT 1 FROM `solar_expense_attachments` LIMIT 1");
            $pdo->query("SELECT `vendor_id`, `creditor_id`, `creditor_name`, `tds_percentage`, `tds_amount`, `net_payable`, `is_employee_claim`, `approval_journal_entry_id`, `settlement_method` FROM `solar_expenses` LIMIT 1");
            $pdo->query("SELECT `allowances_amount`, `tds_amount`, `expense_reimbursement_total`, `bank_account_id`, `journal_entry_id` FROM `solar_payslips` LIMIT 1");
            $accReady = true;
            return;
        } catch (Exception $e) {
            @unlink($accStampPath);
        }
    }

    $pdo->exec("CREATE TABLE IF NOT EXISTS `solar_acc_accounts` (
        `id` VARCHAR(64) PRIMARY KEY,
        `code` VARCHAR(32) NOT NULL UNIQUE,
        `name` VARCHAR(255) NOT NULL,
        `account_type` VARCHAR(32) NOT NULL,
        `sub_type` VARCHAR(64) DEFAULT '',
        `parent_id` VARCHAR(64) DEFAULT NULL,
        `description` TEXT,
        `opening_balance` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `current_balance` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `is_system` TINYINT(1) NOT NULL DEFAULT 0,
        `is_active` TINYINT(1) NOT NULL DEFAULT 1,
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX `idx_acc_type` (`account_type`),
        INDEX `idx_acc_active` (`is_active`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS `solar_acc_journal_entries` (
        `id` VARCHAR(64) PRIMARY KEY,
        `entry_number` VARCHAR(64) NOT NULL UNIQUE,
        `entry_date` DATE NOT NULL,
        `reference_type` VARCHAR(64) DEFAULT '',
        `reference_id` VARCHAR(64) DEFAULT '',
        `reference_number` VARCHAR(64) DEFAULT '',
        `narration` TEXT NOT NULL,
        `total_debit` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `total_credit` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `status` VARCHAR(32) NOT NULL DEFAULT 'DRAFT',
        `reversed_entry_id` VARCHAR(64) DEFAULT NULL,
        `posted_by` VARCHAR(255) DEFAULT '',
        `posted_at` VARCHAR(64) DEFAULT NULL,
        `created_by` VARCHAR(255) DEFAULT '',
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX `idx_je_date` (`entry_date`),
        INDEX `idx_je_status` (`status`),
        INDEX `idx_je_ref` (`reference_type`, `reference_id`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS `solar_acc_journal_lines` (
        `id` VARCHAR(64) PRIMARY KEY,
        `journal_id` VARCHAR(64) NOT NULL,
        `line_order` INT NOT NULL DEFAULT 0,
        `account_id` VARCHAR(64) NOT NULL,
        `account_code` VARCHAR(32) DEFAULT '',
        `account_name` VARCHAR(255) DEFAULT '',
        `description` VARCHAR(500) DEFAULT '',
        `project_id` VARCHAR(64) DEFAULT '',
        `project_title` VARCHAR(255) DEFAULT '',
        `party_type` VARCHAR(32) DEFAULT 'NONE',
        `party_id` VARCHAR(64) DEFAULT '',
        `party_name` VARCHAR(255) DEFAULT '',
        `bank_account_id` VARCHAR(64) DEFAULT '',
        `debit` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `credit` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        INDEX `idx_jl_journal` (`journal_id`),
        INDEX `idx_jl_account` (`account_id`),
        INDEX `idx_jl_project` (`project_id`),
        INDEX `idx_jl_bank` (`bank_account_id`),
        CONSTRAINT `fk_jl_journal` FOREIGN KEY (`journal_id`) REFERENCES `solar_acc_journal_entries` (`id`) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS `solar_acc_bank_accounts` (
        `id` VARCHAR(64) PRIMARY KEY,
        `account_name` VARCHAR(255) NOT NULL,
        `account_type` VARCHAR(16) NOT NULL DEFAULT 'BANK',
        `bank_name` VARCHAR(255) DEFAULT '',
        `account_number` VARCHAR(64) DEFAULT '',
        `ifsc_code` VARCHAR(32) DEFAULT '',
        `branch` VARCHAR(255) DEFAULT '',
        `coa_account_id` VARCHAR(64) DEFAULT '',
        `opening_balance` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `current_balance` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `is_primary` TINYINT(1) NOT NULL DEFAULT 0,
        `is_active` TINYINT(1) NOT NULL DEFAULT 1,
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS `solar_acc_bank_transfers` (
        `id` VARCHAR(64) PRIMARY KEY,
        `transfer_number` VARCHAR(64) NOT NULL UNIQUE,
        `transfer_date` DATE NOT NULL,
        `from_account_id` VARCHAR(64) NOT NULL,
        `to_account_id` VARCHAR(64) NOT NULL,
        `amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `mode` VARCHAR(64) DEFAULT 'Bank Transfer',
        `reference_no` VARCHAR(128) DEFAULT '',
        `notes` TEXT,
        `journal_entry_id` VARCHAR(64) DEFAULT '',
        `created_by` VARCHAR(255) DEFAULT '',
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX `idx_bt_date` (`transfer_date`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS `solar_acc_bank_reconciliations` (
        `id` VARCHAR(64) PRIMARY KEY,
        `bank_account_id` VARCHAR(64) NOT NULL,
        `statement_date` DATE NOT NULL,
        `book_balance` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `statement_balance` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `cleared_txn_ids_json` LONGTEXT,
        `difference` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `status` VARCHAR(32) NOT NULL DEFAULT 'DRAFT',
        `notes` TEXT,
        `reconciled_by` VARCHAR(255) DEFAULT '',
        `reconciled_at` VARCHAR(64) DEFAULT NULL,
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX `idx_br_bank` (`bank_account_id`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS `solar_acc_vendor_bills` (
        `id` VARCHAR(64) PRIMARY KEY,
        `bill_number` VARCHAR(64) NOT NULL UNIQUE,
        `vendor_id` VARCHAR(64) NOT NULL,
        `vendor_name` VARCHAR(255) NOT NULL,
        `vendor_gst` VARCHAR(64) DEFAULT '',
        `po_id` VARCHAR(64) DEFAULT '',
        `po_number` VARCHAR(64) DEFAULT '',
        `project_id` VARCHAR(64) DEFAULT '',
        `project_title` VARCHAR(255) DEFAULT '',
        `bill_date` DATE NOT NULL,
        `due_date` DATE DEFAULT NULL,
        `category` VARCHAR(128) DEFAULT 'Material Purchase',
        `subtotal` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `cgst_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `sgst_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `igst_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `gst_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `tds_section` VARCHAR(32) DEFAULT '',
        `tds_rate` DECIMAL(5,2) NOT NULL DEFAULT 0.00,
        `tds_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `total_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `paid_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `returned_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `refunded_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `balance_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `itc_eligible` TINYINT(1) NOT NULL DEFAULT 1,
        `status` VARCHAR(32) NOT NULL DEFAULT 'OPEN',
        `expense_account_id` VARCHAR(64) DEFAULT '',
        `journal_entry_id` VARCHAR(64) DEFAULT '',
        `notes` TEXT,
        `items_json` LONGTEXT,
        `created_by` VARCHAR(255) DEFAULT '',
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX `idx_vb_vendor` (`vendor_id`),
        INDEX `idx_vb_status` (`status`),
        INDEX `idx_vb_due` (`due_date`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS `solar_acc_vendor_payments` (
        `id` VARCHAR(64) PRIMARY KEY,
        `payment_number` VARCHAR(64) NOT NULL UNIQUE,
        `bill_id` VARCHAR(64) NOT NULL,
        `vendor_id` VARCHAR(64) NOT NULL,
        `vendor_name` VARCHAR(255) NOT NULL,
        `payment_date` DATE NOT NULL,
        `amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `tds_deducted` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `net_paid` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `bank_account_id` VARCHAR(64) DEFAULT '',
        `payment_mode` VARCHAR(64) DEFAULT 'Bank NEFT/RTGS',
        `reference_no` VARCHAR(128) DEFAULT '',
        `notes` TEXT,
        `journal_entry_id` VARCHAR(64) DEFAULT '',
        `recorded_by` VARCHAR(255) DEFAULT '',
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX `idx_vp_bill` (`bill_id`),
        INDEX `idx_vp_vendor` (`vendor_id`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS `solar_acc_tds_entries` (
        `id` VARCHAR(64) PRIMARY KEY,
        `section` VARCHAR(32) NOT NULL,
        `party_type` VARCHAR(32) DEFAULT 'VENDOR',
        `party_id` VARCHAR(64) DEFAULT '',
        `party_name` VARCHAR(255) NOT NULL,
        `pan_number` VARCHAR(32) DEFAULT '',
        `source_type` VARCHAR(32) NOT NULL,
        `source_id` VARCHAR(64) NOT NULL,
        `source_number` VARCHAR(64) DEFAULT '',
        `deduction_date` DATE NOT NULL,
        `gross_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `tds_rate` DECIMAL(5,2) NOT NULL DEFAULT 0.00,
        `tds_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `status` VARCHAR(32) NOT NULL DEFAULT 'DEDUCTED',
        `challan_no` VARCHAR(64) DEFAULT '',
        `bsr_code` VARCHAR(32) DEFAULT '',
        `deposit_date` DATE DEFAULT NULL,
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX `idx_tds_status` (`status`),
        INDEX `idx_tds_date` (`deduction_date`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS `solar_acc_budgets` (
        `id` VARCHAR(64) PRIMARY KEY,
        `name` VARCHAR(255) NOT NULL,
        `fiscal_year` VARCHAR(32) NOT NULL,
        `period_type` VARCHAR(32) NOT NULL DEFAULT 'ANNUAL',
        `period_label` VARCHAR(64) NOT NULL,
        `department` VARCHAR(128) DEFAULT '',
        `category` VARCHAR(128) DEFAULT '',
        `project_id` VARCHAR(64) DEFAULT '',
        `project_title` VARCHAR(255) DEFAULT '',
        `account_id` VARCHAR(64) DEFAULT '',
        `allocated_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `notes` TEXT,
        `status` VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
        `created_by` VARCHAR(255) DEFAULT '',
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX `idx_budget_fy` (`fiscal_year`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS `solar_acc_fixed_assets` (
        `id` VARCHAR(64) PRIMARY KEY,
        `asset_code` VARCHAR(64) NOT NULL UNIQUE,
        `name` VARCHAR(255) NOT NULL,
        `category` VARCHAR(128) NOT NULL,
        `purchase_date` DATE NOT NULL,
        `vendor_name` VARCHAR(255) DEFAULT '',
        `purchase_cost` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `salvage_value` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `useful_life_years` INT NOT NULL DEFAULT 5,
        `depreciation_method` VARCHAR(16) NOT NULL DEFAULT 'SLM',
        `depreciation_rate` DECIMAL(6,2) NOT NULL DEFAULT 20.00,
        `accumulated_depreciation` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `book_value` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `last_depreciation_date` DATE DEFAULT NULL,
        `asset_account_id` VARCHAR(64) DEFAULT '',
        `dep_expense_account_id` VARCHAR(64) DEFAULT '',
        `location` VARCHAR(255) DEFAULT '',
        `custodian` VARCHAR(255) DEFAULT '',
        `status` VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
        `disposal_date` DATE DEFAULT NULL,
        `disposal_proceeds` DECIMAL(14,2) DEFAULT 0.00,
        `disposal_gain_loss` DECIMAL(14,2) DEFAULT 0.00,
        `disposal_journal_id` VARCHAR(64) DEFAULT NULL,
        `purchase_journal_id` VARCHAR(64) DEFAULT NULL,
        `payment_bank_account_id` VARCHAR(64) DEFAULT '',
        `notes` TEXT,
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX `idx_fa_status` (`status`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS `solar_acc_asset_depreciation` (
        `id` VARCHAR(64) PRIMARY KEY,
        `asset_id` VARCHAR(64) NOT NULL,
        `period_label` VARCHAR(64) NOT NULL,
        `run_date` DATE NOT NULL,
        `opening_book_value` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `depreciation_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `closing_book_value` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `journal_entry_id` VARCHAR(64) DEFAULT '',
        `run_by` VARCHAR(255) DEFAULT '',
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX `idx_ad_asset` (`asset_id`),
        CONSTRAINT `fk_ad_asset` FOREIGN KEY (`asset_id`) REFERENCES `solar_acc_fixed_assets` (`id`) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS `solar_acc_settings` (
        `id` VARCHAR(64) PRIMARY KEY,
        `fiscal_year_start_month` INT NOT NULL DEFAULT 4,
        `active_fiscal_year` VARCHAR(32) NOT NULL DEFAULT '2026-27',
        `lock_date` DATE DEFAULT NULL,
        `currency` VARCHAR(16) NOT NULL DEFAULT 'INR',
        `approval_threshold` DECIMAL(14,2) NOT NULL DEFAULT 10000.00,
        `require_expense_approval` TINYINT(1) NOT NULL DEFAULT 1,
        `auto_post_erp_vouchers` TINYINT(1) NOT NULL DEFAULT 1,
        `journal_prefix` VARCHAR(16) NOT NULL DEFAULT 'JV-',
        `bill_prefix` VARCHAR(16) NOT NULL DEFAULT 'BILL-',
        `voucher_prefix` VARCHAR(16) NOT NULL DEFAULT 'VOU-',
        `default_cash_account_id` VARCHAR(64) DEFAULT 'acc-1010',
        `default_bank_account_id` VARCHAR(64) DEFAULT 'acc-1020',
        `default_ar_account_id` VARCHAR(64) DEFAULT 'acc-1100',
        `default_ap_account_id` VARCHAR(64) DEFAULT 'acc-2010',
        `default_sales_account_id` VARCHAR(64) DEFAULT 'acc-4010',
        `default_cogs_account_id` VARCHAR(64) DEFAULT 'acc-5010',
        `default_output_gst_account_id` VARCHAR(64) DEFAULT 'acc-2100',
        `default_input_gst_account_id` VARCHAR(64) DEFAULT 'acc-1150',
        `default_tds_account_id` VARCHAR(64) DEFAULT 'acc-2150',
        `default_payroll_account_id` VARCHAR(64) DEFAULT 'acc-5030',
        `default_dep_expense_account_id` VARCHAR(64) DEFAULT 'acc-5060',
        `default_disposal_gain_loss_account_id` VARCHAR(64) DEFAULT 'acc-4090',
        `default_suspense_account_id` VARCHAR(64) DEFAULT 'acc-2400',
        `default_suspense_clearing_account_id` VARCHAR(64) DEFAULT 'acc-1090',
        `updated_by` VARCHAR(255) DEFAULT '',
        `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS `solar_acc_audit_logs` (
        `id` VARCHAR(64) PRIMARY KEY,
        `actor_id` VARCHAR(64) NOT NULL,
        `actor_name` VARCHAR(255) NOT NULL,
        `actor_role` VARCHAR(64) NOT NULL,
        `module` VARCHAR(64) NOT NULL,
        `action` VARCHAR(64) NOT NULL,
        `entity_id` VARCHAR(64) DEFAULT '',
        `entity_ref` VARCHAR(128) DEFAULT '',
        `summary` TEXT NOT NULL,
        `details_json` LONGTEXT,
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX `idx_acc_audit_module` (`module`),
        INDEX `idx_acc_audit_created` (`created_at`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS `solar_acc_suspense_entries` (
        `id` VARCHAR(64) PRIMARY KEY,
        `suspense_number` VARCHAR(64) NOT NULL UNIQUE,
        `transaction_date` DATE NOT NULL,
        `amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `transferred_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `remaining_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `payment_reference` VARCHAR(128) DEFAULT '',
        `sender_info` VARCHAR(255) DEFAULT '',
        `party_type` VARCHAR(32) NOT NULL DEFAULT 'UNKNOWN',
        `party_id` VARCHAR(64) DEFAULT '',
        `party_name` VARCHAR(255) DEFAULT '',
        `remarks` TEXT,
        `suspense_account_id` VARCHAR(64) DEFAULT 'acc-2400',
        `clearing_account_id` VARCHAR(64) DEFAULT 'acc-1090',
        `receipt_journal_id` VARCHAR(64) DEFAULT '',
        `status` VARCHAR(32) NOT NULL DEFAULT 'PENDING',
        `created_by` VARCHAR(255) DEFAULT '',
        `resolved_at` VARCHAR(64) DEFAULT NULL,
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX `idx_susp_status` (`status`),
        INDEX `idx_susp_date` (`transaction_date`),
        INDEX `idx_susp_ref` (`payment_reference`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS `solar_acc_suspense_transfers` (
        `id` VARCHAR(64) PRIMARY KEY,
        `suspense_id` VARCHAR(64) NOT NULL,
        `transfer_number` VARCHAR(64) NOT NULL UNIQUE,
        `transfer_date` DATE NOT NULL,
        `amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `bank_account_id` VARCHAR(64) NOT NULL,
        `bank_account_name` VARCHAR(255) DEFAULT '',
        `verified_party_type` VARCHAR(32) NOT NULL DEFAULT 'OTHER',
        `verified_party_id` VARCHAR(64) DEFAULT '',
        `verified_party_name` VARCHAR(255) NOT NULL,
        `settlement_account_id` VARCHAR(64) DEFAULT 'acc-2300',
        `transaction_reference` VARCHAR(128) DEFAULT '',
        `original_reference` VARCHAR(128) DEFAULT '',
        `remarks` TEXT,
        `journal_entry_id` VARCHAR(64) DEFAULT '',
        `verified_by` VARCHAR(255) DEFAULT '',
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX `idx_st_suspense` (`suspense_id`),
        INDEX `idx_st_bank` (`bank_account_id`),
        INDEX `idx_st_date` (`transfer_date`),
        CONSTRAINT `fk_st_suspense` FOREIGN KEY (`suspense_id`) REFERENCES `solar_acc_suspense_entries` (`id`) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    accEnsureTableColumnsPhp($pdo, 'solar_acc_settings', [
        'default_suspense_account_id' => "VARCHAR(64) DEFAULT 'acc-2400'",
        'default_suspense_clearing_account_id' => "VARCHAR(64) DEFAULT 'acc-1090'"
    ]);

    accEnsureTableColumnsPhp($pdo, 'solar_acc_journal_lines', [
        'bank_account_id' => "VARCHAR(64) DEFAULT ''"
    ]);
    try { $pdo->exec('ALTER TABLE `solar_acc_journal_lines` ADD INDEX `idx_jl_bank` (`bank_account_id`)'); } catch (Exception $e) {}

    accEnsureTableColumnsPhp($pdo, 'solar_acc_fixed_assets', [
        'payment_bank_account_id' => "VARCHAR(64) DEFAULT ''"
    ]);
    accEnsureTableColumnsPhp($pdo, 'solar_payments', [
        'invoice_id' => "VARCHAR(64) DEFAULT ''",
        'invoice_number' => "VARCHAR(64) DEFAULT ''",
        'bank_account_id' => "VARCHAR(64) DEFAULT ''",
        'journal_entry_id' => "VARCHAR(64) DEFAULT ''"
    ]);
    accEnsureTableColumnsPhp($pdo, 'solar_expenses', [
        'expense_type' => "VARCHAR(64) DEFAULT 'DIRECT_EXPENSE'",
        'is_employee_claim' => 'TINYINT(1) NOT NULL DEFAULT 0',
        'status' => "VARCHAR(32) DEFAULT 'PAID'",
        'employee_id' => "VARCHAR(64) DEFAULT ''",
        'employee_name' => "VARCHAR(255) DEFAULT ''",
        'payroll_month' => "VARCHAR(16) DEFAULT ''",
        'description' => 'TEXT',
        'attachments_json' => 'LONGTEXT DEFAULT NULL',
        'vendor_id' => "VARCHAR(64) DEFAULT ''",
        'creditor_id' => "VARCHAR(64) DEFAULT ''",
        'creditor_name' => "VARCHAR(255) DEFAULT ''",
        'tds_percentage' => "DECIMAL(5,2) NOT NULL DEFAULT 0.00",
        'tds_amount' => "DECIMAL(14,2) NOT NULL DEFAULT 0.00",
        'net_payable' => "DECIMAL(14,2) NOT NULL DEFAULT 0.00",
        'gst_amount' => "DECIMAL(14,2) DEFAULT 0.00",
        'itc_eligible' => "TINYINT(1) DEFAULT 0",
        'bank_account_id' => "VARCHAR(64) DEFAULT ''",
        'expense_account_id' => "VARCHAR(64) DEFAULT ''",
        'journal_entry_id' => "VARCHAR(64) DEFAULT ''",
        'approval_journal_entry_id' => "VARCHAR(64) DEFAULT ''",
        'submitted_by' => "VARCHAR(255) DEFAULT ''",
        'submitted_at' => "VARCHAR(64) DEFAULT NULL",
        'reviewed_by' => "VARCHAR(255) DEFAULT ''",
        'reviewed_at' => "VARCHAR(64) DEFAULT NULL",
        'approved_at' => "VARCHAR(64) DEFAULT NULL",
        'rejection_reason' => "TEXT",
        'approval_history_json' => 'LONGTEXT DEFAULT NULL',
        'settlement_method' => "VARCHAR(32) DEFAULT 'NONE'",
        'payslip_id' => "VARCHAR(64) DEFAULT ''",
        'payslip_number' => "VARCHAR(64) DEFAULT ''",
        'reimbursed_in_payroll_at' => "VARCHAR(64) DEFAULT NULL",
        'paid_at' => "VARCHAR(64) DEFAULT NULL",
        'paid_by' => "VARCHAR(255) DEFAULT ''"
    ]);
    accEnsureTableColumnsPhp($pdo, 'solar_payslips', [
        'allowances_amount' => 'DECIMAL(14,2) NOT NULL DEFAULT 0.00',
        'tds_amount' => 'DECIMAL(14,2) NOT NULL DEFAULT 0.00',
        'expense_reimbursements_json' => 'LONGTEXT DEFAULT NULL',
        'expense_reimbursement_total' => 'DECIMAL(14,2) NOT NULL DEFAULT 0.00',
        'bank_account_id' => "VARCHAR(64) DEFAULT ''",
        'journal_entry_id' => "VARCHAR(64) DEFAULT ''"
    ]);
    $pdo->exec("CREATE TABLE IF NOT EXISTS `solar_expense_attachments` (
        `id` VARCHAR(64) PRIMARY KEY,
        `expense_id` VARCHAR(64) NOT NULL,
        `file_name` VARCHAR(255) NOT NULL,
        `file_url` TEXT NOT NULL,
        `file_path` VARCHAR(512) NOT NULL,
        `mime_type` VARCHAR(128) NOT NULL,
        `file_size` BIGINT NOT NULL DEFAULT 0,
        `uploaded_by` VARCHAR(255) DEFAULT '',
        `uploaded_at` VARCHAR(64) DEFAULT NULL,
        INDEX `idx_exp_att_expense` (`expense_id`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    accEnsureTableColumnsPhp($pdo, 'solar_sales_invoices', [
        'cgst_amount' => "DECIMAL(14,2) DEFAULT 0.00",
        'sgst_amount' => "DECIMAL(14,2) DEFAULT 0.00",
        'igst_amount' => "DECIMAL(14,2) DEFAULT 0.00",
        'einvoice_irn' => "VARCHAR(128) DEFAULT ''",
        'einvoice_ack_no' => "VARCHAR(64) DEFAULT ''",
        'einvoice_ack_date' => "VARCHAR(64) DEFAULT ''",
        'einvoice_status' => "VARCHAR(32) DEFAULT 'NOT_GENERATED'",
        'returned_amount' => "DECIMAL(14,2) NOT NULL DEFAULT 0.00",
        'refunded_amount' => "DECIMAL(14,2) NOT NULL DEFAULT 0.00",
        'bank_account_id' => "VARCHAR(64) DEFAULT ''"
    ]);
    accEnsureTableColumnsPhp($pdo, 'solar_vendor_sales_invoices', [
        'returned_amount' => "DECIMAL(14,2) NOT NULL DEFAULT 0.00",
        'refunded_amount' => "DECIMAL(14,2) NOT NULL DEFAULT 0.00",
        'bank_account_id' => "VARCHAR(64) DEFAULT ''"
    ]);
    accEnsureTableColumnsPhp($pdo, 'solar_vendor_sales_payments', [
        'bank_account_id' => "VARCHAR(64) DEFAULT ''",
        'journal_entry_id' => "VARCHAR(64) DEFAULT ''"
    ]);
    accEnsureTableColumnsPhp($pdo, 'solar_purchase_orders', [
        'paid_amount' => "DECIMAL(14,2) NOT NULL DEFAULT 0.00",
        'returned_amount' => "DECIMAL(14,2) NOT NULL DEFAULT 0.00",
        'refunded_amount' => "DECIMAL(14,2) NOT NULL DEFAULT 0.00",
        'balance_amount' => "DECIMAL(14,2) NOT NULL DEFAULT 0.00",
        'bank_account_id' => "VARCHAR(64) DEFAULT ''"
    ]);
    accEnsureTableColumnsPhp($pdo, 'solar_acc_vendor_bills', [
        'returned_amount' => "DECIMAL(14,2) NOT NULL DEFAULT 0.00",
        'refunded_amount' => "DECIMAL(14,2) NOT NULL DEFAULT 0.00"
    ]);

    $pdo->exec("CREATE TABLE IF NOT EXISTS `solar_sales_returns` (
        `id` VARCHAR(64) PRIMARY KEY,
        `return_number` VARCHAR(64) NOT NULL UNIQUE,
        `return_date` DATE NOT NULL,
        `target_type` VARCHAR(32) NOT NULL DEFAULT 'CUSTOMER_INVOICE',
        `return_mode` VARCHAR(32) NOT NULL DEFAULT 'PRODUCT_ONLY',
        `reason_category` VARCHAR(64) DEFAULT 'OTHER',
        `invoice_id` VARCHAR(64) NOT NULL,
        `invoice_number` VARCHAR(64) DEFAULT '',
        `party_id` VARCHAR(64) DEFAULT '',
        `party_name` VARCHAR(255) NOT NULL,
        `project_id` VARCHAR(64) DEFAULT '',
        `project_title` VARCHAR(255) DEFAULT '',
        `reason` VARCHAR(500) DEFAULT '',
        `notes` TEXT,
        `warehouse_id` VARCHAR(64) DEFAULT '',
        `warehouse_name` VARCHAR(255) DEFAULT '',
        `restock_inventory` TINYINT(1) NOT NULL DEFAULT 1,
        `product_subtotal` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `product_tax_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `product_total_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `adjustment_subtotal` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `adjustment_cgst_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `adjustment_sgst_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `adjustment_igst_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `adjustment_tax_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `adjustment_total_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `subtotal` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `cgst_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `sgst_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `igst_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `tax_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `total_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `settlement_mode` VARCHAR(32) NOT NULL DEFAULT 'CREDIT_NOTE',
        `refund_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `bank_account_id` VARCHAR(64) DEFAULT '',
        `bank_account_name` VARCHAR(255) DEFAULT '',
        `credit_journal_entry_id` VARCHAR(64) DEFAULT '',
        `refund_journal_entry_id` VARCHAR(64) DEFAULT '',
        `status` VARCHAR(32) NOT NULL DEFAULT 'POSTED',
        `created_by` VARCHAR(255) DEFAULT '',
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX `idx_sr_invoice` (`target_type`, `invoice_id`),
        INDEX `idx_sr_date` (`return_date`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS `solar_sales_return_items` (
        `id` VARCHAR(64) PRIMARY KEY,
        `return_id` VARCHAR(64) NOT NULL,
        `line_order` INT NOT NULL DEFAULT 0,
        `product_id` VARCHAR(64) DEFAULT NULL,
        `package_id` VARCHAR(64) DEFAULT NULL,
        `is_package` TINYINT(1) NOT NULL DEFAULT 0,
        `description` VARCHAR(500) NOT NULL,
        `hsn_code` VARCHAR(32) DEFAULT '',
        `unit` VARCHAR(32) NOT NULL DEFAULT 'Nos',
        `original_quantity` DECIMAL(14,4) NOT NULL DEFAULT 0.0000,
        `quantity` DECIMAL(14,4) NOT NULL DEFAULT 0.0000,
        `base_quantity` DECIMAL(14,4) DEFAULT NULL,
        `base_unit` VARCHAR(32) DEFAULT '',
        `conversion_factor` DECIMAL(14,6) NOT NULL DEFAULT 1.000000,
        `package_components_json` LONGTEXT DEFAULT NULL,
        `rate` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `taxable_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `gst_rate` DECIMAL(5,2) NOT NULL DEFAULT 0.00,
        `cgst_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `sgst_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `igst_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `tax_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `total_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        INDEX `idx_sri_return` (`return_id`),
        CONSTRAINT `fk_sri_return` FOREIGN KEY (`return_id`) REFERENCES `solar_sales_returns` (`id`) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    accEnsureTableColumnsPhp($pdo, 'solar_sales_returns', [
        'return_mode' => "VARCHAR(32) NOT NULL DEFAULT 'PRODUCT_ONLY'",
        'reason_category' => "VARCHAR(64) DEFAULT 'OTHER'",
        'product_subtotal' => "DECIMAL(14,2) NOT NULL DEFAULT 0.00",
        'product_tax_amount' => "DECIMAL(14,2) NOT NULL DEFAULT 0.00",
        'product_total_amount' => "DECIMAL(14,2) NOT NULL DEFAULT 0.00",
        'adjustment_subtotal' => "DECIMAL(14,2) NOT NULL DEFAULT 0.00",
        'adjustment_cgst_amount' => "DECIMAL(14,2) NOT NULL DEFAULT 0.00",
        'adjustment_sgst_amount' => "DECIMAL(14,2) NOT NULL DEFAULT 0.00",
        'adjustment_igst_amount' => "DECIMAL(14,2) NOT NULL DEFAULT 0.00",
        'adjustment_tax_amount' => "DECIMAL(14,2) NOT NULL DEFAULT 0.00",
        'adjustment_total_amount' => "DECIMAL(14,2) NOT NULL DEFAULT 0.00"
    ]);

    accEnsureTableColumnsPhp($pdo, 'solar_sales_return_items', [
        'package_id' => "VARCHAR(64) DEFAULT NULL",
        'is_package' => "TINYINT(1) NOT NULL DEFAULT 0",
        'base_quantity' => "DECIMAL(14,4) DEFAULT NULL",
        'base_unit' => "VARCHAR(32) DEFAULT ''",
        'conversion_factor' => "DECIMAL(14,6) NOT NULL DEFAULT 1.000000",
        'package_components_json' => "LONGTEXT DEFAULT NULL"
    ]);
    accEnsureColumnTypePhp($pdo, 'solar_sales_return_items', 'original_quantity', '(14,4)', 'DECIMAL(14,4) NOT NULL DEFAULT 0.0000');
    accEnsureColumnTypePhp($pdo, 'solar_sales_return_items', 'quantity', '(14,4)', 'DECIMAL(14,4) NOT NULL DEFAULT 0.0000');

    $pdo->exec("CREATE TABLE IF NOT EXISTS `solar_purchase_returns` (
        `id` VARCHAR(64) PRIMARY KEY,
        `return_number` VARCHAR(64) NOT NULL UNIQUE,
        `return_date` DATE NOT NULL,
        `purchase_order_id` VARCHAR(64) NOT NULL,
        `po_number` VARCHAR(64) DEFAULT '',
        `vendor_bill_id` VARCHAR(64) DEFAULT '',
        `vendor_id` VARCHAR(64) DEFAULT '',
        `vendor_name` VARCHAR(255) NOT NULL,
        `project_id` VARCHAR(64) DEFAULT '',
        `project_title` VARCHAR(255) DEFAULT '',
        `reason` VARCHAR(500) DEFAULT '',
        `notes` TEXT,
        `warehouse_id` VARCHAR(64) DEFAULT '',
        `warehouse_name` VARCHAR(255) DEFAULT '',
        `deduct_inventory` TINYINT(1) NOT NULL DEFAULT 1,
        `subtotal` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `cgst_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `sgst_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `igst_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `tax_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `total_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `settlement_mode` VARCHAR(32) NOT NULL DEFAULT 'DEBIT_NOTE',
        `refund_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `bank_account_id` VARCHAR(64) DEFAULT '',
        `bank_account_name` VARCHAR(255) DEFAULT '',
        `debit_journal_entry_id` VARCHAR(64) DEFAULT '',
        `refund_journal_entry_id` VARCHAR(64) DEFAULT '',
        `status` VARCHAR(32) NOT NULL DEFAULT 'POSTED',
        `created_by` VARCHAR(255) DEFAULT '',
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX `idx_pr_po` (`purchase_order_id`),
        INDEX `idx_pr_date` (`return_date`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS `solar_purchase_return_items` (
        `id` VARCHAR(64) PRIMARY KEY,
        `return_id` VARCHAR(64) NOT NULL,
        `line_order` INT NOT NULL DEFAULT 0,
        `product_id` VARCHAR(64) DEFAULT NULL,
        `description` VARCHAR(500) NOT NULL,
        `hsn_code` VARCHAR(32) DEFAULT '',
        `unit` VARCHAR(32) NOT NULL DEFAULT 'Nos',
        `original_quantity` DECIMAL(12,3) NOT NULL DEFAULT 0.000,
        `quantity` DECIMAL(12,3) NOT NULL DEFAULT 0.000,
        `rate` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `taxable_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `gst_rate` DECIMAL(5,2) NOT NULL DEFAULT 0.00,
        `cgst_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `sgst_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `igst_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `tax_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        `total_amount` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
        INDEX `idx_pri_return` (`return_id`),
        CONSTRAINT `fk_pri_return` FOREIGN KEY (`return_id`) REFERENCES `solar_purchase_returns` (`id`) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $suspenseDefaults = [
        ['acc-1090','1090','Unidentified Funds Clearing','ASSET','Current Asset','Temporary holding ledger for unidentified receipts prior to bank & party verification'],
        ['acc-2050','2050','Bank Overdraft & OD Facilities','LIABILITY','Loans & Borrowings','Bank overdraft, cash credit & working capital borrowing facilities'],
        ['acc-2400','2400','Suspense Account','LIABILITY','Current Liability','Unidentified incoming receipts held under liabilities pending verification and bank allocation'],
    ];

    $cnt = (int)$pdo->query('SELECT COUNT(*) FROM `solar_acc_accounts`')->fetchColumn();
    if ($cnt === 0) {
        $defaults = [
            ['acc-1010','1010','Cash in Hand (Petty Cash)','ASSET','Cash','Physical office & site petty cash register'],
            ['acc-1020','1020','Primary Current Bank Account','ASSET','Bank','Primary operating corporate bank account'],
            ['acc-1090','1090','Unidentified Funds Clearing','ASSET','Current Asset','Temporary holding ledger for unidentified receipts prior to bank & party verification'],
            ['acc-1100','1100','Accounts Receivable (Sundry Debtors)','ASSET','Current Asset','Customer EPC milestone & sales receivables'],
            ['acc-1150','1150','Input GST Credit (ITC Receivable)','ASSET','Tax Asset','Eligible CGST/SGST/IGST Input Tax Credit on purchases'],
            ['acc-1200','1200','Solar Inventory & Stock-in-Hand','ASSET','Inventory','Modules, inverters, BOS & warehouse stock valuation'],
            ['acc-1500','1500','Fixed Assets - Plant, Tools & Vehicles','ASSET','Fixed Asset','Capitalized tools, site vehicles, office equipment'],
            ['acc-1590','1590','Accumulated Depreciation','ASSET','Contra Asset','Cumulative depreciation on capitalized fixed assets'],
            ['acc-2010','2010','Accounts Payable (Sundry Creditors)','LIABILITY','Current Liability','Vendor bills & supplier payables'],
            ['acc-2050','2050','Bank Overdraft & OD Facilities','LIABILITY','Loans & Borrowings','Bank overdraft, cash credit & working capital borrowing facilities'],
            ['acc-2100','2100','Output GST Payable','LIABILITY','Tax Liability','CGST/SGST/IGST collected on sales invoices'],
            ['acc-2150','2150','TDS Payable','LIABILITY','Tax Liability','Tax deducted at source pending government challan deposit'],
            ['acc-2200','2200','Payroll & Salary Payable','LIABILITY','Current Liability','Accrued monthly employee salaries & reimbursements'],
            ['acc-2300','2300','Customer Advance & Booking Deposits','LIABILITY','Current Liability','Unbilled milestone advances received from customers'],
            ['acc-2400','2400','Suspense Account','LIABILITY','Current Liability','Unidentified incoming receipts held under liabilities pending verification and bank allocation'],
            ['acc-3010','3010','Share Capital / Owner Equity','EQUITY','Capital','Paid-up share capital and owner equity'],
            ['acc-3020','3020','Retained Earnings & Reserves','EQUITY','Reserves','Accumulated prior-period earnings'],
            ['acc-4010','4010','Solar EPC Installation Revenue','REVENUE','Operating Revenue','Revenue from rooftop & ground-mount EPC contracts'],
            ['acc-4020','4020','AMC & Service Maintenance Revenue','REVENUE','Operating Revenue','Annual maintenance contracts & paid service visits'],
            ['acc-4030','4030','Vendor Sales & Equipment Trading Revenue','REVENUE','Operating Revenue','B2B solar equipment sales to vendors/partners'],
            ['acc-4090','4090','Other Income / Asset Disposal Gain-Loss','REVENUE','Other Income','Miscellaneous income and fixed asset disposal variance'],
            ['acc-5010','5010','Cost of Solar Equipment & Materials (COGS)','EXPENSE','Direct Cost','PV panels, inverters, structures, cables & BOS procurement'],
            ['acc-5020','5020','Site Execution & Subcontractor Costs','EXPENSE','Direct Cost','Civil, mounting, electrical labor & net-metering permits'],
            ['acc-5030','5030','Salaries, Wages & Payroll Expense','EXPENSE','Operating Expense','Employee monthly salaries, overtime & incentives'],
            ['acc-5040','5040','Travel, Fuel & Field Operations Expense','EXPENSE','Operating Expense','Site travel, logistics, fuel & employee reimbursements'],
            ['acc-5050','5050','Office Rent, Utilities & Admin Overheads','EXPENSE','Operating Expense','Rent, electricity, software, marketing & general overheads'],
            ['acc-5060','5060','Depreciation & Amortization Expense','EXPENSE','Non-Cash Expense','SLM/WDV periodic fixed asset depreciation'],
            ['acc-5090','5090','Bank Charges & Loss on Asset Disposal','EXPENSE','Other Expense','Bank transaction fees & write-off losses'],
        ];
        $ins = $pdo->prepare("INSERT IGNORE INTO `solar_acc_accounts` (`id`,`code`,`name`,`account_type`,`sub_type`,`description`,`opening_balance`,`current_balance`,`is_system`,`is_active`) VALUES (?,?,?,?,?,?,0,0,1,1)");
        foreach ($defaults as $d) $ins->execute($d);
    } else {
        $chkAcc = $pdo->prepare('SELECT `id` FROM `solar_acc_accounts` WHERE `id` = ? OR `code` = ? LIMIT 1');
        $insSys = $pdo->prepare("INSERT IGNORE INTO `solar_acc_accounts` (`id`,`code`,`name`,`account_type`,`sub_type`,`description`,`opening_balance`,`current_balance`,`is_system`,`is_active`) VALUES (?,?,?,?,?,?,0,0,1,1)");
        foreach ($suspenseDefaults as $sd) {
            $chkAcc->execute([$sd[0], $sd[1]]);
            if (!$chkAcc->fetch(PDO::FETCH_ASSOC)) {
                $insSys->execute($sd);
            }
        }
    }

    $bcnt = (int)$pdo->query('SELECT COUNT(*) FROM `solar_acc_bank_accounts`')->fetchColumn();
    if ($bcnt === 0) {
        $pdo->exec("INSERT IGNORE INTO `solar_acc_bank_accounts` (`id`,`account_name`,`account_type`,`bank_name`,`account_number`,`ifsc_code`,`branch`,`coa_account_id`,`opening_balance`,`current_balance`,`is_primary`,`is_active`) VALUES
            ('bank-cash-main','Office Petty Cash Register','CASH','Cash Drawer','CASH-01','','Head Office','acc-1010',0,0,0,1),
            ('bank-main-current','Primary Corporate Current Account','BANK','Operating Bank','REJOY-CORP-001','','Main Branch','acc-1020',0,0,1,1)");
    } else {
        $cashCnt = (int)$pdo->query("SELECT COUNT(*) FROM `solar_acc_bank_accounts` WHERE UPPER(`account_type`) = 'CASH' OR `id` = 'bank-cash-main'")->fetchColumn();
        if ($cashCnt === 0) {
            $pdo->exec("INSERT IGNORE INTO `solar_acc_bank_accounts` (`id`,`account_name`,`account_type`,`bank_name`,`account_number`,`ifsc_code`,`branch`,`coa_account_id`,`opening_balance`,`current_balance`,`is_primary`,`is_active`) VALUES
                ('bank-cash-main','Office Petty Cash Register','CASH','Cash Drawer','CASH-01','','Head Office','acc-1010',0,0,0,1)");
        }
    }

    $pdo->exec("INSERT IGNORE INTO `solar_acc_settings` (`id`,`fiscal_year_start_month`,`active_fiscal_year`,`currency`,`approval_threshold`) VALUES ('default', 4, '2026-27', 'INR', 10000.00)");

    $pdo->exec("CREATE TABLE IF NOT EXISTS `solar_acc_master_options` (
        `id` VARCHAR(64) PRIMARY KEY,
        `option_group` VARCHAR(48) NOT NULL,
        `code` VARCHAR(64) NOT NULL,
        `label` VARCHAR(128) NOT NULL,
        `metadata_json` TEXT,
        `is_system` TINYINT(1) NOT NULL DEFAULT 0,
        `is_active` TINYINT(1) NOT NULL DEFAULT 1,
        `created_by` VARCHAR(255) DEFAULT '',
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY `uq_master_group_code` (`option_group`, `code`),
        INDEX `idx_master_group_active` (`option_group`, `is_active`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    accEnsureColumnTypePhp($pdo, 'solar_acc_accounts', 'account_type', 'varchar(64)', 'VARCHAR(64) NOT NULL');
    accEnsureColumnTypePhp($pdo, 'solar_acc_bank_accounts', 'account_type', 'varchar(64)', "VARCHAR(64) NOT NULL DEFAULT 'BANK'");
    accEnsureColumnTypePhp($pdo, 'solar_expenses', 'expense_type', 'varchar(64)', "VARCHAR(64) DEFAULT 'DIRECT_EXPENSE'");

    $moIns = $pdo->prepare("INSERT IGNORE INTO `solar_acc_master_options` (`id`, `option_group`, `code`, `label`, `metadata_json`, `is_system`, `is_active`, `created_by`) VALUES (?, ?, ?, ?, ?, 1, 1, 'System')");
    foreach (accGetDefaultMasterOptionsPhp() as $defMo) {
        $moIns->execute([$defMo['id'], $defMo['option_group'], $defMo['code'], $defMo['label'], json_encode($defMo['metadata'])]);
    }

    $pdo->exec("CREATE TABLE IF NOT EXISTS `solar_acc_creditors` (
        `id` VARCHAR(64) PRIMARY KEY,
        `creditor_code` VARCHAR(64) DEFAULT '',
        `name` VARCHAR(255) NOT NULL,
        `company_name` VARCHAR(255) DEFAULT '',
        `creditor_type` VARCHAR(64) DEFAULT 'Service Provider',
        `contact_person` VARCHAR(255) DEFAULT '',
        `phone` VARCHAR(64) DEFAULT '',
        `email` VARCHAR(255) DEFAULT '',
        `pan_number` VARCHAR(32) DEFAULT '',
        `gst_number` VARCHAR(32) DEFAULT '',
        `address` TEXT,
        `notes` TEXT,
        `is_active` TINYINT(1) NOT NULL DEFAULT 1,
        `created_by` VARCHAR(255) DEFAULT '',
        `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX `idx_creditor_name` (`name`),
        INDEX `idx_creditor_active` (`is_active`)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    try {
        $pdo->exec('UPDATE `solar_expenses` SET `net_payable` = ROUND(GREATEST(0, `amount` - COALESCE(`tds_amount`, 0)), 2) WHERE `net_payable` = 0 AND `amount` > 0 AND COALESCE(`tds_amount`, 0) = 0');
    } catch (Exception $e) {}

    try {
        accMigrateOverdraftAccountsPhp($pdo);
    } catch (Exception $e) {
        error_log('Overdraft migration notice: ' . $e->getMessage());
    }

    @file_put_contents($accStampPath, date('c'));
    $accReady = true;
}

function accMapCreditorRowPhp($r) {
    return [
        'id' => $r['id'],
        'creditorCode' => $r['creditor_code'] ?? '',
        'name' => $r['name'],
        'companyName' => $r['company_name'] ?? '',
        'creditorType' => $r['creditor_type'] ?? 'Service Provider',
        'contactPerson' => $r['contact_person'] ?? '',
        'phone' => $r['phone'] ?? '',
        'email' => $r['email'] ?? '',
        'panNumber' => $r['pan_number'] ?? '',
        'gstNumber' => $r['gst_number'] ?? '',
        'address' => $r['address'] ?? '',
        'notes' => $r['notes'] ?? '',
        'isActive' => intval($r['is_active'] ?? 1) !== 0,
        'createdBy' => $r['created_by'] ?? '',
        'createdAt' => $r['created_at'] ?? null,
        'updatedAt' => $r['updated_at'] ?? null
    ];
}

function accGetCreditorsPhp($pdo) {
    ensureAccountingTablesPhp($pdo);
    $rows = $pdo->query('SELECT * FROM `solar_acc_creditors` WHERE `is_active` = 1 ORDER BY `name` ASC, `created_at` DESC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    return array_map('accMapCreditorRowPhp', $rows);
}

function accSearchCreditorsPhp($pdo, $params = []) {
    ensureAccountingTablesPhp($pdo);
    $q = trim((string)($params['q'] ?? ''));
    $page = max(1, intval($params['page'] ?? 1));
    $limit = min(100, max(1, intval($params['limit'] ?? 20)));
    $offset = ($page - 1) * $limit;

    $whereParts = ['`is_active` = 1'];
    $sqlParams = [];

    if ($q !== '') {
        $escapedQ = str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $q);
        $like = '%' . $escapedQ . '%';
        $digits = preg_replace('/\D/', '', $q);
        $textMatch = "(
            LOWER(`name`) LIKE LOWER(?)
            OR LOWER(COALESCE(`company_name`, '')) LIKE LOWER(?)
            OR LOWER(COALESCE(`creditor_code`, '')) LIKE LOWER(?)
            OR LOWER(COALESCE(`id`, '')) LIKE LOWER(?)
            OR LOWER(COALESCE(`contact_person`, '')) LIKE LOWER(?)
            OR LOWER(COALESCE(`phone`, '')) LIKE LOWER(?)
            OR LOWER(COALESCE(`email`, '')) LIKE LOWER(?)
            OR LOWER(COALESCE(`pan_number`, '')) LIKE LOWER(?)
            OR LOWER(COALESCE(`gst_number`, '')) LIKE LOWER(?)
            OR LOWER(COALESCE(`creditor_type`, '')) LIKE LOWER(?)
        )";
        if (strlen($digits) >= 3) {
            $phoneDigitsLike = '%' . $digits . '%';
            $whereParts[] = "({$textMatch} OR REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(`phone`, ''), ' ', ''), '-', ''), '+', ''), '(', '') LIKE ?)";
            $sqlParams = [$like, $like, $like, $like, $like, $like, $like, $like, $like, $like, $phoneDigitsLike];
        } else {
            $whereParts[] = $textMatch;
            $sqlParams = [$like, $like, $like, $like, $like, $like, $like, $like, $like, $like];
        }
    }

    $whereSql = 'WHERE ' . implode(' AND ', $whereParts);
    $cntStmt = $pdo->prepare("SELECT COUNT(*) AS total FROM `solar_acc_creditors` {$whereSql}");
    $cntStmt->execute($sqlParams);
    $total = intval($cntStmt->fetchColumn() ?: 0);
    $totalPages = max(1, (int)ceil($total / $limit));

    $stmt = $pdo->prepare("SELECT * FROM `solar_acc_creditors` {$whereSql} ORDER BY `name` ASC, `created_at` DESC LIMIT {$limit} OFFSET {$offset}");
    $stmt->execute($sqlParams);
    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $data = array_map('accMapCreditorRowPhp', $rows);

    return [
        'data' => $data,
        'pagination' => [
            'page' => $page,
            'limit' => $limit,
            'total' => $total,
            'totalPages' => $totalPages,
            'hasMore' => ($offset + count($data)) < $total
        ]
    ];
}

function accCreateCreditorPhp($pdo, $data, $actor) {
    ensureAccountingTablesPhp($pdo);
    $name = preg_replace('/\s+/', ' ', trim((string)($data['name'] ?? '')));
    if ($name === '' || strlen($name) < 2) {
        throw new Exception('Creditor / Payee Name is required (at least 2 characters).', 400);
    }
    if (strlen($name) > 200) {
        throw new Exception('Creditor / Payee Name must be 200 characters or fewer.', 400);
    }

    $companyName = preg_replace('/\s+/', ' ', trim((string)($data['companyName'] ?? '')));
    $creditorType = substr(trim((string)($data['creditorType'] ?? 'Service Provider')), 0, 64) ?: 'Service Provider';
    $contactPerson = substr(preg_replace('/\s+/', ' ', trim((string)($data['contactPerson'] ?? ''))), 0, 200);
    $phone = substr(trim((string)($data['phone'] ?? '')), 0, 64);
    $email = substr(strtolower(trim((string)($data['email'] ?? ''))), 0, 200);
    $panNumber = preg_replace('/\s+/', '', strtoupper(trim((string)($data['panNumber'] ?? ''))));
    $gstNumber = preg_replace('/\s+/', '', strtoupper(trim((string)($data['gstNumber'] ?? ''))));
    $address = trim((string)($data['address'] ?? ''));
    $notes = trim((string)($data['notes'] ?? ''));
    $requestedCode = preg_replace('/\s+/', '', strtoupper(trim((string)($data['creditorCode'] ?? ''))));

    if ($email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        throw new Exception('Please enter a valid email address for the creditor.', 400);
    }
    if ($panNumber !== '' && !preg_match('/^[A-Z0-9]{10}$/', $panNumber)) {
        throw new Exception('PAN number must be 10 alphanumeric characters (leave blank if unavailable).', 400);
    }
    if ($gstNumber !== '' && !preg_match('/^[A-Z0-9]{15}$/', $gstNumber)) {
        throw new Exception('GSTIN must be 15 alphanumeric characters (leave blank if unregistered).', 400);
    }

    $phoneDigits = preg_replace('/\D/', '', $phone);
    $phoneLast10 = strlen($phoneDigits) >= 10 ? substr($phoneDigits, -10) : $phoneDigits;

    $pdo->beginTransaction();
    try {
        $existingRows = $pdo->query('SELECT `id`, `creditor_code`, `name`, `phone`, `email`, `pan_number`, `gst_number` FROM `solar_acc_creditors` FOR UPDATE')->fetchAll(PDO::FETCH_ASSOC) ?: [];
        $normName = strtolower($name);
        $existingCodes = [];
        foreach ($existingRows as $row) {
            $exCode = strtoupper(trim((string)($row['creditor_code'] ?? '')));
            if ($exCode !== '') $existingCodes[$exCode] = true;
            if ($requestedCode !== '' && $exCode !== '' && $exCode === $requestedCode) {
                throw new Exception("Creditor code \"{$requestedCode}\" already exists.", 409);
            }
            $exNameNorm = strtolower(preg_replace('/\s+/', ' ', trim((string)($row['name'] ?? ''))));
            if ($exNameNorm === $normName) {
                throw new Exception("A creditor named \"{$name}\" already exists.", 409);
            }
            $exPan = strtoupper(trim((string)($row['pan_number'] ?? '')));
            if ($panNumber !== '' && $exPan !== '' && $exPan === $panNumber) {
                throw new Exception("A creditor with PAN \"{$panNumber}\" already exists ({$row['name']}).", 409);
            }
            $exGst = strtoupper(trim((string)($row['gst_number'] ?? '')));
            if ($gstNumber !== '' && $exGst !== '' && $exGst === $gstNumber) {
                throw new Exception("A creditor with GSTIN \"{$gstNumber}\" already exists ({$row['name']}).", 409);
            }
            $exEmail = strtolower(trim((string)($row['email'] ?? '')));
            if ($email !== '' && $exEmail !== '' && $exEmail === $email) {
                throw new Exception("A creditor with email \"{$email}\" already exists ({$row['name']}).", 409);
            }
            if (strlen($phoneDigits) >= 7) {
                $exDigits = preg_replace('/\D/', '', (string)($row['phone'] ?? ''));
                $exLast10 = strlen($exDigits) >= 10 ? substr($exDigits, -10) : $exDigits;
                if ($exDigits !== '' && ($exDigits === $phoneDigits || (strlen($phoneLast10) >= 10 && $exLast10 === $phoneLast10))) {
                    throw new Exception("A creditor with phone \"{$phone}\" already exists ({$row['name']}).", 409);
                }
            }
        }

        $creditorCode = $requestedCode;
        if ($creditorCode === '') {
            for ($attempt = 0; $attempt < 10; $attempt++) {
                $candidate = 'CRD-' . accRandDigits(4);
                if (!isset($existingCodes[$candidate])) {
                    $creditorCode = $candidate;
                    break;
                }
            }
            if ($creditorCode === '') {
                $creditorCode = 'CRD-' . strtoupper(accRandHex(3));
            }
        }

        $id = 'crd-' . round(microtime(true) * 1000) . '-' . strtolower(accRandHex(2));
        $actorName = (string)($actor['name'] ?? $actor['email'] ?? 'Admin');
        $ins = $pdo->prepare("INSERT INTO `solar_acc_creditors`
            (`id`, `creditor_code`, `name`, `company_name`, `creditor_type`, `contact_person`, `phone`, `email`, `pan_number`, `gst_number`, `address`, `notes`, `is_active`, `created_by`)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)");
        $ins->execute([
            $id,
            $creditorCode,
            $name,
            $companyName !== '' ? $companyName : $name,
            $creditorType,
            $contactPerson !== '' ? $contactPerson : $name,
            $phone,
            $email,
            $panNumber,
            $gstNumber,
            $address,
            $notes,
            $actorName
        ]);

        accLogAuditPhp($pdo, $actor, 'CREDITORS', 'CREATE_CREDITOR', $id, $creditorCode, "Created creditor {$name} ({$creditorCode})");

        $sel = $pdo->prepare('SELECT * FROM `solar_acc_creditors` WHERE `id` = ? LIMIT 1');
        $sel->execute([$id]);
        $created = $sel->fetch(PDO::FETCH_ASSOC);
        $pdo->commit();
        return accMapCreditorRowPhp($created);
    } catch (Exception $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
}

function accRequireViewerPhp($actor, $pdo = null) {
    $role = trim((string)($actor['role'] ?? ''));
    $roleUpper = strtoupper($role);
    $acctType = strtoupper(trim((string)($actor['accountType'] ?? '')));
    if ($acctType === 'CUSTOMER' || $roleUpper === 'CUSTOMER') {
        http_response_code(403);
        echo json_encode(['success' => false, 'message' => 'Access denied: Customer accounts cannot access internal accounting.']);
        exit;
    }
    $fallbackAllowed = ['Admin', 'Super Admin', 'Accountant', 'Project Manager', 'Sales Manager', 'HR Manager'];
    $hasAccess = $pdo && function_exists('hasAclPermissionPhp')
        ? hasAclPermissionPhp(
            $pdo,
            $role,
            [
                'finance.view',
                'finance.banking',
                'finance.journals',
                'finance.reports',
                'finance.expenses',
                'finance.receipts',
                'finance.invoices',
                'finance.vendors',
                'finance.accounting',
                'accounting.view',
                'accounting.manage',
                'reports.financial'
            ],
            $fallbackAllowed
        )
        : in_array($roleUpper, array_map('strtoupper', $fallbackAllowed), true);
    if (!$hasAccess) {
        http_response_code(403);
        echo json_encode(['success' => false, 'message' => 'Access denied: Finance module privileges required.']);
        exit;
    }
}

function accRequireManagerPhp($actor) {
    $roleUpper = strtoupper(trim((string)($actor['role'] ?? '')));
    if (!in_array($roleUpper, ['ADMIN', 'SUPER ADMIN', 'ACCOUNTANT'], true)) {
        http_response_code(403);
        echo json_encode(['success' => false, 'message' => 'Access denied: Admin or Accountant authorization required.']);
        exit;
    }
}

function accGetSettingsRowPhp($pdo) {
    $row = $pdo->query("SELECT * FROM `solar_acc_settings` WHERE `id` = 'default' LIMIT 1")->fetch(PDO::FETCH_ASSOC);
    return $row ?: [
        'id' => 'default', 'fiscal_year_start_month' => 4, 'active_fiscal_year' => '2026-27',
        'lock_date' => null, 'currency' => 'INR', 'approval_threshold' => 10000,
        'require_expense_approval' => 1, 'auto_post_erp_vouchers' => 1,
        'journal_prefix' => 'JV-', 'bill_prefix' => 'BILL-', 'voucher_prefix' => 'VOU-',
        'default_cash_account_id' => 'acc-1010', 'default_bank_account_id' => 'acc-1020',
        'default_ar_account_id' => 'acc-1100', 'default_ap_account_id' => 'acc-2010',
        'default_sales_account_id' => 'acc-4010', 'default_cogs_account_id' => 'acc-5010',
        'default_output_gst_account_id' => 'acc-2100', 'default_input_gst_account_id' => 'acc-1150',
        'default_tds_account_id' => 'acc-2150', 'default_payroll_account_id' => 'acc-5030',
        'default_dep_expense_account_id' => 'acc-5060', 'default_disposal_gain_loss_account_id' => 'acc-4090',
        'default_suspense_account_id' => 'acc-2400', 'default_suspense_clearing_account_id' => 'acc-1090'
    ];
}

function accAssertNotLockedPhp($pdo, $entryDate) {
    $settings = accGetSettingsRowPhp($pdo);
    $lockDate = accToSqlDate($settings['lock_date'] ?? null);
    if ($lockDate && $entryDate <= $lockDate) {
        throw new Exception("Accounting period is locked on or before {$lockDate}.");
    }
}

function accLogAuditPhp($pdo, $actor, $module, $action, $entityId, $entityRef, $summary, $details = null) {
    $id = 'audit-' . round(microtime(true) * 1000) . '-' . rand(100, 9999);
    $stmt = $pdo->prepare("INSERT INTO `solar_acc_audit_logs` (`id`,`actor_id`,`actor_name`,`actor_role`,`module`,`action`,`entity_id`,`entity_ref`,`summary`,`details_json`) VALUES (?,?,?,?,?,?,?,?,?,?)");
    $stmt->execute([
        $id,
        (string)($actor['id'] ?? 'system'),
        (string)($actor['name'] ?? $actor['email'] ?? 'System'),
        (string)($actor['role'] ?? 'Admin'),
        $module, $action, $entityId, $entityRef, $summary,
        $details ? json_encode($details) : null
    ]);
}

function accRecalcBalancesPhp($pdo) {
    $accounts = $pdo->query('SELECT `id`, `account_type`, `opening_balance` FROM `solar_acc_accounts`')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $debitNormalMap = [
        'ASSET' => true,
        'EXPENSE' => true,
        'LIABILITY' => false,
        'EQUITY' => false,
        'REVENUE' => false,
    ];
    try {
        $optRows = $pdo->query("SELECT `code`, `metadata_json` FROM `solar_acc_master_options` WHERE `option_group` = 'ACCOUNT_TYPE'")->fetchAll(PDO::FETCH_ASSOC) ?: [];
        foreach ($optRows as $opt) {
            $c = strtoupper(trim((string)($opt['code'] ?? '')));
            if ($c === '') continue;
            $meta = [];
            if (!empty($opt['metadata_json'])) {
                $dec = json_decode((string)$opt['metadata_json'], true);
                if (is_array($dec)) $meta = $dec;
            }
            $norm = strtoupper(trim((string)($meta['normalBalance'] ?? '')));
            $bg = strtoupper(trim((string)($meta['baseGroup'] ?? '')));
            if ($norm === 'DEBIT' || $norm === 'CREDIT') {
                $debitNormalMap[$c] = ($norm === 'DEBIT');
            } elseif ($bg === 'ASSET' || $bg === 'EXPENSE') {
                $debitNormalMap[$c] = true;
            } elseif ($bg !== '') {
                $debitNormalMap[$c] = false;
            }
        }
    } catch (Exception $e) {}

    $sums = $pdo->query("SELECT l.`account_id`, SUM(l.`debit`) AS sd, SUM(l.`credit`) AS sc FROM `solar_acc_journal_lines` l INNER JOIN `solar_acc_journal_entries` e ON e.`id` = l.`journal_id` WHERE e.`status` IN ('POSTED','REVERSED') GROUP BY l.`account_id`")->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $map = [];
    foreach ($sums as $s) {
        $map[$s['account_id']] = ['d' => floatval($s['sd']), 'c' => floatval($s['sc'])];
    }
    $upd = $pdo->prepare('UPDATE `solar_acc_accounts` SET `current_balance` = ? WHERE `id` = ?');
    foreach ($accounts as $a) {
        $op = floatval($a['opening_balance']);
        $t = $map[$a['id']] ?? ['d' => 0, 'c' => 0];
        $accTypeKey = strtoupper(trim((string)($a['account_type'] ?? '')));
        $isDr = $debitNormalMap[$accTypeKey] ?? false;
        $bal = $isDr ? accRound2($op + $t['d'] - $t['c']) : accRound2($op + $t['c'] - $t['d']);
        $upd->execute([$bal, $a['id']]);
    }
}

function accInsertJournalTxPhp($pdo, $params, $actor) {
    $settings = accGetSettingsRowPhp($pdo);
    $prefix = $settings['journal_prefix'] ?? 'JV-';
    $entryDate = accToSqlDate($params['entryDate'] ?? '') ?: accTodaySql();
    $status = ($params['status'] ?? 'POSTED') === 'DRAFT' ? 'DRAFT' : 'POSTED';
    if ($status === 'POSTED') accAssertNotLockedPhp($pdo, $entryDate);

    $lines = array_values(array_filter($params['lines'] ?? [], function ($l) {
        return !empty($l['accountId']) && (accRound2($l['debit'] ?? 0) > 0 || accRound2($l['credit'] ?? 0) > 0);
    }));
    if (count($lines) < 2) throw new Exception('A journal entry requires at least 2 valid debit/credit lines.');

    $td = 0; $tc = 0;
    foreach ($lines as $l) {
        $d = accRound2($l['debit'] ?? 0);
        $c = accRound2($l['credit'] ?? 0);
        if ($d < 0 || $c < 0) throw new Exception('Amounts cannot be negative.');
        if ($d > 0 && $c > 0) throw new Exception('Each line must be either Debit or Credit.');
        $td = accRound2($td + $d);
        $tc = accRound2($tc + $c);
    }
    if ($status === 'POSTED' && abs($td - $tc) >= 0.01) {
        throw new Exception("Double-entry imbalance: Debit {$td} != Credit {$tc}");
    }

    $accRows = $pdo->query('SELECT `id`, `code`, `name` FROM `solar_acc_accounts`')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $accMap = [];
    foreach ($accRows as $ar) $accMap[$ar['id']] = $ar;

    $id = 'je-' . round(microtime(true) * 1000) . '-' . accRandHex(3);
    $entryNo = !empty($params['entryNumber']) ? $params['entryNumber'] : ($prefix . str_replace('-', '', $entryDate) . '-' . accRandDigits(4) . '-' . accRandHex(1));

    $stmt = $pdo->prepare("INSERT INTO `solar_acc_journal_entries` (`id`,`entry_number`,`entry_date`,`reference_type`,`reference_id`,`reference_number`,`narration`,`total_debit`,`total_credit`,`status`,`posted_by`,`posted_at`,`created_by`) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)");
    $stmt->execute([
        $id, $entryNo, $entryDate,
        $params['referenceType'] ?? 'MANUAL', $params['referenceId'] ?? '', $params['referenceNumber'] ?? '',
        $params['narration'] ?? 'Accounting Journal Entry',
        $td, $tc, $status,
        $status === 'POSTED' ? ($actor['name'] ?? 'Admin') : '',
        $status === 'POSTED' ? gmdate('c') : null,
        $actor['name'] ?? 'Admin'
    ]);

    $lStmt = $pdo->prepare("INSERT INTO `solar_acc_journal_lines` (`id`,`journal_id`,`line_order`,`account_id`,`account_code`,`account_name`,`description`,`project_id`,`project_title`,`party_type`,`party_id`,`party_name`,`bank_account_id`,`debit`,`credit`) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
    $ord = 1;
    foreach ($lines as $l) {
        if (!isset($accMap[$l['accountId']])) throw new Exception('Invalid account ID: ' . $l['accountId']);
        $meta = $accMap[$l['accountId']];
        $lStmt->execute([
            'jl-' . round(microtime(true) * 1000) . '-' . $ord . '-' . rand(10, 999),
            $id, $ord++, $l['accountId'], $meta['code'], $meta['name'],
            $l['description'] ?? '', $l['projectId'] ?? '', $l['projectTitle'] ?? '',
            $l['partyType'] ?? 'NONE', $l['partyId'] ?? '', $l['partyName'] ?? '',
            trim((string)($l['bankAccountId'] ?? '')),
            accRound2($l['debit'] ?? 0), accRound2($l['credit'] ?? 0)
        ]);
    }
    if ($status === 'POSTED') accRecalcBalancesPhp($pdo);
    return $id;
}

function accResolveBankRegisterMapsPhp($pdo) {
    $safeMap = function ($sql, $col) use ($pdo) {
        $m = [];
        try {
            $rows = $pdo->query($sql)->fetchAll(PDO::FETCH_ASSOC) ?: [];
            foreach ($rows as $r) {
                $bid = trim((string)($r[$col] ?? ''));
                if (!empty($r['id']) && $bid !== '') {
                    $m[(string)$r['id']] = $bid;
                }
            }
        } catch (Exception $e) {}
        return $m;
    };

    return [
        'paymentBankById' => $safeMap("SELECT `id`, `bank_account_id` FROM `solar_payments` WHERE `bank_account_id` IS NOT NULL AND `bank_account_id` != ''", 'bank_account_id'),
        'vendorPaymentBankById' => $safeMap("SELECT `id`, `bank_account_id` FROM `solar_acc_vendor_payments` WHERE `bank_account_id` IS NOT NULL AND `bank_account_id` != ''", 'bank_account_id'),
        'vsiPaymentBankById' => $safeMap("SELECT `id`, `bank_account_id` FROM `solar_vendor_sales_payments` WHERE `bank_account_id` IS NOT NULL AND `bank_account_id` != ''", 'bank_account_id'),
        'expenseBankById' => $safeMap("SELECT `id`, `bank_account_id` FROM `solar_expenses` WHERE `bank_account_id` IS NOT NULL AND `bank_account_id` != ''", 'bank_account_id'),
        'assetPurchaseBankById' => $safeMap("SELECT `id`, `payment_bank_account_id` FROM `solar_acc_fixed_assets` WHERE `payment_bank_account_id` IS NOT NULL AND `payment_bank_account_id` != ''", 'payment_bank_account_id'),
        'salesReturnBankById' => $safeMap("SELECT `id`, `bank_account_id` FROM `solar_sales_returns` WHERE `bank_account_id` IS NOT NULL AND `bank_account_id` != ''", 'bank_account_id'),
        'purchaseReturnBankById' => $safeMap("SELECT `id`, `bank_account_id` FROM `solar_purchase_returns` WHERE `bank_account_id` IS NOT NULL AND `bank_account_id` != ''", 'bank_account_id'),
        'suspenseTransferBankById' => $safeMap("SELECT `id`, `bank_account_id` FROM `solar_acc_suspense_transfers` WHERE `bank_account_id` IS NOT NULL AND `bank_account_id` != ''", 'bank_account_id'),
    ];
}

function accGetWorkspacePhp($pdo) {
    ensureAccountingTablesPhp($pdo);
    $accounts = $pdo->query('SELECT * FROM `solar_acc_accounts` ORDER BY `code` ASC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $entries = $pdo->query('SELECT * FROM `solar_acc_journal_entries` ORDER BY `entry_date` DESC, `created_at` DESC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $lines = $pdo->query('SELECT * FROM `solar_acc_journal_lines` ORDER BY `line_order` ASC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $banks = $pdo->query('SELECT * FROM `solar_acc_bank_accounts` ORDER BY `is_primary` DESC, `account_type` ASC, `account_name` ASC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $transfers = $pdo->query('SELECT * FROM `solar_acc_bank_transfers` ORDER BY `transfer_date` DESC, `created_at` DESC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $recons = $pdo->query('SELECT * FROM `solar_acc_bank_reconciliations` ORDER BY `statement_date` DESC, `created_at` DESC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $bills = $pdo->query('SELECT * FROM `solar_acc_vendor_bills` ORDER BY `bill_date` DESC, `created_at` DESC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $vPays = $pdo->query('SELECT * FROM `solar_acc_vendor_payments` ORDER BY `payment_date` DESC, `created_at` DESC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $tds = $pdo->query('SELECT * FROM `solar_acc_tds_entries` ORDER BY `deduction_date` DESC, `created_at` DESC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $budgets = $pdo->query('SELECT * FROM `solar_acc_budgets` ORDER BY `created_at` DESC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $assets = $pdo->query('SELECT * FROM `solar_acc_fixed_assets` ORDER BY `created_at` DESC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $depLogs = $pdo->query('SELECT * FROM `solar_acc_asset_depreciation` ORDER BY `run_date` DESC, `created_at` DESC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $sRow = accGetSettingsRowPhp($pdo);
    $audits = $pdo->query('SELECT * FROM `solar_acc_audit_logs` ORDER BY `created_at` DESC LIMIT 200')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $masterOptionsRows = $pdo->query('SELECT * FROM `solar_acc_master_options` WHERE `is_active` = 1 ORDER BY `option_group` ASC, `is_system` DESC, `label` ASC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $creditorRows = $pdo->query('SELECT * FROM `solar_acc_creditors` WHERE `is_active` = 1 ORDER BY `name` ASC, `created_at` DESC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $suspenseRows = $pdo->query('SELECT * FROM `solar_acc_suspense_entries` ORDER BY `transaction_date` DESC, `created_at` DESC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $suspenseTransferRows = $pdo->query('SELECT * FROM `solar_acc_suspense_transfers` ORDER BY `transfer_date` ASC, `created_at` ASC')->fetchAll(PDO::FETCH_ASSOC) ?: [];

    $sourceBankMaps = accResolveBankRegisterMapsPhp($pdo);
    $entryMetaMap = [];
    $entryNumberMap = [];
    foreach ($entries as $e) {
        $entryMetaMap[$e['id']] = [
            'refType' => strtoupper(trim((string)($e['reference_type'] ?? ''))),
            'refId' => trim((string)($e['reference_id'] ?? ''))
        ];
        $entryNumberMap[$e['id']] = $e['entry_number'] ?? '';
    }
    $transferMap = [];
    foreach ($transfers as $t) $transferMap[$t['id']] = $t;
    $coaCounts = [];
    $coaFirstBank = [];
    foreach ($banks as $b) {
        $coaId = trim((string)($b['coa_account_id'] ?? ''));
        if ($coaId !== '') {
            $coaCounts[$coaId] = ($coaCounts[$coaId] ?? 0) + 1;
            if (!isset($coaFirstBank[$coaId])) $coaFirstBank[$coaId] = $b['id'];
        }
    }
    $coaToUniqueBankId = [];
    foreach ($coaCounts as $coaId => $cnt) {
        if ($cnt === 1 && isset($coaFirstBank[$coaId])) $coaToUniqueBankId[$coaId] = $coaFirstBank[$coaId];
    }

    $resolveLineBank = function ($l) use ($entryMetaMap, $sourceBankMaps, $transferMap, $coaToUniqueBankId) {
        $explicit = trim((string)($l['bank_account_id'] ?? ''));
        if ($explicit !== '') return $explicit;
        $meta = $entryMetaMap[$l['journal_id']] ?? null;
        if ($meta && $meta['refId'] !== '') {
            $rt = $meta['refType'];
            $ri = $meta['refId'];
            if ($rt === 'CUSTOMER_RECEIPT' && isset($sourceBankMaps['paymentBankById'][$ri])) return $sourceBankMaps['paymentBankById'][$ri];
            if ($rt === 'VENDOR_PAYMENT' && isset($sourceBankMaps['vendorPaymentBankById'][$ri])) return $sourceBankMaps['vendorPaymentBankById'][$ri];
            if ($rt === 'VENDOR_SALES_RECEIPT' && isset($sourceBankMaps['vsiPaymentBankById'][$ri])) return $sourceBankMaps['vsiPaymentBankById'][$ri];
            if ($rt === 'EXPENSE_PAYMENT' && isset($sourceBankMaps['expenseBankById'][$ri])) return $sourceBankMaps['expenseBankById'][$ri];
            if ($rt === 'ASSET_PURCHASE' && isset($sourceBankMaps['assetPurchaseBankById'][$ri])) return $sourceBankMaps['assetPurchaseBankById'][$ri];
            if ($rt === 'SALES_RETURN_REFUND' && isset($sourceBankMaps['salesReturnBankById'][$ri])) return $sourceBankMaps['salesReturnBankById'][$ri];
            if ($rt === 'PURCHASE_RETURN_REFUND' && isset($sourceBankMaps['purchaseReturnBankById'][$ri])) return $sourceBankMaps['purchaseReturnBankById'][$ri];
            if ($rt === 'SUSPENSE_TRANSFER' && isset($sourceBankMaps['suspenseTransferBankById'][$ri])) return $sourceBankMaps['suspenseTransferBankById'][$ri];
            if ($rt === 'CONTRA_TRANSFER' && isset($transferMap[$ri])) {
                $tr = $transferMap[$ri];
                return floatval($l['debit'] ?? 0) > 0 ? (string)($tr['to_account_id'] ?? '') : (string)($tr['from_account_id'] ?? '');
            }
        }
        $accId = (string)($l['account_id'] ?? '');
        if (isset($coaToUniqueBankId[$accId])) return $coaToUniqueBankId[$accId];
        return '';
    };

    $rawLinesByJ = [];
    foreach ($lines as $l) {
        $rawLinesByJ[$l['journal_id']][] = $l;
    }

    $linesByJ = [];
    foreach ($lines as $l) {
        $resolvedBankId = $resolveLineBank($l);
        if ($resolvedBankId === '') {
            $meta = $entryMetaMap[$l['journal_id']] ?? null;
            if ($meta && $meta['refType'] === 'REVERSAL' && $meta['refId'] !== '') {
                $origLines = $rawLinesByJ[$meta['refId']] ?? [];
                foreach ($origLines as $ol) {
                    if (
                        $ol['account_id'] === $l['account_id'] &&
                        abs(accRound2($ol['debit'] ?? 0) - accRound2($l['credit'] ?? 0)) < 0.01 &&
                        abs(accRound2($ol['credit'] ?? 0) - accRound2($l['debit'] ?? 0)) < 0.01
                    ) {
                        $resolvedBankId = $resolveLineBank($ol);
                        if ($resolvedBankId !== '') break;
                    }
                }
            }
        }
        $lineItem = [
            'id' => $l['id'], 'journalId' => $l['journal_id'], 'lineOrder' => intval($l['line_order']),
            'accountId' => $l['account_id'], 'accountCode' => $l['account_code'] ?? '', 'accountName' => $l['account_name'] ?? '',
            'description' => $l['description'] ?? '', 'projectId' => $l['project_id'] ?? '', 'projectTitle' => $l['project_title'] ?? '',
            'partyType' => $l['party_type'] ?? 'NONE', 'partyId' => $l['party_id'] ?? '', 'partyName' => $l['party_name'] ?? '',
            'debit' => floatval($l['debit']), 'credit' => floatval($l['credit'])
        ];
        if ($resolvedBankId !== '') {
            $lineItem['bankAccountId'] = $resolvedBankId;
        }
        $linesByJ[$l['journal_id']][] = $lineItem;
    }
    $bankNames = [];
    foreach ($banks as $b) $bankNames[$b['id']] = $b['account_name'];
    $billNums = [];
    foreach ($bills as $vb) $billNums[$vb['id']] = $vb['bill_number'];
    $assetMeta = [];
    foreach ($assets as $a) $assetMeta[$a['id']] = ['code' => $a['asset_code'], 'name' => $a['name']];

    return [
        'accounts' => array_map(function ($a) {
            return [
                'id' => $a['id'], 'code' => $a['code'], 'name' => $a['name'], 'accountType' => $a['account_type'],
                'subType' => $a['sub_type'] ?? '', 'parentId' => $a['parent_id'] ?? null, 'description' => $a['description'] ?? '',
                'openingBalance' => floatval($a['opening_balance']), 'currentBalance' => floatval($a['current_balance']),
                'isSystem' => boolval($a['is_system']), 'isActive' => intval($a['is_active']) !== 0,
                'createdAt' => $a['created_at'], 'updatedAt' => $a['updated_at']
            ];
        }, $accounts),
        'journals' => array_map(function ($e) use ($linesByJ) {
            return [
                'id' => $e['id'], 'entryNumber' => $e['entry_number'], 'entryDate' => accToSqlDate($e['entry_date']) ?: '',
                'referenceType' => $e['reference_type'] ?? '', 'referenceId' => $e['reference_id'] ?? '', 'referenceNumber' => $e['reference_number'] ?? '',
                'narration' => $e['narration'] ?? '', 'totalDebit' => floatval($e['total_debit']), 'totalCredit' => floatval($e['total_credit']),
                'status' => $e['status'] ?? 'DRAFT', 'reversedEntryId' => $e['reversed_entry_id'] ?? null,
                'postedBy' => $e['posted_by'] ?? '', 'postedAt' => $e['posted_at'] ?? null, 'createdBy' => $e['created_by'] ?? '',
                'lines' => $linesByJ[$e['id']] ?? [], 'createdAt' => $e['created_at'], 'updatedAt' => $e['updated_at']
            ];
        }, $entries),
        'bankAccounts' => array_map(function ($b) {
            return [
                'id' => $b['id'], 'accountName' => $b['account_name'], 'accountType' => $b['account_type'],
                'bankName' => $b['bank_name'] ?? '', 'accountNumber' => $b['account_number'] ?? '',
                'ifscCode' => $b['ifsc_code'] ?? '', 'branch' => $b['branch'] ?? '', 'coaAccountId' => $b['coa_account_id'] ?? '',
                'openingBalance' => floatval($b['opening_balance']), 'currentBalance' => floatval($b['current_balance']),
                'isPrimary' => boolval($b['is_primary']), 'isActive' => intval($b['is_active']) !== 0,
                'createdAt' => $b['created_at'], 'updatedAt' => $b['updated_at']
            ];
        }, $banks),
        'bankTransfers' => array_map(function ($t) use ($bankNames) {
            return [
                'id' => $t['id'], 'transferNumber' => $t['transfer_number'], 'transferDate' => accToSqlDate($t['transfer_date']) ?: '',
                'fromAccountId' => $t['from_account_id'], 'fromAccountName' => $bankNames[$t['from_account_id']] ?? $t['from_account_id'],
                'toAccountId' => $t['to_account_id'], 'toAccountName' => $bankNames[$t['to_account_id']] ?? $t['to_account_id'],
                'amount' => floatval($t['amount']), 'mode' => $t['mode'] ?? 'Bank Transfer', 'referenceNo' => $t['reference_no'] ?? '',
                'notes' => $t['notes'] ?? '', 'journalEntryId' => $t['journal_entry_id'] ?? '', 'createdBy' => $t['created_by'] ?? '', 'createdAt' => $t['created_at']
            ];
        }, $transfers),
        'bankReconciliations' => array_map(function ($r) use ($bankNames) {
            $cl = json_decode($r['cleared_txn_ids_json'] ?? '[]', true);
            return [
                'id' => $r['id'], 'bankAccountId' => $r['bank_account_id'], 'bankAccountName' => $bankNames[$r['bank_account_id']] ?? '',
                'statementDate' => accToSqlDate($r['statement_date']) ?: '', 'bookBalance' => floatval($r['book_balance']),
                'statementBalance' => floatval($r['statement_balance']), 'clearedTxnIds' => is_array($cl) ? $cl : [],
                'difference' => floatval($r['difference']), 'status' => $r['status'] ?? 'DRAFT', 'notes' => $r['notes'] ?? '',
                'reconciledBy' => $r['reconciled_by'] ?? '', 'reconciledAt' => $r['reconciled_at'] ?? null, 'createdAt' => $r['created_at']
            ];
        }, $recons),
        'vendorBills' => array_map(function ($vb) {
            $it = json_decode($vb['items_json'] ?? '[]', true);
            return [
                'id' => $vb['id'], 'billNumber' => $vb['bill_number'], 'vendorId' => $vb['vendor_id'], 'vendorName' => $vb['vendor_name'],
                'vendorGst' => $vb['vendor_gst'] ?? '', 'poId' => $vb['po_id'] ?? '', 'poNumber' => $vb['po_number'] ?? '',
                'projectId' => $vb['project_id'] ?? '', 'projectTitle' => $vb['project_title'] ?? '',
                'billDate' => accToSqlDate($vb['bill_date']) ?: '', 'dueDate' => accToSqlDate($vb['due_date']) ?: '',
                'category' => $vb['category'] ?? 'Material Purchase', 'subtotal' => floatval($vb['subtotal']),
                'cgstAmount' => floatval($vb['cgst_amount']), 'sgstAmount' => floatval($vb['sgst_amount']), 'igstAmount' => floatval($vb['igst_amount']),
                'gstAmount' => floatval($vb['gst_amount']), 'tdsSection' => $vb['tds_section'] ?? '', 'tdsRate' => floatval($vb['tds_rate']),
                'tdsAmount' => floatval($vb['tds_amount']), 'totalAmount' => floatval($vb['total_amount']),
                'paidAmount' => floatval($vb['paid_amount']), 'returnedAmount' => floatval($vb['returned_amount'] ?? 0),
                'refundedAmount' => floatval($vb['refunded_amount'] ?? 0), 'balanceAmount' => floatval($vb['balance_amount']),
                'itcEligible' => intval($vb['itc_eligible']) !== 0, 'status' => $vb['status'] ?? 'OPEN',
                'expenseAccountId' => $vb['expense_account_id'] ?? '', 'journalEntryId' => $vb['journal_entry_id'] ?? '',
                'notes' => $vb['notes'] ?? '', 'items' => is_array($it) ? $it : [], 'createdBy' => $vb['created_by'] ?? '',
                'createdAt' => $vb['created_at'], 'updatedAt' => $vb['updated_at']
            ];
        }, $bills),
        'vendorPayments' => array_map(function ($vp) use ($billNums, $bankNames) {
            return [
                'id' => $vp['id'], 'paymentNumber' => $vp['payment_number'], 'billId' => $vp['bill_id'],
                'billNumber' => $billNums[$vp['bill_id']] ?? $vp['bill_id'], 'vendorId' => $vp['vendor_id'], 'vendorName' => $vp['vendor_name'],
                'paymentDate' => accToSqlDate($vp['payment_date']) ?: '', 'amount' => floatval($vp['amount']),
                'tdsDeducted' => floatval($vp['tds_deducted']), 'netPaid' => floatval($vp['net_paid']),
                'bankAccountId' => $vp['bank_account_id'] ?? '', 'bankAccountName' => $bankNames[$vp['bank_account_id']] ?? '',
                'paymentMode' => $vp['payment_mode'] ?? 'Bank NEFT/RTGS', 'referenceNo' => $vp['reference_no'] ?? '',
                'notes' => $vp['notes'] ?? '', 'journalEntryId' => $vp['journal_entry_id'] ?? '',
                'recordedBy' => $vp['recorded_by'] ?? '', 'createdAt' => $vp['created_at']
            ];
        }, $vPays),
        'tdsEntries' => array_map(function ($t) {
            return [
                'id' => $t['id'], 'section' => $t['section'], 'partyType' => $t['party_type'] ?? 'VENDOR',
                'partyId' => $t['party_id'] ?? '', 'partyName' => $t['party_name'], 'panNumber' => $t['pan_number'] ?? '',
                'sourceType' => $t['source_type'], 'sourceId' => $t['source_id'], 'sourceNumber' => $t['source_number'] ?? '',
                'deductionDate' => accToSqlDate($t['deduction_date']) ?: '', 'grossAmount' => floatval($t['gross_amount']),
                'tdsRate' => floatval($t['tds_rate']), 'tdsAmount' => floatval($t['tds_amount']),
                'status' => $t['status'] ?? 'DEDUCTED', 'challanNo' => $t['challan_no'] ?? '',
                'bsrCode' => $t['bsr_code'] ?? '', 'depositDate' => accToSqlDate($t['deposit_date']), 'createdAt' => $t['created_at']
            ];
        }, $tds),
        'budgets' => array_map(function ($b) {
            return [
                'id' => $b['id'], 'name' => $b['name'], 'fiscalYear' => $b['fiscal_year'], 'periodType' => $b['period_type'] ?? 'ANNUAL',
                'periodLabel' => $b['period_label'], 'department' => $b['department'] ?? '', 'category' => $b['category'] ?? '',
                'projectId' => $b['project_id'] ?? '', 'projectTitle' => $b['project_title'] ?? '', 'accountId' => $b['account_id'] ?? '',
                'allocatedAmount' => floatval($b['allocated_amount']), 'notes' => $b['notes'] ?? '', 'status' => $b['status'] ?? 'ACTIVE',
                'createdBy' => $b['created_by'] ?? '', 'createdAt' => $b['created_at'], 'updatedAt' => $b['updated_at']
            ];
        }, $budgets),
        'fixedAssets' => array_map(function ($f) {
            return [
                'id' => $f['id'], 'assetCode' => $f['asset_code'], 'name' => $f['name'], 'category' => $f['category'],
                'purchaseDate' => accToSqlDate($f['purchase_date']) ?: '', 'vendorName' => $f['vendor_name'] ?? '',
                'purchaseCost' => floatval($f['purchase_cost']), 'salvageValue' => floatval($f['salvage_value']),
                'usefulLifeYears' => intval($f['useful_life_years']), 'depreciationMethod' => $f['depreciation_method'] ?? 'SLM',
                'depreciationRate' => floatval($f['depreciation_rate']), 'accumulatedDepreciation' => floatval($f['accumulated_depreciation']),
                'bookValue' => floatval($f['book_value']), 'lastDepreciationDate' => accToSqlDate($f['last_depreciation_date']),
                'assetAccountId' => $f['asset_account_id'] ?? 'acc-1500', 'depExpenseAccountId' => $f['dep_expense_account_id'] ?? 'acc-5060',
                'location' => $f['location'] ?? '', 'custodian' => $f['custodian'] ?? '', 'status' => $f['status'] ?? 'ACTIVE',
                'disposalDate' => accToSqlDate($f['disposal_date']), 'disposalProceeds' => floatval($f['disposal_proceeds']),
                'disposalGainLoss' => floatval($f['disposal_gain_loss']), 'disposalJournalId' => $f['disposal_journal_id'] ?? null,
                'purchaseJournalId' => $f['purchase_journal_id'] ?? null, 'notes' => $f['notes'] ?? '',
                'createdAt' => $f['created_at'], 'updatedAt' => $f['updated_at']
            ];
        }, $assets),
        'assetDepreciationLogs' => array_map(function ($d) use ($assetMeta) {
            $m = $assetMeta[$d['asset_id']] ?? ['code' => '', 'name' => ''];
            return [
                'id' => $d['id'], 'assetId' => $d['asset_id'], 'assetCode' => $m['code'], 'assetName' => $m['name'],
                'periodLabel' => $d['period_label'], 'runDate' => accToSqlDate($d['run_date']) ?: '',
                'openingBookValue' => floatval($d['opening_book_value']), 'depreciationAmount' => floatval($d['depreciation_amount']),
                'closingBookValue' => floatval($d['closing_book_value']), 'journalEntryId' => $d['journal_entry_id'] ?? '',
                'runBy' => $d['run_by'] ?? '', 'createdAt' => $d['created_at']
            ];
        }, $depLogs),
        'settings' => [
            'id' => 'default',
            'fiscalYearStartMonth' => intval($sRow['fiscal_year_start_month'] ?? 4),
            'activeFiscalYear' => $sRow['active_fiscal_year'] ?? '2026-27',
            'lockDate' => accToSqlDate($sRow['lock_date'] ?? null),
            'currency' => $sRow['currency'] ?? 'INR',
            'approvalThreshold' => floatval($sRow['approval_threshold'] ?? 10000),
            'requireExpenseApproval' => intval($sRow['require_expense_approval'] ?? 1) !== 0,
            'autoPostErpVouchers' => intval($sRow['auto_post_erp_vouchers'] ?? 1) !== 0,
            'journalPrefix' => $sRow['journal_prefix'] ?? 'JV-',
            'billPrefix' => $sRow['bill_prefix'] ?? 'BILL-',
            'voucherPrefix' => $sRow['voucher_prefix'] ?? 'VOU-',
            'defaultCashAccountId' => $sRow['default_cash_account_id'] ?? 'acc-1010',
            'defaultBankAccountId' => $sRow['default_bank_account_id'] ?? 'acc-1020',
            'defaultArAccountId' => $sRow['default_ar_account_id'] ?? 'acc-1100',
            'defaultApAccountId' => $sRow['default_ap_account_id'] ?? 'acc-2010',
            'defaultSalesAccountId' => $sRow['default_sales_account_id'] ?? 'acc-4010',
            'defaultCogsAccountId' => $sRow['default_cogs_account_id'] ?? 'acc-5010',
            'defaultOutputGstAccountId' => $sRow['default_output_gst_account_id'] ?? 'acc-2100',
            'defaultInputGstAccountId' => $sRow['default_input_gst_account_id'] ?? 'acc-1150',
            'defaultTdsAccountId' => $sRow['default_tds_account_id'] ?? 'acc-2150',
            'defaultPayrollAccountId' => $sRow['default_payroll_account_id'] ?? 'acc-5030',
            'defaultDepExpenseAccountId' => $sRow['default_dep_expense_account_id'] ?? 'acc-5060',
            'defaultDisposalGainLossAccountId' => $sRow['default_disposal_gain_loss_account_id'] ?? 'acc-4090',
            'defaultSuspenseAccountId' => $sRow['default_suspense_account_id'] ?? 'acc-2400',
            'defaultSuspenseClearingAccountId' => $sRow['default_suspense_clearing_account_id'] ?? 'acc-1090',
            'updatedBy' => $sRow['updated_by'] ?? '',
            'updatedAt' => $sRow['updated_at'] ?? ''
        ],
        'auditLogs' => array_map(function ($l) {
            $det = !empty($l['details_json']) ? json_decode($l['details_json'], true) : null;
            return [
                'id' => $l['id'], 'actorId' => $l['actor_id'], 'actorName' => $l['actor_name'], 'actorRole' => $l['actor_role'],
                'module' => $l['module'], 'action' => $l['action'], 'entityId' => $l['entity_id'] ?? '',
                'entityRef' => $l['entity_ref'] ?? '', 'summary' => $l['summary'], 'details' => $det, 'createdAt' => $l['created_at']
            ];
        }, $audits),
        'masterOptions' => array_map('accMapMasterOptionRowPhp', $masterOptionsRows),
        'creditors' => array_map('accMapCreditorRowPhp', $creditorRows),
        'suspenseEntries' => accMapSuspenseRowsPhp($suspenseRows, $suspenseTransferRows, $accounts, $banks, $entryNumberMap)
    ];
}

function accGetBankRegisterPhp($pdo, $params) {
    ensureAccountingTablesPhp($pdo);
    $requestedBankId = trim((string)($params['bankAccountId'] ?? 'ALL')) ?: 'ALL';
    $isAll = ($requestedBankId === 'ALL');
    $startDate = !empty($params['startDate']) ? (accToSqlDate($params['startDate']) ?: null) : null;
    $endDate = !empty($params['endDate']) ? (accToSqlDate($params['endDate']) ?: null) : null;
    $searchQ = strtolower(trim((string)($params['search'] ?? '')));
    $sourceFilter = strtoupper(trim((string)($params['source'] ?? '')));

    $bankRows = $pdo->query('SELECT * FROM `solar_acc_bank_accounts` ORDER BY `is_primary` DESC, `account_type` ASC, `account_name` ASC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $journalRows = $pdo->query("SELECT * FROM `solar_acc_journal_entries` WHERE `status` IN ('POSTED', 'REVERSED') ORDER BY `entry_date` ASC, `created_at` ASC")->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $lineRows = $pdo->query("SELECT l.* FROM `solar_acc_journal_lines` l INNER JOIN `solar_acc_journal_entries` j ON j.`id` = l.`journal_id` WHERE j.`status` IN ('POSTED', 'REVERSED') ORDER BY l.`line_order` ASC")->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $transferRows = $pdo->query('SELECT * FROM `solar_acc_bank_transfers` ORDER BY `transfer_date` ASC, `created_at` ASC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $sourceBankMaps = accResolveBankRegisterMapsPhp($pdo);

    $mappedBanks = array_map(function ($b) {
        return [
            'id' => $b['id'],
            'accountName' => $b['account_name'],
            'accountType' => $b['account_type'],
            'bankName' => $b['bank_name'] ?? '',
            'accountNumber' => $b['account_number'] ?? '',
            'ifscCode' => $b['ifsc_code'] ?? '',
            'branch' => $b['branch'] ?? '',
            'coaAccountId' => $b['coa_account_id'] ?? '',
            'openingBalance' => floatval($b['opening_balance'] ?? 0),
            'currentBalance' => floatval($b['current_balance'] ?? 0),
            'isPrimary' => !empty($b['is_primary']),
            'isActive' => intval($b['is_active'] ?? 1) !== 0,
            'createdAt' => $b['created_at'] ?? null,
            'updatedAt' => $b['updated_at'] ?? null
        ];
    }, $bankRows);

    $bankById = [];
    foreach ($mappedBanks as $b) $bankById[$b['id']] = $b;
    $targetBank = !$isAll ? ($bankById[$requestedBankId] ?? null) : null;

    if (!$isAll && !$targetBank) {
        return [
            'bankAccountId' => $requestedBankId,
            'bankAccount' => null,
            'accountCount' => 0,
            'openingBalance' => 0,
            'openingOrientation' => 'Dr',
            'rows' => [],
            'totalDebit' => 0,
            'totalCredit' => 0,
            'closingBalance' => 0,
            'closingOrientation' => 'Dr'
        ];
    }

    $coaCounts = [];
    $coaFirstBank = [];
    $bankCoaSet = ['acc-1010' => true, 'acc-1020' => true];
    foreach ($mappedBanks as $b) {
        $coaId = trim((string)($b['coaAccountId'] ?? ''));
        if ($coaId !== '') {
            $bankCoaSet[$coaId] = true;
            $coaCounts[$coaId] = ($coaCounts[$coaId] ?? 0) + 1;
            if (!isset($coaFirstBank[$coaId])) $coaFirstBank[$coaId] = $b['id'];
        }
    }
    $coaToUniqueBankId = [];
    foreach ($coaCounts as $coaId => $cnt) {
        if ($cnt === 1 && isset($coaFirstBank[$coaId])) $coaToUniqueBankId[$coaId] = $coaFirstBank[$coaId];
    }

    $transferById = [];
    foreach ($transferRows as $t) $transferById[$t['id']] = $t;
    $journalById = [];
    foreach ($journalRows as $je) $journalById[$je['id']] = $je;
    $linesByJournal = [];
    foreach ($lineRows as $l) $linesByJournal[$l['journal_id']][] = $l;

    $resolveLineBankId = function ($je, $line) use (&$resolveLineBankId, $sourceBankMaps, $transferById, $journalById, $linesByJournal, $coaToUniqueBankId) {
        $explicit = trim((string)($line['bank_account_id'] ?? ''));
        if ($explicit !== '') return $explicit;

        $refType = strtoupper(trim((string)($je['reference_type'] ?? '')));
        $refId = trim((string)($je['reference_id'] ?? ''));

        if ($refType === 'CUSTOMER_RECEIPT' && $refId !== '' && isset($sourceBankMaps['paymentBankById'][$refId])) {
            return $sourceBankMaps['paymentBankById'][$refId];
        } elseif ($refType === 'VENDOR_PAYMENT' && $refId !== '' && isset($sourceBankMaps['vendorPaymentBankById'][$refId])) {
            return $sourceBankMaps['vendorPaymentBankById'][$refId];
        } elseif ($refType === 'VENDOR_SALES_RECEIPT' && $refId !== '' && isset($sourceBankMaps['vsiPaymentBankById'][$refId])) {
            return $sourceBankMaps['vsiPaymentBankById'][$refId];
        } elseif ($refType === 'EXPENSE_PAYMENT' && $refId !== '' && isset($sourceBankMaps['expenseBankById'][$refId])) {
            return $sourceBankMaps['expenseBankById'][$refId];
        } elseif ($refType === 'ASSET_PURCHASE' && $refId !== '' && isset($sourceBankMaps['assetPurchaseBankById'][$refId])) {
            return $sourceBankMaps['assetPurchaseBankById'][$refId];
        } elseif ($refType === 'SALES_RETURN_REFUND' && $refId !== '' && isset($sourceBankMaps['salesReturnBankById'][$refId])) {
            return $sourceBankMaps['salesReturnBankById'][$refId];
        } elseif ($refType === 'PURCHASE_RETURN_REFUND' && $refId !== '' && isset($sourceBankMaps['purchaseReturnBankById'][$refId])) {
            return $sourceBankMaps['purchaseReturnBankById'][$refId];
        } elseif ($refType === 'SUSPENSE_TRANSFER' && $refId !== '' && isset($sourceBankMaps['suspenseTransferBankById'][$refId])) {
            return $sourceBankMaps['suspenseTransferBankById'][$refId];
        } elseif ($refType === 'CONTRA_TRANSFER' && $refId !== '' && isset($transferById[$refId])) {
            $tr = $transferById[$refId];
            return floatval($line['debit'] ?? 0) > 0 ? (string)($tr['to_account_id'] ?? '') : (string)($tr['from_account_id'] ?? '');
        } elseif ($refType === 'REVERSAL' && $refId !== '' && isset($journalById[$refId])) {
            $orig = $journalById[$refId];
            $origLines = $linesByJournal[$orig['id']] ?? [];
            foreach ($origLines as $ol) {
                if (
                    $ol['account_id'] === $line['account_id'] &&
                    abs(accRound2($ol['debit'] ?? 0) - accRound2($line['credit'] ?? 0)) < 0.01 &&
                    abs(accRound2($ol['credit'] ?? 0) - accRound2($line['debit'] ?? 0)) < 0.01
                ) {
                    $origBank = $resolveLineBankId($orig, $ol);
                    if ($origBank !== '') return $origBank;
                }
            }
        }

        $accId = (string)($line['account_id'] ?? '');
        if (isset($coaToUniqueBankId[$accId])) return $coaToUniqueBankId[$accId];
        return '';
    };

    $movements = [];
    $postedContraIds = [];
    foreach ($journalRows as $je) {
        $refType = strtoupper(trim((string)($je['reference_type'] ?? '')));
        if ($refType === 'CONTRA_TRANSFER' && !empty($je['reference_id'])) {
            $postedContraIds[$je['reference_id']] = true;
        }
        $entryDate = accToSqlDate($je['entry_date']) ?: '';
        foreach ($linesByJournal[$je['id']] ?? [] as $line) {
            $resolvedBankId = $resolveLineBankId($je, $line);
            $lineBank = ($resolvedBankId !== '' && isset($bankById[$resolvedBankId])) ? $bankById[$resolvedBankId] : null;
            $isCashBankCoa = isset($bankCoaSet[$line['account_id']]) || ($lineBank && $lineBank['coaAccountId'] === $line['account_id']);
            if (!$isCashBankCoa) continue;

            if ($isAll) {
                $belongsToRegisteredBank = ($resolvedBankId !== '' && isset($bankById[$resolvedBankId]));
                if (!$belongsToRegisteredBank && !isset($bankCoaSet[$line['account_id']])) continue;
            } else {
                if ($resolvedBankId === '' || $resolvedBankId !== $targetBank['id']) continue;
            }

            $movements[] = [
                'lineId' => $line['id'],
                'journalId' => $je['id'],
                'entryNumber' => $je['entry_number'],
                'entryDate' => $entryDate,
                'referenceType' => $je['reference_type'] ?? '',
                'referenceId' => $je['reference_id'] ?? '',
                'referenceNumber' => $je['reference_number'] ?? '',
                'reversedEntryId' => $je['reversed_entry_id'] ?? null,
                'narration' => !empty($line['description']) ? $line['description'] : ($je['narration'] ?? ''),
                'partyName' => $line['party_name'] ?? '',
                'projectTitle' => $line['project_title'] ?? '',
                'bankAccountId' => $resolvedBankId,
                'bankAccountName' => $lineBank ? $lineBank['accountName'] : '',
                'debit' => accRound2($line['debit'] ?? 0),
                'credit' => accRound2($line['credit'] ?? 0)
            ];
        }
    }

    foreach ($transferRows as $tr) {
        if (!$tr || isset($postedContraIds[$tr['id']])) continue;
        if (!empty($tr['journal_entry_id']) && isset($journalById[$tr['journal_entry_id']])) continue;
        $amt = accRound2($tr['amount'] ?? 0);
        if ($amt <= 0) continue;

        $fromBank = $bankById[$tr['from_account_id']] ?? null;
        $toBank = $bankById[$tr['to_account_id']] ?? null;
        $fromName = $fromBank ? $fromBank['accountName'] : $tr['from_account_id'];
        $toName = $toBank ? $toBank['accountName'] : $tr['to_account_id'];
        $trDate = accToSqlDate($tr['transfer_date']) ?: '';
        $notesSuffix = !empty($tr['notes']) ? " ({$tr['notes']})" : '';

        if (($isAll && $fromBank) || (!$isAll && $tr['from_account_id'] === $targetBank['id'])) {
            $movements[] = [
                'lineId' => 'xfer-out-' . $tr['id'],
                'journalId' => $tr['journal_entry_id'] ?? '',
                'entryNumber' => $tr['transfer_number'],
                'entryDate' => $trDate,
                'referenceType' => 'CONTRA_TRANSFER',
                'referenceId' => $tr['id'],
                'referenceNumber' => $tr['transfer_number'],
                'reversedEntryId' => null,
                'narration' => "Contra Transfer Out → {$toName}{$notesSuffix}",
                'partyName' => $toName,
                'projectTitle' => '',
                'bankAccountId' => $tr['from_account_id'],
                'bankAccountName' => $fromName,
                'debit' => 0,
                'credit' => $amt
            ];
        }

        if (($isAll && $toBank) || (!$isAll && $tr['to_account_id'] === $targetBank['id'])) {
            $movements[] = [
                'lineId' => 'xfer-in-' . $tr['id'],
                'journalId' => $tr['journal_entry_id'] ?? '',
                'entryNumber' => $tr['transfer_number'],
                'entryDate' => $trDate,
                'referenceType' => 'CONTRA_TRANSFER',
                'referenceId' => $tr['id'],
                'referenceNumber' => $tr['transfer_number'],
                'reversedEntryId' => null,
                'narration' => "Contra Transfer In ← {$fromName}{$notesSuffix}",
                'partyName' => $fromName,
                'projectTitle' => '',
                'bankAccountId' => $tr['to_account_id'],
                'bankAccountName' => $toName,
                'debit' => $amt,
                'credit' => 0
            ];
        }
    }

    usort($movements, function ($a, $b) {
        return strcmp($a['entryDate'], $b['entryDate'])
            ?: strcmp($a['entryNumber'], $b['entryNumber'])
            ?: strcmp($a['lineId'], $b['lineId']);
    });

    $signedOpening = 0;
    if ($isAll) {
        foreach ($mappedBanks as $b) $signedOpening = accRound2($signedOpening + floatval($b['openingBalance'] ?? 0));
    } else {
        $signedOpening = accRound2(floatval($targetBank['openingBalance'] ?? 0));
    }
    $runningSigned = $signedOpening;
    $runningInitialized = false;
    $allRows = [];
    $totalDebit = 0;
    $totalCredit = 0;

    foreach ($movements as $m) {
        $delta = accRound2($m['debit'] - $m['credit']);
        if ($startDate && $m['entryDate'] < $startDate) {
            $signedOpening = accRound2($signedOpening + $delta);
            $runningSigned = $signedOpening;
            continue;
        }
        if ($endDate && $m['entryDate'] > $endDate) continue;
        if (!$runningInitialized) {
            $runningSigned = $signedOpening;
            $runningInitialized = true;
        }
        $totalDebit = accRound2($totalDebit + $m['debit']);
        $totalCredit = accRound2($totalCredit + $m['credit']);
        $nextSigned = accRound2($runningSigned + $delta);
        $runningSigned = $nextSigned;

        $allRows[] = [
            'lineId' => $m['lineId'],
            'journalId' => $m['journalId'],
            'entryNumber' => $m['entryNumber'],
            'entryDate' => $m['entryDate'],
            'referenceType' => $m['referenceType'],
            'referenceId' => $m['referenceId'],
            'referenceNumber' => $m['referenceNumber'],
            'reversedEntryId' => $m['reversedEntryId'],
            'narration' => $m['narration'],
            'partyName' => $m['partyName'],
            'projectTitle' => $m['projectTitle'],
            'bankAccountId' => $m['bankAccountId'],
            'bankAccountName' => $m['bankAccountName'],
            'debit' => $m['debit'],
            'credit' => $m['credit'],
            'runningBalance' => abs($nextSigned),
            'balanceOrientation' => $nextSigned >= 0 ? 'Dr' : 'Cr'
        ];
    }

    $closingSigned = !empty($allRows) ? $runningSigned : $signedOpening;

    $filteredRows = array_values(array_filter($allRows, function ($r) use ($sourceFilter, $searchQ) {
        if ($sourceFilter !== '' && $sourceFilter !== 'ALL' && strtoupper((string)($r['referenceType'] ?? '')) !== $sourceFilter) {
            return false;
        }
        if ($searchQ !== '') {
            $hay = strtolower(($r['entryNumber'] ?? '') . ' ' . ($r['narration'] ?? '') . ' ' . ($r['partyName'] ?? '') . ' ' . ($r['projectTitle'] ?? '') . ' ' . ($r['referenceNumber'] ?? '') . ' ' . ($r['bankAccountName'] ?? ''));
            if (strpos($hay, $searchQ) === false) return false;
        }
        return true;
    }));

    return [
        'bankAccountId' => $isAll ? 'ALL' : $targetBank['id'],
        'bankAccount' => $targetBank,
        'accountCount' => $isAll ? count($mappedBanks) : 1,
        'openingBalance' => abs($signedOpening),
        'openingOrientation' => $signedOpening >= 0 ? 'Dr' : 'Cr',
        'rows' => $filteredRows,
        'totalDebit' => $totalDebit,
        'totalCredit' => $totalCredit,
        'closingBalance' => abs($closingSigned),
        'closingOrientation' => $closingSigned >= 0 ? 'Dr' : 'Cr'
    ];
}

function accGetBankAccountsPhp($pdo) {
    ensureAccountingTablesPhp($pdo);
    $rows = $pdo->query('SELECT * FROM `solar_acc_bank_accounts` WHERE `is_active` = 1 ORDER BY `is_primary` DESC, `account_name` ASC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    return array_map(function ($b) {
        return [
            'id' => $b['id'],
            'accountName' => $b['account_name'],
            'accountType' => $b['account_type'] ?: 'BANK',
            'bankName' => $b['bank_name'] ?? '',
            'accountNumber' => $b['account_number'] ?? '',
            'ifscCode' => $b['ifsc_code'] ?? '',
            'branch' => $b['branch'] ?? '',
            'coaAccountId' => $b['coa_account_id'] ?? '',
            'openingBalance' => floatval($b['opening_balance'] ?? 0),
            'currentBalance' => floatval($b['current_balance'] ?? 0),
            'isPrimary' => !empty($b['is_primary']),
            'isActive' => intval($b['is_active'] ?? 1) !== 0
        ];
    }, $rows);
}

function accSearchBankAccountsPhp($pdo, $params = []) {
    ensureAccountingTablesPhp($pdo);
    $q = trim((string)($params['q'] ?? ''));
    $page = max(1, intval($params['page'] ?? 1));
    $limit = min(100, max(1, intval($params['limit'] ?? 20)));
    $offset = ($page - 1) * $limit;

    $whereParts = ['`is_active` = 1'];
    $sqlParams = [];

    if ($q !== '') {
        $escapedQ = str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $q);
        $like = '%' . $escapedQ . '%';
        $whereParts[] = "(
            LOWER(`account_name`) LIKE LOWER(?)
            OR LOWER(COALESCE(`bank_name`, '')) LIKE LOWER(?)
            OR LOWER(COALESCE(`account_number`, '')) LIKE LOWER(?)
            OR LOWER(COALESCE(`ifsc_code`, '')) LIKE LOWER(?)
            OR LOWER(COALESCE(`branch`, '')) LIKE LOWER(?)
            OR LOWER(COALESCE(`account_type`, '')) LIKE LOWER(?)
            OR LOWER(COALESCE(`id`, '')) LIKE LOWER(?)
        )";
        $sqlParams = [$like, $like, $like, $like, $like, $like, $like];
    }

    $whereSql = 'WHERE ' . implode(' AND ', $whereParts);
    $cntStmt = $pdo->prepare("SELECT COUNT(*) AS total FROM `solar_acc_bank_accounts` {$whereSql}");
    $cntStmt->execute($sqlParams);
    $total = intval($cntStmt->fetchColumn() ?: 0);
    $totalPages = max(1, (int)ceil($total / $limit));

    $stmt = $pdo->prepare("SELECT * FROM `solar_acc_bank_accounts` {$whereSql} ORDER BY `is_primary` DESC, CASE WHEN UPPER(`account_type`) = 'CASH' THEN 0 ELSE 1 END ASC, `account_name` ASC LIMIT {$limit} OFFSET {$offset}");
    $stmt->execute($sqlParams);
    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $data = array_map(function ($b) {
        return [
            'id' => $b['id'],
            'accountName' => $b['account_name'],
            'accountType' => $b['account_type'] ?: 'BANK',
            'bankName' => $b['bank_name'] ?? '',
            'accountNumber' => $b['account_number'] ?? '',
            'ifscCode' => $b['ifsc_code'] ?? '',
            'branch' => $b['branch'] ?? '',
            'coaAccountId' => $b['coa_account_id'] ?? '',
            'openingBalance' => floatval($b['opening_balance'] ?? 0),
            'currentBalance' => floatval($b['current_balance'] ?? 0),
            'isPrimary' => !empty($b['is_primary']),
            'isActive' => intval($b['is_active'] ?? 1) !== 0
        ];
    }, $rows);

    return [
        'data' => $data,
        'pagination' => [
            'page' => $page,
            'limit' => $limit,
            'total' => $total,
            'totalPages' => $totalPages,
            'hasMore' => ($offset + count($data)) < $total
        ]
    ];
}

function accResolveBankAccountIdOrPrimaryPhp($pdo, $preferredId = '', $paymentMode = '') {
    ensureAccountingTablesPhp($pdo);
    $clean = trim((string)($preferredId ?? ''));
    if ($clean !== '') return $clean;
    $isCash = (stripos((string)$paymentMode, 'cash') !== false) ? 1 : 0;
    $st = $pdo->prepare(
        "SELECT `id` FROM `solar_acc_bank_accounts`
         WHERE `is_active` = 1
         ORDER BY (CASE WHEN ? = 1 AND `account_type` = 'CASH' THEN 0 WHEN ? = 0 AND `account_type` = 'BANK' THEN 0 ELSE 1 END), `is_primary` DESC, `id` ASC
         LIMIT 1"
    );
    $st->execute([$isCash, $isCash]);
    $row = $st->fetch(PDO::FETCH_ASSOC);
    return ($row && !empty($row['id'])) ? (string)$row['id'] : '';
}

function accResolveBankAccountTxPhp($pdo, $bankAccountId, $settings, $paymentMode = '') {
    $cleanId = trim((string)($bankAccountId ?? ''));
    if ($cleanId === '') {
        throw new Exception('Please select a Cash/Bank account for this transaction.');
    }
    $s = $pdo->prepare('SELECT * FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1');
    $s->execute([$cleanId]);
    $bank = $s->fetch(PDO::FETCH_ASSOC);
    if (!$bank) {
        throw new Exception('Selected Cash/Bank account was not found.');
    }
    if (isset($bank['is_active']) && intval($bank['is_active']) === 0) {
        throw new Exception("Cash/Bank account \"{$bank['account_name']}\" is inactive.");
    }
    $behav = accGetRegisterBaseBehaviorPhp($pdo, $bank['account_type'] ?? 'BANK');
    $isCash = ($behav === 'CASH') || ($behav !== 'OVERDRAFT' && stripos((string)$paymentMode, 'cash') !== false);
    $coaId = !empty($bank['coa_account_id'])
        ? $bank['coa_account_id']
        : ($isCash ? ($settings['default_cash_account_id'] ?? 'acc-1010') : ($behav === 'OVERDRAFT' ? 'acc-2050' : ($settings['default_bank_account_id'] ?? 'acc-1020')));
    return ['bank' => $bank, 'coaId' => $coaId];
}

function accResolveBankCoaTxPhp($pdo, $bankAccountId, $settings) {
    if (empty($bankAccountId)) return $settings['default_bank_account_id'] ?? 'acc-1020';
    $s = $pdo->prepare('SELECT `account_type`, `coa_account_id` FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1');
    $s->execute([$bankAccountId]);
    $b = $s->fetch(PDO::FETCH_ASSOC);
    if (!$b) return $settings['default_bank_account_id'] ?? 'acc-1020';
    if (!empty($b['coa_account_id'])) return $b['coa_account_id'];
    $behav = accGetRegisterBaseBehaviorPhp($pdo, $b['account_type'] ?? 'BANK');
    return $behav === 'CASH' ? ($settings['default_cash_account_id'] ?? 'acc-1010') : ($behav === 'OVERDRAFT' ? 'acc-2050' : ($settings['default_bank_account_id'] ?? 'acc-1020'));
}

function accEnsureSalesInvoiceJournalTxPhp($pdo, $inv, $settings, $actor) {
    $status = strtoupper(trim((string)($inv['payment_status'] ?? 'ISSUED')));
    if ($status === 'DRAFT' || $status === 'CANCELLED') return null;
    $total = accRound2($inv['total_amount'] ?? 0);
    if ($total <= 0) return null;

    $chk = $pdo->prepare("SELECT `id` FROM `solar_acc_journal_entries` WHERE `reference_type` = 'SALES_INVOICE' AND `reference_id` = ? AND `status` IN ('POSTED','REVERSED') LIMIT 1");
    $chk->execute([$inv['id']]);
    $exId = $chk->fetchColumn();
    if ($exId) return $exId;

    $gst = accRound2($inv['gst_amount'] ?? 0);
    $sub = accRound2($inv['subtotal'] ?? 0);
    $revAmount = accRound2(($total - $gst) > 0 ? ($total - $gst) : $sub);
    $lines = [
        [
            'accountId' => $settings['default_ar_account_id'] ?? 'acc-1100',
            'description' => "Sales Invoice {$inv['invoice_number']} - {$inv['customer_name']}",
            'projectId' => $inv['project_id'] ?? '',
            'projectTitle' => $inv['project_title'] ?? '',
            'partyType' => 'CUSTOMER',
            'partyId' => $inv['customer_id'] ?? '',
            'partyName' => $inv['customer_name'] ?? '',
            'debit' => $total,
            'credit' => 0
        ],
        [
            'accountId' => $settings['default_sales_account_id'] ?? 'acc-4010',
            'description' => "Solar EPC Revenue - {$inv['invoice_number']}",
            'projectId' => $inv['project_id'] ?? '',
            'projectTitle' => $inv['project_title'] ?? '',
            'partyType' => 'CUSTOMER',
            'partyId' => $inv['customer_id'] ?? '',
            'partyName' => $inv['customer_name'] ?? '',
            'debit' => 0,
            'credit' => $revAmount
        ]
    ];
    if (accRound2($total - $revAmount) > 0) {
        $lines[] = [
            'accountId' => $settings['default_output_gst_account_id'] ?? 'acc-2100',
            'description' => "Output GST - {$inv['invoice_number']}",
            'projectId' => $inv['project_id'] ?? '',
            'debit' => 0,
            'credit' => accRound2($total - $revAmount)
        ];
    }
    $lockDate = accToSqlDate($settings['lock_date'] ?? null);
    $entryDate = accToSqlDate($inv['invoice_date'] ?? '') ?: accTodaySql();
    if ($lockDate && $entryDate <= $lockDate) $entryDate = accTodaySql();
    return accInsertJournalTxPhp($pdo, [
        'entryDate' => $entryDate,
        'referenceType' => 'SALES_INVOICE',
        'referenceId' => $inv['id'],
        'referenceNumber' => $inv['invoice_number'],
        'narration' => "Sales Invoice {$inv['invoice_number']} ({$inv['customer_name']})",
        'status' => 'POSTED',
        'lines' => $lines
    ], $actor);
}

function accEnsureSalesInvoiceJournalPhp($pdo, $invoiceId, $actor = null) {
    ensureAccountingTablesPhp($pdo);
    $startedTx = !$pdo->inTransaction();
    if ($startedTx) $pdo->beginTransaction();
    try {
        $settings = accGetSettingsRowPhp($pdo);
        $s = $pdo->prepare('SELECT * FROM `solar_sales_invoices` WHERE `id` = ? LIMIT 1');
        $s->execute([$invoiceId]);
        $inv = $s->fetch(PDO::FETCH_ASSOC);
        if (!$inv) {
            if ($startedTx) $pdo->commit();
            return null;
        }
        $jeId = accEnsureSalesInvoiceJournalTxPhp($pdo, $inv, $settings, $actor);
        if ($startedTx) $pdo->commit();
        return $jeId;
    } catch (Exception $e) {
        if ($startedTx && $pdo->inTransaction()) $pdo->rollBack();
        return null;
    }
}

function accEnsureVendorSalesInvoiceJournalTxPhp($pdo, $inv, $settings, $actor) {
    $status = strtoupper(trim((string)($inv['status'] ?? 'ISSUED')));
    if ($status === 'DRAFT' || $status === 'CANCELLED') return null;
    $total = accRound2($inv['total_amount'] ?? 0);
    if ($total <= 0) return null;

    $chk = $pdo->prepare("SELECT `id` FROM `solar_acc_journal_entries` WHERE `reference_type` = 'VENDOR_SALES_INVOICE' AND `reference_id` = ? AND `status` IN ('POSTED','REVERSED') LIMIT 1");
    $chk->execute([$inv['id']]);
    $exId = $chk->fetchColumn();
    if ($exId) return $exId;

    $tax = accRound2($inv['tax_amount'] ?? ($inv['gst_amount'] ?? 0));
    $revAmount = accRound2(($total - $tax) > 0 ? ($total - $tax) : floatval($inv['subtotal'] ?? $total));
    $lines = [
        [
            'accountId' => $settings['default_ar_account_id'] ?? 'acc-1100',
            'description' => "Vendor Sales Invoice {$inv['invoice_number']} - {$inv['vendor_name']}",
            'partyType' => 'VENDOR',
            'partyId' => $inv['vendor_id'] ?? '',
            'partyName' => $inv['vendor_name'] ?? '',
            'debit' => $total,
            'credit' => 0
        ],
        [
            'accountId' => 'acc-4030',
            'description' => "Vendor Equipment Sales - {$inv['invoice_number']}",
            'partyType' => 'VENDOR',
            'partyId' => $inv['vendor_id'] ?? '',
            'partyName' => $inv['vendor_name'] ?? '',
            'debit' => 0,
            'credit' => $revAmount
        ]
    ];
    if (accRound2($total - $revAmount) > 0) {
        $lines[] = [
            'accountId' => $settings['default_output_gst_account_id'] ?? 'acc-2100',
            'description' => "Output GST - {$inv['invoice_number']}",
            'partyType' => 'VENDOR',
            'partyId' => $inv['vendor_id'] ?? '',
            'partyName' => $inv['vendor_name'] ?? '',
            'debit' => 0,
            'credit' => accRound2($total - $revAmount)
        ];
    }
    $lockDate = accToSqlDate($settings['lock_date'] ?? null);
    $entryDate = accToSqlDate($inv['invoice_date'] ?? '') ?: accTodaySql();
    if ($lockDate && $entryDate <= $lockDate) $entryDate = accTodaySql();
    return accInsertJournalTxPhp($pdo, [
        'entryDate' => $entryDate,
        'referenceType' => 'VENDOR_SALES_INVOICE',
        'referenceId' => $inv['id'],
        'referenceNumber' => $inv['invoice_number'],
        'narration' => "Vendor Sales Invoice {$inv['invoice_number']} ({$inv['vendor_name']})",
        'status' => 'POSTED',
        'lines' => $lines
    ], $actor);
}

function accEnsureVendorSalesInvoiceJournalPhp($pdo, $invoiceId, $actor = null) {
    ensureAccountingTablesPhp($pdo);
    $startedTx = !$pdo->inTransaction();
    if ($startedTx) $pdo->beginTransaction();
    try {
        $settings = accGetSettingsRowPhp($pdo);
        $s = $pdo->prepare('SELECT * FROM `solar_vendor_sales_invoices` WHERE `id` = ? LIMIT 1');
        $s->execute([$invoiceId]);
        $inv = $s->fetch(PDO::FETCH_ASSOC);
        if (!$inv) {
            if ($startedTx) $pdo->commit();
            return null;
        }
        $jeId = accEnsureVendorSalesInvoiceJournalTxPhp($pdo, $inv, $settings, $actor);
        if ($startedTx) $pdo->commit();
        return $jeId;
    } catch (Exception $e) {
        if ($startedTx && $pdo->inTransaction()) $pdo->rollBack();
        return null;
    }
}

function accEnsurePurchaseOrderBillTxPhp($pdo, $po, $settings, $actor) {
    $chk = $pdo->prepare('SELECT * FROM `solar_acc_vendor_bills` WHERE `po_id` = ? ORDER BY `created_at` ASC LIMIT 1');
    $chk->execute([$po['id']]);
    $ex = $chk->fetch(PDO::FETCH_ASSOC);
    if ($ex) return $ex;

    $totalAmount = accRound2($po['total_amount'] ?? 0);
    $subtotal = accRound2($po['subtotal'] ?? $totalAmount);
    $gstAmount = accRound2($po['gst_amount'] ?? 0);
    $cgstAmount = accRound2($gstAmount / 2);
    $sgstAmount = accRound2($gstAmount - $cgstAmount);
    $billDate = accToSqlDate($po['po_date'] ?? '') ?: accTodaySql();
    $dueDate = accToSqlDate($po['payment_due_date'] ?? ($po['expected_delivery_date'] ?? '')) ?: $billDate;
    $lockDate = accToSqlDate($settings['lock_date'] ?? null);
    $jeDate = ($lockDate && $billDate <= $lockDate) ? accTodaySql() : $billDate;

    $billId = 'vbill-' . round(microtime(true) * 1000) . '-' . accRandHex(3);
    $billNumber = trim((string)($po['invoice_reference'] ?: ($po['po_number'] ?: $billId)));
    $dup = $pdo->prepare('SELECT `id` FROM `solar_acc_vendor_bills` WHERE `bill_number` = ? LIMIT 1');
    $dup->execute([$billNumber]);
    if ($dup->fetchColumn()) {
        $billNumber = $billNumber . '-' . accRandHex(2);
    }

    $paidAmount = accRound2($po['paid_amount'] ?? 0);
    $returnedAmount = accRound2($po['returned_amount'] ?? 0);
    $refundedAmount = accRound2($po['refunded_amount'] ?? 0);
    $netPaid = accRound2(max(0, $paidAmount - $refundedAmount));
    $balanceAmount = accRound2(max(0, $totalAmount - $returnedAmount - $netPaid));
    $status = ($balanceAmount <= 0.01 && $totalAmount > 0) ? 'PAID' : ($netPaid > 0.01 ? 'PARTIAL' : 'OPEN');

    $journalEntryId = '';
    if ($totalAmount > 0) {
        $expenseAccId = $settings['default_cogs_account_id'] ?? 'acc-5010';
        $jLines = [];
        if ($gstAmount > 0) {
            $jLines[] = [
                'accountId' => $expenseAccId,
                'description' => "PO {$po['po_number']} - Materials",
                'projectId' => $po['project_id'] ?? '',
                'projectTitle' => $po['project_title'] ?? '',
                'partyType' => 'VENDOR',
                'partyId' => $po['vendor_id'] ?? '',
                'partyName' => $po['vendor_name'] ?? '',
                'debit' => $subtotal,
                'credit' => 0
            ];
            $jLines[] = [
                'accountId' => $settings['default_input_gst_account_id'] ?? 'acc-1150',
                'description' => "Input GST ITC - PO {$po['po_number']}",
                'projectId' => $po['project_id'] ?? '',
                'projectTitle' => $po['project_title'] ?? '',
                'partyType' => 'VENDOR',
                'partyId' => $po['vendor_id'] ?? '',
                'partyName' => $po['vendor_name'] ?? '',
                'debit' => $gstAmount,
                'credit' => 0
            ];
        } else {
            $jLines[] = [
                'accountId' => $expenseAccId,
                'description' => "PO {$po['po_number']} - Materials",
                'projectId' => $po['project_id'] ?? '',
                'projectTitle' => $po['project_title'] ?? '',
                'partyType' => 'VENDOR',
                'partyId' => $po['vendor_id'] ?? '',
                'partyName' => $po['vendor_name'] ?? '',
                'debit' => $totalAmount,
                'credit' => 0
            ];
        }
        $jLines[] = [
            'accountId' => $settings['default_ap_account_id'] ?? 'acc-2010',
            'description' => "Payable to {$po['vendor_name']} - PO {$po['po_number']}",
            'projectId' => $po['project_id'] ?? '',
            'projectTitle' => $po['project_title'] ?? '',
            'partyType' => 'VENDOR',
            'partyId' => $po['vendor_id'] ?? '',
            'partyName' => $po['vendor_name'] ?? '',
            'debit' => 0,
            'credit' => $totalAmount
        ];

        $journalEntryId = accInsertJournalTxPhp($pdo, [
            'entryDate' => $jeDate,
            'referenceType' => 'VENDOR_BILL',
            'referenceId' => $billId,
            'referenceNumber' => $billNumber,
            'narration' => "Purchase Order {$po['po_number']} ({$po['vendor_name']})",
            'status' => 'POSTED',
            'lines' => $jLines
        ], $actor);
    }

    $pdo->prepare("INSERT INTO `solar_acc_vendor_bills`
        (`id`,`bill_number`,`vendor_id`,`vendor_name`,`vendor_gst`,`po_id`,`po_number`,`project_id`,`project_title`,`bill_date`,`due_date`,`category`,`subtotal`,`cgst_amount`,`sgst_amount`,`igst_amount`,`gst_amount`,`tds_section`,`tds_rate`,`tds_amount`,`total_amount`,`paid_amount`,`returned_amount`,`refunded_amount`,`balance_amount`,`itc_eligible`,`status`,`expense_account_id`,`journal_entry_id`,`notes`,`items_json`,`created_by`)
        VALUES (?,?,?,?,'',?,?,?,?,?,?,'Material Purchase',?,?,?,0,?,'',0,0,?,?,?,?,?,1,?,?,?,?,?,?)")
        ->execute([
            $billId, $billNumber, $po['vendor_id'] ?? '', $po['vendor_name'] ?? 'Vendor',
            $po['id'], $po['po_number'], $po['project_id'] ?? '', $po['project_title'] ?? '',
            $billDate, $dueDate, $subtotal, $cgstAmount, $sgstAmount, $gstAmount,
            $totalAmount, $paidAmount, $returnedAmount, $refundedAmount, $balanceAmount,
            $status, $settings['default_cogs_account_id'] ?? 'acc-5010', $journalEntryId, $po['notes'] ?? '',
            $po['items_json'] ?? '[]', $actor['name'] ?? 'Admin'
        ]);

    $res = $pdo->prepare('SELECT * FROM `solar_acc_vendor_bills` WHERE `id` = ? LIMIT 1');
    $res->execute([$billId]);
    return $res->fetch(PDO::FETCH_ASSOC);
}

function accAdjustProductStockTxPhp($pdo, $params) {
    $pid = trim((string)($params['productId'] ?? ''));
    $delta = accRoundQty4Php($params['deltaQty'] ?? 0);
    if ($pid === '' || !is_finite($delta) || abs($delta) < 0.00001) return;

    $ps = $pdo->prepare('SELECT * FROM `solar_products` WHERE `id` = ? FOR UPDATE');
    $ps->execute([$pid]);
    $prod = $ps->fetch(PDO::FETCH_ASSOC);
    if (!$prod) return;

    $cur = floatval($prod['current_stock'] ?? 0);
    if ($delta < 0 && ($cur + $delta) < -0.0001) {
        $bUnit = trim((string)($prod['base_unit'] ?? ($prod['unit'] ?? 'Units')));
        throw new Exception("Insufficient stock for \"{$prod['name']}\": available {$cur} {$bUnit}, requested deduction " . abs($delta) . " {$bUnit}.", 400);
    }

    $nextStock = accRoundQty4Php(max(0, $cur + $delta));
    $whStocks = [];
    if (!empty($prod['warehouse_stocks_json'])) {
        $decoded = json_decode($prod['warehouse_stocks_json'], true);
        if (is_array($decoded)) $whStocks = $decoded;
    }
    $targetWhId = trim((string)($params['warehouseId'] ?? ($prod['warehouse_id'] ?? '')));
    $targetWhName = trim((string)($params['warehouseName'] ?? ($prod['warehouse_name'] ?? '')));
    if ($targetWhId !== '') {
        $prevWh = floatval($whStocks[$targetWhId] ?? 0);
        $whStocks[$targetWhId] = accRoundQty4Php(max(0, $prevWh + $delta));
    }

    $pdo->prepare('UPDATE `solar_products` SET `current_stock` = ?, `warehouse_stocks_json` = ? WHERE `id` = ?')
        ->execute([$nextStock, json_encode(empty($whStocks) ? new stdClass() : $whStocks), $prod['id']]);

    $smId = 'sm-' . round(microtime(true) * 1000) . '-' . accRandHex(3);
    $unit = trim((string)($params['unit'] ?? ($prod['base_unit'] ?? ($prod['unit'] ?? ''))));
    $enteredQty = array_key_exists('enteredQuantity', $params) && $params['enteredQuantity'] !== null
        ? accRoundQty4Php($params['enteredQuantity'])
        : null;
    $enteredUnit = trim((string)($params['enteredUnit'] ?? ''));
    $convFactor = floatval($params['conversionFactor'] ?? 1) ?: 1;
    $pkgId = trim((string)($params['packageId'] ?? ''));
    $pkgName = trim((string)($params['packageName'] ?? ''));

    $pdo->prepare("INSERT INTO `solar_stock_movements`
        (`id`,`product_id`,`product_name`,`sku`,`movement_type`,`quantity`,`unit`,`entered_quantity`,`entered_unit`,`conversion_factor`,`package_id`,`package_name`,`balance_after`,`reference_number`,`reference_id`,`warehouse_id`,`warehouse_name`,`target_warehouse_id`,`target_warehouse_name`,`notes`,`timestamp`,`performed_by`)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'','',?,NOW(),?)")
        ->execute([
            $smId, $prod['id'], $prod['name'], $prod['sku'] ?? '', $params['movementType'],
            $delta, $unit, $enteredQty, $enteredUnit, $convFactor, $pkgId, $pkgName,
            $nextStock, $params['referenceNumber'] ?? '', $params['referenceId'] ?? '',
            $targetWhId, $targetWhName, $params['notes'] ?? '', $params['actorName'] ?? 'Admin'
        ]);
}

function accRecordSalesInvoicePaymentPhp($pdo, $invoiceId, $payload, $actor) {
    ensureAccountingTablesPhp($pdo);
    $amt = accRound2($payload['amount'] ?? 0);
    if (!is_finite($amt) || $amt <= 0) {
        throw new Exception('Payment amount must be greater than zero.', 400);
    }
    $startedTx = !$pdo->inTransaction();
    if ($startedTx) $pdo->beginTransaction();
    try {
        $settings = accGetSettingsRowPhp($pdo);
        $payDate = accToSqlDate($payload['paymentDate'] ?? ($payload['paidDate'] ?? '')) ?: accTodaySql();
        accAssertNotLockedPhp($pdo, $payDate);

        $is = $pdo->prepare('SELECT * FROM `solar_sales_invoices` WHERE `id` = ? FOR UPDATE');
        $is->execute([$invoiceId]);
        $inv = $is->fetch(PDO::FETCH_ASSOC);
        if (!$inv) throw new Exception('Sales invoice not found.', 404);
        $invStatus = strtoupper(trim((string)($inv['payment_status'] ?? 'ISSUED')));
        if ($invStatus === 'DRAFT' || $invStatus === 'CANCELLED') {
            throw new Exception("Cannot record payment against a {$invStatus} invoice.", 400);
        }

        $totalAmount = accRound2($inv['total_amount'] ?? 0);
        $paidAmount = accRound2($inv['paid_amount'] ?? 0);
        $returnedAmount = accRound2($inv['returned_amount'] ?? 0);
        $refundedAmount = accRound2($inv['refunded_amount'] ?? 0);
        $netPaid = accRound2(max(0, $paidAmount - $refundedAmount));
        $remaining = accRound2(max(0, $totalAmount - $returnedAmount - $netPaid));
        if ($amt > $remaining + 0.01) {
            throw new Exception("Payment amount (₹" . number_format($amt, 2, '.', '') . ") exceeds remaining balance due (₹" . number_format($remaining, 2, '.', '') . ").", 400);
        }

        $paymentMode = trim((string)($payload['paymentMode'] ?? 'Bank NEFT/RTGS')) ?: 'Bank NEFT/RTGS';
        $resolved = accResolveBankAccountTxPhp($pdo, $payload['bankAccountId'] ?? '', $settings, $paymentMode);
        $bank = $resolved['bank'];
        $coaId = $resolved['coaId'];

        accEnsureSalesInvoiceJournalTxPhp($pdo, $inv, $settings, $actor);

        $receiptId = 'pay-' . round(microtime(true) * 1000) . '-' . accRandHex(3);
        $receiptNumber = trim((string)($payload['receiptNumber'] ?? ('RCPT-' . substr($payDate, 0, 4) . '-' . accRandDigits(4))));
        $referenceNo = trim((string)($payload['referenceNo'] ?? ($payload['transactionReference'] ?? '')));
        $notes = trim((string)($payload['notes'] ?? ''));

        $jeId = accInsertJournalTxPhp($pdo, [
            'entryDate' => $payDate,
            'referenceType' => 'CUSTOMER_RECEIPT',
            'referenceId' => $receiptId,
            'referenceNumber' => $receiptNumber,
            'narration' => "Receipt {$receiptNumber} from {$inv['customer_name']} against Invoice {$inv['invoice_number']} ({$bank['account_name']})",
            'status' => 'POSTED',
            'lines' => [
                [
                    'accountId' => $coaId,
                    'description' => "{$paymentMode} via {$bank['account_name']}" . ($referenceNo !== '' ? " ({$referenceNo})" : ''),
                    'projectId' => $inv['project_id'] ?? '',
                    'projectTitle' => $inv['project_title'] ?? '',
                    'partyType' => 'CUSTOMER',
                    'partyId' => $inv['customer_id'] ?? '',
                    'partyName' => $inv['customer_name'] ?? '',
                    'bankAccountId' => $bank['id'],
                    'debit' => $amt,
                    'credit' => 0
                ],
                [
                    'accountId' => $settings['default_ar_account_id'] ?? 'acc-1100',
                    'description' => "Receivable settlement - {$inv['invoice_number']}",
                    'projectId' => $inv['project_id'] ?? '',
                    'projectTitle' => $inv['project_title'] ?? '',
                    'partyType' => 'CUSTOMER',
                    'partyId' => $inv['customer_id'] ?? '',
                    'partyName' => $inv['customer_name'] ?? '',
                    'debit' => 0,
                    'credit' => $amt
                ]
            ]
        ], $actor);

        $pdo->prepare("INSERT INTO `solar_payments`
            (`id`,`receipt_number`,`project_id`,`customer_id`,`customer_name`,`milestone`,`amount`,`status`,`due_date`,`paid_date`,`payment_mode`,`transaction_reference`,`notes`,`invoice_id`,`invoice_number`,`bank_account_id`,`journal_entry_id`,`tally_sync_status`)
            VALUES (?,?,?,?,?,?,?,'PAID',?,?,?,?,?,?,?,?,?,'NOT SYNCED')")
            ->execute([
                $receiptId, $receiptNumber, $inv['project_id'] ?? '', $inv['customer_id'] ?? '',
                $inv['customer_name'] ?? 'Solar Customer', "Against Invoice {$inv['invoice_number']}",
                $amt, $payDate, $payDate, $paymentMode, $referenceNo, $notes,
                $inv['id'], $inv['invoice_number'], $bank['id'], $jeId
            ]);

        $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?')
            ->execute([$amt, $bank['id']]);

        $nextPaid = accRound2($paidAmount + $amt);
        $nextNetPaid = accRound2(max(0, $nextPaid - $refundedAmount));
        $nextBalance = accRound2(max(0, $totalAmount - $returnedAmount - $nextNetPaid));
        $nextStatus = $nextBalance <= 0.01 ? 'PAID' : 'PARTIAL';

        $pdo->prepare('UPDATE `solar_sales_invoices` SET `paid_amount` = ?, `balance_amount` = ?, `payment_status` = ?, `bank_account_id` = ? WHERE `id` = ?')
            ->execute([$nextPaid, $nextBalance, $nextStatus, $bank['id'], $inv['id']]);

        if (!empty($inv['project_id'])) {
            try { $pdo->prepare('UPDATE `solar_projects` SET `received_inflow` = NULL WHERE `id` = ?')->execute([$inv['project_id']]); } catch (Exception $e) {}
        }

        accLogAuditPhp($pdo, $actor, 'CUSTOMER_PAYMENTS', 'RECORD_INVOICE_PAYMENT', $receiptId, $receiptNumber, "Received ₹{$amt} for Invoice {$inv['invoice_number']} into {$bank['account_name']}");
        if ($startedTx && $pdo->inTransaction()) $pdo->commit();
        return [
            'invoiceId' => $inv['id'],
            'receiptId' => $receiptId,
            'receiptNumber' => $receiptNumber,
            'amount' => $amt,
            'bankAccountId' => $bank['id'],
            'bankAccountName' => $bank['account_name'],
            'paidAmount' => $nextPaid,
            'balanceAmount' => $nextBalance,
            'paymentStatus' => $nextStatus,
            'journalEntryId' => $jeId
        ];
    } catch (Exception $e) {
        if ($startedTx && $pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
}

function accRecordVendorSalesInvoicePaymentPhp($pdo, $invoiceId, $payload, $actor) {
    ensureAccountingTablesPhp($pdo);
    $amt = accRound2($payload['amount'] ?? 0);
    if (!is_finite($amt) || $amt <= 0) {
        throw new Exception('Payment amount must be greater than zero.', 400);
    }
    $startedTx = !$pdo->inTransaction();
    if ($startedTx) $pdo->beginTransaction();
    try {
        $settings = accGetSettingsRowPhp($pdo);
        $payDate = accToSqlDate($payload['paymentDate'] ?? '') ?: accTodaySql();
        accAssertNotLockedPhp($pdo, $payDate);

        $is = $pdo->prepare('SELECT * FROM `solar_vendor_sales_invoices` WHERE `id` = ? FOR UPDATE');
        $is->execute([$invoiceId]);
        $inv = $is->fetch(PDO::FETCH_ASSOC);
        if (!$inv) throw new Exception('Vendor sales invoice not found.', 404);
        if (strtoupper(trim((string)($inv['status'] ?? ''))) === 'DRAFT') {
            throw new Exception('Cannot record payment against a DRAFT invoice. Issue the invoice first.', 400);
        }

        $totalAmount = accRound2($inv['total_amount'] ?? 0);
        $currentPaid = accRound2($inv['paid_amount'] ?? 0);
        $returnedAmount = accRound2($inv['returned_amount'] ?? 0);
        $refundedAmount = accRound2($inv['refunded_amount'] ?? 0);
        $netPaid = accRound2(max(0, $currentPaid - $refundedAmount));
        $remaining = accRound2(max(0, $totalAmount - $returnedAmount - $netPaid));
        if ($amt > $remaining + 0.01) {
            throw new Exception("Payment amount (₹" . number_format($amt, 2, '.', '') . ") exceeds remaining balance due (₹" . number_format($remaining, 2, '.', '') . ").", 400);
        }

        $paymentMode = trim((string)($payload['paymentMode'] ?? 'Bank NEFT/RTGS')) ?: 'Bank NEFT/RTGS';
        $resolved = accResolveBankAccountTxPhp($pdo, $payload['bankAccountId'] ?? '', $settings, $paymentMode);
        $bank = $resolved['bank'];
        $coaId = $resolved['coaId'];

        accEnsureVendorSalesInvoiceJournalTxPhp($pdo, $inv, $settings, $actor);

        $paymentId = 'vsip-' . round(microtime(true) * 1000) . '-' . accRandHex(3);
        $referenceNo = trim((string)($payload['referenceNo'] ?? ''));
        $notes = trim((string)($payload['notes'] ?? ''));
        $actorName = trim((string)($actor['name'] ?? ($actor['email'] ?? 'Admin'))) ?: 'Admin';

        $jeId = accInsertJournalTxPhp($pdo, [
            'entryDate' => $payDate,
            'referenceType' => 'VENDOR_SALES_RECEIPT',
            'referenceId' => $paymentId,
            'referenceNumber' => $inv['invoice_number'],
            'narration' => "Vendor Sales Receipt from {$inv['vendor_name']} for {$inv['invoice_number']} ({$bank['account_name']})",
            'status' => 'POSTED',
            'lines' => [
                [
                    'accountId' => $coaId,
                    'description' => "{$paymentMode} via {$bank['account_name']}" . ($referenceNo !== '' ? " ({$referenceNo})" : ''),
                    'partyType' => 'VENDOR',
                    'partyId' => $inv['vendor_id'] ?? '',
                    'partyName' => $inv['vendor_name'] ?? '',
                    'bankAccountId' => $bank['id'],
                    'debit' => $amt,
                    'credit' => 0
                ],
                [
                    'accountId' => $settings['default_ar_account_id'] ?? 'acc-1100',
                    'description' => "Vendor Sales Receivable settlement - {$inv['invoice_number']}",
                    'partyType' => 'VENDOR',
                    'partyId' => $inv['vendor_id'] ?? '',
                    'partyName' => $inv['vendor_name'] ?? '',
                    'debit' => 0,
                    'credit' => $amt
                ]
            ]
        ], $actor);

        $pdo->prepare("INSERT INTO `solar_vendor_sales_payments`
            (`id`,`invoice_id`,`vendor_id`,`payment_date`,`amount`,`payment_mode`,`reference_no`,`notes`,`bank_account_id`,`journal_entry_id`,`recorded_by`)
            VALUES (?,?,?,?,?,?,?,?,?,?,?)")
            ->execute([$paymentId, $invoiceId, $inv['vendor_id'], $payDate, $amt, $paymentMode, $referenceNo, $notes, $bank['id'], $jeId, $actorName]);

        $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?')
            ->execute([$amt, $bank['id']]);

        $nextPaid = accRound2($currentPaid + $amt);
        $nextNetPaid = accRound2(max(0, $nextPaid - $refundedAmount));
        $nextBalance = accRound2(max(0, $totalAmount - $returnedAmount - $nextNetPaid));
        $dueDate = accToSqlDate($inv['due_date'] ?? null) ?: '';
        $today = accTodaySql();
        $nextStatus = ($nextBalance <= 0.01 && $totalAmount > 0)
            ? 'PAID'
            : ($nextNetPaid > 0.01 ? 'PARTIALLY_PAID' : ($dueDate && $dueDate < $today ? 'OVERDUE' : 'ISSUED'));

        $pdo->prepare('UPDATE `solar_vendor_sales_invoices` SET `paid_amount` = ?, `balance_amount` = ?, `status` = ?, `bank_account_id` = ?, `updated_by` = ? WHERE `id` = ?')
            ->execute([$nextPaid, $nextBalance, $nextStatus, $bank['id'], $actorName, $invoiceId]);

        accLogAuditPhp($pdo, $actor, 'VENDOR_SALES', 'RECORD_VSI_PAYMENT', $paymentId, $inv['invoice_number'], "Received ₹{$amt} for Vendor Sales Invoice {$inv['invoice_number']} into {$bank['account_name']}");
        if ($startedTx && $pdo->inTransaction()) $pdo->commit();
        return [
            'paymentId' => $paymentId,
            'bankAccountId' => $bank['id'],
            'bankAccountName' => $bank['account_name'],
            'journalEntryId' => $jeId,
            'nextPaid' => $nextPaid,
            'nextBalance' => $nextBalance,
            'nextStatus' => $nextStatus
        ];
    } catch (Exception $e) {
        if ($startedTx && $pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
}

function accRecordPurchaseOrderPaymentPhp($pdo, $poId, $payload, $actor) {
    ensureAccountingTablesPhp($pdo);
    $amt = accRound2($payload['amount'] ?? 0);
    $tds = accRound2($payload['tdsDeducted'] ?? 0);
    if (!is_finite($amt) || $amt <= 0) {
        throw new Exception('Payment amount must be greater than zero.', 400);
    }
    if ($tds < 0 || $tds >= $amt) {
        throw new Exception('TDS deducted must be >= 0 and less than gross payment amount.', 400);
    }
    $netPaid = accRound2($amt - $tds);

    $startedTx = !$pdo->inTransaction();
    if ($startedTx) $pdo->beginTransaction();
    try {
        $settings = accGetSettingsRowPhp($pdo);
        $payDate = accToSqlDate($payload['paymentDate'] ?? '') ?: accTodaySql();
        accAssertNotLockedPhp($pdo, $payDate);

        $ps = $pdo->prepare('SELECT * FROM `solar_purchase_orders` WHERE `id` = ? FOR UPDATE');
        $ps->execute([$poId]);
        $po = $ps->fetch(PDO::FETCH_ASSOC);
        if (!$po) throw new Exception('Purchase order not found.', 404);
        if (strtoupper(trim((string)($po['status'] ?? ''))) === 'CANCELLED') {
            throw new Exception('Cannot record payment for a cancelled purchase order.', 400);
        }

        $totalAmount = accRound2($po['total_amount'] ?? 0);
        $paidAmount = accRound2($po['paid_amount'] ?? 0);
        $returnedAmount = accRound2($po['returned_amount'] ?? 0);
        $refundedAmount = accRound2($po['refunded_amount'] ?? 0);
        $netAlreadyPaid = accRound2(max(0, $paidAmount - $refundedAmount));
        $remaining = accRound2(max(0, $totalAmount - $returnedAmount - $netAlreadyPaid));
        if ($amt > $remaining + 0.01) {
            throw new Exception("Payment amount (₹" . number_format($amt, 2, '.', '') . ") exceeds remaining PO payable balance (₹" . number_format($remaining, 2, '.', '') . ").", 400);
        }

        $paymentMode = trim((string)($payload['paymentMode'] ?? 'Bank NEFT/RTGS')) ?: 'Bank NEFT/RTGS';
        $resolved = accResolveBankAccountTxPhp($pdo, $payload['bankAccountId'] ?? '', $settings, $paymentMode);
        $bank = $resolved['bank'];
        $coaId = $resolved['coaId'];

        $bill = accEnsurePurchaseOrderBillTxPhp($pdo, $po, $settings, $actor);

        $payId = 'vpay-' . round(microtime(true) * 1000) . '-' . accRandHex(3);
        $payNo = trim((string)($payload['paymentNumber'] ?? ('VPAY-' . substr($payDate, 0, 4) . '-' . accRandDigits(4))));
        $referenceNo = trim((string)($payload['referenceNo'] ?? ''));
        $notes = trim((string)($payload['notes'] ?? ''));

        $jLines = [
            [
                'accountId' => $settings['default_ap_account_id'] ?? 'acc-2010',
                'description' => "PO {$po['po_number']} payment to {$po['vendor_name']}",
                'projectId' => $po['project_id'] ?? '',
                'projectTitle' => $po['project_title'] ?? '',
                'partyType' => 'VENDOR',
                'partyId' => $po['vendor_id'] ?? '',
                'partyName' => $po['vendor_name'] ?? '',
                'debit' => $amt,
                'credit' => 0
            ],
            [
                'accountId' => $coaId,
                'description' => "Paid via {$bank['account_name']} ({$paymentMode})" . ($referenceNo !== '' ? " Ref: {$referenceNo}" : ''),
                'projectId' => $po['project_id'] ?? '',
                'projectTitle' => $po['project_title'] ?? '',
                'partyType' => 'VENDOR',
                'partyId' => $po['vendor_id'] ?? '',
                'partyName' => $po['vendor_name'] ?? '',
                'bankAccountId' => $bank['id'],
                'debit' => 0,
                'credit' => $netPaid
            ]
        ];
        if ($tds > 0) {
            $jLines[] = [
                'accountId' => $settings['default_tds_account_id'] ?? 'acc-2150',
                'description' => "TDS " . ($payload['tdsSection'] ?? '194C') . " deducted from {$po['vendor_name']}",
                'projectId' => $po['project_id'] ?? '',
                'projectTitle' => $po['project_title'] ?? '',
                'partyType' => 'VENDOR',
                'partyId' => $po['vendor_id'] ?? '',
                'partyName' => $po['vendor_name'] ?? '',
                'debit' => 0,
                'credit' => $tds
            ];
        }

        $jeId = accInsertJournalTxPhp($pdo, [
            'entryDate' => $payDate,
            'referenceType' => 'VENDOR_PAYMENT',
            'referenceId' => $payId,
            'referenceNumber' => $payNo,
            'narration' => "Vendor payment {$payNo} to {$po['vendor_name']} for PO {$po['po_number']} ({$bank['account_name']})",
            'status' => 'POSTED',
            'lines' => $jLines
        ], $actor);

        $pdo->prepare("INSERT INTO `solar_acc_vendor_payments`
            (`id`,`payment_number`,`bill_id`,`vendor_id`,`vendor_name`,`payment_date`,`amount`,`tds_deducted`,`net_paid`,`bank_account_id`,`payment_mode`,`reference_no`,`notes`,`journal_entry_id`,`recorded_by`)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
            ->execute([$payId, $payNo, $bill['id'], $po['vendor_id'] ?? '', $po['vendor_name'] ?? 'Vendor', $payDate, $amt, $tds, $netPaid, $bank['id'], $paymentMode, $referenceNo, $notes, $jeId, $actor['name'] ?? 'Admin']);

        $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?')
            ->execute([$netPaid, $bank['id']]);

        $nextPaid = accRound2($paidAmount + $amt);
        $nextNetPaid = accRound2(max(0, $nextPaid - $refundedAmount));
        $nextBalance = accRound2(max(0, $totalAmount - $returnedAmount - $nextNetPaid));
        $nextBillStatus = $nextBalance <= 0.01 ? 'PAID' : 'PARTIAL';
        $nextPoPayStatus = $nextBalance <= 0.01 ? 'PAID' : 'PARTIALLY_PAID';

        $pdo->prepare('UPDATE `solar_acc_vendor_bills` SET `paid_amount` = ?, `balance_amount` = ?, `status` = ? WHERE `id` = ?')
            ->execute([$nextPaid, $nextBalance, $nextBillStatus, $bill['id']]);
        $pdo->prepare('UPDATE `solar_purchase_orders` SET `paid_amount` = ?, `balance_amount` = ?, `payment_status` = ?, `bank_account_id` = ? WHERE `id` = ?')
            ->execute([$nextPaid, $nextBalance, $nextPoPayStatus, $bank['id'], $po['id']]);

        if ($tds > 0) {
            $vs = $pdo->prepare('SELECT `pan_number` FROM `solar_vendors` WHERE `id` = ? LIMIT 1');
            $vs->execute([$po['vendor_id'] ?? '']);
            $pan = $vs->fetchColumn() ?: '';
            $tdsRate = accRound2(($tds / max(1, $amt)) * 100);
            $pdo->prepare("INSERT INTO `solar_acc_tds_entries` (`id`,`section`,`party_type`,`party_id`,`party_name`,`pan_number`,`source_type`,`source_id`,`source_number`,`deduction_date`,`gross_amount`,`tds_rate`,`tds_amount`,`status`) VALUES (?,?,'VENDOR',?,?,?,'VENDOR_PAYMENT',?,?,?,?,?,?,'DEDUCTED')")
                ->execute(['tds-' . round(microtime(true) * 1000) . '-' . accRandHex(3), $payload['tdsSection'] ?? '194C', $po['vendor_id'] ?? '', $po['vendor_name'] ?? 'Vendor', $pan, $payId, $payNo, $payDate, $amt, $tdsRate, $tds]);
        }

        accLogAuditPhp($pdo, $actor, 'VENDOR_PAYMENTS', 'RECORD_PO_PAYMENT', $payId, $payNo, "Paid ₹{$netPaid} for PO {$po['po_number']} via {$bank['account_name']}");
        if ($startedTx && $pdo->inTransaction()) $pdo->commit();
        return [
            'purchaseOrderId' => $po['id'],
            'purchaseNumber' => $po['po_number'],
            'poNumber' => $po['po_number'],
            'billId' => $bill['id'],
            'paymentId' => $payId,
            'paymentNumber' => $payNo,
            'amount' => $amt,
            'tdsDeducted' => $tds,
            'netPaid' => $netPaid,
            'bankAccountId' => $bank['id'],
            'bankAccountName' => $bank['account_name'],
            'paidAmount' => $nextPaid,
            'balanceAmount' => $nextBalance,
            'paymentStatus' => $nextPoPayStatus,
            'journalEntryId' => $jeId
        ];
    } catch (Exception $e) {
        if ($startedTx && $pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
}

function accGetSalesReturnsPhp($pdo) {
    ensureAccountingTablesPhp($pdo);
    $rows = $pdo->query('SELECT * FROM `solar_sales_returns` ORDER BY `return_date` DESC, `created_at` DESC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    if (empty($rows)) return [];
    $itemRows = $pdo->query('SELECT * FROM `solar_sales_return_items` ORDER BY `line_order` ASC, `id` ASC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $itemsByRet = [];
    foreach ($itemRows as $it) {
        $pkgComps = null;
        if (!empty($it['package_components_json'])) {
            $dec = json_decode($it['package_components_json'], true);
            if (is_array($dec)) $pkgComps = $dec;
        }
        $entry = [
            'id' => $it['id'],
            'productId' => $it['product_id'] ?: null,
            'packageId' => !empty($it['package_id']) ? $it['package_id'] : null,
            'isPackage' => !empty($it['is_package']),
            'description' => $it['description'],
            'hsnCode' => $it['hsn_code'] ?? '',
            'unit' => $it['unit'] ?? 'Nos',
            'baseQuantity' => isset($it['base_quantity']) && $it['base_quantity'] !== null ? accRoundQty4Php($it['base_quantity']) : accRoundQty4Php($it['quantity'] ?? 0),
            'baseUnit' => !empty($it['base_unit']) ? $it['base_unit'] : ($it['unit'] ?? 'Nos'),
            'conversionFactor' => isset($it['conversion_factor']) && $it['conversion_factor'] !== null ? (floatval($it['conversion_factor']) ?: 1) : 1,
            'originalQuantity' => accRoundQty4Php($it['original_quantity'] ?? 0),
            'quantity' => accRoundQty4Php($it['quantity'] ?? 0),
            'rate' => floatval($it['rate'] ?? 0),
            'taxableAmount' => floatval($it['taxable_amount'] ?? 0),
            'gstRate' => floatval($it['gst_rate'] ?? 0),
            'cgstAmount' => floatval($it['cgst_amount'] ?? 0),
            'sgstAmount' => floatval($it['sgst_amount'] ?? 0),
            'igstAmount' => floatval($it['igst_amount'] ?? 0),
            'taxAmount' => floatval($it['tax_amount'] ?? 0),
            'totalAmount' => floatval($it['total_amount'] ?? 0)
        ];
        if ($pkgComps !== null) {
            $entry['packageComponents'] = $pkgComps;
        }
        $itemsByRet[$it['return_id']][] = $entry;
    }
    return array_map(function ($r) use ($itemsByRet) {
        $modeRaw = strtoupper(trim((string)($r['return_mode'] ?? 'PRODUCT_ONLY')));
        $returnMode = in_array($modeRaw, ['FINANCIAL_ONLY', 'COMBINED'], true) ? $modeRaw : 'PRODUCT_ONLY';
        return [
            'id' => $r['id'],
            'returnNumber' => $r['return_number'],
            'returnDate' => accToSqlDate($r['return_date']) ?: '',
            'targetType' => ($r['target_type'] === 'VENDOR_INVOICE') ? 'VENDOR_INVOICE' : 'CUSTOMER_INVOICE',
            'returnMode' => $returnMode,
            'reasonCategory' => $r['reason_category'] ?? '',
            'invoiceId' => $r['invoice_id'],
            'invoiceNumber' => $r['invoice_number'] ?? '',
            'partyId' => $r['party_id'] ?? '',
            'partyName' => $r['party_name'],
            'projectId' => $r['project_id'] ?? '',
            'projectTitle' => $r['project_title'] ?? '',
            'reason' => $r['reason'] ?? '',
            'notes' => $r['notes'] ?? '',
            'warehouseId' => $r['warehouse_id'] ?? '',
            'warehouseName' => $r['warehouse_name'] ?? '',
            'restockInventory' => !empty($r['restock_inventory']),
            'items' => $itemsByRet[$r['id']] ?? [],
            'productSubtotal' => floatval($r['product_subtotal'] ?? ($r['subtotal'] ?? 0)),
            'productTaxAmount' => floatval($r['product_tax_amount'] ?? ($r['tax_amount'] ?? 0)),
            'productTotalAmount' => floatval($r['product_total_amount'] ?? ($r['total_amount'] ?? 0)),
            'adjustmentSubtotal' => floatval($r['adjustment_subtotal'] ?? 0),
            'adjustmentCgstAmount' => floatval($r['adjustment_cgst_amount'] ?? 0),
            'adjustmentSgstAmount' => floatval($r['adjustment_sgst_amount'] ?? 0),
            'adjustmentIgstAmount' => floatval($r['adjustment_igst_amount'] ?? 0),
            'adjustmentTaxAmount' => floatval($r['adjustment_tax_amount'] ?? 0),
            'adjustmentTotalAmount' => floatval($r['adjustment_total_amount'] ?? 0),
            'subtotal' => floatval($r['subtotal'] ?? 0),
            'cgstAmount' => floatval($r['cgst_amount'] ?? 0),
            'sgstAmount' => floatval($r['sgst_amount'] ?? 0),
            'igstAmount' => floatval($r['igst_amount'] ?? 0),
            'taxAmount' => floatval($r['tax_amount'] ?? 0),
            'totalAmount' => floatval($r['total_amount'] ?? 0),
            'settlementMode' => ($r['settlement_mode'] === 'BANK_REFUND') ? 'BANK_REFUND' : 'CREDIT_NOTE',
            'refundAmount' => floatval($r['refund_amount'] ?? 0),
            'bankAccountId' => $r['bank_account_id'] ?? '',
            'bankAccountName' => $r['bank_account_name'] ?? '',
            'creditJournalEntryId' => $r['credit_journal_entry_id'] ?? '',
            'refundJournalEntryId' => $r['refund_journal_entry_id'] ?? '',
            'status' => $r['status'] ?? 'POSTED',
            'createdBy' => $r['created_by'] ?? '',
            'createdAt' => $r['created_at'],
            'updatedAt' => $r['updated_at']
        ];
    }, $rows);
}

function accCreateSalesReturnPhp($pdo, $payload, $actor) {
    ensureAccountingTablesPhp($pdo);
    $targetType = (($payload['targetType'] ?? '') === 'VENDOR_INVOICE') ? 'VENDOR_INVOICE' : 'CUSTOMER_INVOICE';
    $rawMode = strtoupper(trim((string)($payload['returnMode'] ?? 'PRODUCT_ONLY')));
    $returnMode = in_array($rawMode, ['FINANCIAL_ONLY', 'COMBINED'], true) ? $rawMode : 'PRODUCT_ONLY';

    if ($returnMode !== 'PRODUCT_ONLY') {
        $actorRole = strtoupper(trim((string)($actor['role'] ?? '')));
        if (!in_array($actorRole, ['ADMIN', 'SUPER ADMIN', 'ACCOUNTANT', 'ACCOUNTS MANAGER'], true)) {
            throw new Exception('Only Admin or Accountant roles can issue Financial / GST Adjustment credit notes.', 403);
        }
    }

    $invoiceId = trim((string)($payload['invoiceId'] ?? ''));
    if ($invoiceId === '') throw new Exception('Source invoice is required for a sales return.', 400);
    $rawItems = is_array($payload['items'] ?? null) ? $payload['items'] : [];
    $submittedItems = array_values(array_filter($rawItems, function ($it) { return floatval($it['quantity'] ?? 0) > 0; }));
    if ($returnMode === 'PRODUCT_ONLY' && empty($submittedItems)) {
        throw new Exception('Specify return quantity greater than 0 for at least one line item.', 400);
    }

    $pdo->beginTransaction();
    try {
        $settings = accGetSettingsRowPhp($pdo);
        $returnDate = accToSqlDate($payload['returnDate'] ?? '') ?: accTodaySql();
        accAssertNotLockedPhp($pdo, $returnDate);

        $inv = null;
        $origItems = [];
        $isInterState = false;
        $partyId = ''; $partyName = ''; $projectId = ''; $projectTitle = ''; $defaultWhId = '';

        if ($targetType === 'CUSTOMER_INVOICE') {
            $s = $pdo->prepare('SELECT * FROM `solar_sales_invoices` WHERE `id` = ? FOR UPDATE');
            $s->execute([$invoiceId]);
            $inv = $s->fetch(PDO::FETCH_ASSOC);
            if (!$inv) throw new Exception('Customer sales invoice not found.', 404);
            $st = strtoupper(trim((string)($inv['payment_status'] ?? 'ISSUED')));
            if ($st === 'DRAFT' || $st === 'CANCELLED') throw new Exception("Cannot process sales return against a {$st} invoice.", 400);
            $origItems = json_decode($inv['items_json'] ?? '[]', true) ?: [];
            $isInterState = (strtoupper(trim((string)($inv['supply_type'] ?? ''))) === 'INTER_STATE') || floatval($inv['igst_amount'] ?? 0) > 0;
            $partyId = $inv['customer_id'] ?? '';
            $partyName = $inv['customer_name'] ?? 'Solar Customer';
            $projectId = $inv['project_id'] ?? '';
            $projectTitle = $inv['project_title'] ?? '';
            $defaultWhId = $inv['warehouse_id'] ?? '';
        } else {
            $s = $pdo->prepare('SELECT * FROM `solar_vendor_sales_invoices` WHERE `id` = ? FOR UPDATE');
            $s->execute([$invoiceId]);
            $inv = $s->fetch(PDO::FETCH_ASSOC);
            if (!$inv) throw new Exception('Vendor sales invoice not found.', 404);
            $st = strtoupper(trim((string)($inv['status'] ?? 'ISSUED')));
            if ($st === 'DRAFT' || $st === 'CANCELLED') throw new Exception("Cannot process sales return against a {$st} vendor sales invoice.", 400);
            $vsiStmt = $pdo->prepare('SELECT * FROM `solar_vendor_sales_invoice_items` WHERE `invoice_id` = ? ORDER BY `line_order` ASC');
            $vsiStmt->execute([$invoiceId]);
            $origItems = array_map(function ($r) {
                $pkgComps = null;
                if (!empty($r['package_components_json'])) {
                    $dec = json_decode($r['package_components_json'], true);
                    if (is_array($dec)) $pkgComps = $dec;
                }
                return [
                    'productId' => $r['product_id'] ?: null,
                    'packageId' => !empty($r['package_id']) ? $r['package_id'] : null,
                    'isPackage' => !empty($r['is_package']),
                    'baseQuantity' => isset($r['base_quantity']) && $r['base_quantity'] !== null ? floatval($r['base_quantity']) : floatval($r['quantity'] ?? 0),
                    'baseUnit' => !empty($r['base_unit']) ? $r['base_unit'] : ($r['unit'] ?? 'NOS'),
                    'conversionFactor' => isset($r['conversion_factor']) && $r['conversion_factor'] !== null ? (floatval($r['conversion_factor']) ?: 1) : 1,
                    'packageComponents' => $pkgComps,
                    'description' => $r['description'],
                    'hsnCode' => $r['hsn_code'] ?? '',
                    'unit' => $r['unit'] ?? 'NOS',
                    'quantity' => floatval($r['quantity'] ?? 0),
                    'rate' => floatval($r['rate'] ?? 0),
                    'taxableAmount' => floatval($r['taxable_amount'] ?? 0),
                    'gstRate' => floatval($r['gst_rate'] ?? 0)
                ];
            }, $vsiStmt->fetchAll(PDO::FETCH_ASSOC) ?: []);
            $isInterState = (($inv['supply_type'] ?? '') === 'INTER_STATE') || floatval($inv['igst_amount'] ?? 0) > 0;
            $partyId = $inv['vendor_id'] ?? '';
            $partyName = $inv['vendor_name'] ?? 'Vendor';
            $defaultWhId = $inv['warehouse_id'] ?? '';
        }

        $prevStmt = $pdo->prepare("SELECT sri.`product_id`, sri.`package_id`, sri.`description`, SUM(sri.`quantity`) AS prev_qty FROM `solar_sales_return_items` sri INNER JOIN `solar_sales_returns` sr ON sr.`id` = sri.`return_id` WHERE sr.`target_type` = ? AND sr.`invoice_id` = ? AND sr.`status` = 'POSTED' GROUP BY sri.`product_id`, sri.`package_id`, sri.`description`");
        $prevStmt->execute([$targetType, $invoiceId]);
        $prevByKey = [];
        foreach ($prevStmt->fetchAll(PDO::FETCH_ASSOC) ?: [] as $r) {
            if (!empty($r['package_id'])) {
                $k = 'pkg:' . $r['package_id'];
            } elseif (!empty($r['product_id'])) {
                $k = 'pid:' . $r['product_id'];
            } else {
                $k = 'desc:' . strtolower(trim((string)($r['description'] ?? '')));
            }
            $prevByKey[$k] = accRoundQty4Php(($prevByKey[$k] ?? 0) + floatval($r['prev_qty'] ?? 0));
        }

        $productSubtotal = 0; $productCgst = 0; $productSgst = 0; $productIgst = 0;
        $computedLines = [];
        if ($returnMode !== 'FINANCIAL_ONLY') {
            foreach ($submittedItems as $subItem) {
                $reqPid = trim((string)($subItem['productId'] ?? ''));
                $reqPkgId = trim((string)($subItem['packageId'] ?? ''));
                $reqDesc = trim((string)($subItem['description'] ?? ''));
                $qty = accRoundQty4Php($subItem['quantity'] ?? 0);
                if (!is_finite($qty) || $qty <= 0) continue;

                $match = null;
                foreach ($origItems as $oi) {
                    $oiPid = trim((string)($oi['productId'] ?? ''));
                    $oiPkgId = trim((string)($oi['packageId'] ?? ''));
                    $oiDesc = trim((string)($oi['description'] ?? ($oi['productName'] ?? ($oi['name'] ?? ''))));
                    if (($reqPkgId !== '' && $oiPkgId === $reqPkgId) || ($reqPid !== '' && $oiPid === $reqPid) || ($reqDesc !== '' && strcasecmp($oiDesc, $reqDesc) === 0)) {
                        $match = $oi;
                        break;
                    }
                }
                if (!$match) throw new Exception("Return item \"" . ($reqDesc ?: ($reqPkgId ?: $reqPid)) . "\" does not match any line item on invoice {$inv['invoice_number']}.", 400);

                $origQty = accRoundQty4Php($match['quantity'] ?? 0);
                $effPkgId = trim((string)($match['packageId'] ?? $reqPkgId));
                $effPid = trim((string)($match['productId'] ?? $reqPid));
                $matchDesc = trim((string)($match['description'] ?? ($match['productName'] ?? ($match['name'] ?? $reqDesc))));
                if ($effPkgId !== '') {
                    $itemKey = 'pkg:' . $effPkgId;
                } elseif ($effPid !== '') {
                    $itemKey = 'pid:' . $effPid;
                } else {
                    $itemKey = 'desc:' . strtolower($matchDesc);
                }
                $prevQty = $prevByKey[$itemKey] ?? 0;
                $maxRem = accRoundQty4Php(max(0, $origQty - $prevQty));
                if ($qty > $maxRem + 0.0001) {
                    throw new Exception("Return quantity ({$qty}) for \"{$matchDesc}\" exceeds remaining returnable quantity ({$maxRem}).", 400);
                }
                $prevByKey[$itemKey] = accRoundQty4Php($prevQty + $qty);

                $origRate = floatval($match['rate'] ?? ($match['unitPrice'] ?? 0));
                $origTaxable = floatval($match['taxableAmount'] ?? ($match['total'] ?? ($origQty * $origRate)));
                $effUnitRate = $origQty > 0 ? ($origTaxable / $origQty) : $origRate;
                $lineTaxable = accRound2($qty * $effUnitRate);
                $fallbackGst = floatval($inv['subtotal'] ?? 0) > 0 ? accRound2((floatval($inv['tax_amount'] ?? ($inv['gst_amount'] ?? 0)) / floatval($inv['subtotal'])) * 100) : 0;
                $gstRate = floatval($match['gstRate'] ?? ($match['taxRatePercent'] ?? $fallbackGst));
                $lineTax = accRound2(($lineTaxable * $gstRate) / 100);
                $lineIgst = $isInterState ? $lineTax : 0;
                $lineCgst = $isInterState ? 0 : accRound2($lineTax / 2);
                $lineSgst = $isInterState ? 0 : accRound2($lineTax - $lineCgst);
                $lineTotal = accRound2($lineTaxable + $lineTax);

                $productSubtotal = accRound2($productSubtotal + $lineTaxable);
                $productCgst = accRound2($productCgst + $lineCgst);
                $productSgst = accRound2($productSgst + $lineSgst);
                $productIgst = accRound2($productIgst + $lineIgst);

                $isPkg = !empty($match['isPackage']) || $effPkgId !== '';
                $convFactor = $isPkg ? 1.0 : (floatval($match['conversionFactor'] ?? ($subItem['conversionFactor'] ?? 1)) ?: 1.0);
                $baseQuantity = $isPkg ? $qty : accRoundQty4Php($qty * $convFactor);
                $baseUnit = (string)($match['baseUnit'] ?? ($subItem['baseUnit'] ?? ($match['unit'] ?? 'Nos')));
                $pkgComps = is_array($match['packageComponents'] ?? null)
                    ? $match['packageComponents']
                    : (is_array($subItem['packageComponents'] ?? null) ? $subItem['packageComponents'] : null);

                $computedLines[] = [
                    'productId' => $effPid ?: null,
                    'packageId' => $effPkgId ?: null,
                    'isPackage' => $isPkg,
                    'baseQuantity' => $baseQuantity,
                    'baseUnit' => $baseUnit,
                    'conversionFactor' => $convFactor,
                    'packageComponents' => $pkgComps,
                    'description' => $matchDesc,
                    'hsnCode' => (string)($match['hsnCode'] ?? ''),
                    'unit' => (string)($match['unit'] ?? 'Nos'),
                    'originalQuantity' => $origQty,
                    'quantity' => $qty,
                    'rate' => accRound2($effUnitRate),
                    'taxableAmount' => $lineTaxable,
                    'gstRate' => $gstRate,
                    'cgstAmount' => $lineCgst,
                    'sgstAmount' => $lineSgst,
                    'igstAmount' => $lineIgst,
                    'taxAmount' => $lineTax,
                    'totalAmount' => $lineTotal
                ];
            }
        }

        $isFinancialMode = ($returnMode === 'FINANCIAL_ONLY' || $returnMode === 'COMBINED');
        $adjustmentSubtotal = $isFinancialMode ? accRound2(max(0, floatval($payload['adjustmentSubtotal'] ?? 0))) : 0.0;
        $adjustmentCgst = 0.0; $adjustmentSgst = 0.0; $adjustmentIgst = 0.0;

        if ($isFinancialMode) {
            $hasSplit = array_key_exists('adjustmentCgstAmount', $payload)
                || array_key_exists('adjustmentSgstAmount', $payload)
                || array_key_exists('adjustmentIgstAmount', $payload);
            if ($hasSplit) {
                $adjustmentCgst = accRound2(max(0, floatval($payload['adjustmentCgstAmount'] ?? 0)));
                $adjustmentSgst = accRound2(max(0, floatval($payload['adjustmentSgstAmount'] ?? 0)));
                $adjustmentIgst = accRound2(max(0, floatval($payload['adjustmentIgstAmount'] ?? 0)));
                if ($isInterState && ($adjustmentCgst > 0.01 || $adjustmentSgst > 0.01)) {
                    throw new Exception('Inter-state invoice financial adjustments must use IGST only (CGST/SGST must be 0).', 400);
                }
                if (!$isInterState && $adjustmentIgst > 0.01) {
                    throw new Exception('Intra-state invoice financial adjustments must use CGST + SGST only (IGST must be 0).', 400);
                }
            } elseif (floatval($payload['adjustmentTaxAmount'] ?? 0) > 0) {
                $t = accRound2($payload['adjustmentTaxAmount']);
                if ($isInterState) {
                    $adjustmentIgst = $t;
                } else {
                    $adjustmentCgst = accRound2($t / 2);
                    $adjustmentSgst = accRound2($t - $adjustmentCgst);
                }
            } elseif (floatval($payload['adjustmentGstRate'] ?? 0) > 0 && $adjustmentSubtotal > 0) {
                $t = accRound2(($adjustmentSubtotal * floatval($payload['adjustmentGstRate'])) / 100);
                if ($isInterState) {
                    $adjustmentIgst = $t;
                } else {
                    $adjustmentCgst = accRound2($t / 2);
                    $adjustmentSgst = accRound2($t - $adjustmentCgst);
                }
            }
        }

        $adjustmentTaxAmount = accRound2($adjustmentCgst + $adjustmentSgst + $adjustmentIgst);
        $adjustmentTotalAmount = accRound2($adjustmentSubtotal + $adjustmentTaxAmount);

        if ($returnMode === 'PRODUCT_ONLY' && empty($computedLines)) {
            throw new Exception('No valid returnable line items found.', 400);
        }
        if ($returnMode === 'FINANCIAL_ONLY' && $adjustmentTotalAmount <= 0) {
            throw new Exception('Financial / GST adjustment total must be greater than zero.', 400);
        }
        if ($returnMode === 'COMBINED' && empty($computedLines) && $adjustmentTotalAmount <= 0) {
            throw new Exception('Specify returned products or a financial/GST adjustment greater than zero.', 400);
        }

        $productTaxAmount = accRound2($productCgst + $productSgst + $productIgst);
        $productTotalAmount = accRound2($productSubtotal + $productTaxAmount);

        $subtotal = accRound2($productSubtotal + $adjustmentSubtotal);
        $cgstTotal = accRound2($productCgst + $adjustmentCgst);
        $sgstTotal = accRound2($productSgst + $adjustmentSgst);
        $igstTotal = accRound2($productIgst + $adjustmentIgst);
        $taxAmount = accRound2($cgstTotal + $sgstTotal + $igstTotal);
        $totalAmount = accRound2($subtotal + $taxAmount);

        $invTotal = accRound2($inv['total_amount'] ?? 0);
        $invPaid = accRound2($inv['paid_amount'] ?? 0);
        $invReturned = accRound2($inv['returned_amount'] ?? 0);
        $invRefunded = accRound2($inv['refunded_amount'] ?? 0);
        $remRetVal = accRound2(max(0, $invTotal - $invReturned));
        if ($totalAmount > $remRetVal + 0.05) {
            throw new Exception("Return / Adjustment total (₹" . number_format($totalAmount, 2, '.', '') . ") exceeds remaining non-returned invoice value (₹" . number_format($remRetVal, 2, '.', '') . ").", 400);
        }

        $settlementMode = (($payload['settlementMode'] ?? '') === 'BANK_REFUND') ? 'BANK_REFUND' : 'CREDIT_NOTE';
        $refundAmount = $settlementMode === 'BANK_REFUND' ? accRound2($payload['refundAmount'] ?? $totalAmount) : 0;
        $netPaidSoFar = accRound2(max(0, $invPaid - $invRefunded));

        $bank = null; $bankCoaId = '';
        if ($settlementMode === 'BANK_REFUND') {
            if ($netPaidSoFar <= 0) throw new Exception('Cannot issue a Cash/Bank refund because no net payment has been received on this invoice. Use Credit Note adjustment instead.', 400);
            if (!is_finite($refundAmount) || $refundAmount <= 0) throw new Exception('Refund amount must be greater than zero for Bank Refund settlement.', 400);
            if ($refundAmount > $totalAmount + 0.01) throw new Exception("Refund amount cannot exceed Credit Note total.", 400);
            if ($refundAmount > $netPaidSoFar + 0.01) throw new Exception("Refund amount exceeds net paid amount available for refund.", 400);
            $resolved = accResolveBankAccountTxPhp($pdo, $payload['bankAccountId'] ?? '', $settings);
            $bank = $resolved['bank'];
            $bankCoaId = $resolved['coaId'];
        }

        if ($targetType === 'CUSTOMER_INVOICE') {
            accEnsureSalesInvoiceJournalTxPhp($pdo, $inv, $settings, $actor);
        } else {
            accEnsureVendorSalesInvoiceJournalTxPhp($pdo, $inv, $settings, $actor);
        }

        $id = 'sr-' . round(microtime(true) * 1000) . '-' . accRandHex(3);
        $returnNumber = trim((string)($payload['returnNumber'] ?? ('CN-' . substr($returnDate, 0, 4) . '-' . accRandDigits(4))));
        $restockInventory = ($returnMode === 'FINANCIAL_ONLY') ? false : (!isset($payload['restockInventory']) || (bool)$payload['restockInventory']);
        $warehouseId = trim((string)($payload['warehouseId'] ?? $defaultWhId));
        $warehouseName = trim((string)($payload['warehouseName'] ?? ''));
        $reasonCategory = trim((string)($payload['reasonCategory'] ?? ''));
        $actorName = trim((string)($actor['name'] ?? ($actor['email'] ?? 'Admin'))) ?: 'Admin';
        $pType = $targetType === 'VENDOR_INVOICE' ? 'VENDOR' : 'CUSTOMER';
        $revAccId = $targetType === 'VENDOR_INVOICE' ? 'acc-4030' : ($settings['default_sales_account_id'] ?? 'acc-4010');

        $cnLines = [];
        if ($subtotal > 0) {
            $descPrefix = ($returnMode === 'FINANCIAL_ONLY') ? 'Credit Note Adjustment' : 'Sales Return';
            $cnLines[] = ['accountId' => $revAccId, 'description' => "{$descPrefix} {$returnNumber} against {$inv['invoice_number']}", 'projectId' => $projectId, 'projectTitle' => $projectTitle, 'partyType' => $pType, 'partyId' => $partyId, 'partyName' => $partyName, 'debit' => $subtotal, 'credit' => 0];
        }
        if ($taxAmount > 0) {
            $cnLines[] = ['accountId' => $settings['default_output_gst_account_id'] ?? 'acc-2100', 'description' => "Output GST Reversal - {$returnNumber}", 'projectId' => $projectId, 'projectTitle' => $projectTitle, 'partyType' => $pType, 'partyId' => $partyId, 'partyName' => $partyName, 'debit' => $taxAmount, 'credit' => 0];
        }
        $cnLines[] = ['accountId' => $settings['default_ar_account_id'] ?? 'acc-1100', 'description' => "Credit Note {$returnNumber} - {$partyName}", 'projectId' => $projectId, 'projectTitle' => $projectTitle, 'partyType' => $pType, 'partyId' => $partyId, 'partyName' => $partyName, 'debit' => 0, 'credit' => $totalAmount];

        $narPrefix = ($returnMode === 'FINANCIAL_ONLY') ? 'GST/Price Credit Note' : 'Sales Return';
        $creditJournalEntryId = accInsertJournalTxPhp($pdo, [
            'entryDate' => $returnDate,
            'referenceType' => 'SALES_RETURN',
            'referenceId' => $id,
            'referenceNumber' => $returnNumber,
            'narration' => "{$narPrefix} {$returnNumber} against {$inv['invoice_number']} ({$partyName})",
            'status' => 'POSTED',
            'lines' => $cnLines
        ], $actor);

        $refundJournalEntryId = '';
        if ($settlementMode === 'BANK_REFUND' && $bank && $refundAmount > 0) {
            $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?')
                ->execute([$refundAmount, $bank['id']]);
            $refundJournalEntryId = accInsertJournalTxPhp($pdo, [
                'entryDate' => $returnDate,
                'referenceType' => 'SALES_RETURN_REFUND',
                'referenceId' => $id,
                'referenceNumber' => $returnNumber,
                'narration' => "Sales Return Refund {$returnNumber} to {$partyName} via {$bank['account_name']}",
                'status' => 'POSTED',
                'lines' => [
                    ['accountId' => $settings['default_ar_account_id'] ?? 'acc-1100', 'description' => "Customer Refund {$returnNumber} - {$partyName}", 'projectId' => $projectId, 'projectTitle' => $projectTitle, 'partyType' => $pType, 'partyId' => $partyId, 'partyName' => $partyName, 'debit' => $refundAmount, 'credit' => 0],
                    ['accountId' => $bankCoaId, 'description' => "Refund paid via {$bank['account_name']}", 'projectId' => $projectId, 'projectTitle' => $projectTitle, 'partyType' => $pType, 'partyId' => $partyId, 'partyName' => $partyName, 'bankAccountId' => $bank['id'], 'debit' => 0, 'credit' => $refundAmount]
                ]
            ], $actor);
        }

        $pdo->prepare("INSERT INTO `solar_sales_returns`
            (`id`,`return_number`,`return_date`,`target_type`,`return_mode`,`reason_category`,`invoice_id`,`invoice_number`,`party_id`,`party_name`,`project_id`,`project_title`,`reason`,`notes`,`warehouse_id`,`warehouse_name`,`restock_inventory`,`product_subtotal`,`product_tax_amount`,`product_total_amount`,`adjustment_subtotal`,`adjustment_cgst_amount`,`adjustment_sgst_amount`,`adjustment_igst_amount`,`adjustment_tax_amount`,`adjustment_total_amount`,`subtotal`,`cgst_amount`,`sgst_amount`,`igst_amount`,`tax_amount`,`total_amount`,`settlement_mode`,`refund_amount`,`bank_account_id`,`bank_account_name`,`credit_journal_entry_id`,`refund_journal_entry_id`,`status`,`created_by`)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'POSTED',?)")
            ->execute([
                $id, $returnNumber, $returnDate, $targetType, $returnMode, $reasonCategory, $inv['id'], $inv['invoice_number'], $partyId, $partyName,
                $projectId, $projectTitle, trim((string)($payload['reason'] ?? '')), trim((string)($payload['notes'] ?? '')),
                $warehouseId, $warehouseName, $restockInventory ? 1 : 0,
                $productSubtotal, $productTaxAmount, $productTotalAmount,
                $adjustmentSubtotal, $adjustmentCgst, $adjustmentSgst, $adjustmentIgst, $adjustmentTaxAmount, $adjustmentTotalAmount,
                $subtotal, $cgstTotal, $sgstTotal, $igstTotal, $taxAmount, $totalAmount,
                $settlementMode, $refundAmount, $bank['id'] ?? '', $bank['account_name'] ?? '', $creditJournalEntryId, $refundJournalEntryId, $actorName
            ]);

        $iStmt = $pdo->prepare("INSERT INTO `solar_sales_return_items` (`id`,`return_id`,`line_order`,`product_id`,`package_id`,`is_package`,`description`,`hsn_code`,`unit`,`base_quantity`,`base_unit`,`conversion_factor`,`package_components_json`,`original_quantity`,`quantity`,`rate`,`taxable_amount`,`gst_rate`,`cgst_amount`,`sgst_amount`,`igst_amount`,`tax_amount`,`total_amount`) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
        foreach ($computedLines as $idx => $li) {
            $pkgCompsJson = (is_array($li['packageComponents']) && !empty($li['packageComponents']))
                ? json_encode($li['packageComponents'])
                : null;
            $iStmt->execute([
                "sri-{$id}-{$idx}", $id, $idx, $li['productId'], $li['packageId'], $li['isPackage'] ? 1 : 0,
                $li['description'], $li['hsnCode'], $li['unit'], $li['baseQuantity'], $li['baseUnit'], $li['conversionFactor'], $pkgCompsJson,
                $li['originalQuantity'], $li['quantity'], $li['rate'], $li['taxableAmount'], $li['gstRate'],
                $li['cgstAmount'], $li['sgstAmount'], $li['igstAmount'], $li['taxAmount'], $li['totalAmount']
            ]);
            if ($restockInventory) {
                if (!empty($li['isPackage']) && is_array($li['packageComponents']) && !empty($li['packageComponents'])) {
                    foreach ($li['packageComponents'] as $comp) {
                        $cid = trim((string)($comp['productId'] ?? ''));
                        if ($cid === '') continue;
                        $compBase = accRoundQty4Php(floatval($comp['baseQuantity'] ?? ($comp['quantity'] ?? 0)) * floatval($li['quantity']));
                        accAdjustProductStockTxPhp($pdo, [
                            'productId' => $cid,
                            'deltaQty' => $compBase,
                            'warehouseId' => $warehouseId,
                            'warehouseName' => $warehouseName,
                            'movementType' => 'SALES_RETURN',
                            'referenceNumber' => $returnNumber,
                            'referenceId' => $id,
                            'notes' => "Package \"{$li['description']}\" returned ({$returnNumber}) against {$inv['invoice_number']}",
                            'actorName' => $actorName,
                            'unit' => (string)($comp['baseUnit'] ?? ($comp['unit'] ?? 'NOS')),
                            'enteredQuantity' => accRoundQty4Php(floatval($comp['quantity'] ?? 0) * floatval($li['quantity'])),
                            'enteredUnit' => (string)($comp['unit'] ?? ($comp['baseUnit'] ?? 'NOS')),
                            'conversionFactor' => floatval($comp['conversionFactor'] ?? 1) ?: 1,
                            'packageId' => $li['packageId'] ?? '',
                            'packageName' => $li['description']
                        ]);
                    }
                } elseif (!empty($li['productId'])) {
                    $deltaBase = accRoundQty4Php(floatval($li['quantity']) * (floatval($li['conversionFactor'] ?? 1) ?: 1));
                    accAdjustProductStockTxPhp($pdo, [
                        'productId' => $li['productId'],
                        'deltaQty' => $deltaBase,
                        'warehouseId' => $warehouseId,
                        'warehouseName' => $warehouseName,
                        'movementType' => 'SALES_RETURN',
                        'referenceNumber' => $returnNumber,
                        'referenceId' => $id,
                        'notes' => "Sales Return {$returnNumber} against {$inv['invoice_number']}",
                        'actorName' => $actorName,
                        'unit' => $li['baseUnit'] ?: $li['unit'],
                        'enteredQuantity' => $li['quantity'],
                        'enteredUnit' => $li['unit'],
                        'conversionFactor' => $li['conversionFactor'] ?: 1
                    ]);
                }
            }
        }

        $nextReturned = accRound2($invReturned + $totalAmount);
        $nextRefunded = accRound2($invRefunded + $refundAmount);
        $nextNetPaid = accRound2(max(0, $invPaid - $nextRefunded));
        $nextBalance = accRound2(max(0, $invTotal - $nextReturned - $nextNetPaid));
        if ($targetType === 'CUSTOMER_INVOICE') {
            $nextStatus = $nextBalance <= 0.01 ? 'PAID' : ($nextNetPaid > 0.01 ? 'PARTIAL' : 'ISSUED');
            $pdo->prepare('UPDATE `solar_sales_invoices` SET `returned_amount`=?,`refunded_amount`=?,`balance_amount`=?,`payment_status`=? WHERE `id`=?')
                ->execute([$nextReturned, $nextRefunded, $nextBalance, $nextStatus, $inv['id']]);
            if ($projectId !== '') {
                try { $pdo->prepare('UPDATE `solar_projects` SET `received_inflow` = NULL WHERE `id` = ?')->execute([$projectId]); } catch (Exception $e) {}
            }
        } else {
            $dueDate = accToSqlDate($inv['due_date'] ?? null) ?: '';
            $today = accTodaySql();
            $nextStatus = ($nextBalance <= 0.01 && $invTotal > 0) ? 'PAID' : ($nextNetPaid > 0.01 ? 'PARTIALLY_PAID' : ($dueDate && $dueDate < $today ? 'OVERDUE' : 'ISSUED'));
            $pdo->prepare('UPDATE `solar_vendor_sales_invoices` SET `returned_amount`=?,`refunded_amount`=?,`balance_amount`=?,`status`=? WHERE `id`=?')
                ->execute([$nextReturned, $nextRefunded, $nextBalance, $nextStatus, $inv['id']]);
        }

        accLogAuditPhp($pdo, $actor, 'SALES_RETURNS', 'CREATE_SALES_RETURN', $id, $returnNumber, "Recorded {$returnMode} Credit Note {$returnNumber} (₹{$totalAmount}) against {$inv['invoice_number']}");
        $pdo->commit();
        return ['id' => $id, 'returnNumber' => $returnNumber, 'returnMode' => $returnMode, 'totalAmount' => $totalAmount, 'refundAmount' => $refundAmount, 'creditJournalEntryId' => $creditJournalEntryId, 'refundJournalEntryId' => $refundJournalEntryId];
    } catch (Exception $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
}

function accDeleteSalesReturnPhp($pdo, $id, $actor) {
    ensureAccountingTablesPhp($pdo);
    $pdo->beginTransaction();
    try {
        $s = $pdo->prepare('SELECT * FROM `solar_sales_returns` WHERE `id` = ? FOR UPDATE');
        $s->execute([$id]);
        $sr = $s->fetch(PDO::FETCH_ASSOC);
        if (!$sr) throw new Exception('Sales return not found.', 404);
        accAssertNotLockedPhp($pdo, accToSqlDate($sr['return_date'] ?? '') ?: accTodaySql());

        $is = $pdo->prepare('SELECT * FROM `solar_sales_return_items` WHERE `return_id` = ?');
        $is->execute([$id]);
        $items = $is->fetchAll(PDO::FETCH_ASSOC) ?: [];
        $actorName = trim((string)($actor['name'] ?? ($actor['email'] ?? 'Admin'))) ?: 'Admin';
        $srMode = strtoupper(trim((string)($sr['return_mode'] ?? 'PRODUCT_ONLY')));

        if (!empty($sr['restock_inventory']) && $srMode !== 'FINANCIAL_ONLY') {
            foreach ($items as $li) {
                $pkgComps = [];
                if (!empty($li['package_components_json'])) {
                    $dec = json_decode($li['package_components_json'], true);
                    if (is_array($dec)) $pkgComps = $dec;
                }
                if (!empty($li['is_package']) && !empty($pkgComps)) {
                    foreach ($pkgComps as $comp) {
                        $cid = trim((string)($comp['productId'] ?? ''));
                        if ($cid === '') continue;
                        $deltaBase = accRoundQty4Php(floatval($comp['baseQuantity'] ?? ($comp['quantity'] ?? 0)) * floatval($li['quantity'] ?? 0));
                        accAdjustProductStockTxPhp($pdo, [
                            'productId' => $cid,
                            'deltaQty' => -$deltaBase,
                            'warehouseId' => $sr['warehouse_id'] ?? '',
                            'warehouseName' => $sr['warehouse_name'] ?? '',
                            'movementType' => 'SALES_RETURN',
                            'referenceNumber' => 'REV-' . $sr['return_number'],
                            'referenceId' => $id . '-REV',
                            'notes' => "Reversed Package Return {$sr['return_number']}",
                            'actorName' => $actorName
                        ]);
                    }
                } elseif (!empty($li['product_id'])) {
                    $factor = floatval($li['conversion_factor'] ?? 1) ?: 1;
                    $deltaBase = accRoundQty4Php(floatval($li['quantity'] ?? 0) * $factor);
                    accAdjustProductStockTxPhp($pdo, [
                        'productId' => $li['product_id'],
                        'deltaQty' => -$deltaBase,
                        'warehouseId' => $sr['warehouse_id'] ?? '',
                        'warehouseName' => $sr['warehouse_name'] ?? '',
                        'movementType' => 'SALES_RETURN',
                        'referenceNumber' => 'REV-' . $sr['return_number'],
                        'referenceId' => $id . '-REV',
                        'notes' => "Reversed Sales Return {$sr['return_number']}",
                        'actorName' => $actorName
                    ]);
                }
            }
            $pdo->prepare('DELETE FROM `solar_stock_movements` WHERE `reference_id` IN (?, ?)')->execute([$id, $id . '-REV']);
        }

        if (!empty($sr['bank_account_id']) && floatval($sr['refund_amount'] ?? 0) > 0) {
            $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?')
                ->execute([accRound2($sr['refund_amount']), $sr['bank_account_id']]);
        }

        $retAmt = accRound2($sr['total_amount'] ?? 0);
        $refAmt = accRound2($sr['refund_amount'] ?? 0);

        if ($sr['target_type'] === 'VENDOR_INVOICE') {
            $iv = $pdo->prepare('SELECT * FROM `solar_vendor_sales_invoices` WHERE `id` = ? FOR UPDATE');
            $iv->execute([$sr['invoice_id']]);
            $inv = $iv->fetch(PDO::FETCH_ASSOC);
            if ($inv) {
                $total = accRound2($inv['total_amount'] ?? 0);
                $paid = accRound2($inv['paid_amount'] ?? 0);
                $nextRet = accRound2(max(0, floatval($inv['returned_amount'] ?? 0) - $retAmt));
                $nextRef = accRound2(max(0, floatval($inv['refunded_amount'] ?? 0) - $refAmt));
                $nextNetPaid = accRound2(max(0, $paid - $nextRef));
                $nextBal = accRound2(max(0, $total - $nextRet - $nextNetPaid));
                $dueDate = accToSqlDate($inv['due_date'] ?? null) ?: '';
                $today = accTodaySql();
                $nextSt = ($nextBal <= 0.01 && $total > 0) ? 'PAID' : ($nextNetPaid > 0.01 ? 'PARTIALLY_PAID' : ($dueDate && $dueDate < $today ? 'OVERDUE' : 'ISSUED'));
                $pdo->prepare('UPDATE `solar_vendor_sales_invoices` SET `returned_amount`=?,`refunded_amount`=?,`balance_amount`=?,`status`=? WHERE `id`=?')
                    ->execute([$nextRet, $nextRef, $nextBal, $nextSt, $inv['id']]);
            }
        } else {
            $iv = $pdo->prepare('SELECT * FROM `solar_sales_invoices` WHERE `id` = ? FOR UPDATE');
            $iv->execute([$sr['invoice_id']]);
            $inv = $iv->fetch(PDO::FETCH_ASSOC);
            if ($inv) {
                $total = accRound2($inv['total_amount'] ?? 0);
                $paid = accRound2($inv['paid_amount'] ?? 0);
                $nextRet = accRound2(max(0, floatval($inv['returned_amount'] ?? 0) - $retAmt));
                $nextRef = accRound2(max(0, floatval($inv['refunded_amount'] ?? 0) - $refAmt));
                $nextNetPaid = accRound2(max(0, $paid - $nextRef));
                $nextBal = accRound2(max(0, $total - $nextRet - $nextNetPaid));
                $nextSt = $nextBal <= 0.01 ? 'PAID' : ($nextNetPaid > 0.01 ? 'PARTIAL' : 'ISSUED');
                $pdo->prepare('UPDATE `solar_sales_invoices` SET `returned_amount`=?,`refunded_amount`=?,`balance_amount`=?,`payment_status`=? WHERE `id`=?')
                    ->execute([$nextRet, $nextRef, $nextBal, $nextSt, $inv['id']]);
            }
        }

        $jeIds = array_values(array_filter([$sr['credit_journal_entry_id'] ?? '', $sr['refund_journal_entry_id'] ?? '']));
        if (!empty($jeIds)) {
            $ph = implode(',', array_fill(0, count($jeIds), '?'));
            $pdo->prepare("DELETE FROM `solar_acc_journal_entries` WHERE `id` IN ({$ph})")->execute($jeIds);
            accRecalcBalancesPhp($pdo);
        }

        $pdo->prepare('DELETE FROM `solar_sales_returns` WHERE `id` = ?')->execute([$id]);
        accLogAuditPhp($pdo, $actor, 'SALES_RETURNS', 'DELETE_SALES_RETURN', $id, $sr['return_number'], "Deleted & reversed Sales Return {$sr['return_number']}");
        $pdo->commit();
    } catch (Exception $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
}

function accGetPurchaseReturnsPhp($pdo) {
    ensureAccountingTablesPhp($pdo);
    $rows = $pdo->query('SELECT * FROM `solar_purchase_returns` ORDER BY `return_date` DESC, `created_at` DESC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    if (empty($rows)) return [];
    $itemRows = $pdo->query('SELECT * FROM `solar_purchase_return_items` ORDER BY `line_order` ASC, `id` ASC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $itemsByRet = [];
    foreach ($itemRows as $it) {
        $itemsByRet[$it['return_id']][] = [
            'id' => $it['id'],
            'productId' => $it['product_id'] ?: null,
            'description' => $it['description'],
            'hsnCode' => $it['hsn_code'] ?? '',
            'unit' => $it['unit'] ?? 'Nos',
            'originalQuantity' => floatval($it['original_quantity'] ?? 0),
            'quantity' => floatval($it['quantity'] ?? 0),
            'rate' => floatval($it['rate'] ?? 0),
            'taxableAmount' => floatval($it['taxable_amount'] ?? 0),
            'gstRate' => floatval($it['gst_rate'] ?? 0),
            'cgstAmount' => floatval($it['cgst_amount'] ?? 0),
            'sgstAmount' => floatval($it['sgst_amount'] ?? 0),
            'igstAmount' => floatval($it['igst_amount'] ?? 0),
            'taxAmount' => floatval($it['tax_amount'] ?? 0),
            'totalAmount' => floatval($it['total_amount'] ?? 0)
        ];
    }
    return array_map(function ($r) use ($itemsByRet) {
        return [
            'id' => $r['id'],
            'returnNumber' => $r['return_number'],
            'returnDate' => accToSqlDate($r['return_date']) ?: '',
            'purchaseOrderId' => $r['purchase_order_id'],
            'poNumber' => $r['po_number'] ?? '',
            'vendorBillId' => $r['vendor_bill_id'] ?? '',
            'vendorId' => $r['vendor_id'] ?? '',
            'vendorName' => $r['vendor_name'],
            'projectId' => $r['project_id'] ?? '',
            'projectTitle' => $r['project_title'] ?? '',
            'reason' => $r['reason'] ?? '',
            'notes' => $r['notes'] ?? '',
            'warehouseId' => $r['warehouse_id'] ?? '',
            'warehouseName' => $r['warehouse_name'] ?? '',
            'deductInventory' => !empty($r['deduct_inventory']),
            'items' => $itemsByRet[$r['id']] ?? [],
            'subtotal' => floatval($r['subtotal'] ?? 0),
            'cgstAmount' => floatval($r['cgst_amount'] ?? 0),
            'sgstAmount' => floatval($r['sgst_amount'] ?? 0),
            'igstAmount' => floatval($r['igst_amount'] ?? 0),
            'taxAmount' => floatval($r['tax_amount'] ?? 0),
            'totalAmount' => floatval($r['total_amount'] ?? 0),
            'settlementMode' => ($r['settlement_mode'] === 'VENDOR_REFUND') ? 'VENDOR_REFUND' : 'DEBIT_NOTE',
            'refundAmount' => floatval($r['refund_amount'] ?? 0),
            'bankAccountId' => $r['bank_account_id'] ?? '',
            'bankAccountName' => $r['bank_account_name'] ?? '',
            'debitJournalEntryId' => $r['debit_journal_entry_id'] ?? '',
            'refundJournalEntryId' => $r['refund_journal_entry_id'] ?? '',
            'status' => $r['status'] ?? 'POSTED',
            'createdBy' => $r['created_by'] ?? '',
            'createdAt' => $r['created_at'],
            'updatedAt' => $r['updated_at']
        ];
    }, $rows);
}

function accCreatePurchaseReturnPhp($pdo, $payload, $actor) {
    ensureAccountingTablesPhp($pdo);
    $poId = trim((string)($payload['purchaseOrderId'] ?? ''));
    if ($poId === '') throw new Exception('Source Purchase Order is required.', 400);
    $rawItems = is_array($payload['items'] ?? null) ? $payload['items'] : [];
    $submittedItems = array_values(array_filter($rawItems, function ($it) { return floatval($it['quantity'] ?? 0) > 0; }));
    if (empty($submittedItems)) throw new Exception('Specify return quantity greater than 0 for at least one line item.', 400);

    $pdo->beginTransaction();
    try {
        $settings = accGetSettingsRowPhp($pdo);
        $returnDate = accToSqlDate($payload['returnDate'] ?? '') ?: accTodaySql();
        accAssertNotLockedPhp($pdo, $returnDate);

        $ps = $pdo->prepare('SELECT * FROM `solar_purchase_orders` WHERE `id` = ? FOR UPDATE');
        $ps->execute([$poId]);
        $po = $ps->fetch(PDO::FETCH_ASSOC);
        if (!$po) throw new Exception('Purchase order not found.', 404);
        $poSt = strtoupper(trim((string)($po['status'] ?? 'ISSUED')));
        if ($poSt === 'CANCELLED' || $poSt === 'DRAFT') throw new Exception("Cannot record purchase return against a {$poSt} purchase order.", 400);

        $origItems = json_decode($po['items_json'] ?? '[]', true) ?: [];
        $anyReceived = false;
        foreach ($origItems as $oi) {
            if (floatval($oi['receivedQuantity'] ?? 0) > 0) { $anyReceived = true; break; }
        }
        $poEffGst = floatval($po['subtotal'] ?? 0) > 0 ? accRound2((floatval($po['gst_amount'] ?? 0) / floatval($po['subtotal'])) * 100) : 18;

        $prevStmt = $pdo->prepare("SELECT pri.`product_id`, pri.`description`, SUM(pri.`quantity`) AS prev_qty FROM `solar_purchase_return_items` pri INNER JOIN `solar_purchase_returns` pr ON pr.`id` = pri.`return_id` WHERE pr.`purchase_order_id` = ? AND pr.`status` = 'POSTED' GROUP BY pri.`product_id`, pri.`description`");
        $prevStmt->execute([$poId]);
        $prevByKey = [];
        foreach ($prevStmt->fetchAll(PDO::FETCH_ASSOC) ?: [] as $r) {
            $k = !empty($r['product_id']) ? ('pid:' . $r['product_id']) : ('desc:' . strtolower(trim((string)($r['description'] ?? ''))));
            $prevByKey[$k] = ($prevByKey[$k] ?? 0) + floatval($r['prev_qty'] ?? 0);
        }

        $subtotal = 0; $cgstTotal = 0; $sgstTotal = 0;
        $computedLines = [];
        foreach ($submittedItems as $subItem) {
            $reqPid = trim((string)($subItem['productId'] ?? ''));
            $reqDesc = trim((string)($subItem['description'] ?? ''));
            $qty = round(floatval($subItem['quantity'] ?? 0), 3);
            if (!is_finite($qty) || $qty <= 0) continue;

            $match = null;
            foreach ($origItems as $oi) {
                $oiPid = trim((string)($oi['productId'] ?? ''));
                $oiDesc = trim((string)($oi['productName'] ?? ($oi['description'] ?? ($oi['name'] ?? ''))));
                if (($reqPid !== '' && $oiPid === $reqPid) || ($reqDesc !== '' && strcasecmp($oiDesc, $reqDesc) === 0)) {
                    $match = $oi;
                    break;
                }
            }
            if (!$match) throw new Exception("Return item \"" . ($reqDesc ?: $reqPid) . "\" does not match any line item on PO {$po['po_number']}.", 400);

            $baseQty = $anyReceived ? floatval($match['receivedQuantity'] ?? 0) : floatval($match['orderedQuantity'] ?? ($match['quantity'] ?? 0));
            $effPid = !empty($match['productId']) ? $match['productId'] : $reqPid;
            $matchDesc = trim((string)($match['productName'] ?? ($match['description'] ?? ($match['name'] ?? $reqDesc))));
            $itemKey = $effPid !== '' ? ('pid:' . $effPid) : ('desc:' . strtolower($matchDesc));
            $prevQty = $prevByKey[$itemKey] ?? 0;
            $maxRem = round(max(0, $baseQty - $prevQty), 3);
            if ($qty > $maxRem + 0.001) {
                throw new Exception("Return quantity ({$qty}) for \"{$matchDesc}\" exceeds remaining returnable quantity ({$maxRem}).", 400);
            }
            $prevByKey[$itemKey] = $prevQty + $qty;

            $rate = accRound2($match['unitPrice'] ?? ($match['rate'] ?? 0));
            $lineTaxable = accRound2($qty * $rate);
            $gstRate = floatval($match['gstRate'] ?? ($match['taxRatePercent'] ?? $poEffGst));
            $lineTax = accRound2(($lineTaxable * $gstRate) / 100);
            $lineCgst = accRound2($lineTax / 2);
            $lineSgst = accRound2($lineTax - $lineCgst);
            $lineTotal = accRound2($lineTaxable + $lineTax);

            $subtotal = accRound2($subtotal + $lineTaxable);
            $cgstTotal = accRound2($cgstTotal + $lineCgst);
            $sgstTotal = accRound2($sgstTotal + $lineSgst);

            $computedLines[] = [
                'productId' => $effPid ?: null,
                'description' => $matchDesc,
                'hsnCode' => (string)($match['hsnCode'] ?? ''),
                'unit' => (string)($match['unit'] ?? 'Nos'),
                'originalQuantity' => $baseQty,
                'quantity' => $qty,
                'rate' => $rate,
                'taxableAmount' => $lineTaxable,
                'gstRate' => $gstRate,
                'cgstAmount' => $lineCgst,
                'sgstAmount' => $lineSgst,
                'igstAmount' => 0,
                'taxAmount' => $lineTax,
                'totalAmount' => $lineTotal
            ];
        }
        if (empty($computedLines)) throw new Exception('No valid returnable line items found.', 400);

        $taxAmount = accRound2($cgstTotal + $sgstTotal);
        $totalAmount = accRound2($subtotal + $taxAmount);

        $poTotal = accRound2($po['total_amount'] ?? 0);
        $poPaid = accRound2($po['paid_amount'] ?? 0);
        $poReturned = accRound2($po['returned_amount'] ?? 0);
        $poRefunded = accRound2($po['refunded_amount'] ?? 0);
        $remRetVal = accRound2(max(0, $poTotal - $poReturned));
        if ($totalAmount > $remRetVal + 0.05) {
            throw new Exception("Return total (₹" . number_format($totalAmount, 2, '.', '') . ") exceeds remaining non-returned PO value (₹" . number_format($remRetVal, 2, '.', '') . ").", 400);
        }

        $settlementMode = (($payload['settlementMode'] ?? '') === 'VENDOR_REFUND') ? 'VENDOR_REFUND' : 'DEBIT_NOTE';
        $refundAmount = $settlementMode === 'VENDOR_REFUND' ? accRound2($payload['refundAmount'] ?? $totalAmount) : 0;
        $netPaidSoFar = accRound2(max(0, $poPaid - $poRefunded));

        $bank = null; $bankCoaId = '';
        $requestedBankId = trim((string)($payload['bankAccountId'] ?? ''));
        if ($settlementMode === 'VENDOR_REFUND') {
            if ($netPaidSoFar <= 0) throw new Exception('Cannot record a vendor refund because no net payment has been made on this PO. Use Debit Note adjustment instead.', 400);
            if (!is_finite($refundAmount) || $refundAmount <= 0) throw new Exception('Refund amount must be greater than zero for Vendor Refund settlement.', 400);
            if ($refundAmount > $totalAmount + 0.01) throw new Exception('Refund amount cannot exceed Debit Note total.', 400);
            if ($refundAmount > $netPaidSoFar + 0.01) throw new Exception('Refund amount exceeds net paid amount available for refund.', 400);
            $resolved = accResolveBankAccountTxPhp($pdo, $requestedBankId, $settings);
            $bank = $resolved['bank'];
            $bankCoaId = $resolved['coaId'];
        } elseif ($requestedBankId !== '') {
            $bStmt = $pdo->prepare('SELECT `id`, `account_name` FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1');
            $bStmt->execute([$requestedBankId]);
            $bankRow = $bStmt->fetch(PDO::FETCH_ASSOC);
            if ($bankRow) {
                $bank = $bankRow;
            }
        }

        $bill = accEnsurePurchaseOrderBillTxPhp($pdo, $po, $settings, $actor);

        $id = 'pr-' . round(microtime(true) * 1000) . '-' . accRandHex(3);
        $returnNumber = trim((string)($payload['returnNumber'] ?? ('DN-' . substr($returnDate, 0, 4) . '-' . accRandDigits(4))));
        $deductInventory = !isset($payload['deductInventory']) || (bool)$payload['deductInventory'];
        $warehouseId = trim((string)($payload['warehouseId'] ?? ($po['warehouse_id'] ?? '')));
        $warehouseName = trim((string)($payload['warehouseName'] ?? ($po['warehouse_name'] ?? '')));
        $actorName = trim((string)($actor['name'] ?? ($actor['email'] ?? 'Admin'))) ?: 'Admin';

        if ($deductInventory) {
            foreach ($computedLines as $li) {
                if (!empty($li['productId'])) {
                    accAdjustProductStockTxPhp($pdo, [
                        'productId' => $li['productId'],
                        'deltaQty' => -$li['quantity'],
                        'warehouseId' => $warehouseId,
                        'warehouseName' => $warehouseName,
                        'movementType' => 'PURCHASE_RETURN',
                        'referenceNumber' => $returnNumber,
                        'referenceId' => $id,
                        'notes' => "Purchase Return {$returnNumber} to {$po['vendor_name']} (PO {$po['po_number']})",
                        'actorName' => $actorName
                    ]);
                }
            }
        }

        $dnLines = [
            ['accountId' => $settings['default_ap_account_id'] ?? 'acc-2010', 'description' => "Debit Note {$returnNumber} - {$po['vendor_name']} (PO {$po['po_number']})", 'projectId' => $po['project_id'] ?? '', 'projectTitle' => $po['project_title'] ?? '', 'partyType' => 'VENDOR', 'partyId' => $po['vendor_id'] ?? '', 'partyName' => $po['vendor_name'] ?? '', 'debit' => $totalAmount, 'credit' => 0],
            ['accountId' => $settings['default_cogs_account_id'] ?? 'acc-5010', 'description' => "Purchase Return {$returnNumber} - Material Credit", 'projectId' => $po['project_id'] ?? '', 'projectTitle' => $po['project_title'] ?? '', 'partyType' => 'VENDOR', 'partyId' => $po['vendor_id'] ?? '', 'partyName' => $po['vendor_name'] ?? '', 'debit' => 0, 'credit' => $subtotal]
        ];
        if ($taxAmount > 0) {
            $dnLines[] = ['accountId' => $settings['default_input_gst_account_id'] ?? 'acc-1150', 'description' => "Input GST ITC Reversal - {$returnNumber}", 'projectId' => $po['project_id'] ?? '', 'projectTitle' => $po['project_title'] ?? '', 'partyType' => 'VENDOR', 'partyId' => $po['vendor_id'] ?? '', 'partyName' => $po['vendor_name'] ?? '', 'debit' => 0, 'credit' => $taxAmount];
        }

        $debitJournalEntryId = accInsertJournalTxPhp($pdo, [
            'entryDate' => $returnDate,
            'referenceType' => 'PURCHASE_RETURN',
            'referenceId' => $id,
            'referenceNumber' => $returnNumber,
            'narration' => "Purchase Return {$returnNumber} against PO {$po['po_number']} ({$po['vendor_name']})",
            'status' => 'POSTED',
            'lines' => $dnLines
        ], $actor);

        $refundJournalEntryId = '';
        if ($settlementMode === 'VENDOR_REFUND' && $bank && $refundAmount > 0) {
            $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?')
                ->execute([$refundAmount, $bank['id']]);
            $refundJournalEntryId = accInsertJournalTxPhp($pdo, [
                'entryDate' => $returnDate,
                'referenceType' => 'PURCHASE_RETURN_REFUND',
                'referenceId' => $id,
                'referenceNumber' => $returnNumber,
                'narration' => "Vendor Refund {$returnNumber} from {$po['vendor_name']} into {$bank['account_name']}",
                'status' => 'POSTED',
                'lines' => [
                    ['accountId' => $bankCoaId, 'description' => "Vendor refund received in {$bank['account_name']}", 'projectId' => $po['project_id'] ?? '', 'projectTitle' => $po['project_title'] ?? '', 'partyType' => 'VENDOR', 'partyId' => $po['vendor_id'] ?? '', 'partyName' => $po['vendor_name'] ?? '', 'bankAccountId' => $bank['id'], 'debit' => $refundAmount, 'credit' => 0],
                    ['accountId' => $settings['default_ap_account_id'] ?? 'acc-2010', 'description' => "Vendor refund adjustment {$returnNumber} - {$po['vendor_name']}", 'projectId' => $po['project_id'] ?? '', 'projectTitle' => $po['project_title'] ?? '', 'partyType' => 'VENDOR', 'partyId' => $po['vendor_id'] ?? '', 'partyName' => $po['vendor_name'] ?? '', 'debit' => 0, 'credit' => $refundAmount]
                ]
            ], $actor);
        }

        $pdo->prepare("INSERT INTO `solar_purchase_returns`
            (`id`,`return_number`,`return_date`,`purchase_order_id`,`po_number`,`vendor_bill_id`,`vendor_id`,`vendor_name`,`project_id`,`project_title`,`reason`,`notes`,`warehouse_id`,`warehouse_name`,`deduct_inventory`,`subtotal`,`cgst_amount`,`sgst_amount`,`igst_amount`,`tax_amount`,`total_amount`,`settlement_mode`,`refund_amount`,`bank_account_id`,`bank_account_name`,`debit_journal_entry_id`,`refund_journal_entry_id`,`status`,`created_by`)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'POSTED',?)")
            ->execute([
                $id, $returnNumber, $returnDate, $po['id'], $po['po_number'], $bill['id'] ?? '', $po['vendor_id'] ?? '', $po['vendor_name'] ?? 'Vendor',
                $po['project_id'] ?? '', $po['project_title'] ?? '', trim((string)($payload['reason'] ?? '')), trim((string)($payload['notes'] ?? '')),
                $warehouseId, $warehouseName, $deductInventory ? 1 : 0, $subtotal, $cgstTotal, $sgstTotal, 0, $taxAmount, $totalAmount,
                $settlementMode, $refundAmount, $bank['id'] ?? '', $bank['account_name'] ?? '', $debitJournalEntryId, $refundJournalEntryId, $actorName
            ]);

        $iStmt = $pdo->prepare("INSERT INTO `solar_purchase_return_items` (`id`,`return_id`,`line_order`,`product_id`,`description`,`hsn_code`,`unit`,`original_quantity`,`quantity`,`rate`,`taxable_amount`,`gst_rate`,`cgst_amount`,`sgst_amount`,`igst_amount`,`tax_amount`,`total_amount`) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
        foreach ($computedLines as $idx => $li) {
            $iStmt->execute([
                "pri-{$id}-{$idx}", $id, $idx, $li['productId'], $li['description'], $li['hsnCode'], $li['unit'],
                $li['originalQuantity'], $li['quantity'], $li['rate'], $li['taxableAmount'], $li['gstRate'],
                $li['cgstAmount'], $li['sgstAmount'], $li['igstAmount'], $li['taxAmount'], $li['totalAmount']
            ]);
        }

        $nextReturned = accRound2($poReturned + $totalAmount);
        $nextRefunded = accRound2($poRefunded + $refundAmount);
        $nextNetPaid = accRound2(max(0, $poPaid - $nextRefunded));
        $nextBalance = accRound2(max(0, $poTotal - $nextReturned - $nextNetPaid));
        $nextPoPayStatus = ($nextBalance <= 0.01 && $poTotal > 0) ? 'PAID' : ($nextNetPaid > 0.01 ? 'PARTIALLY_PAID' : 'PENDING');

        $pdo->prepare('UPDATE `solar_purchase_orders` SET `returned_amount`=?,`refunded_amount`=?,`balance_amount`=?,`payment_status`=? WHERE `id`=?')
            ->execute([$nextReturned, $nextRefunded, $nextBalance, $nextPoPayStatus, $po['id']]);

        if ($bill) {
            $bTotal = accRound2($bill['total_amount'] ?? 0);
            $bPaid = accRound2($bill['paid_amount'] ?? 0);
            $bNextReturned = accRound2(floatval($bill['returned_amount'] ?? 0) + $totalAmount);
            $bNextRefunded = accRound2(floatval($bill['refunded_amount'] ?? 0) + $refundAmount);
            $bNextNetPaid = accRound2(max(0, $bPaid - $bNextRefunded));
            $bNextBalance = accRound2(max(0, $bTotal - $bNextReturned - $bNextNetPaid));
            $nextBillStatus = ($bNextBalance <= 0.01 && $bTotal > 0) ? 'PAID' : ($bNextNetPaid > 0.01 ? 'PARTIAL' : 'OPEN');
            $pdo->prepare('UPDATE `solar_acc_vendor_bills` SET `returned_amount`=?,`refunded_amount`=?,`balance_amount`=?,`status`=? WHERE `id`=?')
                ->execute([$bNextReturned, $bNextRefunded, $bNextBalance, $nextBillStatus, $bill['id']]);
        }

        accLogAuditPhp($pdo, $actor, 'PURCHASE_RETURNS', 'CREATE_PURCHASE_RETURN', $id, $returnNumber, "Recorded Purchase Return {$returnNumber} (₹{$totalAmount}) for PO {$po['po_number']}");
        $pdo->commit();
        return ['id' => $id, 'returnNumber' => $returnNumber, 'totalAmount' => $totalAmount, 'refundAmount' => $refundAmount, 'debitJournalEntryId' => $debitJournalEntryId, 'refundJournalEntryId' => $refundJournalEntryId];
    } catch (Exception $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
}

function accDeletePurchaseReturnPhp($pdo, $id, $actor) {
    ensureAccountingTablesPhp($pdo);
    $pdo->beginTransaction();
    try {
        $s = $pdo->prepare('SELECT * FROM `solar_purchase_returns` WHERE `id` = ? FOR UPDATE');
        $s->execute([$id]);
        $pr = $s->fetch(PDO::FETCH_ASSOC);
        if (!$pr) throw new Exception('Purchase return not found.', 404);
        accAssertNotLockedPhp($pdo, accToSqlDate($pr['return_date'] ?? '') ?: accTodaySql());

        $is = $pdo->prepare('SELECT * FROM `solar_purchase_return_items` WHERE `return_id` = ?');
        $is->execute([$id]);
        $items = $is->fetchAll(PDO::FETCH_ASSOC) ?: [];
        $actorName = trim((string)($actor['name'] ?? ($actor['email'] ?? 'Admin'))) ?: 'Admin';

        if (!empty($pr['deduct_inventory'])) {
            foreach ($items as $li) {
                if (!empty($li['product_id'])) {
                    accAdjustProductStockTxPhp($pdo, [
                        'productId' => $li['product_id'],
                        'deltaQty' => floatval($li['quantity'] ?? 0),
                        'warehouseId' => $pr['warehouse_id'] ?? '',
                        'warehouseName' => $pr['warehouse_name'] ?? '',
                        'movementType' => 'PURCHASE_RETURN',
                        'referenceNumber' => 'REV-' . $pr['return_number'],
                        'referenceId' => $id . '-REV',
                        'notes' => "Reversed Purchase Return {$pr['return_number']}",
                        'actorName' => $actorName
                    ]);
                }
            }
            $pdo->prepare('DELETE FROM `solar_stock_movements` WHERE `reference_id` IN (?, ?)')->execute([$id, $id . '-REV']);
        }

        if (!empty($pr['bank_account_id']) && floatval($pr['refund_amount'] ?? 0) > 0) {
            $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?')
                ->execute([accRound2($pr['refund_amount']), $pr['bank_account_id']]);
        }

        $retAmt = accRound2($pr['total_amount'] ?? 0);
        $refAmt = accRound2($pr['refund_amount'] ?? 0);

        $ps = $pdo->prepare('SELECT * FROM `solar_purchase_orders` WHERE `id` = ? FOR UPDATE');
        $ps->execute([$pr['purchase_order_id']]);
        $po = $ps->fetch(PDO::FETCH_ASSOC);
        if ($po) {
            $total = accRound2($po['total_amount'] ?? 0);
            $paid = accRound2($po['paid_amount'] ?? 0);
            $nextRet = accRound2(max(0, floatval($po['returned_amount'] ?? 0) - $retAmt));
            $nextRef = accRound2(max(0, floatval($po['refunded_amount'] ?? 0) - $refAmt));
            $nextNetPaid = accRound2(max(0, $paid - $nextRef));
            $nextBal = accRound2(max(0, $total - $nextRet - $nextNetPaid));
            $nextSt = ($nextBal <= 0.01 && $total > 0) ? 'PAID' : ($nextNetPaid > 0.01 ? 'PARTIALLY_PAID' : 'PENDING');
            $pdo->prepare('UPDATE `solar_purchase_orders` SET `returned_amount`=?,`refunded_amount`=?,`balance_amount`=?,`payment_status`=? WHERE `id`=?')
                ->execute([$nextRet, $nextRef, $nextBal, $nextSt, $po['id']]);
        }

        if (!empty($pr['vendor_bill_id'])) {
            $bs = $pdo->prepare('SELECT * FROM `solar_acc_vendor_bills` WHERE `id` = ? FOR UPDATE');
            $bs->execute([$pr['vendor_bill_id']]);
            $bill = $bs->fetch(PDO::FETCH_ASSOC);
            if ($bill) {
                $total = accRound2($bill['total_amount'] ?? 0);
                $paid = accRound2($bill['paid_amount'] ?? 0);
                $nextRet = accRound2(max(0, floatval($bill['returned_amount'] ?? 0) - $retAmt));
                $nextRef = accRound2(max(0, floatval($bill['refunded_amount'] ?? 0) - $refAmt));
                $nextNetPaid = accRound2(max(0, $paid - $nextRef));
                $nextBal = accRound2(max(0, $total - $nextRet - $nextNetPaid));
                $nextBillSt = ($nextBal <= 0.01 && $total > 0) ? 'PAID' : ($nextNetPaid > 0.01 ? 'PARTIAL' : 'OPEN');
                $pdo->prepare('UPDATE `solar_acc_vendor_bills` SET `returned_amount`=?,`refunded_amount`=?,`balance_amount`=?,`status`=? WHERE `id`=?')
                    ->execute([$nextRet, $nextRef, $nextBal, $nextBillSt, $bill['id']]);
            }
        }

        $jeIds = array_values(array_filter([$pr['debit_journal_entry_id'] ?? '', $pr['refund_journal_entry_id'] ?? '']));
        if (!empty($jeIds)) {
            $ph = implode(',', array_fill(0, count($jeIds), '?'));
            $pdo->prepare("DELETE FROM `solar_acc_journal_entries` WHERE `id` IN ({$ph})")->execute($jeIds);
            accRecalcBalancesPhp($pdo);
        }

        $pdo->prepare('DELETE FROM `solar_purchase_returns` WHERE `id` = ?')->execute([$id]);
        accLogAuditPhp($pdo, $actor, 'PURCHASE_RETURNS', 'DELETE_PURCHASE_RETURN', $id, $pr['return_number'], "Deleted & reversed Purchase Return {$pr['return_number']}");
        $pdo->commit();
    } catch (Exception $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
}

function accMapSuspenseRowsPhp($suspenseRows, $transferRows, $accounts, $bankAccounts, $entryNumberMap = []) {
    $accMeta = [];
    foreach ($accounts ?: [] as $a) {
        $accMeta[$a['id']] = ['code' => $a['code'] ?? '', 'name' => $a['name'] ?? ''];
    }
    $bankNameMap = [];
    foreach ($bankAccounts ?: [] as $b) {
        $bankNameMap[$b['id']] = $b['account_name'] ?? '';
    }

    $transfersBySuspense = [];
    foreach ($transferRows ?: [] as $t) {
        $settId = $t['settlement_account_id'] ?? 'acc-2300';
        $settMeta = $accMeta[$settId] ?? ['code' => '', 'name' => ''];
        $item = [
            'id' => $t['id'],
            'suspenseId' => $t['suspense_id'],
            'transferNumber' => $t['transfer_number'],
            'transferDate' => accToSqlDate($t['transfer_date'] ?? '') ?: '',
            'amount' => accRound2($t['amount'] ?? 0),
            'bankAccountId' => $t['bank_account_id'],
            'bankAccountName' => !empty($t['bank_account_name']) ? $t['bank_account_name'] : ($bankNameMap[$t['bank_account_id']] ?? $t['bank_account_id']),
            'verifiedPartyType' => $t['verified_party_type'] ?? 'OTHER',
            'verifiedPartyId' => $t['verified_party_id'] ?? '',
            'verifiedPartyName' => $t['verified_party_name'] ?? '',
            'settlementAccountId' => $settId,
            'settlementAccountCode' => $settMeta['code'],
            'settlementAccountName' => $settMeta['name'],
            'transactionReference' => $t['transaction_reference'] ?? '',
            'originalReference' => $t['original_reference'] ?? '',
            'remarks' => $t['remarks'] ?? '',
            'journalEntryId' => $t['journal_entry_id'] ?? '',
            'journalEntryNumber' => $entryNumberMap[$t['journal_entry_id'] ?? ''] ?? '',
            'verifiedBy' => $t['verified_by'] ?? '',
            'createdAt' => $t['created_at'] ?? null
        ];
        $transfersBySuspense[$t['suspense_id']][] = $item;
    }

    return array_map(function ($s) use ($transfersBySuspense, $entryNumberMap) {
        return [
            'id' => $s['id'],
            'suspenseNumber' => $s['suspense_number'],
            'transactionDate' => accToSqlDate($s['transaction_date'] ?? '') ?: '',
            'amount' => accRound2($s['amount'] ?? 0),
            'transferredAmount' => accRound2($s['transferred_amount'] ?? 0),
            'remainingAmount' => accRound2($s['remaining_amount'] ?? 0),
            'paymentReference' => $s['payment_reference'] ?? '',
            'senderInfo' => $s['sender_info'] ?? '',
            'partyType' => $s['party_type'] ?? 'UNKNOWN',
            'partyId' => $s['party_id'] ?? '',
            'partyName' => $s['party_name'] ?? '',
            'remarks' => $s['remarks'] ?? '',
            'suspenseAccountId' => $s['suspense_account_id'] ?? 'acc-2400',
            'clearingAccountId' => $s['clearing_account_id'] ?? 'acc-1090',
            'receiptJournalId' => $s['receipt_journal_id'] ?? '',
            'receiptJournalNumber' => $entryNumberMap[$s['receipt_journal_id'] ?? ''] ?? '',
            'status' => $s['status'] ?? 'PENDING',
            'transfers' => $transfersBySuspense[$s['id']] ?? [],
            'createdBy' => $s['created_by'] ?? '',
            'resolvedAt' => $s['resolved_at'] ?? null,
            'createdAt' => $s['created_at'] ?? null,
            'updatedAt' => $s['updated_at'] ?? null
        ];
    }, $suspenseRows ?: []);
}

function accResolveSuspenseControlAccountsTxPhp($pdo, $settings) {
    $defs = [
        'acc-2400' => ['acc-2400','2400','Suspense Account','LIABILITY','Current Liability','Unidentified incoming receipts held under liabilities pending verification and bank allocation'],
        'acc-1090' => ['acc-1090','1090','Unidentified Funds Clearing','ASSET','Current Asset','Temporary holding ledger for unidentified receipts prior to bank & party verification']
    ];
    $pickOrSeed = function ($preferredId, $fallbackCode, $defId) use ($pdo, $defs) {
        $stmt = $pdo->prepare('SELECT `id`, `is_active` FROM `solar_acc_accounts` WHERE `id` = ? OR `code` = ? LIMIT 1');
        $stmt->execute([$preferredId, $fallbackCode]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if ($row && !empty($row['id'])) {
            if (intval($row['is_active'] ?? 1) === 0) {
                $pdo->prepare('UPDATE `solar_acc_accounts` SET `is_active` = 1 WHERE `id` = ?')->execute([$row['id']]);
            }
            return (string)$row['id'];
        }
        $d = $defs[$defId];
        $pdo->prepare("INSERT IGNORE INTO `solar_acc_accounts` (`id`,`code`,`name`,`account_type`,`sub_type`,`description`,`opening_balance`,`current_balance`,`is_system`,`is_active`) VALUES (?,?,?,?,?,?,0,0,1,1)")
            ->execute($d);
        return $d[0];
    };

    $suspenseAccountId = $pickOrSeed($settings['default_suspense_account_id'] ?? 'acc-2400', '2400', 'acc-2400');
    $clearingAccountId = $pickOrSeed($settings['default_suspense_clearing_account_id'] ?? 'acc-1090', '1090', 'acc-1090');
    return ['suspenseAccountId' => $suspenseAccountId, 'clearingAccountId' => $clearingAccountId];
}

function accGetSuspenseEntriesPhp($pdo, $statusFilter = '') {
    ensureAccountingTablesPhp($pdo);
    $cleanStatus = strtoupper(trim((string)$statusFilter));
    $hasFilter = in_array($cleanStatus, ['PENDING', 'PARTIALLY_RESOLVED', 'RESOLVED'], true);

    if ($hasFilter) {
        $st = $pdo->prepare('SELECT * FROM `solar_acc_suspense_entries` WHERE `status` = ? ORDER BY `transaction_date` DESC, `created_at` DESC');
        $st->execute([$cleanStatus]);
        $suspenseRows = $st->fetchAll(PDO::FETCH_ASSOC) ?: [];
    } else {
        $suspenseRows = $pdo->query('SELECT * FROM `solar_acc_suspense_entries` ORDER BY `transaction_date` DESC, `created_at` DESC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    }
    $transferRows = $pdo->query('SELECT * FROM `solar_acc_suspense_transfers` ORDER BY `transfer_date` ASC, `created_at` ASC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $accounts = $pdo->query('SELECT `id`, `code`, `name` FROM `solar_acc_accounts`')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $bankAccounts = $pdo->query('SELECT `id`, `account_name` FROM `solar_acc_bank_accounts`')->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $entries = $pdo->query("SELECT `id`, `entry_number` FROM `solar_acc_journal_entries` WHERE `reference_type` IN ('SUSPENSE_RECEIPT', 'SUSPENSE_TRANSFER')")->fetchAll(PDO::FETCH_ASSOC) ?: [];
    $entryNumberMap = [];
    foreach ($entries as $e) {
        $entryNumberMap[$e['id']] = $e['entry_number'] ?? '';
    }
    return accMapSuspenseRowsPhp($suspenseRows, $transferRows, $accounts, $bankAccounts, $entryNumberMap);
}

function accRecordSuspenseReceiptPhp($pdo, $data, $actor) {
    ensureAccountingTablesPhp($pdo);
    $amount = accRound2($data['amount'] ?? 0);
    if (!is_finite($amount) || $amount <= 0) {
        throw new Exception('Unidentified receipt amount must be greater than zero.', 400);
    }

    $transactionDate = accToSqlDate($data['transactionDate'] ?? '') ?: accTodaySql();
    $paymentReference = substr(trim((string)($data['paymentReference'] ?? '')), 0, 128);
    $senderInfo = substr(trim((string)($data['senderInfo'] ?? '')), 0, 255);
    $remarks = trim((string)($data['remarks'] ?? ''));
    $rawPartyType = strtoupper(trim((string)($data['partyType'] ?? 'UNKNOWN')));
    $partyType = in_array($rawPartyType, ['UNKNOWN', 'CUSTOMER', 'CREDITOR', 'OTHER'], true) ? $rawPartyType : 'UNKNOWN';
    $partyId = substr(trim((string)($data['partyId'] ?? '')), 0, 64);
    $partyName = substr(trim((string)($data['partyName'] ?? '')), 0, 255);

    $pdo->beginTransaction();
    try {
        accAssertNotLockedPhp($pdo, $transactionDate);
        $settings = accGetSettingsRowPhp($pdo);
        $ctrl = accResolveSuspenseControlAccountsTxPhp($pdo, $settings);
        $suspenseAccountId = $ctrl['suspenseAccountId'];
        $clearingAccountId = $ctrl['clearingAccountId'];

        if ($partyType === 'CUSTOMER' && $partyId !== '' && $partyName === '') {
            $cs = $pdo->prepare('SELECT `name`, `company_name` FROM `solar_customers` WHERE `id` = ? LIMIT 1');
            $cs->execute([$partyId]);
            $cRow = $cs->fetch(PDO::FETCH_ASSOC);
            if ($cRow) $partyName = (string)($cRow['name'] ?: ($cRow['company_name'] ?? ''));
        } elseif ($partyType === 'CREDITOR' && $partyId !== '' && $partyName === '') {
            $crs = $pdo->prepare('SELECT `name` FROM `solar_acc_creditors` WHERE `id` = ? LIMIT 1');
            $crs->execute([$partyId]);
            $crRow = $crs->fetch(PDO::FETCH_ASSOC);
            if ($crRow) $partyName = (string)($crRow['name'] ?? '');
        }
        if ($partyType === 'UNKNOWN' && $partyName === '') {
            $partyId = '';
        }

        $id = 'susp-' . round(microtime(true) * 1000) . '-' . accRandHex(3);
        $suspenseNumber = 'SUSP-' . substr($transactionDate, 0, 4) . '-' . accRandDigits(4);
        $displaySender = $senderInfo !== '' ? $senderInfo : ($partyName !== '' ? $partyName : 'Unidentified Sender');
        $refSuffix = $paymentReference !== '' ? " · Ref: {$paymentReference}" : '';
        $narration = "Unidentified Receipt {$suspenseNumber} ({$displaySender}){$refSuffix}";
        $jePartyType = in_array($partyType, ['CUSTOMER', 'CREDITOR'], true) ? $partyType : 'NONE';

        $receiptJournalId = accInsertJournalTxPhp($pdo, [
            'entryDate' => $transactionDate,
            'referenceType' => 'SUSPENSE_RECEIPT',
            'referenceId' => $id,
            'referenceNumber' => $paymentReference !== '' ? $paymentReference : $suspenseNumber,
            'narration' => $narration,
            'status' => 'POSTED',
            'lines' => [
                [
                    'accountId' => $clearingAccountId,
                    'description' => "Unidentified funds holding ({$displaySender}" . ($paymentReference !== '' ? " · {$paymentReference}" : '') . ")",
                    'partyType' => $jePartyType,
                    'partyId' => $partyId,
                    'partyName' => $displaySender,
                    'debit' => $amount,
                    'credit' => 0
                ],
                [
                    'accountId' => $suspenseAccountId,
                    'description' => "Suspense liability credited ({$displaySender}" . ($paymentReference !== '' ? " · {$paymentReference}" : '') . ")",
                    'partyType' => $jePartyType,
                    'partyId' => $partyId,
                    'partyName' => $displaySender,
                    'debit' => 0,
                    'credit' => $amount
                ]
            ]
        ], $actor);

        $actorName = (string)($actor['name'] ?? $actor['email'] ?? 'Admin');
        $pdo->prepare("INSERT INTO `solar_acc_suspense_entries`
            (`id`, `suspense_number`, `transaction_date`, `amount`, `transferred_amount`, `remaining_amount`, `payment_reference`, `sender_info`, `party_type`, `party_id`, `party_name`, `remarks`, `suspense_account_id`, `clearing_account_id`, `receipt_journal_id`, `status`, `created_by`)
            VALUES (?, ?, ?, ?, 0.00, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)")
            ->execute([
                $id, $suspenseNumber, $transactionDate, $amount, $amount,
                $paymentReference, $senderInfo, $partyType, $partyId, $partyName, $remarks,
                $suspenseAccountId, $clearingAccountId, $receiptJournalId, $actorName
            ]);

        accLogAuditPhp($pdo, $actor, 'SUSPENSE', 'CREATE_SUSPENSE_RECEIPT', $id, $suspenseNumber,
            "Recorded unidentified suspense receipt {$suspenseNumber} of ₹" . number_format($amount, 2, '.', '') . " ({$displaySender})",
            ['paymentReference' => $paymentReference, 'senderInfo' => $senderInfo, 'partyType' => $partyType, 'partyId' => $partyId, 'partyName' => $partyName, 'suspenseAccountId' => $suspenseAccountId, 'clearingAccountId' => $clearingAccountId, 'receiptJournalId' => $receiptJournalId]
        );

        $pdo->commit();
        return [
            'id' => $id,
            'suspenseNumber' => $suspenseNumber,
            'amount' => $amount,
            'remainingAmount' => $amount,
            'status' => 'PENDING',
            'receiptJournalId' => $receiptJournalId
        ];
    } catch (Exception $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
}

function accTransferSuspenseToBankPhp($pdo, $suspenseId, $data, $actor) {
    ensureAccountingTablesPhp($pdo);
    $requestedAmount = accRound2($data['amount'] ?? 0);
    if (!is_finite($requestedAmount) || $requestedAmount <= 0) {
        throw new Exception('Transfer amount must be greater than zero.', 400);
    }

    $verifiedPartyName = substr(trim((string)($data['verifiedPartyName'] ?? '')), 0, 255);
    if (strlen($verifiedPartyName) < 2) {
        throw new Exception('Verified sender / party name is required (minimum 2 characters).', 400);
    }

    $bankAccountId = trim((string)($data['bankAccountId'] ?? ''));
    if ($bankAccountId === '') {
        throw new Exception('Destination bank account is required.', 400);
    }

    $transferDate = accToSqlDate($data['transferDate'] ?? '') ?: accTodaySql();
    $transactionReference = substr(trim((string)($data['transactionReference'] ?? '')), 0, 128);
    $remarks = trim((string)($data['remarks'] ?? ''));
    $rawVerifiedPartyType = strtoupper(trim((string)($data['verifiedPartyType'] ?? 'OTHER')));
    $verifiedPartyType = in_array($rawVerifiedPartyType, ['CUSTOMER', 'CREDITOR', 'VENDOR', 'OTHER'], true) ? $rawVerifiedPartyType : 'OTHER';
    $verifiedPartyId = substr(trim((string)($data['verifiedPartyId'] ?? '')), 0, 64);

    $pdo->beginTransaction();
    try {
        accAssertNotLockedPhp($pdo, $transferDate);
        $es = $pdo->prepare('SELECT * FROM `solar_acc_suspense_entries` WHERE `id` = ? FOR UPDATE');
        $es->execute([$suspenseId]);
        $entry = $es->fetch(PDO::FETCH_ASSOC);
        if (!$entry) {
            throw new Exception('Suspense entry not found.', 404);
        }

        $remainingBefore = accRound2(floatval($entry['remaining_amount'] ?? 0));
        if (strtoupper(trim((string)($entry['status'] ?? ''))) === 'RESOLVED' || $remainingBefore <= 0.005) {
            throw new Exception('This suspense entry has already been fully resolved.', 400);
        }

        if ($requestedAmount > $remainingBefore + 0.005) {
            throw new Exception(
                'Transfer amount (₹' . number_format($requestedAmount, 2, '.', '') . ') exceeds remaining unallocated suspense balance (₹' . number_format($remainingBefore, 2, '.', '') . ').',
                400
            );
        }

        $transferAmount = abs($requestedAmount - $remainingBefore) <= 0.01 ? $remainingBefore : $requestedAmount;
        $settings = accGetSettingsRowPhp($pdo);
        $ctrl = accResolveSuspenseControlAccountsTxPhp($pdo, $settings);
        $suspenseAccountId = !empty($entry['suspense_account_id']) ? $entry['suspense_account_id'] : $ctrl['suspenseAccountId'];
        $clearingAccountId = !empty($entry['clearing_account_id']) ? $entry['clearing_account_id'] : $ctrl['clearingAccountId'];

        $bankResolved = accResolveBankAccountTxPhp($pdo, $bankAccountId, $settings);
        $bank = $bankResolved['bank'];
        $bankCoaId = $bankResolved['coaId'];

        $settlementAccountId = trim((string)($data['settlementAccountId'] ?? 'acc-2300')) ?: 'acc-2300';
        $ss = $pdo->prepare('SELECT `id`, `code`, `name`, `account_type`, `sub_type`, `is_active` FROM `solar_acc_accounts` WHERE `id` = ? LIMIT 1');
        $ss->execute([$settlementAccountId]);
        $settAcc = $ss->fetch(PDO::FETCH_ASSOC);
        if (!$settAcc || intval($settAcc['is_active'] ?? 1) === 0) {
            throw new Exception('Selected verified settlement ledger account was not found or is inactive.', 400);
        }
        if ($settAcc['id'] === $suspenseAccountId || $settAcc['id'] === $clearingAccountId) {
            throw new Exception('Verified settlement account cannot be Suspense Account or Unidentified Clearing.', 400);
        }
        $settTypeUpper = strtoupper(trim((string)($settAcc['account_type'] ?? '')));
        if ($settTypeUpper === 'REVENUE' || $settTypeUpper === 'EXPENSE') {
            throw new Exception('Unidentified suspense receipts cannot be booked directly to Revenue or Expense accounts.', 400);
        }
        $mos = $pdo->prepare("SELECT `metadata_json` FROM `solar_acc_master_options` WHERE `option_group` = 'ACCOUNT_TYPE' AND `code` = ? LIMIT 1");
        $mos->execute([$settTypeUpper]);
        $moRow = $mos->fetch(PDO::FETCH_ASSOC);
        if ($moRow && !empty($moRow['metadata_json'])) {
            $moMeta = json_decode((string)$moRow['metadata_json'], true);
            $bg = strtoupper(trim((string)($moMeta['baseGroup'] ?? '')));
            if ($bg === 'REVENUE' || $bg === 'EXPENSE') {
                throw new Exception('Unidentified suspense receipts cannot be booked directly to Revenue or Expense accounts.', 400);
            }
        }

        $transferId = 'strf-' . round(microtime(true) * 1000) . '-' . accRandHex(3);
        $transferNumber = 'STRF-' . substr($transferDate, 0, 4) . '-' . accRandDigits(4);
        $originalReference = trim((string)($entry['payment_reference'] ?: ($entry['suspense_number'] ?? '')));
        $effectiveRef = $transactionReference !== '' ? $transactionReference : ($originalReference !== '' ? $originalReference : $transferNumber);
        $partyTagType = in_array($verifiedPartyType, ['CUSTOMER', 'CREDITOR', 'VENDOR'], true) ? $verifiedPartyType : 'NONE';
        $refSuffix = $effectiveRef !== '' ? " · Ref: {$effectiveRef}" : '';
        $narration = "Suspense Transfer {$transferNumber} ({$entry['suspense_number']} → {$bank['account_name']}) · Verified: {$verifiedPartyName}{$refSuffix}";

        $journalEntryId = accInsertJournalTxPhp($pdo, [
            'entryDate' => $transferDate,
            'referenceType' => 'SUSPENSE_TRANSFER',
            'referenceId' => $transferId,
            'referenceNumber' => $effectiveRef,
            'narration' => $narration,
            'status' => 'POSTED',
            'lines' => [
                [
                    'accountId' => $bankCoaId,
                    'description' => "Verified suspense deposit from {$verifiedPartyName} (Orig Ref: " . ($originalReference ?: $entry['suspense_number']) . ")",
                    'partyType' => $partyTagType,
                    'partyId' => $verifiedPartyId,
                    'partyName' => $verifiedPartyName,
                    'bankAccountId' => $bank['id'],
                    'debit' => $transferAmount,
                    'credit' => 0
                ],
                [
                    'accountId' => $clearingAccountId,
                    'description' => "Release unidentified clearing for {$entry['suspense_number']}",
                    'partyType' => $partyTagType,
                    'partyId' => $verifiedPartyId,
                    'partyName' => $verifiedPartyName,
                    'debit' => 0,
                    'credit' => $transferAmount
                ],
                [
                    'accountId' => $suspenseAccountId,
                    'description' => "Debit Suspense Account ({$entry['suspense_number']} verified as {$verifiedPartyName})",
                    'partyType' => $partyTagType,
                    'partyId' => $verifiedPartyId,
                    'partyName' => $verifiedPartyName,
                    'debit' => $transferAmount,
                    'credit' => 0
                ],
                [
                    'accountId' => $settAcc['id'],
                    'description' => "Verified counterparty credit: {$verifiedPartyName}" . ($remarks !== '' ? " ({$remarks})" : ''),
                    'partyType' => $partyTagType,
                    'partyId' => $verifiedPartyId,
                    'partyName' => $verifiedPartyName,
                    'debit' => 0,
                    'credit' => $transferAmount
                ]
            ]
        ], $actor);

        $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?')
            ->execute([$transferAmount, $bank['id']]);

        $actorName = (string)($actor['name'] ?? $actor['email'] ?? 'Admin');
        $pdo->prepare("INSERT INTO `solar_acc_suspense_transfers`
            (`id`, `suspense_id`, `transfer_number`, `transfer_date`, `amount`, `bank_account_id`, `bank_account_name`, `verified_party_type`, `verified_party_id`, `verified_party_name`, `settlement_account_id`, `transaction_reference`, `original_reference`, `remarks`, `journal_entry_id`, `verified_by`)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
            ->execute([
                $transferId, $entry['id'], $transferNumber, $transferDate, $transferAmount,
                $bank['id'], $bank['account_name'], $verifiedPartyType, $verifiedPartyId, $verifiedPartyName,
                $settAcc['id'], $effectiveRef, $originalReference, $remarks, $journalEntryId, $actorName
            ]);

        $newTransferred = accRound2(floatval($entry['transferred_amount'] ?? 0) + $transferAmount);
        $newRemainingRaw = accRound2(max(0, floatval($entry['amount'] ?? 0) - $newTransferred));
        $newRemaining = $newRemainingRaw <= 0.01 ? 0.0 : $newRemainingRaw;
        $newStatus = $newRemaining <= 0.01 ? 'RESOLVED' : 'PARTIALLY_RESOLVED';
        $resolvedAt = $newStatus === 'RESOLVED' ? gmdate('c') : null;

        $pdo->prepare('UPDATE `solar_acc_suspense_entries` SET `transferred_amount` = ?, `remaining_amount` = ?, `status` = ?, `resolved_at` = ? WHERE `id` = ?')
            ->execute([$newTransferred, $newRemaining, $newStatus, $resolvedAt, $entry['id']]);

        accLogAuditPhp($pdo, $actor, 'SUSPENSE', 'VERIFY_TRANSFER_SUSPENSE', $entry['id'], $transferNumber,
            "Verified & transferred ₹" . number_format($transferAmount, 2, '.', '') . " from {$entry['suspense_number']} to {$bank['account_name']} (Party: {$verifiedPartyName}, Remaining: ₹" . number_format($newRemaining, 2, '.', '') . ", Status: {$newStatus})",
            [
                'suspenseId' => $entry['id'],
                'suspenseNumber' => $entry['suspense_number'],
                'transferId' => $transferId,
                'transferNumber' => $transferNumber,
                'bankAccountId' => $bank['id'],
                'bankAccountName' => $bank['account_name'],
                'verifiedPartyType' => $verifiedPartyType,
                'verifiedPartyId' => $verifiedPartyId,
                'verifiedPartyName' => $verifiedPartyName,
                'settlementAccountId' => $settAcc['id'],
                'originalReference' => $originalReference,
                'transactionReference' => $effectiveRef,
                'journalEntryId' => $journalEntryId,
                'transferredAmount' => $transferAmount,
                'remainingAmount' => $newRemaining,
                'status' => $newStatus
            ]
        );

        $pdo->commit();
        return [
            'transferId' => $transferId,
            'transferNumber' => $transferNumber,
            'suspenseId' => $entry['id'],
            'suspenseNumber' => $entry['suspense_number'],
            'transferredAmount' => $transferAmount,
            'remainingAmount' => $newRemaining,
            'status' => $newStatus,
            'bankAccountId' => $bank['id'],
            'bankAccountName' => $bank['account_name'],
            'journalEntryId' => $journalEntryId
        ];
    } catch (Exception $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
}

function accResolveEmployeeExpenseCoaIdPhp($category, $explicitId = '') {
    $exp = trim((string)$explicitId);
    if ($exp !== '') return $exp;
    $c = strtolower(trim((string)$category));
    if (str_contains($c, 'travel') || str_contains($c, 'fuel') || str_contains($c, 'food') || str_contains($c, 'lodging') || str_contains($c, 'conveyance') || str_contains($c, 'transport') || str_contains($c, 'field')) {
        return 'acc-5040';
    }
    if (str_contains($c, 'office') || str_contains($c, 'admin') || str_contains($c, 'internet') || str_contains($c, 'telecom') || str_contains($c, 'stationery') || str_contains($c, 'rent') || str_contains($c, 'utility')) {
        return 'acc-5050';
    }
    if (str_contains($c, 'tool') || str_contains($c, 'site') || str_contains($c, 'material') || str_contains($c, 'safety')) {
        return 'acc-5020';
    }
    return 'acc-5040';
}

function accParseJsonArrayPhp($raw) {
    if (empty($raw)) return [];
    if (is_array($raw)) return array_values($raw);
    $parsed = json_decode((string)$raw, true);
    return is_array($parsed) ? array_values($parsed) : [];
}

function accBuildHistoryEntryPhp($action, $actor, $remarks = '', $extra = []) {
    return array_merge([
        'action' => (string)$action,
        'actorId' => trim((string)($actor['id'] ?? 'system')),
        'actorName' => trim((string)($actor['name'] ?? ($actor['email'] ?? 'System'))),
        'actorRole' => trim((string)($actor['role'] ?? 'Staff')),
        'timestamp' => gmdate('c'),
        'remarks' => trim((string)$remarks)
    ], is_array($extra) ? $extra : []);
}

function accResolveEmployeeProfileForClaimPhp($pdo, $actor, $requestedEmployeeId = '') {
    $roleUpper = strtoupper(trim((string)($actor['role'] ?? '')));
    $isPrivileged = in_array($roleUpper, ['ADMIN', 'SUPER ADMIN', 'HR MANAGER', 'ACCOUNTANT'], true);
    $reqEmpId = trim((string)$requestedEmployeeId);

    $empTbl = 'solar_employee';
    $hasAuthUid = false;
    try {
        $chk = $pdo->query("SHOW TABLES LIKE 'solar_employee'")->fetchAll(PDO::FETCH_NUM);
        if (empty($chk)) $empTbl = 'solar_employees';
        $colChk = $pdo->query("SHOW COLUMNS FROM `{$empTbl}` LIKE 'auth_uid'")->fetchAll(PDO::FETCH_NUM);
        $hasAuthUid = !empty($colChk);
    } catch (Exception $e) {}

    $actorId = trim((string)($actor['id'] ?? ''));
    $actorEmpId = trim((string)($actor['employeeId'] ?? ''));
    $actorEmail = strtolower(trim((string)($actor['email'] ?? '')));

    if ($reqEmpId !== '' && $isPrivileged) {
        if ($hasAuthUid) {
            $stmt = $pdo->prepare("SELECT * FROM `{$empTbl}` WHERE `id` = ? OR `auth_uid` = ? OR (`employee_code` != '' AND `employee_code` = ?) LIMIT 1");
            $stmt->execute([$reqEmpId, $reqEmpId, $reqEmpId]);
        } else {
            $stmt = $pdo->prepare("SELECT * FROM `{$empTbl}` WHERE `id` = ? OR (`employee_code` != '' AND `employee_code` = ?) LIMIT 1");
            $stmt->execute([$reqEmpId, $reqEmpId]);
        }
        $e = $stmt->fetch(PDO::FETCH_ASSOC);
        if ($e) {
            $empId = trim((string)($e['id'] ?? ''));
            $authUid = $hasAuthUid ? trim((string)($e['auth_uid'] ?? '')) : '';
            $empCode = trim((string)(($e['employee_code'] ?? '') ?: $empId));
            $aliases = array_values(array_unique(array_filter([$empId, $authUid, $empCode, $reqEmpId])));
            return [
                'employeeId' => $empId,
                'authUid' => $authUid,
                'employeeCode' => $empCode,
                'employeeName' => $e['name'],
                'department' => $e['department'] ?: 'Operations',
                'designation' => $e['designation'] ?: '',
                'email' => $e['email'] ?: '',
                'aliasIds' => $aliases
            ];
        }
        throw new Exception('Selected employee record was not found.', 400);
    }

    if ($reqEmpId !== '' && !$isPrivileged) {
        $caller = accResolveEmployeeProfileForClaimPhp($pdo, $actor, '');
        if (!in_array($reqEmpId, $caller['aliasIds'], true)) {
            throw new Exception('Forbidden: You can only submit expense claims for your own account.', 403);
        }
        return $caller;
    }

    if ($hasAuthUid) {
        $stmt = $pdo->prepare("SELECT * FROM `{$empTbl}` WHERE `id` = ? OR `auth_uid` = ? OR (`employee_code` != '' AND `employee_code` = ?) OR (`email` != '' AND LOWER(`email`) = ?) LIMIT 1");
        $stmt->execute([$actorId, $actorId, $actorEmpId, $actorEmail]);
    } else {
        $stmt = $pdo->prepare("SELECT * FROM `{$empTbl}` WHERE `id` = ? OR (`employee_code` != '' AND `employee_code` = ?) OR (`email` != '' AND LOWER(`email`) = ?) LIMIT 1");
        $stmt->execute([$actorId, $actorEmpId, $actorEmail]);
    }
    $e = $stmt->fetch(PDO::FETCH_ASSOC);
    if ($e) {
        $empId = trim((string)($e['id'] ?? ''));
        $authUid = $hasAuthUid ? trim((string)(($e['auth_uid'] ?? '') ?: $actorId)) : $actorId;
        $empCode = trim((string)(($e['employee_code'] ?? '') ?: $empId));
        $aliases = array_values(array_unique(array_filter([$empId, $authUid, $empCode, $actorId, $actorEmpId])));
        return [
            'employeeId' => $empId,
            'authUid' => $authUid,
            'employeeCode' => $empCode,
            'employeeName' => $e['name'],
            'department' => $e['department'] ?: 'Operations',
            'designation' => $e['designation'] ?: '',
            'email' => $e['email'] ?: $actorEmail,
            'aliasIds' => $aliases
        ];
    }

    $empId = $actorEmpId !== '' ? $actorEmpId : $actorId;
    $empCode = $actorEmpId !== '' ? $actorEmpId : ('EMP-' . strtoupper(substr($actorId, -4)));
    $aliases = array_values(array_unique(array_filter([$empId, $empCode, $actorId, $actorEmpId])));
    return [
        'employeeId' => $empId,
        'authUid' => $actorId,
        'employeeCode' => $empCode,
        'employeeName' => trim((string)($actor['name'] ?? ($actor['email'] ?? 'Employee'))),
        'department' => trim((string)($actor['department'] ?? 'Operations')),
        'designation' => trim((string)($actor['designation'] ?? ($actor['role'] ?? ''))),
        'email' => $actorEmail,
        'aliasIds' => $aliases
    ];
}

function accApproveOrRejectExpensePhp($pdo, $id, $decision, $reason, $actor) {
    ensureAccountingTablesPhp($pdo);
    $startedTx = !$pdo->inTransaction();
    if ($startedTx) $pdo->beginTransaction();
    try {
        $settings = accGetSettingsRowPhp($pdo);
        $es = $pdo->prepare('SELECT * FROM `solar_expenses` WHERE `id` = ? LIMIT 1 FOR UPDATE');
        $es->execute([$id]);
        $exp = $es->fetch(PDO::FETCH_ASSOC);
        if (!$exp) throw new Exception('Expense record not found.', 404);
        if (strtoupper((string)($exp['status'] ?? '')) === 'PAID') {
            throw new Exception('Paid expenses cannot be modified or rejected.', 400);
        }
        if (strtoupper((string)($exp['settlement_method'] ?? '')) === 'PAYROLL' || trim((string)($exp['payslip_id'] ?? '')) !== '') {
            $psLbl = !empty($exp['payslip_number']) ? $exp['payslip_number'] : $exp['payslip_id'];
            throw new Exception("Expense claim is already linked to Payslip {$psLbl}.", 400);
        }

        $cleanReason = trim((string)$reason);
        if ($decision === 'REJECTED' && strlen($cleanReason) < 3) {
            throw new Exception('Rejection remarks are mandatory (minimum 3 characters).', 400);
        }

        $expDate = accToSqlDate($exp['expense_date'] ?? '') ?: accTodaySql();
        $actorName = trim((string)($actor['name'] ?? ($actor['email'] ?? 'Admin')));
        $nowIso = gmdate('c');
        $history = accParseJsonArrayPhp($exp['approval_history_json'] ?? '');
        $isEmployeeReimbursement = !empty($exp['is_employee_claim'])
            || strtoupper((string)($exp['expense_type'] ?? '')) === 'REIMBURSEMENT'
            || trim((string)($exp['employee_id'] ?? '')) !== '';

        if ($decision === 'REJECTED') {
            if (!empty($exp['approval_journal_entry_id'])) {
                $accStmt = $pdo->prepare("SELECT * FROM `solar_acc_journal_entries` WHERE `id` = ? OR (`reference_type` = 'EXPENSE_ACCRUAL' AND `reference_id` = ?) FOR UPDATE");
                $accStmt->execute([$exp['approval_journal_entry_id'], $id]);
                $removed = false;
                foreach ($accStmt->fetchAll(PDO::FETCH_ASSOC) ?: [] as $je) {
                    accAssertNotLockedPhp($pdo, accToSqlDate($je['entry_date'] ?? '') ?: $expDate);
                    $pdo->prepare('DELETE FROM `solar_acc_journal_lines` WHERE `journal_id` = ?')->execute([$je['id']]);
                    $pdo->prepare('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?')->execute([$je['id']]);
                    $removed = true;
                }
                if ($removed) accRecalcBalancesPhp($pdo);
            }
            $history[] = accBuildHistoryEntryPhp('REJECTED', $actor, $cleanReason);
            $pdo->prepare("UPDATE `solar_expenses` SET `status`='REJECTED',`reviewed_by`=?,`reviewed_at`=?,`approved_by`='',`approved_at`=NULL,`approval_journal_entry_id`='',`rejection_reason`=?,`approval_history_json`=? WHERE `id`=?")
                ->execute([$actorName, $nowIso, $cleanReason, json_encode($history), $id]);
            accLogAuditPhp($pdo, $actor, 'EXPENSES', 'REJECT_EXPENSE', $id, $exp['expense_number'] ?? $id, "Rejected expense " . ($exp['expense_number'] ?? $id) . ": {$cleanReason}");
            if ($startedTx) $pdo->commit();
            return ['id' => $id, 'expenseNumber' => $exp['expense_number'] ?? $id, 'status' => 'REJECTED', 'rejectionReason' => $cleanReason];
        }

        accAssertNotLockedPhp($pdo, $expDate);
        $approvalJournalEntryId = trim((string)($exp['approval_journal_entry_id'] ?? ''));
        $amt = accRound2(floatval($exp['amount'] ?? 0));
        $tdsAmt = accRound2(max(0.0, min($amt, floatval($exp['tds_amount'] ?? 0))));
        $netPayable = accRound2(max(0.0, $amt - $tdsAmt));
        $gst = accRound2(floatval($exp['gst_amount'] ?? 0));
        $itc = !empty($exp['itc_eligible']) && $gst > 0 && $gst < $amt;
        $netExp = $itc ? accRound2($amt - $gst) : $amt;
        $expAccId = accResolveEmployeeExpenseCoaIdPhp($exp['category'] ?? '', $exp['expense_account_id'] ?? '');

        if ($isEmployeeReimbursement && $amt > 0) {
            if ($approvalJournalEntryId === '') {
                $chkAcc = $pdo->prepare("SELECT `id` FROM `solar_acc_journal_entries` WHERE `reference_type` = 'EXPENSE_ACCRUAL' AND `reference_id` = ? LIMIT 1 FOR UPDATE");
                $chkAcc->execute([$id]);
                $exAccId = $chkAcc->fetchColumn();
                if ($exAccId) $approvalJournalEntryId = trim((string)$exAccId);
            }
            if ($approvalJournalEntryId === '') {
                $partyId = trim((string)($exp['employee_id'] ?? ''));
                $partyName = trim((string)($exp['employee_name'] ?? ($exp['vendor_name'] ?? 'Employee')));
                $descTail = !empty($exp['description']) ? (' (' . substr((string)$exp['description'], 0, 80) . ')') : '';
                $jLines = [[
                    'accountId' => $expAccId,
                    'description' => ($exp['category'] ?? 'Expense') . " - {$partyName}{$descTail}",
                    'projectId' => $exp['project_id'] ?? '',
                    'partyType' => 'EMPLOYEE',
                    'partyId' => $partyId,
                    'partyName' => $partyName,
                    'debit' => $netExp,
                    'credit' => 0
                ]];
                if ($itc) {
                    $jLines[] = [
                        'accountId' => $settings['default_input_gst_account_id'] ?? 'acc-1150',
                        'description' => "Input GST Credit - " . ($exp['expense_number'] ?? $id),
                        'projectId' => $exp['project_id'] ?? '',
                        'debit' => $gst,
                        'credit' => 0
                    ];
                }
                if ($netPayable > 0) {
                    $jLines[] = [
                        'accountId' => 'acc-2200',
                        'description' => "Employee Reimbursement Payable - {$partyName} (" . ($exp['expense_number'] ?? $id) . ")",
                        'projectId' => $exp['project_id'] ?? '',
                        'partyType' => 'EMPLOYEE',
                        'partyId' => $partyId,
                        'partyName' => $partyName,
                        'debit' => 0,
                        'credit' => $netPayable
                    ];
                }
                if ($tdsAmt > 0) {
                    $jLines[] = [
                        'accountId' => $settings['default_tds_account_id'] ?? 'acc-2150',
                        'description' => "TDS Payable - " . ($exp['expense_number'] ?? $id),
                        'projectId' => $exp['project_id'] ?? '',
                        'partyType' => 'EMPLOYEE',
                        'partyId' => $partyId,
                        'partyName' => $partyName,
                        'debit' => 0,
                        'credit' => $tdsAmt
                    ];
                }
                $approvalJournalEntryId = accInsertJournalTxPhp($pdo, [
                    'entryDate' => $expDate,
                    'referenceType' => 'EXPENSE_ACCRUAL',
                    'referenceId' => $exp['id'],
                    'referenceNumber' => $exp['expense_number'] ?? $exp['id'],
                    'narration' => "Approved employee expense claim " . ($exp['expense_number'] ?? $exp['id']) . " ({$partyName} · " . ($exp['category'] ?? '') . ")",
                    'status' => 'POSTED',
                    'lines' => $jLines
                ], $actor);
            }
        }

        if (strtoupper((string)($exp['status'] ?? '')) !== 'APPROVED') {
            $history[] = accBuildHistoryEntryPhp('APPROVED', $actor, $cleanReason !== '' ? $cleanReason : 'Verified and approved for reimbursement', [
                'journalEntryId' => $approvalJournalEntryId !== '' ? $approvalJournalEntryId : null
            ]);
        }

        $pdo->prepare("UPDATE `solar_expenses` SET `status`='APPROVED',`expense_account_id`=?,`approval_journal_entry_id`=?,`approved_by`=?,`approved_at`=?,`reviewed_by`=?,`reviewed_at`=?,`rejection_reason`='',`approval_history_json`=? WHERE `id`=?")
            ->execute([$expAccId, $approvalJournalEntryId, $actorName, $nowIso, $actorName, $nowIso, json_encode($history), $id]);

        accLogAuditPhp($pdo, $actor, 'EXPENSES', 'APPROVE_EXPENSE', $id, $exp['expense_number'] ?? $id, "Approved expense " . ($exp['expense_number'] ?? $id) . " (₹" . number_format($amt, 2, '.', '') . ")" . ($approvalJournalEntryId !== '' ? " · Posted accrual journal {$approvalJournalEntryId}" : ''));
        if ($startedTx) $pdo->commit();
        return [
            'id' => $id,
            'expenseNumber' => $exp['expense_number'] ?? $id,
            'status' => 'APPROVED',
            'approvalJournalEntryId' => $approvalJournalEntryId !== '' ? $approvalJournalEntryId : null
        ];
    } catch (Exception $e) {
        if ($startedTx && $pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
}

function accPayExpensePhp($pdo, $id, $payload, $actor) {
    ensureAccountingTablesPhp($pdo);
    $startedTx = !$pdo->inTransaction();
    if ($startedTx) $pdo->beginTransaction();
    try {
        $settings = accGetSettingsRowPhp($pdo);
        $es = $pdo->prepare('SELECT * FROM `solar_expenses` WHERE `id` = ? LIMIT 1 FOR UPDATE');
        $es->execute([$id]);
        $exp = $es->fetch(PDO::FETCH_ASSOC);
        if (!$exp) throw new Exception('Expense record not found.', 404);
        if (strtoupper((string)($exp['settlement_method'] ?? '')) === 'PAYROLL' || trim((string)($exp['payslip_id'] ?? '')) !== '') {
            $psLbl = !empty($exp['payslip_number']) ? $exp['payslip_number'] : $exp['payslip_id'];
            throw new Exception("This expense claim is already included in Payslip {$psLbl} and cannot be reimbursed separately.", 400);
        }
        if (strtoupper((string)($exp['status'] ?? '')) === 'PAID' && !empty($exp['journal_entry_id'])) {
            throw new Exception('This expense has already been paid and posted to the ledger.', 400);
        }
        if (strtoupper((string)($exp['status'] ?? '')) === 'REJECTED') {
            throw new Exception('Rejected expenses cannot be disbursed.', 400);
        }
        if ((!empty($exp['is_employee_claim']) || strtoupper((string)($exp['expense_type'] ?? '')) === 'REIMBURSEMENT')
            && strtoupper((string)($exp['status'] ?? '')) === 'PENDING_APPROVAL') {
            throw new Exception('Employee expense claim must be approved before reimbursement payment.', 400);
        }

        $payDate = accToSqlDate($payload['paidDate'] ?? '') ?: (accToSqlDate($exp['expense_date'] ?? '') ?: accTodaySql());
        accAssertNotLockedPhp($pdo, $payDate);

        $bankId = trim((string)($payload['bankAccountId'] ?? ($exp['bank_account_id'] ?? '')));
        if ($bankId === '') {
            throw new Exception('Please select a Cash or Bank account to disburse this expense.', 400);
        }
        $bs = $pdo->prepare('SELECT * FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1 FOR UPDATE');
        $bs->execute([$bankId]);
        $bank = $bs->fetch(PDO::FETCH_ASSOC);
        if (!$bank) {
            throw new Exception('Selected Cash/Bank account was not found.', 400);
        }
        if (isset($bank['is_active']) && intval($bank['is_active']) === 0) {
            throw new Exception('Selected Cash/Bank account is inactive. Please choose an active account.', 400);
        }

        $dupJeStmt = $pdo->prepare("SELECT `id` FROM `solar_acc_journal_entries` WHERE `reference_type` = 'EXPENSE_PAYMENT' AND `reference_id` = ? LIMIT 1 FOR UPDATE");
        $dupJeStmt->execute([$exp['id']]);
        if ($dupJeStmt->fetch(PDO::FETCH_ASSOC)) {
            throw new Exception('This expense already has a posted payment entry in the general ledger.', 400);
        }

        $amt = accRound2(floatval($exp['amount'] ?? 0));
        $tdsAmount = accRound2(max(0.0, min($amt, floatval($exp['tds_amount'] ?? 0))));
        $netPayable = accRound2(max(0.0, $amt - $tdsAmount));
        $tdsPercentage = accRound2(floatval($exp['tds_percentage'] ?? 0));

        $gst = accRound2(floatval($exp['gst_amount'] ?? 0));
        $itc = !empty($exp['itc_eligible']) && $gst > 0 && $gst < $amt;
        $netExp = $itc ? accRound2($amt - $gst) : $amt;
        $expAccId = !empty($exp['expense_account_id']) ? $exp['expense_account_id'] : accResolveEmployeeExpenseCoaIdPhp($exp['category'] ?? '', $settings['default_cogs_account_id'] ?? 'acc-5040');
        $bankCoa = $bank['coa_account_id'] ?: (accGetRegisterBaseBehaviorPhp($pdo, $bank['account_type'] ?? 'BANK') === 'CASH' ? ($settings['default_cash_account_id'] ?? 'acc-1010') : ($settings['default_bank_account_id'] ?? 'acc-1020'));

        $partyType = 'VENDOR';
        $partyId = trim((string)($exp['vendor_id'] ?? ''));
        $partyName = trim((string)($exp['vendor_name'] ?? ($exp['creditor_name'] ?? 'General Expense')));
        if (!empty($exp['employee_id'])) {
            $partyType = 'EMPLOYEE';
            $partyId = trim((string)$exp['employee_id']);
            $partyName = trim((string)($exp['employee_name'] ?? ($exp['vendor_name'] ?? 'Employee')));
        } elseif (!empty($exp['creditor_id']) && empty($exp['vendor_id'])) {
            $partyType = 'CREDITOR';
            $partyId = trim((string)$exp['creditor_id']);
            $partyName = trim((string)($exp['creditor_name'] ?? ($exp['vendor_name'] ?? 'Creditor')));
        } elseif (!empty($exp['creditor_id']) && !empty($exp['creditor_name'])) {
            $partyType = 'CREDITOR';
            $partyId = trim((string)$exp['creditor_id']);
            $partyName = trim((string)$exp['creditor_name']);
        }

        $hasAccrualJournal = trim((string)($exp['approval_journal_entry_id'] ?? '')) !== '';
        $lines = [];
        if ($hasAccrualJournal) {
            if ($netPayable > 0) {
                $lines[] = [
                    'accountId' => 'acc-2200',
                    'description' => "Reimbursement Payable Cleared - {$partyName} (" . ($exp['expense_number'] ?? $id) . ")",
                    'projectId' => $exp['project_id'] ?? '',
                    'partyType' => $partyType,
                    'partyId' => $partyId,
                    'partyName' => $partyName,
                    'debit' => $netPayable,
                    'credit' => 0
                ];
                $lines[] = [
                    'accountId' => $bankCoa,
                    'description' => "Reimbursed via {$bank['account_name']}",
                    'projectId' => $exp['project_id'] ?? '',
                    'partyType' => $partyType,
                    'partyId' => $partyId,
                    'partyName' => $partyName,
                    'bankAccountId' => $bank['id'],
                    'debit' => 0,
                    'credit' => $netPayable
                ];
            }
        } else {
            $lines[] = [
                'accountId' => $expAccId,
                'description' => ($exp['category'] ?? 'Expense') . " - {$partyName}",
                'projectId' => $exp['project_id'] ?? '',
                'partyType' => $partyType,
                'partyId' => $partyId,
                'partyName' => $partyName,
                'debit' => $netExp,
                'credit' => 0
            ];
            if ($itc) {
                $lines[] = [
                    'accountId' => $settings['default_input_gst_account_id'] ?? 'acc-1150',
                    'description' => "Input GST Credit - " . ($exp['expense_number'] ?? $id),
                    'projectId' => $exp['project_id'] ?? '',
                    'debit' => $gst,
                    'credit' => 0
                ];
            }
            if ($netPayable > 0) {
                $lines[] = [
                    'accountId' => $bankCoa,
                    'description' => "Disbursed via {$bank['account_name']}",
                    'projectId' => $exp['project_id'] ?? '',
                    'bankAccountId' => $bank['id'],
                    'debit' => 0,
                    'credit' => $netPayable
                ];
            }
            if ($tdsAmount > 0) {
                $lines[] = [
                    'accountId' => $settings['default_tds_account_id'] ?? 'acc-2150',
                    'description' => 'TDS Deducted' . ($tdsPercentage > 0 ? " ({$tdsPercentage}%)" : '') . ' - ' . ($exp['expense_number'] ?? $id),
                    'projectId' => $exp['project_id'] ?? '',
                    'partyType' => $partyType,
                    'partyId' => $partyId,
                    'partyName' => $partyName,
                    'debit' => 0,
                    'credit' => $tdsAmount
                ];
            }
        }

        $tdsNarr = $tdsAmount > 0 ? ' | Net ₹' . number_format($netPayable, 2, '.', '') . ', TDS ₹' . number_format($tdsAmount, 2, '.', '') : '';
        $jeId = count($lines) >= 2 ? accInsertJournalTxPhp($pdo, [
            'entryDate' => $payDate,
            'referenceType' => 'EXPENSE_PAYMENT',
            'referenceId' => $exp['id'],
            'referenceNumber' => $exp['expense_number'] ?? $exp['id'],
            'narration' => ($hasAccrualJournal ? 'Employee reimbursement payout ' : 'Expense disbursement ') . ($exp['expense_number'] ?? $id) . " ({$exp['category']}){$tdsNarr}",
            'status' => 'POSTED',
            'lines' => $lines
        ], $actor) : '';

        if ($netPayable > 0) {
            $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?')->execute([$netPayable, $bank['id']]);
        }

        $actorName = trim((string)($actor['name'] ?? 'Admin'));
        $history = accParseJsonArrayPhp($exp['approval_history_json'] ?? '');
        $refNoPayload = trim((string)($payload['referenceNo'] ?? ''));
        $history[] = accBuildHistoryEntryPhp('PAID', $actor, "Reimbursed via {$bank['account_name']}" . ($refNoPayload !== '' ? " (Ref: {$refNoPayload})" : ''), [
            'settlementMethod' => 'SEPARATE_PAYMENT',
            'journalEntryId' => $jeId !== '' ? $jeId : null
        ]);

        $pdo->prepare("UPDATE `solar_expenses` SET `status`='PAID',`settlement_method`='SEPARATE_PAYMENT',`net_payable`=?,`bank_account_id`=?,`payment_mode`=?,`reference_no`=COALESCE(NULLIF(?,''),`reference_no`),`journal_entry_id`=?,`paid_at`=?,`paid_by`=?,`approved_by`=COALESCE(NULLIF(`approved_by`,''),?),`approval_history_json`=? WHERE `id`=?")
            ->execute([
                $netPayable,
                $bank['id'],
                trim((string)($payload['paymentMode'] ?? ($bank['account_name'] ?? ($exp['payment_mode'] ?? 'Bank Payment')))),
                $refNoPayload,
                $jeId,
                gmdate('c'),
                $actorName,
                $actorName,
                json_encode($history),
                $id
            ]);

        if ($tdsAmount > 0 && !$hasAccrualJournal) {
            $pan = '';
            if (!empty($exp['creditor_id'])) {
                $cPanStmt = $pdo->prepare('SELECT `pan_number` FROM `solar_acc_creditors` WHERE `id` = ? LIMIT 1');
                $cPanStmt->execute([$exp['creditor_id']]);
                $pan = (string)($cPanStmt->fetchColumn() ?: '');
            }
            if ($pan === '' && !empty($exp['vendor_id'])) {
                $vPanStmt = $pdo->prepare('SELECT `pan_number` FROM `solar_vendors` WHERE `id` = ? LIMIT 1');
                $vPanStmt->execute([$exp['vendor_id']]);
                $pan = (string)($vPanStmt->fetchColumn() ?: '');
            }
            $effectiveRate = $tdsPercentage > 0 ? $tdsPercentage : accRound2(($tdsAmount / max(1.0, $amt)) * 100.0);
            $tdsId = 'tds-' . round(microtime(true) * 1000) . '-' . accRandHex(3);
            $pdo->prepare("INSERT INTO `solar_acc_tds_entries` (`id`, `section`, `party_type`, `party_id`, `party_name`, `pan_number`, `source_type`, `source_id`, `source_number`, `deduction_date`, `gross_amount`, `tds_rate`, `tds_amount`, `status`) VALUES (?, 'TDS-EXP', ?, ?, ?, ?, 'EXPENSE', ?, ?, ?, ?, ?, ?, 'DEDUCTED')")
                ->execute([$tdsId, $partyType, $partyId, $partyName, $pan, $exp['id'], $exp['expense_number'] ?? $exp['id'], $payDate, $amt, $effectiveRate, $tdsAmount]);
        }

        accLogAuditPhp($pdo, $actor, 'EXPENSES', 'PAY_EXPENSE', $id, $exp['expense_number'] ?? $id, 'Disbursed ₹' . number_format($netPayable, 2, '.', '') . ($tdsAmount > 0 ? ' (TDS ₹' . number_format($tdsAmount, 2, '.', '') . ')' : '') . ' for ' . ($exp['expense_number'] ?? $id) . " via {$bank['account_name']}");
        if ($startedTx) $pdo->commit();
        return [
            'id' => $id,
            'status' => 'PAID',
            'bankAccountId' => $bank['id'],
            'bankAccountName' => $bank['account_name'] ?? '',
            'netPayable' => $netPayable,
            'tdsAmount' => $tdsAmount,
            'journalEntryId' => $jeId
        ];
    } catch (Exception $e) {
        if ($startedTx && $pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
}

function accDeleteExpensePhp($pdo, $id, $actor) {
    ensureAccountingTablesPhp($pdo);
    $startedTx = !$pdo->inTransaction();
    if ($startedTx) $pdo->beginTransaction();
    $filesToCleanup = [];
    try {
        $es = $pdo->prepare('SELECT * FROM `solar_expenses` WHERE `id` = ? LIMIT 1 FOR UPDATE');
        $es->execute([$id]);
        $exp = $es->fetch(PDO::FETCH_ASSOC);
        if (!$exp) throw new Exception('Expense record not found.', 404);

        if (strtoupper((string)($exp['settlement_method'] ?? '')) === 'PAYROLL' || trim((string)($exp['payslip_id'] ?? '')) !== '') {
            $psLbl = !empty($exp['payslip_number']) ? $exp['payslip_number'] : $exp['payslip_id'];
            throw new Exception("Cannot delete expense claim because it is linked to Payslip {$psLbl}. Delete or update the payslip first.", 400);
        }

        $roleUpper = strtoupper(trim((string)($actor['role'] ?? '')));
        $isPrivileged = in_array($roleUpper, ['ADMIN', 'SUPER ADMIN', 'HR MANAGER', 'ACCOUNTANT'], true);
        if (!$isPrivileged) {
            $actorId = trim((string)($actor['id'] ?? ''));
            $actorEmpId = trim((string)($actor['employeeId'] ?? ''));
            $resolvedEmp = accResolveEmployeeProfileForClaimPhp($pdo, $actor);
            $expEmpId = trim((string)($exp['employee_id'] ?? ''));
            $allowedAliases = $resolvedEmp['aliasIds'] ?? array_values(array_unique(array_filter([$actorId, $actorEmpId, $resolvedEmp['employeeId'] ?? '', $resolvedEmp['employeeCode'] ?? ''])));
            $owns = ($expEmpId !== '' && in_array($expEmpId, $allowedAliases, true));
            if (!$owns) {
                throw new Exception('Forbidden: You can only delete your own pending expense claims.', 403);
            }
            if (!in_array(strtoupper((string)($exp['status'] ?? '')), ['PENDING_APPROVAL', 'REJECTED', 'DRAFT'], true)) {
                throw new Exception('Approved or paid expense claims cannot be deleted.', 400);
            }
        }

        $expDate = accToSqlDate($exp['expense_date'] ?? '') ?: accTodaySql();
        accAssertNotLockedPhp($pdo, $expDate);

        $tdsChk = $pdo->prepare("SELECT * FROM `solar_acc_tds_entries` WHERE `source_type` = 'EXPENSE' AND `source_id` = ? FOR UPDATE");
        $tdsChk->execute([$id]);
        foreach ($tdsChk->fetchAll(PDO::FETCH_ASSOC) ?: [] as $t) {
            if (strtoupper((string)($t['status'] ?? '')) === 'DEPOSITED') {
                $ch = !empty($t['challan_no']) ? ' (' . $t['challan_no'] . ')' : '';
                throw new Exception("Cannot delete expense because deducted TDS has already been deposited via challan{$ch}.", 400);
            }
        }
        $pdo->prepare("DELETE FROM `solar_acc_tds_entries` WHERE `source_type` = 'EXPENSE' AND `source_id` = ?")->execute([$id]);

        $jeStmt = $pdo->prepare("SELECT * FROM `solar_acc_journal_entries` WHERE (`id` = ? OR `id` = ? OR (`reference_type` IN ('EXPENSE_PAYMENT', 'EXPENSE_ACCRUAL') AND `reference_id` = ?)) FOR UPDATE");
        $jeStmt->execute([$exp['journal_entry_id'] ?? '', $exp['approval_journal_entry_id'] ?? '', $id]);
        $removedJournal = false;
        foreach ($jeStmt->fetchAll(PDO::FETCH_ASSOC) ?: [] as $je) {
            accAssertNotLockedPhp($pdo, accToSqlDate($je['entry_date'] ?? '') ?: $expDate);
            if (($je['status'] ?? '') === 'POSTED') {
                $jlStmt = $pdo->prepare('SELECT * FROM `solar_acc_journal_lines` WHERE `journal_id` = ? FOR UPDATE');
                $jlStmt->execute([$je['id']]);
                $restoredFromLines = false;
                foreach ($jlStmt->fetchAll(PDO::FETCH_ASSOC) ?: [] as $line) {
                    $lineBankId = trim((string)($line['bank_account_id'] ?? ''));
                    if ($lineBankId !== '') {
                        $restoreDelta = accRound2(floatval($line['credit'] ?? 0) - floatval($line['debit'] ?? 0));
                        if (abs($restoreDelta) > 0.001) {
                            $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?')->execute([$restoreDelta, $lineBankId]);
                        }
                        $restoredFromLines = true;
                    }
                }
                if (!$restoredFromLines && !empty($exp['bank_account_id']) && $je['id'] === ($exp['journal_entry_id'] ?? '')) {
                    $prevNet = isset($exp['net_payable']) && $exp['net_payable'] !== null
                        ? accRound2(floatval($exp['net_payable']))
                        : accRound2(max(0.0, floatval($exp['amount'] ?? 0) - floatval($exp['tds_amount'] ?? 0)));
                    if ($prevNet > 0) {
                        $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?')->execute([$prevNet, $exp['bank_account_id']]);
                    }
                }
            }
            $pdo->prepare('DELETE FROM `solar_acc_journal_lines` WHERE `journal_id` = ?')->execute([$je['id']]);
            $pdo->prepare('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?')->execute([$je['id']]);
            $removedJournal = true;
        }

        if ($removedJournal) {
            accRecalcBalancesPhp($pdo);
        }

        try {
            $attRows = $pdo->prepare('SELECT `file_path` FROM `solar_expense_attachments` WHERE `expense_id` = ?');
            $attRows->execute([$id]);
            foreach ($attRows->fetchAll(PDO::FETCH_ASSOC) ?: [] as $ar) {
                if (!empty($ar['file_path'])) $filesToCleanup[] = (string)$ar['file_path'];
            }
            $pdo->prepare('DELETE FROM `solar_expense_attachments` WHERE `expense_id` = ?')->execute([$id]);
        } catch (Exception $e) {}

        $pdo->prepare('DELETE FROM `solar_expenses` WHERE `id` = ?')->execute([$id]);
        accLogAuditPhp($pdo, $actor, 'EXPENSES', 'DELETE_EXPENSE', $id, $exp['expense_number'] ?? $id, ($removedJournal ? 'Deleted expense & reversed ledger entries for ' : 'Deleted expense ') . ($exp['expense_number'] ?? $id) . ' (₹' . number_format(floatval($exp['amount'] ?? 0), 2, '.', '') . ')');
        if ($startedTx) $pdo->commit();

        if (!empty($filesToCleanup) && function_exists('resolveUploadFilePathPhp')) {
            foreach ($filesToCleanup as $relPath) {
                $fp = resolveUploadFilePathPhp($relPath);
                if ($fp && file_exists($fp)) @unlink($fp);
            }
        }
    } catch (Exception $e) {
        if ($startedTx && $pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
}

function accPostPayrollJournalTxPhp($pdo, $ps, $settings = null, $psCols = null, $actor = null) {
    if (empty($ps) || empty($ps['id'])) return '';
    if (!empty($ps['journal_entry_id'])) return (string)$ps['journal_entry_id'];

    $exJe = $pdo->prepare("SELECT `id` FROM `solar_acc_journal_entries` WHERE `reference_type` = 'PAYROLL' AND `reference_id` = ? LIMIT 1");
    $exJe->execute([$ps['id']]);
    $exJeId = $exJe->fetchColumn();
    if ($exJeId) {
        $cols = $psCols ?: accGetTableColumnsPhp($pdo, 'solar_payslips');
        if (isset($cols['journal_entry_id'])) {
            $pdo->prepare('UPDATE `solar_payslips` SET `journal_entry_id` = ? WHERE `id` = ?')->execute([(string)$exJeId, $ps['id']]);
        }
        return (string)$exJeId;
    }

    $net = accRound2(floatval($ps['net_salary'] ?? ($ps['netPay'] ?? 0)));
    $tdsAmt = accRound2(max(0.0, floatval($ps['tds_amount'] ?? ($ps['tdsAmount'] ?? 0))));
    if ($net <= 0 && $tdsAmt <= 0) return '';

    $settings = $settings ?: accGetSettingsRowPhp($pdo);
    $entryDate = accToSqlDate($ps['payment_date'] ?? ($ps['paymentDate'] ?? ($ps['created_at'] ?? ''))) ?: accTodaySql();
    accAssertNotLockedPhp($pdo, $entryDate);

    $lcStmt = $pdo->prepare('SELECT `id`, `expense_number`, `amount`, `tds_amount`, `net_payable`, `approval_journal_entry_id`, `expense_account_id`, `category` FROM `solar_expenses` WHERE `payslip_id` = ? FOR UPDATE');
    $lcStmt->execute([$ps['id']]);
    $linkedClaims = $lcStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

    $accruedClaimsTotal = 0.0;
    $unaccruedClaimsTotal = 0.0;
    foreach ($linkedClaims as $c) {
        $claimNet = (isset($c['net_payable']) && floatval($c['net_payable']) > 0)
            ? accRound2(floatval($c['net_payable']))
            : accRound2(max(0.0, floatval($c['amount'] ?? 0) - floatval($c['tds_amount'] ?? 0)));
        if ($claimNet <= 0) continue;
        if (trim((string)($c['approval_journal_entry_id'] ?? '')) !== '') {
            $accruedClaimsTotal = accRound2($accruedClaimsTotal + $claimNet);
        } else {
            $unaccruedClaimsTotal = accRound2($unaccruedClaimsTotal + $claimNet);
        }
    }

    $embeddedClaimsTotal = accRound2(floatval($ps['expense_reimbursement_total'] ?? ($ps['totalExpenseReimbursements'] ?? 0)));
    if ($accruedClaimsTotal == 0.0 && $unaccruedClaimsTotal == 0.0 && $embeddedClaimsTotal > 0) {
        $unaccruedClaimsTotal = $embeddedClaimsTotal;
    }

    $totalDebitsNeeded = accRound2($net + $tdsAmt);
    $accruedPortion = accRound2(min($totalDebitsNeeded, $accruedClaimsTotal));
    $unaccruedPortion = accRound2(min(max(0.0, $totalDebitsNeeded - $accruedPortion), $unaccruedClaimsTotal));
    $salaryPart = accRound2(max(0.0, $totalDebitsNeeded - $accruedPortion - $unaccruedPortion));

    $bankId = trim((string)($ps['bank_account_id'] ?? ($ps['bankAccountId'] ?? '')));
    $payCoa = '';
    $resolvedBankId = '';
    if ($bankId !== '') {
        $bs = $pdo->prepare('SELECT * FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1');
        $bs->execute([$bankId]);
        $bank = $bs->fetch(PDO::FETCH_ASSOC);
        if ($bank) {
            $resolvedBankId = (string)$bank['id'];
            $isCashB = accGetRegisterBaseBehaviorPhp($pdo, $bank['account_type'] ?? 'BANK') === 'CASH';
            $payCoa = $bank['coa_account_id'] ?: ($isCashB ? ($settings['default_cash_account_id'] ?? 'acc-1010') : ($settings['default_bank_account_id'] ?? 'acc-1020'));
        }
    }
    if ($payCoa === '') {
        $isCash = stripos((string)($ps['payment_mode'] ?? ($ps['paymentMode'] ?? '')), 'cash') !== false;
        $payCoa = $isCash ? ($settings['default_cash_account_id'] ?? 'acc-1010') : ($settings['default_bank_account_id'] ?? 'acc-1020');
    }

    $empIdVal = $ps['employee_id'] ?? ($ps['employeeId'] ?? '');
    $empNameVal = $ps['employee_name'] ?? ($ps['employeeName'] ?? '');
    $lines = [];
    if ($salaryPart > 0) {
        $lines[] = [
            'accountId' => $settings['default_payroll_account_id'] ?? 'acc-5030',
            'description' => "Salary & Allowances - {$empNameVal}",
            'partyType' => 'EMPLOYEE',
            'partyId' => $empIdVal,
            'partyName' => $empNameVal,
            'debit' => $salaryPart,
            'credit' => 0
        ];
    }
    if ($accruedPortion > 0) {
        $lines[] = [
            'accountId' => 'acc-2200',
            'description' => 'Employee Expense Reimbursements Cleared (' . count($linkedClaims) . ' claims)',
            'partyType' => 'EMPLOYEE',
            'partyId' => $empIdVal,
            'partyName' => $empNameVal,
            'debit' => $accruedPortion,
            'credit' => 0
        ];
    }
    if ($unaccruedPortion > 0) {
        $lines[] = [
            'accountId' => 'acc-5040',
            'description' => "Employee Expense Reimbursements - {$empNameVal}",
            'partyType' => 'EMPLOYEE',
            'partyId' => $empIdVal,
            'partyName' => $empNameVal,
            'debit' => $unaccruedPortion,
            'credit' => 0
        ];
    }
    if ($net > 0) {
        $lines[] = [
            'accountId' => $payCoa,
            'description' => "Payroll Paid - {$empNameVal}",
            'partyType' => 'EMPLOYEE',
            'partyId' => $empIdVal,
            'partyName' => $empNameVal,
            'bankAccountId' => $resolvedBankId,
            'debit' => 0,
            'credit' => $net
        ];
    }
    if ($tdsAmt > 0) {
        $lines[] = [
            'accountId' => $settings['default_tds_account_id'] ?? 'acc-2150',
            'description' => "Payroll TDS Deducted - {$empNameVal}",
            'partyType' => 'EMPLOYEE',
            'partyId' => $empIdVal,
            'partyName' => $empNameVal,
            'debit' => 0,
            'credit' => $tdsAmt
        ];
    }

    if (count($lines) < 2) return '';

    $jeId = accInsertJournalTxPhp($pdo, [
        'entryDate' => $entryDate,
        'referenceType' => 'PAYROLL',
        'referenceId' => $ps['id'],
        'referenceNumber' => trim((string)($ps['month'] ?? '') . '-' . (string)($ps['year'] ?? ''), '-'),
        'narration' => "Payroll disbursement for {$empNameVal} (" . ($ps['month'] ?? '') . ' ' . ($ps['year'] ?? '') . ')' . ($accruedPortion > 0 ? ' · Reimbursements ₹' . number_format($accruedPortion, 2, '.', '') : ''),
        'status' => 'POSTED',
        'lines' => $lines
    ], $actor ?: ['id' => 'system', 'name' => 'Payroll System', 'role' => 'Admin']);

    if ($resolvedBankId !== '' && $net > 0) {
        $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?')->execute([$net, $resolvedBankId]);
    }

    $cols = $psCols ?: accGetTableColumnsPhp($pdo, 'solar_payslips');
    if (isset($cols['journal_entry_id'])) {
        $pdo->prepare('UPDATE `solar_payslips` SET `journal_entry_id` = ? WHERE `id` = ?')->execute([$jeId, $ps['id']]);
    }
    if (count($linkedClaims) > 0) {
        $pdo->prepare("UPDATE `solar_expenses` SET `status`='PAID',`settlement_method`='PAYROLL',`journal_entry_id`=?,`paid_at`=COALESCE(NULLIF(`paid_at`,''),?),`paid_by`=COALESCE(NULLIF(`paid_by`,''),?) WHERE `payslip_id`=?")
            ->execute([$jeId, gmdate('c'), trim((string)($actor['name'] ?? 'Payroll')), $ps['id']]);
    }
    return $jeId;
}

function accLinkAndFinalizePayslipExpensesTxPhp($pdo, $ps, $actor) {
    $rawIds = [];
    if (isset($ps['expenseClaimIds']) && is_array($ps['expenseClaimIds'])) {
        foreach ($ps['expenseClaimIds'] as $x) {
            $s = trim((string)$x);
            if ($s !== '') $rawIds[] = $s;
        }
    } elseif (isset($ps['expenseReimbursements']) && is_array($ps['expenseReimbursements'])) {
        foreach ($ps['expenseReimbursements'] as $x) {
            $s = trim((string)($x['claimId'] ?? ($x['id'] ?? '')));
            if ($s !== '') $rawIds[] = $s;
        }
    }
    $requestedIds = array_values(array_unique($rawIds));
    $isPaid = strtoupper((string)($ps['status'] ?? '')) === 'PAID';
    $nowIso = gmdate('c');
    $actorName = trim((string)($actor['name'] ?? 'Payroll Admin'));
    $payslipNumber = (string)($ps['payslipNumber'] ?? $ps['id']);

    $prevStmt = $pdo->prepare('SELECT * FROM `solar_expenses` WHERE `payslip_id` = ? FOR UPDATE');
    $prevStmt->execute([$ps['id']]);
    $reqSet = array_flip($requestedIds);
    foreach ($prevStmt->fetchAll(PDO::FETCH_ASSOC) ?: [] as $prev) {
        if (!isset($reqSet[$prev['id']])) {
            if (strtoupper((string)($prev['status'] ?? '')) === 'PAID' && $isPaid) {
                throw new Exception("Cannot remove already-paid claim {$prev['expense_number']} from a paid payslip.", 400);
            }
            $prevHist = accParseJsonArrayPhp($prev['approval_history_json'] ?? '');
            $prevHist[] = accBuildHistoryEntryPhp('UNLINKED_PAYROLL', $actor, "Removed from Payslip {$payslipNumber}");
            $pdo->prepare("UPDATE `solar_expenses` SET `payslip_id`='',`payslip_number`='',`settlement_method`='NONE',`reimbursed_in_payroll_at`=NULL,`approval_history_json`=? WHERE `id`=?")
                ->execute([json_encode($prevHist), $prev['id']]);
        }
    }

    $validatedItems = [];
    $totalReimbursement = 0.0;

    if (!empty($requestedIds)) {
        $ph = implode(',', array_fill(0, count($requestedIds), '?'));
        $cStmt = $pdo->prepare("SELECT * FROM `solar_expenses` WHERE `id` IN ({$ph}) FOR UPDATE");
        $cStmt->execute($requestedIds);
        $claimMap = [];
        foreach ($cStmt->fetchAll(PDO::FETCH_ASSOC) ?: [] as $r) {
            $claimMap[(string)$r['id']] = $r;
        }
        foreach ($requestedIds as $cid) {
            if (!isset($claimMap[$cid])) {
                throw new Exception("Referenced expense claim ({$cid}) was not found.", 400);
            }
            $c = $claimMap[$cid];
            $st = strtoupper((string)($c['status'] ?? ''));
            $sm = strtoupper((string)($c['settlement_method'] ?? 'NONE'));
            $exPsId = trim((string)($c['payslip_id'] ?? ''));
            if ($sm === 'SEPARATE_PAYMENT') {
                throw new Exception("Expense claim {$c['expense_number']} has already been reimbursed separately.", 400);
            }
            if ($exPsId !== '' && $exPsId !== $ps['id']) {
                $lbl = !empty($c['payslip_number']) ? $c['payslip_number'] : $exPsId;
                throw new Exception("Expense claim {$c['expense_number']} is already included in Payslip {$lbl}.", 400);
            }
            if (in_array($st, ['PENDING_APPROVAL', 'REJECTED', 'DRAFT'], true)) {
                throw new Exception("Expense claim {$c['expense_number']} ({$st}) must be approved before payroll inclusion.", 400);
            }
            if ($st === 'PAID' && $exPsId !== $ps['id']) {
                throw new Exception("Expense claim {$c['expense_number']} has already been paid.", 400);
            }
            $psEmpAliases = array_values(array_filter([trim((string)($ps['employeeId'] ?? ''))]));
            if (!empty($ps['employeeId'])) {
                try {
                    $empTbl = 'solar_employee';
                    $chkTbl = $pdo->query("SHOW TABLES LIKE 'solar_employee'")->fetchAll(PDO::FETCH_NUM);
                    if (empty($chkTbl)) $empTbl = 'solar_employees';
                    $colChk = $pdo->query("SHOW COLUMNS FROM `{$empTbl}` LIKE 'auth_uid'")->fetchAll(PDO::FETCH_NUM);
                    $hasAuthUid = !empty($colChk);
                    if ($hasAuthUid) {
                        $eStmt = $pdo->prepare("SELECT `id`, `auth_uid`, `employee_code` FROM `{$empTbl}` WHERE `id` = ? OR `auth_uid` = ? OR (`employee_code` != '' AND `employee_code` = ?) LIMIT 1");
                        $eStmt->execute([$ps['employeeId'], $ps['employeeId'], $ps['employeeId']]);
                    } else {
                        $eStmt = $pdo->prepare("SELECT `id`, `employee_code` FROM `{$empTbl}` WHERE `id` = ? OR (`employee_code` != '' AND `employee_code` = ?) LIMIT 1");
                        $eStmt->execute([$ps['employeeId'], $ps['employeeId']]);
                    }
                    $eRow = $eStmt->fetch(PDO::FETCH_ASSOC);
                    if ($eRow) {
                        if (!empty($eRow['id'])) $psEmpAliases[] = trim((string)$eRow['id']);
                        if (!empty($eRow['auth_uid'])) $psEmpAliases[] = trim((string)$eRow['auth_uid']);
                        if (!empty($eRow['employee_code'])) $psEmpAliases[] = trim((string)$eRow['employee_code']);
                    }
                } catch (Exception $e) {}
            }
            $psEmpAliases = array_values(array_unique(array_filter($psEmpAliases)));
            $claimEmpId = trim((string)($c['employee_id'] ?? ''));
            if ($claimEmpId !== '' && !empty($psEmpAliases) && !in_array($claimEmpId, $psEmpAliases, true)) {
                throw new Exception("Expense claim {$c['expense_number']} belongs to a different employee.", 400);
            }

            $claimNet = (isset($c['net_payable']) && floatval($c['net_payable']) > 0)
                ? accRound2(floatval($c['net_payable']))
                : accRound2(max(0.0, floatval($c['amount'] ?? 0) - floatval($c['tds_amount'] ?? 0)));
            $atts = accParseJsonArrayPhp($c['attachments_json'] ?? '');
            $totalReimbursement = accRound2($totalReimbursement + $claimNet);
            $validatedItems[] = [
                'claimId' => $c['id'],
                'expenseNumber' => $c['expense_number'],
                'expenseDate' => accToSqlDate($c['expense_date'] ?? '') ?: '',
                'category' => $c['category'] ?: 'Expense',
                'description' => $c['description'] ?: ($c['notes'] ?: ($c['category'] ?: 'Expense Reimbursement')),
                'amount' => $claimNet,
                'attachmentCount' => !empty($atts) ? count($atts) : (!empty($c['receipt_url']) ? 1 : 0),
                'approvalJournalEntryId' => $c['approval_journal_entry_id'] ?? ''
            ];

            $hist = accParseJsonArrayPhp($c['approval_history_json'] ?? '');
            if ($exPsId !== $ps['id']) {
                $hist[] = accBuildHistoryEntryPhp('LINKED_PAYROLL', $actor, "Included in Payslip {$payslipNumber} ({$ps['month']})", ['settlementMethod' => 'PAYROLL']);
            }
            if ($isPaid && $st !== 'PAID') {
                $hist[] = accBuildHistoryEntryPhp('PAID', $actor, "Reimbursed via Payroll ({$payslipNumber})", ['settlementMethod' => 'PAYROLL']);
            }

            $pdo->prepare("UPDATE `solar_expenses` SET `payslip_id`=?,`payslip_number`=?,`settlement_method`='PAYROLL',`reimbursed_in_payroll_at`=COALESCE(`reimbursed_in_payroll_at`,?),`status`=?,`payment_mode`=?,`bank_account_id`=COALESCE(NULLIF(?,''),`bank_account_id`),`paid_at`=?,`paid_by`=?,`approval_history_json`=? WHERE `id`=?")
                ->execute([
                    $ps['id'],
                    $payslipNumber,
                    $nowIso,
                    $isPaid ? 'PAID' : 'APPROVED',
                    $isPaid ? ($ps['paymentMode'] ?: 'Payroll Transfer') : ($c['payment_mode'] ?: 'Payroll Transfer'),
                    $isPaid ? trim((string)($ps['bankAccountId'] ?? '')) : '',
                    $isPaid ? ($c['paid_at'] ?: $nowIso) : ($c['paid_at'] ?? null),
                    $isPaid ? ($c['paid_by'] ?: $actorName) : ($c['paid_by'] ?? ''),
                    json_encode($hist),
                    $c['id']
                ]);
        }
    }

    $journalEntryId = '';
    if ($isPaid && trim((string)($ps['bankAccountId'] ?? '')) !== '') {
        $psStmt = $pdo->prepare('SELECT * FROM `solar_payslips` WHERE `id` = ? LIMIT 1 FOR UPDATE');
        $psStmt->execute([$ps['id']]);
        $psRow = $psStmt->fetch(PDO::FETCH_ASSOC);
        if ($psRow && trim((string)($psRow['journal_entry_id'] ?? '')) === '') {
            $psRow['bank_account_id'] = $ps['bankAccountId'];
            $postedId = accPostPayrollJournalTxPhp($pdo, $psRow, null, null, $actor);
            if ($postedId !== '') $journalEntryId = $postedId;
        } elseif (!empty($psRow['journal_entry_id'])) {
            $journalEntryId = (string)$psRow['journal_entry_id'];
        }
    }

    return [
        'expenseReimbursements' => $validatedItems,
        'totalExpenseReimbursements' => $totalReimbursement,
        'journalEntryId' => $journalEntryId
    ];
}

function accMapExpenseClaimRowPhp($r, $attachmentsMap = []) {
    $expDate = accToSqlDate($r['expense_date'] ?? '') ?: '';
    $amt = accRound2(floatval($r['amount'] ?? 0));
    $tdsPct = accRound2(floatval($r['tds_percentage'] ?? 0));
    $tdsAmt = accRound2(floatval($r['tds_amount'] ?? 0));
    $netPay = (isset($r['net_payable']) && floatval($r['net_payable']) > 0)
        ? accRound2(floatval($r['net_payable']))
        : accRound2(max(0.0, $amt - $tdsAmt));
    $fromTable = $attachmentsMap[$r['id']] ?? [];
    $fromJson = accParseJsonArrayPhp($r['attachments_json'] ?? '');
    $attachments = !empty($fromTable) ? $fromTable : $fromJson;

    return [
        'id' => $r['id'],
        'expenseNumber' => $r['expense_number'],
        'projectId' => $r['project_id'] ?? '',
        'projectCode' => $r['project_code'] ?? '',
        'vendorId' => $r['vendor_id'] ?? '',
        'vendorName' => $r['vendor_name'] ?? ($r['employee_name'] ?? ''),
        'creditorId' => $r['creditor_id'] ?? '',
        'creditorName' => $r['creditor_name'] ?? '',
        'category' => $r['category'] ?? 'Travel & Food',
        'amount' => $amt,
        'tdsPercentage' => $tdsPct,
        'tdsAmount' => $tdsAmt,
        'netPayable' => $netPay,
        'expenseDate' => $expDate,
        'date' => $expDate,
        'payrollMonth' => $r['payroll_month'] ?: ($expDate !== '' ? substr($expDate, 0, 7) : ''),
        'paymentMode' => $r['payment_mode'] ?? 'Bank Transfer',
        'referenceNo' => $r['reference_no'] ?? '',
        'description' => $r['description'] ?: ($r['notes'] ?? ''),
        'notes' => $r['notes'] ?? '',
        'receiptUrl' => $r['receipt_url'] ?: ($attachments[0]['fileUrl'] ?? ''),
        'attachments' => $attachments,
        'approvedBy' => $r['approved_by'] ?? '',
        'expenseType' => $r['expense_type'] ?? 'REIMBURSEMENT',
        'isEmployeeClaim' => !empty($r['is_employee_claim']) || strtoupper((string)($r['expense_type'] ?? '')) === 'REIMBURSEMENT',
        'status' => $r['status'] ?? 'PENDING_APPROVAL',
        'employeeId' => $r['employee_id'] ?? '',
        'employeeName' => $r['employee_name'] ?? '',
        'gstAmount' => floatval($r['gst_amount'] ?? 0),
        'itcEligible' => !empty($r['itc_eligible']),
        'bankAccountId' => $r['bank_account_id'] ?? '',
        'expenseAccountId' => $r['expense_account_id'] ?? '',
        'journalEntryId' => $r['journal_entry_id'] ?? '',
        'approvalJournalEntryId' => $r['approval_journal_entry_id'] ?? '',
        'submittedBy' => $r['submitted_by'] ?? ($r['employee_name'] ?? ''),
        'submittedAt' => $r['submitted_at'] ?? ($r['created_at'] ?? ''),
        'reviewedBy' => $r['reviewed_by'] ?? ($r['approved_by'] ?? ''),
        'reviewedAt' => $r['reviewed_at'] ?? ($r['approved_at'] ?? ''),
        'approvedAt' => $r['approved_at'] ?? '',
        'rejectionReason' => $r['rejection_reason'] ?? '',
        'approvalHistory' => accParseJsonArrayPhp($r['approval_history_json'] ?? ''),
        'settlementMethod' => $r['settlement_method'] ?? 'NONE',
        'payslipId' => $r['payslip_id'] ?? '',
        'payslipNumber' => $r['payslip_number'] ?? '',
        'reimbursedInPayrollAt' => $r['reimbursed_in_payroll_at'] ?? '',
        'paidAt' => $r['paid_at'] ?? '',
        'paidBy' => $r['paid_by'] ?? '',
        'tallySyncStatus' => $r['tally_sync_status'] ?? 'NOT SYNCED',
        'createdAt' => $r['created_at'] ?? null
    ];
}

function accFetchExpenseAttachmentsMapPhp($pdo, $expIds) {
    $map = [];
    if (empty($expIds)) return $map;
    try {
        $ph = implode(',', array_fill(0, count($expIds), '?'));
        $st = $pdo->prepare("SELECT * FROM `solar_expense_attachments` WHERE `expense_id` IN ({$ph}) ORDER BY `uploaded_at` ASC");
        $st->execute(array_values($expIds));
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) ?: [] as $a) {
            $eid = (string)$a['expense_id'];
            if (!isset($map[$eid])) $map[$eid] = [];
            $map[$eid][] = [
                'id' => $a['id'],
                'expenseId' => $eid,
                'fileName' => $a['file_name'],
                'fileUrl' => $a['file_url'],
                'mimeType' => $a['mime_type'],
                'fileSize' => intval($a['file_size'] ?? 0),
                'uploadedAt' => $a['uploaded_at'] ?? '',
                'uploadedBy' => $a['uploaded_by'] ?? ''
            ];
        }
    } catch (Exception $e) {}
    return $map;
}

function accGetEmployeeExpenseClaimsPhp($pdo, $actor, $filters = []) {
    ensureAccountingTablesPhp($pdo);
    $roleUpper = strtoupper(trim((string)($actor['role'] ?? '')));
    $canReview = in_array($roleUpper, ['ADMIN', 'SUPER ADMIN', 'HR MANAGER', 'ACCOUNTANT'], true);
    $myEmployee = accResolveEmployeeProfileForClaimPhp($pdo, $actor);
    $myIdVariants = $myEmployee['aliasIds'] ?? array_values(array_unique(array_filter([
        $myEmployee['employeeId'] ?? '',
        $myEmployee['employeeCode'] ?? '',
        trim((string)($actor['id'] ?? '')),
        trim((string)($actor['employeeId'] ?? ''))
    ])));

    $requestedScope = strtolower(trim((string)($filters['scope'] ?? '')));
    $restrictToSelf = !$canReview || $requestedScope === 'mine';
    $filterStatus = strtoupper(trim((string)($filters['status'] ?? '')));
    $filterMonth = trim((string)($filters['month'] ?? ''));
    $filterEmpId = trim((string)($filters['employeeId'] ?? ''));

    $whereParts = [];
    $params = [];

    if ($restrictToSelf) {
        if (empty($myIdVariants)) {
            $whereParts[] = '1 = 0';
        } else {
            $ph = implode(',', array_fill(0, count($myIdVariants), '?'));
            $whereParts[] = "`employee_id` IN ({$ph})";
            $params = array_merge($params, $myIdVariants);
        }
    } else {
        $whereParts[] = "(`is_employee_claim` = 1 OR `expense_type` = 'REIMBURSEMENT' OR (`employee_id` IS NOT NULL AND `employee_id` != ''))";
        if ($filterEmpId !== '' && strtoupper($filterEmpId) !== 'ALL') {
            $empAliases = [$filterEmpId];
            try {
                $targetProf = accResolveEmployeeProfileForClaimPhp($pdo, $actor, $filterEmpId);
                if (!empty($targetProf['aliasIds'])) {
                    $empAliases = $targetProf['aliasIds'];
                }
            } catch (Exception $e) {}
            $ph = implode(',', array_fill(0, count($empAliases), '?'));
            $whereParts[] = "`employee_id` IN ({$ph})";
            $params = array_merge($params, $empAliases);
        }
    }

    if ($filterStatus !== '' && $filterStatus !== 'ALL') {
        $whereParts[] = 'UPPER(`status`) = ?';
        $params[] = $filterStatus;
    }

    if ($filterMonth !== '' && preg_match('/^\d{4}-\d{2}$/', $filterMonth)) {
        $whereParts[] = '(`payroll_month` = ? OR LEFT(`expense_date`, 7) = ?)';
        $params[] = $filterMonth;
        $params[] = $filterMonth;
    }

    $whereClause = !empty($whereParts) ? ('WHERE ' . implode(' AND ', $whereParts)) : '';
    $st = $pdo->prepare("SELECT * FROM `solar_expenses` {$whereClause} ORDER BY FIELD(`status`, 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'PAID'), `expense_date` DESC, `created_at` DESC");
    $st->execute($params);
    $rows = $st->fetchAll(PDO::FETCH_ASSOC) ?: [];

    $attMap = accFetchExpenseAttachmentsMapPhp($pdo, array_map(fn($r) => $r['id'], $rows));
    $claims = array_map(fn($r) => accMapExpenseClaimRowPhp($r, $attMap), $rows);

    $ledgerByEmp = [];
    $summary = [
        'totalCount' => count($claims),
        'pendingCount' => 0, 'pendingAmount' => 0.0,
        'approvedUnpaidCount' => 0, 'approvedUnpaidAmount' => 0.0,
        'paidPayrollCount' => 0, 'paidPayrollAmount' => 0.0,
        'paidSeparateCount' => 0, 'paidSeparateAmount' => 0.0,
        'rejectedCount' => 0, 'rejectedAmount' => 0.0
    ];

    foreach ($claims as $c) {
        $st = strtoupper((string)($c['status'] ?? ''));
        $sm = strtoupper((string)($c['settlementMethod'] ?? 'NONE'));
        $val = accRound2(floatval($c['netPayable'] ?? ($c['amount'] ?? 0)));
        $empKey = $c['employeeId'] ?: ($c['employeeName'] ?: 'unknown');
        if (!isset($ledgerByEmp[$empKey])) {
            $ledgerByEmp[$empKey] = [
                'employeeId' => $c['employeeId'] ?: $empKey,
                'employeeName' => $c['employeeName'] ?: 'Employee',
                'totalSubmitted' => 0.0,
                'pendingAmount' => 0.0,
                'approvedLiabilityAmount' => 0.0,
                'paidPayrollAmount' => 0.0,
                'paidSeparateAmount' => 0.0,
                'rejectedAmount' => 0.0,
                'claimCount' => 0
            ];
        }
        $ledgerByEmp[$empKey]['claimCount']++;
        if ($st === 'PENDING_APPROVAL') {
            $summary['pendingCount']++;
            $summary['pendingAmount'] = accRound2($summary['pendingAmount'] + $val);
            $ledgerByEmp[$empKey]['pendingAmount'] = accRound2($ledgerByEmp[$empKey]['pendingAmount'] + $val);
            $ledgerByEmp[$empKey]['totalSubmitted'] = accRound2($ledgerByEmp[$empKey]['totalSubmitted'] + $val);
        } elseif ($st === 'APPROVED') {
            $summary['approvedUnpaidCount']++;
            $summary['approvedUnpaidAmount'] = accRound2($summary['approvedUnpaidAmount'] + $val);
            $ledgerByEmp[$empKey]['approvedLiabilityAmount'] = accRound2($ledgerByEmp[$empKey]['approvedLiabilityAmount'] + $val);
            $ledgerByEmp[$empKey]['totalSubmitted'] = accRound2($ledgerByEmp[$empKey]['totalSubmitted'] + $val);
        } elseif ($st === 'PAID') {
            $ledgerByEmp[$empKey]['totalSubmitted'] = accRound2($ledgerByEmp[$empKey]['totalSubmitted'] + $val);
            if ($sm === 'PAYROLL') {
                $summary['paidPayrollCount']++;
                $summary['paidPayrollAmount'] = accRound2($summary['paidPayrollAmount'] + $val);
                $ledgerByEmp[$empKey]['paidPayrollAmount'] = accRound2($ledgerByEmp[$empKey]['paidPayrollAmount'] + $val);
            } else {
                $summary['paidSeparateCount']++;
                $summary['paidSeparateAmount'] = accRound2($summary['paidSeparateAmount'] + $val);
                $ledgerByEmp[$empKey]['paidSeparateAmount'] = accRound2($ledgerByEmp[$empKey]['paidSeparateAmount'] + $val);
            }
        } elseif ($st === 'REJECTED') {
            $summary['rejectedCount']++;
            $summary['rejectedAmount'] = accRound2($summary['rejectedAmount'] + $val);
            $ledgerByEmp[$empKey]['rejectedAmount'] = accRound2($ledgerByEmp[$empKey]['rejectedAmount'] + $val);
        }
    }

    $ledgerList = array_values($ledgerByEmp);
    usort($ledgerList, fn($a, $b) => $b['approvedLiabilityAmount'] <=> $a['approvedLiabilityAmount']);

    return [
        'canReview' => $canReview,
        'canPay' => in_array($roleUpper, ['ADMIN', 'SUPER ADMIN', 'ACCOUNTANT'], true),
        'myEmployee' => $myEmployee,
        'claims' => $claims,
        'summary' => $summary,
        'employeeLedger' => $ledgerList
    ];
}

function accAssertCanAccessExpenseClaimPhp($pdo, $expenseId, $actor, $requireEdit = false) {
    ensureAccountingTablesPhp($pdo);
    $st = $pdo->prepare('SELECT * FROM `solar_expenses` WHERE `id` = ? LIMIT 1');
    $st->execute([$expenseId]);
    $exp = $st->fetch(PDO::FETCH_ASSOC);
    if (!$exp) throw new Exception('Expense claim not found.', 404);

    $roleUpper = strtoupper(trim((string)($actor['role'] ?? '')));
    $isPrivileged = in_array($roleUpper, ['ADMIN', 'SUPER ADMIN', 'HR MANAGER', 'ACCOUNTANT'], true);
    if ($isPrivileged) {
        if ($requireEdit && (strtoupper((string)($exp['status'] ?? '')) === 'PAID' || strtoupper((string)($exp['settlement_method'] ?? '')) === 'PAYROLL')) {
            throw new Exception('Settled or paid expense claims cannot be modified.', 400);
        }
        return $exp;
    }

    $caller = accResolveEmployeeProfileForClaimPhp($pdo, $actor);
    $expEmp = trim((string)($exp['employee_id'] ?? ''));
    $callerAliases = $caller['aliasIds'] ?? array_filter([$caller['employeeId'] ?? '', $caller['employeeCode'] ?? '', trim((string)($actor['id'] ?? ''))]);
    $ownerMatch = ($expEmp !== '' && in_array($expEmp, $callerAliases, true));
    if (!$ownerMatch) {
        throw new Exception('Forbidden: You do not have permission to access this expense claim.', 403);
    }
    if ($requireEdit && !in_array(strtoupper((string)($exp['status'] ?? '')), ['PENDING_APPROVAL', 'REJECTED', 'DRAFT'], true)) {
        throw new Exception('Attachments on approved or paid claims cannot be modified.', 400);
    }
    return $exp;
}

function accSaveEmployeeExpenseClaimPhp($pdo, $data, $actor, $uploadedAttachmentRecords = []) {
    ensureAccountingTablesPhp($pdo);
    $amount = accRound2(floatval($data['amount'] ?? 0));
    if (!is_finite($amount) || $amount <= 0) {
        throw new Exception('Claim amount must be greater than zero.', 400);
    }
    $expDate = accToSqlDate($data['expenseDate'] ?? ($data['date'] ?? ''));
    if (!$expDate) {
        throw new Exception('Valid expense date (YYYY-MM-DD) is required.', 400);
    }
    $category = trim((string)($data['category'] ?? ''));
    if ($category === '') {
        throw new Exception('Expense category is required.', 400);
    }
    $description = trim((string)($data['description'] ?? ($data['notes'] ?? '')));
    if (strlen($description) < 3) {
        throw new Exception('Please provide a clear description (minimum 3 characters).', 400);
    }

    $pdo->beginTransaction();
    try {
        $targetEmp = accResolveEmployeeProfileForClaimPhp($pdo, $actor, (string)($data['employeeId'] ?? ''));
        $id = trim((string)($data['id'] ?? '')) ?: ('exp-' . round(microtime(true) * 1000) . '-' . accRandHex(3));

        $exStmt = $pdo->prepare('SELECT * FROM `solar_expenses` WHERE `id` = ? LIMIT 1 FOR UPDATE');
        $exStmt->execute([$id]);
        $existing = $exStmt->fetch(PDO::FETCH_ASSOC);
        $roleUpper = strtoupper(trim((string)($actor['role'] ?? '')));
        $isPrivileged = in_array($roleUpper, ['ADMIN', 'SUPER ADMIN', 'HR MANAGER', 'ACCOUNTANT'], true);

        if ($existing) {
            $existingEmpId = trim((string)($existing['employee_id'] ?? ''));
            $targetAliases = $targetEmp['aliasIds'] ?? array_filter([$targetEmp['employeeId'] ?? '', trim((string)($actor['id'] ?? ''))]);
            if (!$isPrivileged && ($existingEmpId === '' || !in_array($existingEmpId, $targetAliases, true))) {
                throw new Exception('Forbidden: You can only edit your own expense claims.', 403);
            }
            $curStatus = strtoupper((string)($existing['status'] ?? ''));
            if ($curStatus === 'PAID' || strtoupper((string)($existing['settlement_method'] ?? '')) === 'PAYROLL') {
                throw new Exception('Paid or payroll-settled expense claims cannot be edited.', 400);
            }
            if (!$isPrivileged && !in_array($curStatus, ['PENDING_APPROVAL', 'REJECTED', 'DRAFT'], true)) {
                throw new Exception('Approved expense claims cannot be edited by employees.', 400);
            }
        } else {
            $refTrimmed = trim((string)($data['referenceNo'] ?? ''));
            if ($refTrimmed !== '') {
                $dupRefStmt = $pdo->prepare("SELECT `id`, `expense_number` FROM `solar_expenses` WHERE `employee_id` = ? AND `reference_no` = ? AND `amount` = ? AND `status` != 'REJECTED' LIMIT 1 FOR UPDATE");
                $dupRefStmt->execute([$targetEmp['employeeId'], $refTrimmed, $amount]);
                $dupRef = $dupRefStmt->fetch(PDO::FETCH_ASSOC);
                if ($dupRef) {
                    throw new Exception("Duplicate claim prevented: {$dupRef['expense_number']} with reference \"{$refTrimmed}\" and amount ₹" . number_format($amount, 2, '.', '') . " is already submitted.", 409);
                }
            }
            $dupRecentStmt = $pdo->prepare("SELECT `id`, `expense_number` FROM `solar_expenses` WHERE `employee_id` = ? AND `expense_date` = ? AND `category` = ? AND `amount` = ? AND COALESCE(`description`, `notes`, '') = ? AND `created_at` >= (NOW() - INTERVAL 15 SECOND) LIMIT 1 FOR UPDATE");
            $dupRecentStmt->execute([$targetEmp['employeeId'], $expDate, $category, $amount, $description]);
            $dupRecent = $dupRecentStmt->fetch(PDO::FETCH_ASSOC);
            if ($dupRecent) {
                throw new Exception("Duplicate submission prevented: Claim {$dupRecent['expense_number']} with identical details was just submitted.", 409);
            }
        }

        $projectId = trim((string)($data['projectId'] ?? ''));
        $projectCode = trim((string)($data['projectCode'] ?? ''));
        if ($projectId !== '') {
            $pStmt = $pdo->prepare('SELECT `project_code` FROM `solar_projects` WHERE `id` = ? LIMIT 1');
            $pStmt->execute([$projectId]);
            $pCode = $pStmt->fetchColumn();
            if ($pCode) $projectCode = (string)$pCode;
        }

        $expNo = !empty($existing['expense_number']) ? (string)$existing['expense_number'] : (trim((string)($data['expenseNumber'] ?? '')) ?: ('CLM-' . substr($expDate, 0, 4) . '-' . accRandDigits(4)));
        $payrollMonth = substr($expDate, 0, 7);
        $expAccId = accResolveEmployeeExpenseCoaIdPhp($category, $data['expenseAccountId'] ?? ($existing['expense_account_id'] ?? ''));
        $paymentMode = trim((string)($data['paymentMode'] ?? 'Self Paid (To Reimburse)'));
        $referenceNo = trim((string)($data['referenceNo'] ?? ''));
        $notes = trim((string)($data['notes'] ?? ''));
        $nowIso = gmdate('c');
        $actorName = trim((string)($actor['name'] ?? ($actor['email'] ?? $targetEmp['employeeName'])));

        $attStmt = $pdo->prepare('SELECT * FROM `solar_expense_attachments` WHERE `expense_id` = ? ORDER BY `uploaded_at` ASC');
        $attStmt->execute([$id]);
        $mergedAtts = [];
        foreach ($attStmt->fetchAll(PDO::FETCH_ASSOC) ?: [] as $a) {
            $mergedAtts[] = [
                'id' => $a['id'],
                'expenseId' => $a['expense_id'],
                'fileName' => $a['file_name'],
                'fileUrl' => $a['file_url'],
                'mimeType' => $a['mime_type'],
                'fileSize' => intval($a['file_size'] ?? 0),
                'uploadedAt' => $a['uploaded_at'] ?? '',
                'uploadedBy' => $a['uploaded_by'] ?? ''
            ];
        }
        foreach ($uploadedAttachmentRecords as $up) {
            $pdo->prepare("INSERT INTO `solar_expense_attachments` (`id`, `expense_id`, `file_name`, `file_url`, `file_path`, `mime_type`, `file_size`, `uploaded_by`, `uploaded_at`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
                ->execute([$up['id'], $id, $up['fileName'], $up['fileUrl'], $up['filePath'], $up['mimeType'], $up['fileSize'], $up['uploadedBy'], $up['uploadedAt']]);
            $mergedAtts[] = [
                'id' => $up['id'],
                'expenseId' => $id,
                'fileName' => $up['fileName'],
                'fileUrl' => $up['fileUrl'],
                'mimeType' => $up['mimeType'],
                'fileSize' => $up['fileSize'],
                'uploadedAt' => $up['uploadedAt'],
                'uploadedBy' => $up['uploadedBy']
            ];
        }

        $history = $existing ? accParseJsonArrayPhp($existing['approval_history_json'] ?? '') : [];
        $actLabel = $existing ? (strtoupper((string)($existing['status'] ?? '')) === 'REJECTED' ? 'RESUBMITTED' : 'UPDATED') : 'SUBMITTED';
        $history[] = accBuildHistoryEntryPhp($actLabel, $actor, $notes !== '' ? $notes : $description);

        if (!empty($existing['approval_journal_entry_id'])) {
            accAssertNotLockedPhp($pdo, accToSqlDate($existing['expense_date'] ?? '') ?: $expDate);
            $pdo->prepare('DELETE FROM `solar_acc_journal_lines` WHERE `journal_id` = ?')->execute([$existing['approval_journal_entry_id']]);
            $pdo->prepare('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?')->execute([$existing['approval_journal_entry_id']]);
            accRecalcBalancesPhp($pdo);
        }

        $firstUrl = $mergedAtts[0]['fileUrl'] ?? trim((string)($data['receiptUrl'] ?? ($existing['receipt_url'] ?? '')));

        $pdo->prepare("INSERT INTO `solar_expenses` (`id`,`expense_number`,`project_id`,`project_code`,`vendor_id`,`vendor_name`,`creditor_id`,`creditor_name`,`category`,`amount`,`tds_percentage`,`tds_amount`,`net_payable`,`expense_date`,`payroll_month`,`payment_mode`,`reference_no`,`description`,`notes`,`receipt_url`,`attachments_json`,`expense_type`,`is_employee_claim`,`status`,`employee_id`,`employee_name`,`gst_amount`,`itc_eligible`,`bank_account_id`,`expense_account_id`,`journal_entry_id`,`approval_journal_entry_id`,`submitted_by`,`submitted_at`,`approved_by`,`approved_at`,`reviewed_by`,`reviewed_at`,`rejection_reason`,`approval_history_json`,`settlement_method`,`payslip_id`,`payslip_number`,`tally_sync_status`) VALUES (?, ?, ?, ?, '', ?, '', '', ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'REIMBURSEMENT', 1, 'PENDING_APPROVAL', ?, ?, 0, 0, '', ?, '', '', ?, ?, '', NULL, '', NULL, '', ?, 'NONE', '', '', 'NOT SYNCED') ON DUPLICATE KEY UPDATE `project_id`=VALUES(`project_id`),`project_code`=VALUES(`project_code`),`vendor_name`=VALUES(`vendor_name`),`category`=VALUES(`category`),`amount`=VALUES(`amount`),`net_payable`=VALUES(`net_payable`),`expense_date`=VALUES(`expense_date`),`payroll_month`=VALUES(`payroll_month`),`payment_mode`=VALUES(`payment_mode`),`reference_no`=VALUES(`reference_no`),`description`=VALUES(`description`),`notes`=VALUES(`notes`),`receipt_url`=VALUES(`receipt_url`),`attachments_json`=VALUES(`attachments_json`),`expense_type`='REIMBURSEMENT',`is_employee_claim`=1,`status`='PENDING_APPROVAL',`employee_id`=VALUES(`employee_id`),`employee_name`=VALUES(`employee_name`),`expense_account_id`=VALUES(`expense_account_id`),`approval_journal_entry_id`='',`approved_by`='',`approved_at`=NULL,`rejection_reason`='',`approval_history_json`=VALUES(`approval_history_json`)")
            ->execute([
                $id, $expNo, $projectId, $projectCode, $targetEmp['employeeName'], $category,
                $amount, $amount, $expDate, $payrollMonth, $paymentMode, $referenceNo,
                $description, $notes, $firstUrl, json_encode($mergedAtts),
                $targetEmp['employeeId'], $targetEmp['employeeName'], $expAccId,
                $actorName, $existing['submitted_at'] ?? $nowIso, json_encode($history)
            ]);

        accLogAuditPhp($pdo, $actor, 'EXPENSES', $existing ? 'UPDATE_EXPENSE_CLAIM' : 'SUBMIT_EXPENSE_CLAIM', $id, $expNo, ($existing ? 'Resubmitted/updated' : 'Submitted') . " employee expense claim {$expNo} by {$targetEmp['employeeName']} for ₹" . number_format($amount, 2, '.', '') . " ({$category})");
        $pdo->commit();

        $savedStmt = $pdo->prepare('SELECT * FROM `solar_expenses` WHERE `id` = ? LIMIT 1');
        $savedStmt->execute([$id]);
        $savedRow = $savedStmt->fetch(PDO::FETCH_ASSOC);
        return accMapExpenseClaimRowPhp($savedRow, [$id => $mergedAtts]);
    } catch (Exception $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
}

function accAddAttachmentToExpenseClaimPhp($pdo, $expenseId, $attachment, $actor) {
    accAssertCanAccessExpenseClaimPhp($pdo, $expenseId, $actor, true);
    $pdo->prepare("INSERT INTO `solar_expense_attachments` (`id`,`expense_id`,`file_name`,`file_url`,`file_path`,`mime_type`,`file_size`,`uploaded_by`,`uploaded_at`) VALUES (?,?,?,?,?,?,?,?,?)")
        ->execute([$attachment['id'], $expenseId, $attachment['fileName'], $attachment['fileUrl'], $attachment['filePath'], $attachment['mimeType'], $attachment['fileSize'], $attachment['uploadedBy'], $attachment['uploadedAt']]);
    $attMap = accFetchExpenseAttachmentsMapPhp($pdo, [$expenseId]);
    $mapped = $attMap[$expenseId] ?? [];
    $pdo->prepare("UPDATE `solar_expenses` SET `attachments_json`=?, `receipt_url`=COALESCE(NULLIF(`receipt_url`,''),?) WHERE `id`=?")
        ->execute([json_encode($mapped), $mapped[0]['fileUrl'] ?? '', $expenseId]);
    return $mapped;
}

function accRemoveAttachmentFromExpenseClaimPhp($pdo, $expenseId, $attId, $actor) {
    accAssertCanAccessExpenseClaimPhp($pdo, $expenseId, $actor, true);
    $st = $pdo->prepare('SELECT * FROM `solar_expense_attachments` WHERE `id` = ? AND `expense_id` = ? LIMIT 1');
    $st->execute([$attId, $expenseId]);
    $removed = $st->fetch(PDO::FETCH_ASSOC) ?: null;
    $pdo->prepare('DELETE FROM `solar_expense_attachments` WHERE `id` = ? AND `expense_id` = ?')->execute([$attId, $expenseId]);
    $attMap = accFetchExpenseAttachmentsMapPhp($pdo, [$expenseId]);
    $mapped = $attMap[$expenseId] ?? [];
    $pdo->prepare('UPDATE `solar_expenses` SET `attachments_json`=?, `receipt_url`=? WHERE `id`=?')
        ->execute([json_encode($mapped), $mapped[0]['fileUrl'] ?? '', $expenseId]);
    return ['removed' => $removed, 'attachments' => $mapped];
}

function accHandleEmployeeExpenseClaimsRoutePhp($pdo, $cleanPath, $method, $body, $actor) {
    ensureAccountingTablesPhp($pdo);
    $roleUpper = strtoupper(trim((string)($actor['role'] ?? '')));
    if (strtoupper(trim((string)($actor['accountType'] ?? ''))) === 'CUSTOMER' || $roleUpper === 'CUSTOMER') {
        http_response_code(403);
        echo json_encode(['success' => false, 'message' => 'Access denied: Customer accounts cannot access employee expense claims.']);
        exit;
    }

    $saveUploadedFiles = function ($claimId, $rawAttachments) use ($actor) {
        if (!is_array($rawAttachments) || empty($rawAttachments)) return [];
        if (count($rawAttachments) > 10) {
            throw new Exception('Maximum 10 bill attachments per request.', 400);
        }
        $safeClaimId = preg_replace('/[^a-zA-Z0-9_-]/', '_', basename((string)$claimId));
        $uploadsRoot = resolveUploadsRootPhp();
        $claimDir = $uploadsRoot . '/expense-claims/' . $safeClaimId;
        $written = [];
        try {
            foreach ($rawAttachments as $item) {
                if (!is_array($item) || empty($item['fileData'])) continue;
                $decoded = validateAndDecodeUploadedPayloadPhp(
                    (string)($item['fileName'] ?? 'receipt.pdf'),
                    (string)($item['fileData'] ?? ''),
                    'bill'
                );
                if (!is_dir($claimDir)) @mkdir($claimDir, 0755, true);
                if (!is_dir($claimDir) || !is_writable($claimDir)) {
                    throw new Exception('Expense claim attachment directory is not writable on server.', 500);
                }
                $attId = 'att-' . round(microtime(true) * 1000) . '-' . accRandHex(3);
                $diskFileName = $attId . '.' . $decoded['ext'];
                $fullPath = $claimDir . '/' . $diskFileName;
                if (@file_put_contents($fullPath, $decoded['buffer']) === false) {
                    throw new Exception('Failed to save bill attachment on server.', 500);
                }
                $written[] = [
                    'fullPath' => $fullPath,
                    'record' => [
                        'id' => $attId,
                        'fileName' => $decoded['safeFileName'],
                        'fileUrl' => '/api/uploads/expense-claims/' . rawurlencode($safeClaimId) . '/' . rawurlencode($diskFileName),
                        'filePath' => 'expense-claims/' . $safeClaimId . '/' . $diskFileName,
                        'mimeType' => $decoded['mimeType'],
                        'fileSize' => $decoded['fileSize'],
                        'uploadedAt' => gmdate('c'),
                        'uploadedBy' => (string)($actor['name'] ?? ($actor['email'] ?? 'Employee'))
                    ]
                ];
            }
            return $written;
        } catch (Exception $e) {
            foreach ($written as $w) {
                if (!empty($w['fullPath']) && file_exists($w['fullPath'])) @unlink($w['fullPath']);
            }
            throw $e;
        }
    };

    try {
        if ($cleanPath === '/expense-claims' && $method === 'GET') {
            header('Cache-Control: no-store');
            $data = accGetEmployeeExpenseClaimsPhp($pdo, $actor, $_GET);
            echo json_encode(['success' => true, 'data' => $data, 'count' => count($data['claims'])]);
            exit;
        }

        if ($cleanPath === '/expense-claims' && $method === 'POST') {
            $claimId = trim((string)($body['id'] ?? '')) ?: ('exp-' . round(microtime(true) * 1000) . '-' . accRandHex(3));
            $uploaded = $saveUploadedFiles($claimId, $body['attachments'] ?? []);
            try {
                $body['id'] = $claimId;
                $saved = accSaveEmployeeExpenseClaimPhp($pdo, is_array($body) ? $body : [], $actor, array_map(fn($u) => $u['record'], $uploaded));
                http_response_code(201);
                echo json_encode(['success' => true, 'data' => $saved]);
            } catch (Exception $e) {
                foreach ($uploaded as $u) {
                    if (!empty($u['fullPath']) && file_exists($u['fullPath'])) @unlink($u['fullPath']);
                }
                throw $e;
            }
            exit;
        }

        if (preg_match('#^/expense-claims/([^/]+)$#', $cleanPath, $m) && ($method === 'PUT' || $method === 'POST')) {
            $claimId = urldecode($m[1]);
            accAssertCanAccessExpenseClaimPhp($pdo, $claimId, $actor, true);
            $rawFiles = is_array($body['newAttachments'] ?? null)
                ? $body['newAttachments']
                : (is_array($body['attachments'] ?? null) ? array_values(array_filter($body['attachments'], fn($a) => !empty($a['fileData']))) : []);
            $uploaded = $saveUploadedFiles($claimId, $rawFiles);
            try {
                $body['id'] = $claimId;
                $saved = accSaveEmployeeExpenseClaimPhp($pdo, is_array($body) ? $body : [], $actor, array_map(fn($u) => $u['record'], $uploaded));
                echo json_encode(['success' => true, 'data' => $saved]);
            } catch (Exception $e) {
                foreach ($uploaded as $u) {
                    if (!empty($u['fullPath']) && file_exists($u['fullPath'])) @unlink($u['fullPath']);
                }
                throw $e;
            }
            exit;
        }

        if (preg_match('#^/expense-claims/([^/]+)/attachments$#', $cleanPath, $m) && $method === 'POST') {
            $claimId = urldecode($m[1]);
            accAssertCanAccessExpenseClaimPhp($pdo, $claimId, $actor, true);
            $rawList = is_array($body['files'] ?? null)
                ? $body['files']
                : (!empty($body['fileData']) ? [['fileName' => $body['fileName'] ?? 'bill.pdf', 'fileData' => $body['fileData']]] : []);
            if (empty($rawList)) {
                throw new Exception('At least one bill attachment file is required.', 400);
            }
            $uploaded = $saveUploadedFiles($claimId, $rawList);
            $atts = [];
            try {
                foreach ($uploaded as $u) {
                    $atts = accAddAttachmentToExpenseClaimPhp($pdo, $claimId, $u['record'], $actor);
                }
                http_response_code(201);
                echo json_encode(['success' => true, 'attachments' => $atts, 'data' => $atts]);
            } catch (Exception $e) {
                foreach ($uploaded as $u) {
                    if (!empty($u['fullPath']) && file_exists($u['fullPath'])) @unlink($u['fullPath']);
                }
                throw $e;
            }
            exit;
        }

        if (preg_match('#^/expense-claims/([^/]+)/attachments/([^/]+)$#', $cleanPath, $m) && $method === 'DELETE') {
            $res = accRemoveAttachmentFromExpenseClaimPhp($pdo, urldecode($m[1]), urldecode($m[2]), $actor);
            if (!empty($res['removed']['file_path']) && function_exists('resolveUploadFilePathPhp')) {
                $fp = resolveUploadFilePathPhp($res['removed']['file_path']);
                if ($fp && file_exists($fp)) @unlink($fp);
            }
            echo json_encode(['success' => true, 'attachments' => $res['attachments']]);
            exit;
        }

        if (preg_match('#^/expense-claims/([^/]+)/approve$#', $cleanPath, $m) && $method === 'POST') {
            if (!in_array($roleUpper, ['ADMIN', 'SUPER ADMIN', 'HR MANAGER', 'ACCOUNTANT'], true)) {
                throw new Exception('Access denied: Admin, HR Manager, or Accountant authorization required.', 403);
            }
            $remarks = trim((string)($body['remarks'] ?? ($body['reason'] ?? '')));
            $res = accApproveOrRejectExpensePhp($pdo, urldecode($m[1]), 'APPROVED', $remarks, $actor);
            echo json_encode(['success' => true, 'data' => $res]);
            exit;
        }

        if (preg_match('#^/expense-claims/([^/]+)/reject$#', $cleanPath, $m) && $method === 'POST') {
            if (!in_array($roleUpper, ['ADMIN', 'SUPER ADMIN', 'HR MANAGER', 'ACCOUNTANT'], true)) {
                throw new Exception('Access denied: Admin, HR Manager, or Accountant authorization required.', 403);
            }
            $reason = trim((string)($body['reason'] ?? ($body['remarks'] ?? '')));
            $res = accApproveOrRejectExpensePhp($pdo, urldecode($m[1]), 'REJECTED', $reason, $actor);
            echo json_encode(['success' => true, 'data' => $res]);
            exit;
        }

        if (preg_match('#^/expense-claims/([^/]+)/pay$#', $cleanPath, $m) && $method === 'POST') {
            accRequireManagerPhp($actor);
            $res = accPayExpensePhp($pdo, urldecode($m[1]), is_array($body) ? $body : [], $actor);
            echo json_encode(['success' => true, 'data' => $res]);
            exit;
        }

        if (preg_match('#^/expense-claims/([^/]+)$#', $cleanPath, $m) && $method === 'DELETE') {
            accDeleteExpensePhp($pdo, urldecode($m[1]), $actor);
            echo json_encode(['success' => true, 'message' => 'Expense claim deleted.']);
            exit;
        }

        http_response_code(404);
        echo json_encode(['success' => false, 'message' => 'Expense claims endpoint not found.']);
        exit;
    } catch (Exception $e) {
        $errCode = intval($e->getCode());
        $httpStatus = ($errCode >= 400 && $errCode <= 599) ? $errCode : 400;
        if ($httpStatus >= 500 || $errCode === 0) {
            error_log('[RejoyAPI][ExpenseClaims] ' . $e->getMessage());
        }
        $rawMsg = trim((string)$e->getMessage());
        $safeMsg = function_exists('scrubErrorMessagePhp')
            ? scrubErrorMessagePhp($rawMsg, 'Unable to process expense claim request.')
            : (preg_match('/SQLSTATE|ER_[A-Z0-9_]+|Unknown column|Table .* doesn\'t exist|Duplicate entry|`solar_[a-z0-9_]+`/i', $rawMsg) ? 'Unable to process expense claim request.' : ($rawMsg ?: 'Unable to process expense claim request.'));
        http_response_code($httpStatus);
        echo json_encode(['success' => false, 'message' => $safeMsg, 'error' => $safeMsg]);
        exit;
    }
}

function handleAccountingRoutePhp($pdo, $cleanPath, $method, $body, $actor) {
    ensureAccountingTablesPhp($pdo);

    accRequireViewerPhp($actor, $pdo);

    if ($cleanPath === '/accounting/bank-accounts/search' && $method === 'GET') {
        $res = accSearchBankAccountsPhp($pdo, [
            'q' => isset($_GET['q']) ? (string)$_GET['q'] : '',
            'page' => isset($_GET['page']) ? intval($_GET['page']) : 1,
            'limit' => isset($_GET['limit']) ? intval($_GET['limit']) : 20
        ]);
        echo json_encode([
            'success' => true,
            'count' => count($res['data']),
            'data' => $res['data'],
            'pagination' => $res['pagination']
        ]);
        exit;
    }

    if ($cleanPath === '/accounting/bank-accounts' && $method === 'GET') {
        echo json_encode(['success' => true, 'data' => accGetBankAccountsPhp($pdo)]);
        exit;
    }

    try {
        if ($cleanPath === '/accounting/workspace' && $method === 'GET') {
            echo json_encode(['success' => true, 'data' => accGetWorkspacePhp($pdo)]);
            exit;
        }

        if ($cleanPath === '/accounting/bank-register' && $method === 'GET') {
            $data = accGetBankRegisterPhp($pdo, [
                'bankAccountId' => isset($_GET['bankAccountId']) ? (string)$_GET['bankAccountId'] : 'ALL',
                'startDate' => isset($_GET['startDate']) ? (string)$_GET['startDate'] : '',
                'endDate' => isset($_GET['endDate']) ? (string)$_GET['endDate'] : '',
                'search' => isset($_GET['search']) ? (string)$_GET['search'] : '',
                'source' => isset($_GET['source']) ? (string)$_GET['source'] : ''
            ]);
            echo json_encode(['success' => true, 'data' => $data]);
            exit;
        }

        if ($cleanPath === '/accounting/suspense' && $method === 'GET') {
            $status = isset($_GET['status']) ? (string)$_GET['status'] : '';
            $data = accGetSuspenseEntriesPhp($pdo, $status);
            echo json_encode(['success' => true, 'count' => count($data), 'data' => $data]);
            exit;
        }

        if ($cleanPath === '/accounting/master-options' && $method === 'GET') {
            $optionGroup = isset($_GET['group']) ? (string)$_GET['group'] : '';
            $items = accGetMasterOptionsPhp($pdo, $optionGroup);
            echo json_encode(['success' => true, 'count' => count($items), 'data' => $items]);
            exit;
        }

        if ($cleanPath === '/accounting/master-options' && $method === 'POST') {
            $optGroup = strtoupper(trim((string)($body['optionGroup'] ?? '')));
            $role = trim((string)($actor['role'] ?? ''));
            if ($optGroup !== 'ENTRY_TYPE' && !in_array($role, ['Admin', 'Super Admin', 'Accountant'], true)) {
                http_response_code(403);
                echo json_encode(['success' => false, 'message' => 'Access denied: Admin or Accountant authorization required to create this master option.']);
                exit;
            }
            $created = accCreateMasterOptionPhp($pdo, is_array($body) ? $body : [], $actor);
            http_response_code(201);
            echo json_encode(['success' => true, 'data' => $created]);
            exit;
        }

        if ($cleanPath === '/accounting/creditors/search' && $method === 'GET') {
            $res = accSearchCreditorsPhp($pdo, [
                'q' => isset($_GET['q']) ? (string)$_GET['q'] : '',
                'page' => isset($_GET['page']) ? intval($_GET['page']) : 1,
                'limit' => isset($_GET['limit']) ? intval($_GET['limit']) : 20
            ]);
            echo json_encode([
                'success' => true,
                'count' => count($res['data']),
                'data' => $res['data'],
                'pagination' => $res['pagination']
            ]);
            exit;
        }

        if ($cleanPath === '/accounting/creditors' && $method === 'GET') {
            $creditors = accGetCreditorsPhp($pdo);
            echo json_encode(['success' => true, 'count' => count($creditors), 'data' => $creditors]);
            exit;
        }

        if ($cleanPath === '/accounting/creditors' && $method === 'POST') {
            $created = accCreateCreditorPhp($pdo, is_array($body) ? $body : [], $actor);
            http_response_code(201);
            echo json_encode(['success' => true, 'data' => $created]);
            exit;
        }

        if ($cleanPath === '/accounting/expenses' && $method === 'GET') {
            $rows = $pdo->query('SELECT * FROM `solar_expenses` ORDER BY `created_at` DESC')->fetchAll(PDO::FETCH_ASSOC) ?: [];
            $attMap = accFetchExpenseAttachmentsMapPhp($pdo, array_map(fn($r) => $r['id'], $rows));
            $items = array_map(fn($r) => accMapExpenseClaimRowPhp($r, $attMap), $rows);
            if (function_exists('filterExpensesForActorPhp')) {
                $items = filterExpensesForActorPhp($items, $actor);
            }
            echo json_encode(['success' => true, 'count' => count($items), 'data' => $items]);
            exit;
        }

        $isAccExpUpdate = (preg_match('#^/accounting/expenses/([^/]+)$#', $cleanPath, $expUpdMatch) && $method === 'PUT');
        if (($cleanPath === '/accounting/expenses' && $method === 'POST') || $isAccExpUpdate) {
            $expPayload = is_array($body) ? $body : [];
            if ($isAccExpUpdate) {
                $expPayload['id'] = urldecode($expUpdMatch[1]);
            }
            $rawAmt = $expPayload['amount'] ?? 0;
            if (!is_numeric($rawAmt) || !is_finite(floatval($rawAmt))) {
                throw new Exception('Expense amount must be a valid number.', 400);
            }
            $amt = accRound2(floatval($rawAmt));
            if ($amt <= 0) throw new Exception('Expense amount must be greater than zero.', 400);

            $hasTdsPct = isset($expPayload['tdsPercentage']) && $expPayload['tdsPercentage'] !== '' && $expPayload['tdsPercentage'] !== null;
            $rawTdsPct = $hasTdsPct ? floatval($expPayload['tdsPercentage']) : 0.0;
            if ($hasTdsPct && (!is_numeric($expPayload['tdsPercentage']) || !is_finite($rawTdsPct))) {
                throw new Exception('TDS percentage must be a valid number.', 400);
            }
            if ($rawTdsPct < 0) throw new Exception('TDS percentage cannot be negative.', 400);
            if ($rawTdsPct > 100) throw new Exception('TDS percentage cannot exceed 100%.', 400);
            $tdsPercentage = accRound2($rawTdsPct);

            $hasExplicitTdsAmount = isset($expPayload['tdsAmount']) && $expPayload['tdsAmount'] !== '' && $expPayload['tdsAmount'] !== null;
            if ($hasExplicitTdsAmount && (!is_numeric($expPayload['tdsAmount']) || !is_finite(floatval($expPayload['tdsAmount'])))) {
                throw new Exception('TDS amount must be a valid number.', 400);
            }
            $rawTdsAmt = $hasExplicitTdsAmount ? floatval($expPayload['tdsAmount']) : accRound2(($amt * $tdsPercentage) / 100);
            if ($rawTdsAmt < 0) throw new Exception('TDS amount cannot be negative.', 400);
            $tdsAmount = accRound2($rawTdsAmt);
            if ($tdsAmount > $amt) {
                throw new Exception('TDS amount cannot exceed the total expense amount.', 400);
            }
            $netPayable = accRound2(max(0.0, $amt - $tdsAmount));

            $gst = accRound2(floatval($expPayload['gstAmount'] ?? 0));
            if ($gst < 0) {
                throw new Exception('GST amount cannot be negative.', 400);
            }

            $pdo->beginTransaction();
            try {
                $settings = accGetSettingsRowPhp($pdo);
                $id = !empty($expPayload['id']) ? (string)$expPayload['id'] : ('exp-' . round(microtime(true) * 1000) . '-' . accRandHex(3));
                $expDate = accToSqlDate($expPayload['expenseDate'] ?? ($expPayload['date'] ?? '')) ?: accTodaySql();

                $exStmt = $pdo->prepare('SELECT * FROM `solar_expenses` WHERE `id` = ? LIMIT 1 FOR UPDATE');
                $exStmt->execute([$id]);
                $existing = $exStmt->fetch(PDO::FETCH_ASSOC);
                if ($existing && (strtoupper((string)($existing['settlement_method'] ?? '')) === 'PAYROLL' || trim((string)($existing['payslip_id'] ?? '')) !== '')) {
                    $psLbl = !empty($existing['payslip_number']) ? $existing['payslip_number'] : $existing['payslip_id'];
                    throw new Exception("This expense claim is already linked to Payslip {$psLbl} and cannot be modified here.", 400);
                }

                $wasPaidOrPosted = ($existing && ($existing['status'] === 'PAID' || !empty($existing['journal_entry_id'])));
                $reqExpStatusUpper = strtoupper(trim((string)($expPayload['status'] ?? '')));
                $requestedMarkAsPaid = !empty($expPayload['markAsPaid']) || $reqExpStatusUpper === 'PAID';
                $shouldPayNow = $wasPaidOrPosted || $requestedMarkAsPaid;
                $actorRoleUpper = strtoupper(trim((string)($actor['role'] ?? '')));
                $actorName = trim((string)($actor['name'] ?? ($actor['email'] ?? 'Admin')));
                $isExpensePriv = in_array($actorRoleUpper, ['ADMIN', 'SUPER ADMIN', 'ACCOUNTANT', 'HR MANAGER'], true);

                if (!$isExpensePriv) {
                    if ($existing) {
                        if (function_exists('filterExpensesForActorPhp') && empty(filterExpensesForActorPhp([accMapExpenseClaimRowPhp($existing, [])], $actor))) {
                            throw new Exception('Forbidden: You can only edit your own expense claims.', 403);
                        }
                        $exStUpper = strtoupper(trim((string)($existing['status'] ?? '')));
                        if (in_array($exStUpper, ['APPROVED', 'PAID'], true)) {
                            throw new Exception('Forbidden: Approved or disbursed expenses cannot be modified.', 403);
                        }
                    }
                    if ($requestedMarkAsPaid || $reqExpStatusUpper === 'APPROVED') {
                        throw new Exception('Access denied: You cannot self-approve or mark your own expense as paid.', 403);
                    }
                    $expPayload['employeeId'] = $actor['employeeId'] ?? ($actor['id'] ?? '');
                    $expPayload['employeeName'] = $actor['name'] ?? ($actor['email'] ?? '');
                }

                if ($shouldPayNow && !in_array($actorRoleUpper, ['ADMIN', 'SUPER ADMIN', 'ACCOUNTANT'], true)) {
                    throw new Exception(
                        $wasPaidOrPosted
                            ? 'Access denied: Admin or Accountant authorization is required to edit a disbursed expense.'
                            : 'Access denied: Admin or Accountant authorization is required to record an immediate expense payment.',
                        403
                    );
                }

                $requestedPaidDate = !empty($expPayload['paidDate']) ? (accToSqlDate($expPayload['paidDate']) ?: $expDate) : $expDate;
                if ($wasPaidOrPosted) {
                    $oldExpDate = accToSqlDate($existing['expense_date'] ?? '') ?: accTodaySql();
                    accAssertNotLockedPhp($pdo, $oldExpDate);
                    accAssertNotLockedPhp($pdo, $expDate);
                } elseif ($shouldPayNow) {
                    accAssertNotLockedPhp($pdo, $requestedPaidDate);
                    accAssertNotLockedPhp($pdo, $expDate);
                }

                $tdsChkStmt = $pdo->prepare("SELECT * FROM `solar_acc_tds_entries` WHERE `source_type` = 'EXPENSE' AND `source_id` = ? FOR UPDATE");
                $tdsChkStmt->execute([$id]);
                foreach ($tdsChkStmt->fetchAll(PDO::FETCH_ASSOC) ?: [] as $tdsRow) {
                    if (strtoupper((string)($tdsRow['status'] ?? '')) === 'DEPOSITED') {
                        $ch = !empty($tdsRow['challan_no']) ? ' (' . $tdsRow['challan_no'] . ')' : '';
                        throw new Exception("Cannot modify this expense because its deducted TDS has already been deposited via challan{$ch}.", 400);
                    }
                }

                $expNo = !empty($expPayload['expenseNumber']) ? (string)$expPayload['expenseNumber'] : ($existing['expense_number'] ?? ('EXP-' . substr($expDate, 0, 4) . '-' . accRandDigits(4)));
                $itc = (!empty($expPayload['itcEligible']) && $gst > 0) ? 1 : 0;

                $rawEntryType = strtoupper(trim((string)($expPayload['expenseType'] ?? ($existing['expense_type'] ?? 'DIRECT_EXPENSE'))));
                $type = $rawEntryType !== '' ? $rawEntryType : 'DIRECT_EXPENSE';
                $requiresEmployee = ($type === 'REIMBURSEMENT');
                $customRequireApproval = ($type === 'REIMBURSEMENT');

                if ($type !== 'DIRECT_EXPENSE' && $type !== 'REIMBURSEMENT') {
                    $entStmt = $pdo->prepare("SELECT `code`, `metadata_json` FROM `solar_acc_master_options` WHERE `option_group` = 'ENTRY_TYPE' AND `code` = ? AND `is_active` = 1 LIMIT 1");
                    $entStmt->execute([$type]);
                    $entRow = $entStmt->fetch(PDO::FETCH_ASSOC);
                    if (!$entRow) {
                        throw new Exception("Entry type \"{$type}\" is not registered or active.", 400);
                    }
                    $meta = !empty($entRow['metadata_json']) ? json_decode((string)$entRow['metadata_json'], true) : [];
                    if (is_array($meta)) {
                        $requiresEmployee = !empty($meta['requiresEmployee']);
                        $customRequireApproval = !empty($meta['requireApproval']) || $requiresEmployee;
                    }
                }

                $vendorId = trim((string)($expPayload['vendorId'] ?? ''));
                $resolvedVendorName = '';
                if ($vendorId !== '') {
                    $vStmt = $pdo->prepare('SELECT `id`, `name` FROM `solar_vendors` WHERE `id` = ? LIMIT 1');
                    $vStmt->execute([$vendorId]);
                    $vRow = $vStmt->fetch(PDO::FETCH_ASSOC);
                    if (!$vRow) {
                        throw new Exception('Selected vendor record was not found.', 400);
                    }
                    $resolvedVendorName = trim((string)($vRow['name'] ?? ''));
                }

                $creditorId = trim((string)($expPayload['creditorId'] ?? ''));
                $creditorName = '';
                if ($creditorId !== '') {
                    $cStmt = $pdo->prepare('SELECT `id`, `name` FROM `solar_acc_creditors` WHERE `id` = ? LIMIT 1');
                    $cStmt->execute([$creditorId]);
                    $cRow = $cStmt->fetch(PDO::FETCH_ASSOC);
                    if (!$cRow) {
                        throw new Exception('Selected creditor record was not found.', 400);
                    }
                    $creditorName = trim((string)($cRow['name'] ?? ''));
                } elseif (!empty($expPayload['creditorName'])) {
                    $creditorName = substr(trim((string)$expPayload['creditorName']), 0, 255);
                }

                $rawEmployeeId = trim((string)($expPayload['employeeId'] ?? ''));
                $resolvedEmployeeId = $rawEmployeeId;
                $employeeName = trim((string)($expPayload['employeeName'] ?? ''));
                if ($rawEmployeeId !== '') {
                    try {
                        $resolvedEmp = accResolveEmployeeProfileForClaimPhp($pdo, $actor, $rawEmployeeId);
                        $resolvedEmployeeId = $resolvedEmp['employeeId'];
                        $employeeName = $resolvedEmp['employeeName'] ?: $employeeName;
                    } catch (Exception $empErr) {
                        if ($existing && trim((string)($existing['employee_id'] ?? '')) === $rawEmployeeId) {
                            $employeeName = $employeeName ?: trim((string)($existing['employee_name'] ?? ''));
                        } else {
                            throw $empErr;
                        }
                    }
                } elseif ($requiresEmployee && !$existing) {
                    throw new Exception('Please select an employee for this employee reimbursement.', 400);
                }

                $rawCustomVendor = trim((string)($expPayload['vendorName'] ?? ''));
                if ($requiresEmployee && $employeeName !== '') {
                    $storedVendorName = $employeeName;
                } elseif ($resolvedVendorName !== '') {
                    $storedVendorName = $resolvedVendorName;
                } elseif ($creditorName !== '') {
                    $storedVendorName = $creditorName;
                } elseif ($rawCustomVendor !== '') {
                    $storedVendorName = $rawCustomVendor;
                } else {
                    $storedVendorName = 'General Expense';
                }

                $resolvedCategory = trim((string)($expPayload['category'] ?? '')) ?: (trim((string)($existing['category'] ?? '')) ?: 'General Expense');
                $resolvedDescription = trim((string)($expPayload['description'] ?? '')) ?: (trim((string)($expPayload['notes'] ?? '')) ?: (trim((string)($existing['description'] ?? '')) ?: $resolvedCategory));
                $resolvedReferenceNo = trim((string)($expPayload['referenceNo'] ?? ''));

                if (!$existing && $resolvedEmployeeId !== '') {
                    if ($resolvedReferenceNo !== '') {
                        $dupRefStmt = $pdo->prepare("SELECT `id`, `expense_number` FROM `solar_expenses` WHERE `employee_id` = ? AND `reference_no` = ? AND `amount` = ? AND `status` != 'REJECTED' LIMIT 1 FOR UPDATE");
                        $dupRefStmt->execute([$resolvedEmployeeId, $resolvedReferenceNo, $amt]);
                        $dupRef = $dupRefStmt->fetch(PDO::FETCH_ASSOC);
                        if ($dupRef) {
                            throw new Exception("Duplicate submission prevented: Claim {$dupRef['expense_number']} with reference \"{$resolvedReferenceNo}\" and amount ₹" . number_format($amt, 2, '.', '') . " already exists.", 409);
                        }
                    }
                    $dupRecentStmt = $pdo->prepare("SELECT `id`, `expense_number` FROM `solar_expenses` WHERE `employee_id` = ? AND `expense_date` = ? AND `category` = ? AND `amount` = ? AND COALESCE(`description`, `notes`, '') = ? AND `created_at` >= (NOW() - INTERVAL 15 SECOND) LIMIT 1 FOR UPDATE");
                    $dupRecentStmt->execute([$resolvedEmployeeId, $expDate, $resolvedCategory, $amt, $resolvedDescription]);
                    $dupRecent = $dupRecentStmt->fetch(PDO::FETCH_ASSOC);
                    if ($dupRecent) {
                        throw new Exception("Duplicate submission prevented: An identical reimbursement ({$dupRecent['expense_number']}) was just recorded.", 409);
                    }
                }

                $providedBankId = array_key_exists('bankAccountId', $expPayload)
                    ? trim((string)($expPayload['bankAccountId'] ?? ''))
                    : trim((string)($existing['bank_account_id'] ?? ''));

                $selectedBank = null;
                if ($shouldPayNow) {
                    $candidateBankId = $providedBankId !== '' ? $providedBankId : trim((string)($existing['bank_account_id'] ?? ''));
                    if ($candidateBankId === '') {
                        throw new Exception('Please select a Cash or Bank account to record this payment.', 400);
                    }
                    $bs = $pdo->prepare('SELECT * FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1 FOR UPDATE');
                    $bs->execute([$candidateBankId]);
                    $selectedBank = $bs->fetch(PDO::FETCH_ASSOC);
                    if (!$selectedBank) {
                        throw new Exception('Selected Cash/Bank account was not found.', 400);
                    }
                    if (isset($selectedBank['is_active']) && intval($selectedBank['is_active']) === 0) {
                        throw new Exception('Selected Cash/Bank account is inactive. Please choose an active account.', 400);
                    }
                } elseif ($providedBankId !== '') {
                    $bs = $pdo->prepare('SELECT `id`, `account_name`, `is_active` FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1');
                    $bs->execute([$providedBankId]);
                    $selectedBank = $bs->fetch(PDO::FETCH_ASSOC);
                    if (!$selectedBank) {
                        throw new Exception('Selected Cash/Bank account was not found.', 400);
                    }
                    if (isset($selectedBank['is_active']) && intval($selectedBank['is_active']) === 0) {
                        throw new Exception('Selected Cash/Bank account is inactive. Please choose an active account.', 400);
                    }
                }

                $resolvedPaymentMode = trim((string)($expPayload['paymentMode'] ?? ''))
                    ?: (($shouldPayNow && !empty($selectedBank['account_name'])) ? trim((string)$selectedBank['account_name']) : '')
                    ?: (trim((string)($existing['payment_mode'] ?? '')) ?: 'Bank Payment');

                $prevJeDate = '';
                $prevBankId = '';
                $hadPostedJournal = false;
                if ($wasPaidOrPosted) {
                    $oldExpDate = accToSqlDate($existing['expense_date'] ?? '') ?: accTodaySql();
                    $jeStmt = $pdo->prepare("SELECT * FROM `solar_acc_journal_entries` WHERE (`id` = ? OR (`reference_type` = 'EXPENSE_PAYMENT' AND `reference_id` = ?)) FOR UPDATE");
                    $jeStmt->execute([$existing['journal_entry_id'] ?? '', $id]);
                    foreach ($jeStmt->fetchAll(PDO::FETCH_ASSOC) ?: [] as $je) {
                        $jeDate = accToSqlDate($je['entry_date'] ?? '') ?: $oldExpDate;
                        accAssertNotLockedPhp($pdo, $jeDate);
                        if ($prevJeDate === '') $prevJeDate = $jeDate;
                        $hadPostedJournal = true;
                        if (($je['status'] ?? '') === 'POSTED') {
                            $jlStmt = $pdo->prepare('SELECT * FROM `solar_acc_journal_lines` WHERE `journal_id` = ? FOR UPDATE');
                            $jlStmt->execute([$je['id']]);
                            $restoredFromLines = false;
                            foreach ($jlStmt->fetchAll(PDO::FETCH_ASSOC) ?: [] as $line) {
                                $lineBankId = trim((string)($line['bank_account_id'] ?? ''));
                                if ($lineBankId !== '') {
                                    if ($prevBankId === '') $prevBankId = $lineBankId;
                                    $restoreDelta = accRound2(floatval($line['credit'] ?? 0) - floatval($line['debit'] ?? 0));
                                    if (abs($restoreDelta) > 0.001) {
                                        $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?')->execute([$restoreDelta, $lineBankId]);
                                    }
                                    $restoredFromLines = true;
                                }
                            }
                            if (!$restoredFromLines && !empty($existing['bank_account_id']) && $je['id'] === ($existing['journal_entry_id'] ?? '')) {
                                $prevNet = isset($existing['net_payable']) && $existing['net_payable'] !== null
                                    ? accRound2(floatval($existing['net_payable']))
                                    : accRound2(max(0.0, floatval($existing['amount'] ?? 0) - floatval($existing['tds_amount'] ?? 0)));
                                if ($prevNet > 0) {
                                    $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?')->execute([$prevNet, $existing['bank_account_id']]);
                                }
                            }
                        }
                        $pdo->prepare('DELETE FROM `solar_acc_journal_lines` WHERE `journal_id` = ?')->execute([$je['id']]);
                        $pdo->prepare('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?')->execute([$je['id']]);
                    }
                    $pdo->prepare("DELETE FROM `solar_acc_tds_entries` WHERE `source_type` = 'EXPENSE' AND `source_id` = ?")->execute([$id]);
                    if ($hadPostedJournal) {
                        accRecalcBalancesPhp($pdo);
                    }
                } elseif ($shouldPayNow) {
                    $dupPayJeStmt = $pdo->prepare("SELECT `id` FROM `solar_acc_journal_entries` WHERE `reference_type` = 'EXPENSE_PAYMENT' AND `reference_id` = ? LIMIT 1 FOR UPDATE");
                    $dupPayJeStmt->execute([$id]);
                    if ($dupPayJeStmt->fetch(PDO::FETCH_ASSOC)) {
                        throw new Exception('A payment ledger entry already exists for this expense.', 400);
                    }
                    if (!empty($existing['approval_journal_entry_id'])) {
                        $accrualStmt = $pdo->prepare("SELECT * FROM `solar_acc_journal_entries` WHERE (`id` = ? OR (`reference_type` = 'EXPENSE_ACCRUAL' AND `reference_id` = ?)) FOR UPDATE");
                        $accrualStmt->execute([$existing['approval_journal_entry_id'], $id]);
                        $removedAccrual = false;
                        foreach ($accrualStmt->fetchAll(PDO::FETCH_ASSOC) ?: [] as $aje) {
                            accAssertNotLockedPhp($pdo, accToSqlDate($aje['entry_date'] ?? '') ?: $expDate);
                            $pdo->prepare('DELETE FROM `solar_acc_journal_lines` WHERE `journal_id` = ?')->execute([$aje['id']]);
                            $pdo->prepare('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?')->execute([$aje['id']]);
                            $removedAccrual = true;
                        }
                        if ($removedAccrual) {
                            accRecalcBalancesPhp($pdo);
                        }
                    }
                }

                $needsApproval = !empty($settings['require_expense_approval']) && $amt >= floatval($settings['approval_threshold'] ?? 0);
                if (!$isExpensePriv) {
                    $status = ($reqExpStatusUpper === 'DRAFT') ? 'DRAFT' : 'PENDING_APPROVAL';
                } else {
                    $status = $shouldPayNow ? 'PAID' : ((!empty($expPayload['status']) && $expPayload['status'] !== 'PAID') ? (string)$expPayload['status'] : '');
                    if (!$status || ($existing && $existing['status'] === 'REJECTED' && !$shouldPayNow)) {
                        $status = ($customRequireApproval || $needsApproval) ? 'PENDING_APPROVAL' : 'APPROVED';
                    }
                }

                $nowIso = gmdate('c');
                $expAcc = !empty($expPayload['expenseAccountId']) ? (string)$expPayload['expenseAccountId'] : (!empty($existing['expense_account_id']) ? (string)$existing['expense_account_id'] : ($requiresEmployee ? 'acc-5040' : 'acc-5050'));
                $approvedByVal = !$isExpensePriv ? '' : ($shouldPayNow ? ($existing['approved_by'] ?: $actorName) : ($status === 'APPROVED' ? ($existing['approved_by'] ?: ($actorName ?: 'Auto-Approved')) : ''));
                $approvedAtVal = !$isExpensePriv ? null : ($shouldPayNow ? ($existing['approved_at'] ?: $nowIso) : ($status === 'APPROVED' ? ($existing['approved_at'] ?: $nowIso) : null));
                $initialBankId = ($selectedBank && !empty($selectedBank['id'])) ? (string)$selectedBank['id'] : ($providedBankId !== '' ? $providedBankId : ($wasPaidOrPosted ? $prevBankId : ''));
                $settlementMethod = $shouldPayNow ? 'SEPARATE_PAYMENT' : ($existing['settlement_method'] ?? 'NONE');
                $paidAtVal = $shouldPayNow ? ($existing['paid_at'] ?: $nowIso) : null;
                $paidByVal = $shouldPayNow ? ($existing['paid_by'] ?: $actorName) : '';
                $approvalJournalPersist = $shouldPayNow ? '' : (string)($existing['approval_journal_entry_id'] ?? '');
                $isEmployeeClaimFlag = ($requiresEmployee || !empty($existing['is_employee_claim'])) ? 1 : 0;

                $history = accParseJsonArrayPhp($existing['approval_history_json'] ?? '');
                if (!$existing) {
                    $history[] = accBuildHistoryEntryPhp(
                        $shouldPayNow ? 'RECORDED_AND_PAID' : 'SUBMITTED',
                        $actor,
                        ($shouldPayNow && $selectedBank) ? "Recorded & paid via {$selectedBank['account_name']}" : 'Recorded in finance workflow',
                        $shouldPayNow ? ['settlementMethod' => 'SEPARATE_PAYMENT'] : []
                    );
                } elseif (!$wasPaidOrPosted && $shouldPayNow && $selectedBank) {
                    $history[] = accBuildHistoryEntryPhp('PAID', $actor, "Paid via {$selectedBank['account_name']}", [
                        'settlementMethod' => 'SEPARATE_PAYMENT'
                    ]);
                }

                $payrollMonth = substr($expDate, 0, 7);
                $submittedByVal = trim((string)($existing['submitted_by'] ?? '')) ?: $actorName;
                $submittedAtVal = trim((string)($existing['submitted_at'] ?? '')) ?: $nowIso;

                $stmt = $pdo->prepare("INSERT INTO `solar_expenses` (`id`,`expense_number`,`project_id`,`project_code`,`vendor_id`,`vendor_name`,`creditor_id`,`creditor_name`,`category`,`amount`,`tds_percentage`,`tds_amount`,`net_payable`,`expense_date`,`payroll_month`,`payment_mode`,`reference_no`,`description`,`notes`,`receipt_url`,`submitted_by`,`submitted_at`,`approved_by`,`approved_at`,`expense_type`,`is_employee_claim`,`status`,`employee_id`,`employee_name`,`gst_amount`,`itc_eligible`,`bank_account_id`,`expense_account_id`,`journal_entry_id`,`approval_journal_entry_id`,`settlement_method`,`paid_at`,`paid_by`,`approval_history_json`,`rejection_reason`,`tally_sync_status`) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'',?,?,?,?,?,'','NOT SYNCED') ON DUPLICATE KEY UPDATE `project_id`=VALUES(`project_id`),`project_code`=VALUES(`project_code`),`vendor_id`=VALUES(`vendor_id`),`vendor_name`=VALUES(`vendor_name`),`creditor_id`=VALUES(`creditor_id`),`creditor_name`=VALUES(`creditor_name`),`category`=VALUES(`category`),`amount`=VALUES(`amount`),`tds_percentage`=VALUES(`tds_percentage`),`tds_amount`=VALUES(`tds_amount`),`net_payable`=VALUES(`net_payable`),`expense_date`=VALUES(`expense_date`),`payroll_month`=VALUES(`payroll_month`),`payment_mode`=VALUES(`payment_mode`),`reference_no`=VALUES(`reference_no`),`description`=VALUES(`description`),`notes`=VALUES(`notes`),`receipt_url`=VALUES(`receipt_url`),`submitted_by`=COALESCE(NULLIF(`submitted_by`,''),VALUES(`submitted_by`)),`submitted_at`=COALESCE(NULLIF(`submitted_at`,''),VALUES(`submitted_at`)),`approved_by`=VALUES(`approved_by`),`approved_at`=VALUES(`approved_at`),`expense_type`=VALUES(`expense_type`),`is_employee_claim`=VALUES(`is_employee_claim`),`status`=VALUES(`status`),`employee_id`=VALUES(`employee_id`),`employee_name`=VALUES(`employee_name`),`gst_amount`=VALUES(`gst_amount`),`itc_eligible`=VALUES(`itc_eligible`),`bank_account_id`=VALUES(`bank_account_id`),`expense_account_id`=VALUES(`expense_account_id`),`journal_entry_id`='',`approval_journal_entry_id`=VALUES(`approval_journal_entry_id`),`settlement_method`=VALUES(`settlement_method`),`paid_at`=VALUES(`paid_at`),`paid_by`=VALUES(`paid_by`),`approval_history_json`=VALUES(`approval_history_json`),`rejection_reason`=''");
                $stmt->execute([
                    $id, $expNo, $expPayload['projectId'] ?? '', $expPayload['projectCode'] ?? '',
                    $vendorId, $storedVendorName, $creditorId, $creditorName,
                    $resolvedCategory, $amt, $tdsPercentage, $tdsAmount, $netPayable,
                    $expDate, $payrollMonth, $resolvedPaymentMode,
                    $resolvedReferenceNo, $resolvedDescription, $expPayload['notes'] ?? '', $expPayload['receiptUrl'] ?? '',
                    $submittedByVal, $submittedAtVal,
                    $approvedByVal, $approvedAtVal,
                    $type, $isEmployeeClaimFlag, $status, $resolvedEmployeeId, $employeeName,
                    $gst, $itc, $initialBankId, $expAcc,
                    $approvalJournalPersist, $settlementMethod, $paidAtVal, $paidByVal, json_encode($history)
                ]);

                $newJournalEntryId = '';
                if ($shouldPayNow && $selectedBank) {
                    $bank = $selectedBank;
                    $oldExpDate = $existing ? (accToSqlDate($existing['expense_date'] ?? '') ?: accTodaySql()) : $expDate;
                    $postDate = $wasPaidOrPosted
                        ? (($prevJeDate !== '' && $expDate === $oldExpDate) ? $prevJeDate : $expDate)
                        : $requestedPaidDate;
                    $isItc = (!empty($itc) && $gst > 0 && $gst < $amt);
                    $netExp = $isItc ? accRound2($amt - $gst) : $amt;
                    $bankCoa = $bank['coa_account_id'] ?: (accGetRegisterBaseBehaviorPhp($pdo, $bank['account_type'] ?? 'BANK') === 'CASH' ? 'acc-1010' : 'acc-1020');

                    $partyType = 'VENDOR';
                    $partyId = $vendorId;
                    $partyName = $storedVendorName;
                    if ($resolvedEmployeeId !== '' || ($requiresEmployee && $employeeName !== '')) {
                        $partyType = 'EMPLOYEE';
                        $partyId = $resolvedEmployeeId;
                        $partyName = $employeeName ?: ($storedVendorName ?: 'Employee');
                    } elseif ($creditorId !== '' && $vendorId === '') {
                        $partyType = 'CREDITOR';
                        $partyId = $creditorId;
                        $partyName = $creditorName ?: ($storedVendorName ?: 'Creditor');
                    } elseif ($creditorId !== '' && $creditorName !== '') {
                        $partyType = 'CREDITOR';
                        $partyId = $creditorId;
                        $partyName = $creditorName;
                    }

                    $descPrefix = ($resolvedCategory !== '' && $resolvedCategory !== 'General Expense') ? $resolvedCategory : 'Expense';
                    $lines = [[
                        'accountId' => $expAcc,
                        'description' => "{$descPrefix} - {$partyName}",
                        'projectId' => $expPayload['projectId'] ?? '',
                        'partyType' => $partyType,
                        'partyId' => $partyId,
                        'partyName' => $partyName,
                        'debit' => $netExp,
                        'credit' => 0
                    ]];
                    if ($isItc) {
                        $lines[] = [
                            'accountId' => $settings['default_input_gst_account_id'] ?? 'acc-1150',
                            'description' => "Input GST Credit - {$expNo}",
                            'projectId' => $expPayload['projectId'] ?? '',
                            'debit' => $gst,
                            'credit' => 0
                        ];
                    }
                    if ($netPayable > 0) {
                        $lines[] = [
                            'accountId' => $bankCoa,
                            'description' => "Disbursed via {$bank['account_name']}",
                            'projectId' => $expPayload['projectId'] ?? '',
                            'partyType' => $partyType,
                            'partyId' => $partyId,
                            'partyName' => $partyName,
                            'bankAccountId' => $bank['id'],
                            'debit' => 0,
                            'credit' => $netPayable
                        ];
                    }
                    if ($tdsAmount > 0) {
                        $lines[] = [
                            'accountId' => $settings['default_tds_account_id'] ?? 'acc-2150',
                            'description' => 'TDS Deducted' . ($tdsPercentage > 0 ? " ({$tdsPercentage}%)" : '') . " - {$expNo}",
                            'projectId' => $expPayload['projectId'] ?? '',
                            'partyType' => $partyType,
                            'partyId' => $partyId,
                            'partyName' => $partyName,
                            'debit' => 0,
                            'credit' => $tdsAmount
                        ];
                    }

                    $tdsNarr = $tdsAmount > 0 ? ' | Net ₹' . number_format($netPayable, 2, '.', '') . ', TDS ₹' . number_format($tdsAmount, 2, '.', '') : '';
                    $newJournalEntryId = accInsertJournalTxPhp($pdo, [
                        'entryDate' => $postDate,
                        'referenceType' => 'EXPENSE_PAYMENT',
                        'referenceId' => $id,
                        'referenceNumber' => $expNo,
                        'narration' => "Expense disbursement {$expNo} ({$descPrefix}){$tdsNarr}",
                        'status' => 'POSTED',
                        'lines' => $lines
                    ], $actor);

                    if ($netPayable > 0) {
                        $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?')->execute([$netPayable, $bank['id']]);
                    }
                    $pdo->prepare('UPDATE `solar_expenses` SET `bank_account_id`=?,`journal_entry_id`=?,`paid_at`=COALESCE(NULLIF(`paid_at`,""),?),`paid_by`=COALESCE(NULLIF(`paid_by`,""),?) WHERE `id`=?')
                        ->execute([$bank['id'], $newJournalEntryId, $nowIso, $actorName, $id]);

                    if ($tdsAmount > 0) {
                        $pan = '';
                        if ($creditorId !== '') {
                            $cPanStmt = $pdo->prepare('SELECT `pan_number` FROM `solar_acc_creditors` WHERE `id` = ? LIMIT 1');
                            $cPanStmt->execute([$creditorId]);
                            $pan = (string)($cPanStmt->fetchColumn() ?: '');
                        }
                        if ($pan === '' && $vendorId !== '') {
                            $vPanStmt = $pdo->prepare('SELECT `pan_number` FROM `solar_vendors` WHERE `id` = ? LIMIT 1');
                            $vPanStmt->execute([$vendorId]);
                            $pan = (string)($vPanStmt->fetchColumn() ?: '');
                        }
                        $effectiveRate = $tdsPercentage > 0 ? $tdsPercentage : accRound2(($tdsAmount / max(1.0, $amt)) * 100.0);
                        $tdsId = 'tds-' . round(microtime(true) * 1000) . '-' . accRandHex(3);
                        $pdo->prepare("INSERT INTO `solar_acc_tds_entries` (`id`, `section`, `party_type`, `party_id`, `party_name`, `pan_number`, `source_type`, `source_id`, `source_number`, `deduction_date`, `gross_amount`, `tds_rate`, `tds_amount`, `status`) VALUES (?, 'TDS-EXP', ?, ?, ?, ?, 'EXPENSE', ?, ?, ?, ?, ?, ?, 'DEDUCTED')")
                            ->execute([$tdsId, $partyType, $partyId, $partyName, $pan, $id, $expNo, $postDate, $amt, $effectiveRate, $tdsAmount]);
                    }
                }

                $tdsNote = $tdsAmount > 0 ? ' (TDS ₹' . number_format($tdsAmount, 2, '.', '') . ', Net Payable ₹' . number_format($netPayable, 2, '.', '') . ')' : '';
                $bankNote = $selectedBank ? ' [' . ($selectedBank['account_name'] ?? '') . ']' : '';
                accLogAuditPhp($pdo, $actor, 'EXPENSES', $existing ? 'UPDATE_EXPENSE' : 'SAVE_EXPENSE', $id, $expNo, ($existing ? 'Updated ' : 'Submitted ') . "{$type} {$expNo} for ₹" . number_format($amt, 2, '.', '') . "{$tdsNote}{$bankNote} ({$status})");
                $pdo->commit();
                http_response_code($isAccExpUpdate ? 200 : 201);
                $respData = [
                    'id' => $id,
                    'expenseNumber' => $expNo,
                    'status' => $status,
                    'bankAccountId' => $initialBankId,
                    'bankAccountName' => $selectedBank['account_name'] ?? '',
                    'tdsPercentage' => $tdsPercentage,
                    'tdsAmount' => $tdsAmount,
                    'netPayable' => $netPayable
                ];
                if ($newJournalEntryId !== '') $respData['journalEntryId'] = $newJournalEntryId;
                echo json_encode([
                    'success' => true,
                    'data' => $respData
                ]);
            } catch (Exception $e) {
                if ($pdo->inTransaction()) $pdo->rollBack();
                throw $e;
            }
            exit;
        }

        accRequireManagerPhp($actor);

        // Accounts
        if ($cleanPath === '/accounting/accounts' && $method === 'POST') {
            $code = trim((string)($body['code'] ?? ''));
            $name = trim((string)($body['name'] ?? ''));
            $type = strtoupper(trim((string)($body['accountType'] ?? '')));
            if (!$code || !$name || !$type) {
                throw new Exception('Account code, name, and valid account type are required.', 400);
            }
            if (!in_array($type, ['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'], true)) {
                $moAccStmt = $pdo->prepare("SELECT `id` FROM `solar_acc_master_options` WHERE `option_group` = 'ACCOUNT_TYPE' AND `code` = ? AND `is_active` = 1 LIMIT 1");
                $moAccStmt->execute([$type]);
                if (!$moAccStmt->fetch(PDO::FETCH_ASSOC)) {
                    throw new Exception("Account type \"{$type}\" is not registered or active.", 400);
                }
            }
            $id = !empty($body['id']) ? $body['id'] : ('acc-' . $code . '-' . round(microtime(true) * 1000));
            $dup = $pdo->prepare('SELECT `id` FROM `solar_acc_accounts` WHERE `code` = ? AND `id` <> ? LIMIT 1');
            $dup->execute([$code, $id]);
            if ($dup->fetch()) throw new Exception("Account code \"{$code}\" is already in use.", 409);

            $resolvedCls = accResolveAccountBaseGroupPhp($pdo, $type);
            $lbStmt = $pdo->prepare('SELECT `account_type` FROM `solar_acc_bank_accounts` WHERE `coa_account_id` = ?');
            $lbStmt->execute([$id]);
            $linkedToOdBank = false;
            foreach ($lbStmt->fetchAll(PDO::FETCH_ASSOC) ?: [] as $lb) {
                if (accGetRegisterBaseBehaviorPhp($pdo, $lb['account_type'] ?? 'BANK') === 'OVERDRAFT') {
                    $linkedToOdBank = true;
                    break;
                }
            }
            $isOdAcc = ($id === 'acc-2050') || $linkedToOdBank || accIsOverdraftTextPatternPhp($name) || accIsOverdraftCodePatternPhp($type);
            if ($isOdAcc && $resolvedCls['baseGroup'] !== 'LIABILITY') {
                throw new Exception('Overdraft / OD accounts must be classified under Liabilities → Loans & Borrowings (Credit normal balance) and cannot be saved under Assets.', 400);
            }
            $subType = trim((string)($body['subType'] ?? ''));
            if ($isOdAcc && ($subType === '' || in_array(strtolower($subType), ['bank', 'cash', 'current asset', 'fixed asset'], true))) {
                $subType = 'Loans & Borrowings';
            }

            $op = accRound2($body['openingBalance'] ?? 0);
            $stmt = $pdo->prepare("INSERT INTO `solar_acc_accounts` (`id`,`code`,`name`,`account_type`,`sub_type`,`parent_id`,`description`,`opening_balance`,`current_balance`,`is_system`,`is_active`) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE `code`=VALUES(`code`),`name`=VALUES(`name`),`account_type`=VALUES(`account_type`),`sub_type`=VALUES(`sub_type`),`parent_id`=VALUES(`parent_id`),`description`=VALUES(`description`),`opening_balance`=VALUES(`opening_balance`),`is_active`=VALUES(`is_active`)");
            $stmt->execute([$id, $code, $name, $type, $subType, $body['parentId'] ?? null, $body['description'] ?? '', $op, $op, !empty($body['isSystem']) ? 1 : 0, (isset($body['isActive']) && $body['isActive'] === false) ? 0 : 1]);
            accRecalcBalancesPhp($pdo);
            accLogAuditPhp($pdo, $actor, 'ACCOUNTS', 'SAVE_ACCOUNT', $id, $code, "Saved ledger account {$code} - {$name}");
            echo json_encode(['success' => true, 'data' => ['id' => $id, 'code' => $code, 'name' => $name]]);
            exit;
        }

        if (preg_match('#^/accounting/accounts/([^/]+)$#', $cleanPath, $m) && $method === 'DELETE') {
            $id = urldecode($m[1]);
            $s = $pdo->prepare('SELECT * FROM `solar_acc_accounts` WHERE `id` = ? LIMIT 1');
            $s->execute([$id]);
            $acc = $s->fetch(PDO::FETCH_ASSOC);
            if (!$acc) throw new Exception('Account not found.');
            if (!empty($acc['is_system'])) throw new Exception('System control accounts cannot be deleted.');
            $u = $pdo->prepare('SELECT COUNT(*) FROM `solar_acc_journal_lines` WHERE `account_id` = ?');
            $u->execute([$id]);
            if ((int)$u->fetchColumn() > 0) throw new Exception('Cannot delete account with posted journal lines.');
            $pdo->prepare('DELETE FROM `solar_acc_accounts` WHERE `id` = ?')->execute([$id]);
            accLogAuditPhp($pdo, $actor, 'ACCOUNTS', 'DELETE_ACCOUNT', $id, $acc['code'], "Deleted account {$acc['code']}");
            echo json_encode(['success' => true, 'message' => 'Ledger account deleted.']);
            exit;
        }

        // Journals
        if ($cleanPath === '/accounting/journals' && $method === 'POST') {
            $pdo->beginTransaction();
            try {
                if (!empty($body['id'])) {
                    $s = $pdo->prepare('SELECT `status` FROM `solar_acc_journal_entries` WHERE `id` = ? LIMIT 1');
                    $s->execute([$body['id']]);
                    $ex = $s->fetch(PDO::FETCH_ASSOC);
                    if ($ex && $ex['status'] !== 'DRAFT') throw new Exception('Posted/reversed journals are immutable.');
                    $pdo->prepare('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?')->execute([$body['id']]);
                }
                $jid = accInsertJournalTxPhp($pdo, $body, $actor);
                accLogAuditPhp($pdo, $actor, 'LEDGER', 'SAVE_JOURNAL', $jid, $body['entryNumber'] ?? $jid, $body['narration'] ?? 'Journal entry');
                $pdo->commit();
                echo json_encode(['success' => true, 'data' => ['id' => $jid]]);
            } catch (Exception $e) {
                $pdo->rollBack();
                throw $e;
            }
            exit;
        }

        if (preg_match('#^/accounting/journals/([^/]+)/post$#', $cleanPath, $m) && $method === 'POST') {
            $id = urldecode($m[1]);
            $pdo->beginTransaction();
            try {
                $s = $pdo->prepare('SELECT * FROM `solar_acc_journal_entries` WHERE `id` = ? LIMIT 1');
                $s->execute([$id]);
                $je = $s->fetch(PDO::FETCH_ASSOC);
                if (!$je || $je['status'] !== 'DRAFT') throw new Exception('Only DRAFT journals can be posted.');
                accAssertNotLockedPhp($pdo, accToSqlDate($je['entry_date']) ?: accTodaySql());
                $ls = $pdo->prepare('SELECT * FROM `solar_acc_journal_lines` WHERE `journal_id` = ?');
                $ls->execute([$id]);
                $lines = $ls->fetchAll(PDO::FETCH_ASSOC) ?: [];
                $td = 0; $tc = 0;
                foreach ($lines as $l) { $td = accRound2($td + floatval($l['debit'])); $tc = accRound2($tc + floatval($l['credit'])); }
                if (count($lines) < 2 || abs($td - $tc) >= 0.01) throw new Exception('Journal entry must be balanced before posting.');
                $pdo->prepare('UPDATE `solar_acc_journal_entries` SET `status`=?,`total_debit`=?,`total_credit`=?,`posted_by`=?,`posted_at`=? WHERE `id`=?')->execute(['POSTED', $td, $tc, $actor['name'] ?? 'Admin', gmdate('c'), $id]);
                accRecalcBalancesPhp($pdo);
                accLogAuditPhp($pdo, $actor, 'LEDGER', 'POST_JOURNAL', $id, $je['entry_number'], "Posted {$je['entry_number']}");
                $pdo->commit();
                echo json_encode(['success' => true, 'data' => ['id' => $id, 'status' => 'POSTED']]);
            } catch (Exception $e) {
                $pdo->rollBack();
                throw $e;
            }
            exit;
        }

        if (preg_match('#^/accounting/journals/([^/]+)/reverse$#', $cleanPath, $m) && $method === 'POST') {
            $id = urldecode($m[1]);
            $pdo->beginTransaction();
            try {
                $s = $pdo->prepare('SELECT * FROM `solar_acc_journal_entries` WHERE `id` = ? LIMIT 1 FOR UPDATE');
                $s->execute([$id]);
                $je = $s->fetch(PDO::FETCH_ASSOC);
                if (!$je) throw new Exception('Journal entry not found.', 404);
                if (($je['status'] ?? '') === 'REVERSED' || !empty($je['reversed_entry_id'])) {
                    throw new Exception('This journal entry has already been reversed and cannot be reversed again.', 409);
                }
                if (strtoupper(trim((string)($je['reference_type'] ?? ''))) === 'REVERSAL') {
                    throw new Exception('A reversal journal voucher cannot itself be reversed. Post a new correcting journal entry instead.', 409);
                }
                if (($je['status'] ?? '') !== 'POSTED') {
                    throw new Exception('Only POSTED journal entries can be reversed.', 400);
                }
                $exRevStmt = $pdo->prepare("SELECT `id`, `entry_number` FROM `solar_acc_journal_entries` WHERE `reference_type` = 'REVERSAL' AND `reference_id` = ? LIMIT 1 FOR UPDATE");
                $exRevStmt->execute([$id]);
                $exRev = $exRevStmt->fetch(PDO::FETCH_ASSOC);
                if ($exRev) {
                    $revRef = $exRev['entry_number'] ?: $exRev['id'];
                    throw new Exception("This journal entry has already been reversed by voucher {$revRef}.", 409);
                }

                $revDate = accTodaySql();
                accAssertNotLockedPhp($pdo, $revDate);
                $reason = trim((string)($body['reason'] ?? ''));
                $reasonPart = $reason !== '' ? " ({$reason})" : '';
                $ls = $pdo->prepare('SELECT * FROM `solar_acc_journal_lines` WHERE `journal_id` = ? ORDER BY `line_order` ASC');
                $ls->execute([$id]);
                $lines = $ls->fetchAll(PDO::FETCH_ASSOC) ?: [];
                $revLines = array_map(function ($l) use ($je) {
                    return [
                        'accountId' => $l['account_id'],
                        'description' => "Reversal of {$je['entry_number']}: " . ($l['description'] ?? ''),
                        'projectId' => $l['project_id'] ?? '',
                        'projectTitle' => $l['project_title'] ?? '',
                        'partyType' => $l['party_type'] ?? 'NONE',
                        'partyId' => $l['party_id'] ?? '',
                        'partyName' => $l['party_name'] ?? '',
                        'bankAccountId' => $l['bank_account_id'] ?? '',
                        'debit' => floatval($l['credit']),
                        'credit' => floatval($l['debit'])
                    ];
                }, $lines);
                $revId = accInsertJournalTxPhp($pdo, [
                    'entryNumber' => 'REV-' . $je['entry_number'] . '-' . rand(10, 99),
                    'entryDate' => $revDate,
                    'referenceType' => 'REVERSAL',
                    'referenceId' => $id,
                    'referenceNumber' => $je['entry_number'],
                    'narration' => "Reversal of {$je['entry_number']}{$reasonPart}: {$je['narration']}",
                    'status' => 'POSTED',
                    'lines' => $revLines
                ], $actor);
                $updStmt = $pdo->prepare("UPDATE `solar_acc_journal_entries` SET `status`='REVERSED',`reversed_entry_id`=? WHERE `id`=? AND `status`='POSTED' AND (`reversed_entry_id` IS NULL OR `reversed_entry_id`='')");
                $updStmt->execute([$revId, $id]);
                if ($updStmt->rowCount() !== 1) {
                    throw new Exception('This journal entry has already been reversed and cannot be reversed again.', 409);
                }
                accRecalcBalancesPhp($pdo);
                accLogAuditPhp($pdo, $actor, 'LEDGER', 'REVERSE_JOURNAL', $id, $je['entry_number'], "Reversed {$je['entry_number']} via {$revId}");
                $pdo->commit();
                echo json_encode(['success' => true, 'data' => ['originalId' => $id, 'reversalJournalId' => $revId]]);
            } catch (Exception $e) {
                if ($pdo->inTransaction()) $pdo->rollBack();
                throw $e;
            }
            exit;
        }

        if (preg_match('#^/accounting/journals/([^/]+)$#', $cleanPath, $m) && $method === 'DELETE') {
            $id = urldecode($m[1]);
            $s = $pdo->prepare('SELECT * FROM `solar_acc_journal_entries` WHERE `id` = ? LIMIT 1');
            $s->execute([$id]);
            $je = $s->fetch(PDO::FETCH_ASSOC);
            if (!$je || $je['status'] !== 'DRAFT') throw new Exception('Only DRAFT journals can be deleted.');
            $pdo->prepare('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?')->execute([$id]);
            echo json_encode(['success' => true, 'message' => 'Draft journal deleted.']);
            exit;
        }

        // Customer Receipts (Create & Edit)
        $isReceiptCreate = ($cleanPath === '/accounting/customer-receipts' && $method === 'POST');
        $isReceiptUpdate = (preg_match('#^/accounting/customer-receipts/([^/]+)$#', $cleanPath, $rm) && $method === 'PUT');
        if ($isReceiptCreate || $isReceiptUpdate) {
            if ($isReceiptUpdate) $body['id'] = urldecode($rm[1]);
            $amt = accRound2($body['amount'] ?? 0);
            if ($amt <= 0) throw new Exception('Receipt amount must be positive.');
            $pdo->beginTransaction();
            try {
                $settings = accGetSettingsRowPhp($pdo);
                $paidDate = accToSqlDate($body['paidDate'] ?? ($body['receiptDate'] ?? '')) ?: accTodaySql();
                $dueDate = accToSqlDate($body['dueDate'] ?? '') ?: $paidDate;
                $status = (($body['status'] ?? '') === 'PENDING') ? 'PENDING' : 'PAID';
                $id = !empty($body['id']) ? $body['id'] : ('pay-' . round(microtime(true) * 1000) . '-' . accRandHex(3));

                $exStmt = $pdo->prepare('SELECT * FROM `solar_payments` WHERE `id` = ? LIMIT 1');
                $exStmt->execute([$id]);
                $existing = $exStmt->fetch(PDO::FETCH_ASSOC);

                if ($existing && $existing['status'] === 'PAID') {
                    $oldDate = accToSqlDate($existing['paid_date'] ?? ($existing['due_date'] ?? '')) ?: accTodaySql();
                    accAssertNotLockedPhp($pdo, $oldDate);
                    $oldAmt = accRound2(floatval($existing['amount'] ?? 0));
                    if (!empty($existing['bank_account_id'])) {
                        $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?')->execute([$oldAmt, $existing['bank_account_id']]);
                    }
                    if (!empty($existing['invoice_id'])) {
                        $ois = $pdo->prepare('SELECT * FROM `solar_sales_invoices` WHERE `id` = ? LIMIT 1');
                        $ois->execute([$existing['invoice_id']]);
                        $oldInv = $ois->fetch(PDO::FETCH_ASSOC);
                        if ($oldInv) {
                            $revPaid = accRound2(max(0, floatval($oldInv['paid_amount']) - $oldAmt));
                            $tot = accRound2(floatval($oldInv['total_amount']));
                            $ret = accRound2(floatval($oldInv['returned_amount'] ?? 0));
                            $ref = accRound2(floatval($oldInv['refunded_amount'] ?? 0));
                            $revNetPaid = accRound2(max(0, $revPaid - $ref));
                            $revBal = accRound2(max(0, $tot - $ret - $revNetPaid));
                            $revStat = $revBal <= 0.01 ? 'PAID' : ($revNetPaid > 0.01 ? 'PARTIAL' : 'ISSUED');
                            $pdo->prepare('UPDATE `solar_sales_invoices` SET `paid_amount`=?,`balance_amount`=?,`payment_status`=? WHERE `id`=?')->execute([$revPaid, $revBal, $revStat, $oldInv['id']]);
                        }
                    }
                    if (!empty($existing['journal_entry_id'])) {
                        $pdo->prepare('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?')->execute([$existing['journal_entry_id']]);
                        accRecalcBalancesPhp($pdo);
                    }
                }

                if ($status === 'PAID') accAssertNotLockedPhp($pdo, $paidDate);
                $rcptNo = !empty($body['receiptNumber']) ? $body['receiptNumber'] : ($existing['receipt_number'] ?? ('RCPT-' . substr($paidDate, 0, 4) . '-' . accRandDigits(4)));

                $selectedBankId = trim((string)($body['bankAccountId'] ?? ''));
                $bankCoa = stripos($body['paymentMode'] ?? '', 'cash') !== false
                    ? ($settings['default_cash_account_id'] ?? 'acc-1010')
                    : ($settings['default_bank_account_id'] ?? 'acc-1020');
                if ($status === 'PAID') {
                    $candidateBankId = accResolveBankAccountIdOrPrimaryPhp($pdo, $selectedBankId, $body['paymentMode'] ?? '');
                    if ($candidateBankId !== '') {
                        $resolvedBank = accResolveBankAccountTxPhp($pdo, $candidateBankId, $settings, $body['paymentMode'] ?? '');
                        $selectedBankId = $resolvedBank['bank']['id'];
                        $bankCoa = $resolvedBank['coaId'];
                    }
                }

                $invNo = $body['invoiceNumber'] ?? '';
                $custId = $body['customerId'] ?? '';
                $custName = $body['customerName'] ?? 'Solar Customer';
                $projId = $body['projectId'] ?? '';

                if (!empty($body['invoiceId'])) {
                    $is = $pdo->prepare('SELECT * FROM `solar_sales_invoices` WHERE `id` = ? FOR UPDATE');
                    $is->execute([$body['invoiceId']]);
                    $inv = $is->fetch(PDO::FETCH_ASSOC);
                    if (!$inv) {
                        throw new Exception('Selected sales invoice was not found.', 404);
                    }
                    $invStatChk = strtoupper(trim((string)($inv['payment_status'] ?? 'ISSUED')));
                    if ($invStatChk === 'DRAFT' || $invStatChk === 'CANCELLED') {
                        throw new Exception("Cannot record customer receipt against a {$invStatChk} invoice.", 400);
                    }
                    $invNo = $inv['invoice_number'];
                    if (!$custId) $custId = $inv['customer_id'];
                    if ($custName === 'Solar Customer') $custName = $inv['customer_name'];
                    if (!$projId) $projId = $inv['project_id'];
                    if ($status === 'PAID') {
                        $tot = accRound2(floatval($inv['total_amount']));
                        $ret = accRound2(floatval($inv['returned_amount'] ?? 0));
                        $ref = accRound2(floatval($inv['refunded_amount'] ?? 0));
                        $curPaid = accRound2(floatval($inv['paid_amount'] ?? 0));
                        $curNetPaid = accRound2(max(0, $curPaid - $ref));
                        $remaining = accRound2(max(0, $tot - $ret - $curNetPaid));
                        if ($amt > $remaining + 0.01) {
                            throw new Exception("Receipt amount (₹" . number_format($amt, 2, '.', '') . ") exceeds remaining invoice balance due (₹" . number_format($remaining, 2, '.', '') . ").", 400);
                        }
                        accEnsureSalesInvoiceJournalTxPhp($pdo, $inv, $settings, $actor);
                        $newPaid = accRound2($curPaid + $amt);
                        $netPaid = accRound2(max(0, $newPaid - $ref));
                        $newBal = accRound2(max(0, $tot - $ret - $netPaid));
                        $invStat = ($newBal <= 0.01 && $tot > 0) ? 'PAID' : 'PARTIAL';
                        $pdo->prepare("UPDATE `solar_sales_invoices` SET `paid_amount`=?,`balance_amount`=?,`payment_status`=?,`bank_account_id`=COALESCE(NULLIF(?,''),`bank_account_id`) WHERE `id`=?")->execute([$newPaid, $newBal, $invStat, $selectedBankId, $inv['id']]);
                    }
                }

                $jeId = '';
                if ($status === 'PAID') {
                    if ($selectedBankId !== '') {
                        $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?')->execute([$amt, $selectedBankId]);
                    }
                    $jeId = accInsertJournalTxPhp($pdo, [
                        'entryDate' => $paidDate, 'referenceType' => 'CUSTOMER_RECEIPT', 'referenceId' => $id, 'referenceNumber' => $rcptNo,
                        'narration' => "Customer receipt {$rcptNo} from {$custName}", 'status' => 'POSTED',
                        'lines' => [
                            ['accountId' => $bankCoa, 'description' => $body['paymentMode'] ?? 'Receipt', 'projectId' => $projId, 'partyType' => 'CUSTOMER', 'partyId' => $custId, 'partyName' => $custName, 'bankAccountId' => $selectedBankId, 'debit' => $amt, 'credit' => 0],
                            ['accountId' => $settings['default_ar_account_id'] ?? 'acc-1100', 'description' => "Receivable settlement - {$custName}", 'projectId' => $projId, 'partyType' => 'CUSTOMER', 'partyId' => $custId, 'partyName' => $custName, 'debit' => 0, 'credit' => $amt]
                        ]
                    ], $actor);
                }

                $pdo->prepare("INSERT INTO `solar_payments` (`id`,`receipt_number`,`project_id`,`customer_id`,`customer_name`,`milestone`,`amount`,`status`,`due_date`,`paid_date`,`payment_mode`,`transaction_reference`,`notes`,`invoice_id`,`invoice_number`,`bank_account_id`,`journal_entry_id`,`tally_sync_status`) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'NOT SYNCED') ON DUPLICATE KEY UPDATE `project_id`=VALUES(`project_id`),`customer_id`=VALUES(`customer_id`),`customer_name`=VALUES(`customer_name`),`milestone`=VALUES(`milestone`),`amount`=VALUES(`amount`),`status`=VALUES(`status`),`due_date`=VALUES(`due_date`),`paid_date`=VALUES(`paid_date`),`payment_mode`=VALUES(`payment_mode`),`transaction_reference`=VALUES(`transaction_reference`),`notes`=VALUES(`notes`),`invoice_id`=VALUES(`invoice_id`),`invoice_number`=VALUES(`invoice_number`),`bank_account_id`=VALUES(`bank_account_id`),`journal_entry_id`=VALUES(`journal_entry_id`)")
                    ->execute([$id, $rcptNo, $projId, $custId, $custName, $body['milestone'] ?? 'Project Milestone', $amt, $status, $dueDate, $status === 'PAID' ? $paidDate : null, $body['paymentMode'] ?? 'Bank NEFT/RTGS', $body['transactionReference'] ?? '', $body['notes'] ?? '', $body['invoiceId'] ?? '', $invNo, $selectedBankId, $jeId]);
                if (!empty($projId)) {
                    $pdo->prepare('UPDATE `solar_projects` SET `received_inflow` = NULL WHERE `id` = ?')->execute([$projId]);
                }
                accLogAuditPhp($pdo, $actor, 'CUSTOMER_PAYMENTS', $existing ? 'UPDATE_RECEIPT' : 'RECORD_RECEIPT', $id, $rcptNo, ($existing ? 'Updated ' : 'Recorded ') . "receipt {$rcptNo} from {$custName} for {$amt}");
                $pdo->commit();
                if ($isReceiptCreate) http_response_code(201);
                echo json_encode(['success' => true, 'data' => ['id' => $id, 'receiptNumber' => $rcptNo, 'amount' => $amt, 'status' => $status, 'journalEntryId' => $jeId]]);
            } catch (Exception $e) {
                $pdo->rollBack();
                throw $e;
            }
            exit;
        }

        if (preg_match('#^/accounting/customer-receipts/([^/]+)$#', $cleanPath, $m) && $method === 'DELETE') {
            $id = urldecode($m[1]);
            $pdo->beginTransaction();
            try {
                $rs = $pdo->prepare('SELECT * FROM `solar_payments` WHERE `id` = ? LIMIT 1');
                $rs->execute([$id]);
                $receipt = $rs->fetch(PDO::FETCH_ASSOC);
                if (!$receipt) throw new Exception('Customer receipt not found.');
                if ($receipt['status'] === 'PAID') {
                    $payDate = accToSqlDate($receipt['paid_date'] ?? ($receipt['due_date'] ?? '')) ?: accTodaySql();
                    accAssertNotLockedPhp($pdo, $payDate);
                    $amt = accRound2(floatval($receipt['amount'] ?? 0));
                    if (!empty($receipt['bank_account_id'])) {
                        $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?')->execute([$amt, $receipt['bank_account_id']]);
                    }
                    if (!empty($receipt['invoice_id'])) {
                        $is = $pdo->prepare('SELECT * FROM `solar_sales_invoices` WHERE `id` = ? LIMIT 1');
                        $is->execute([$receipt['invoice_id']]);
                        $inv = $is->fetch(PDO::FETCH_ASSOC);
                        if ($inv) {
                            $newPaid = accRound2(max(0, floatval($inv['paid_amount']) - $amt));
                            $tot = accRound2(floatval($inv['total_amount']));
                            $ret = accRound2(floatval($inv['returned_amount'] ?? 0));
                            $ref = accRound2(floatval($inv['refunded_amount'] ?? 0));
                            $netPaid = accRound2(max(0, $newPaid - $ref));
                            $newBal = accRound2(max(0, $tot - $ret - $netPaid));
                            $invStat = $newBal <= 0.01 ? 'PAID' : ($netPaid > 0.01 ? 'PARTIAL' : 'ISSUED');
                            $pdo->prepare('UPDATE `solar_sales_invoices` SET `paid_amount`=?,`balance_amount`=?,`payment_status`=? WHERE `id`=?')->execute([$newPaid, $newBal, $invStat, $inv['id']]);
                        }
                    }
                    if (!empty($receipt['journal_entry_id'])) {
                        $pdo->prepare('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?')->execute([$receipt['journal_entry_id']]);
                        accRecalcBalancesPhp($pdo);
                    }
                }
                $pdo->prepare('DELETE FROM `solar_payments` WHERE `id` = ?')->execute([$id]);
                if (!empty($receipt['project_id'])) {
                    $pdo->prepare('UPDATE `solar_projects` SET `received_inflow` = NULL WHERE `id` = ?')->execute([$receipt['project_id']]);
                }
                accLogAuditPhp($pdo, $actor, 'CUSTOMER_PAYMENTS', 'DELETE_RECEIPT', $id, $receipt['receipt_number'] ?? $id, "Deleted customer receipt {$receipt['receipt_number']} ({$receipt['customer_name']})");
                $pdo->commit();
                echo json_encode(['success' => true, 'message' => 'Customer receipt deleted.']);
            } catch (Exception $e) {
                $pdo->rollBack();
                throw $e;
            }
            exit;
        }

        // Vendor Bills
        if ($cleanPath === '/accounting/vendor-bills' && $method === 'POST') {
            $pdo->beginTransaction();
            try {
                $settings = accGetSettingsRowPhp($pdo);
                $id = !empty($body['id']) ? $body['id'] : ('vbill-' . round(microtime(true) * 1000) . '-' . accRandHex(3));
                $billDate = accToSqlDate($body['billDate'] ?? '') ?: accTodaySql();
                $dueDate = accToSqlDate($body['dueDate'] ?? '') ?: $billDate;
                $items = is_array($body['items'] ?? null) ? $body['items'] : [];
                $subtotal = accRound2($body['subtotal'] ?? 0);
                $gst = accRound2($body['gstAmount'] ?? 0);
                if (count($items) > 0) {
                    $subtotal = 0; $gst = 0;
                    foreach ($items as $it) {
                        $tx = floatval($it['taxableAmount'] ?? (floatval($it['quantity'] ?? 1) * floatval($it['rate'] ?? 0)));
                        $subtotal += $tx;
                        $gst += floatval($it['gstAmount'] ?? ($tx * floatval($it['gstRate'] ?? 0) / 100));
                    }
                    $subtotal = accRound2($subtotal); $gst = accRound2($gst);
                }
                $igst = accRound2($body['igstAmount'] ?? 0);
                $cgst = accRound2($body['cgstAmount'] ?? ($igst > 0 ? 0 : $gst / 2));
                $sgst = accRound2($body['sgstAmount'] ?? ($igst > 0 ? 0 : $gst / 2));
                $totGst = accRound2($cgst + $sgst + $igst) ?: $gst;
                $totalAmt = accRound2($subtotal + $totGst);
                if ($totalAmt <= 0) throw new Exception('Vendor bill total must be positive.');
                $tdsRate = accRound2($body['tdsRate'] ?? 0);
                $tdsAmt = accRound2($body['tdsAmount'] ?? ($subtotal * $tdsRate / 100));
                $status = (($body['status'] ?? '') === 'DRAFT') ? 'DRAFT' : 'OPEN';
                $expAcc = $body['expenseAccountId'] ?? ($settings['default_cogs_account_id'] ?? 'acc-5010');
                $itc = (!isset($body['itcEligible']) || $body['itcEligible']) ? 1 : 0;

                $ex = $pdo->prepare('SELECT * FROM `solar_acc_vendor_bills` WHERE `id` = ? LIMIT 1');
                $ex->execute([$id]);
                $existing = $ex->fetch(PDO::FETCH_ASSOC);
                $billNo = trim((string)($body['billNumber'] ?? ($existing['bill_number'] ?? (($settings['bill_prefix'] ?? 'BILL-') . substr($billDate, 0, 4) . '-' . accRandDigits(4)))));

                if ($existing) {
                    if (floatval($existing['paid_amount'] ?? 0) > 0) {
                        throw new Exception('Vendor bills with recorded payments cannot be edited. Reverse the vendor payment first.');
                    }
                    if (floatval($existing['returned_amount'] ?? 0) > 0) {
                        throw new Exception('Vendor bills with recorded purchase returns cannot be edited. Reverse the purchase return first.');
                    }
                    $vpc = $pdo->prepare('SELECT COUNT(*) FROM `solar_acc_vendor_payments` WHERE `bill_id` = ?');
                    $vpc->execute([$id]);
                    if ((int)$vpc->fetchColumn() > 0) {
                        throw new Exception('Vendor bills with payment history cannot be edited.');
                    }
                    try {
                        $prc = $pdo->prepare('SELECT COUNT(*) FROM `solar_purchase_returns` WHERE `vendor_bill_id` = ?');
                        $prc->execute([$id]);
                        if ((int)$prc->fetchColumn() > 0) {
                            throw new Exception('Vendor bills referenced by purchase returns cannot be edited.');
                        }
                    } catch (Exception $e) {
                        if (strpos($e->getMessage(), 'purchase returns') !== false) throw $e;
                    }
                    if (!empty($existing['journal_entry_id'])) {
                        $oldBillDate = accToSqlDate($existing['bill_date'] ?? '') ?: accTodaySql();
                        accAssertNotLockedPhp($pdo, $oldBillDate);
                        $pdo->prepare('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?')->execute([$existing['journal_entry_id']]);
                        accRecalcBalancesPhp($pdo);
                    }
                }

                $jeId = '';
                if ($status !== 'DRAFT') {
                    accAssertNotLockedPhp($pdo, $billDate);
                    $lines = [];
                    if ($itc && $totGst > 0) {
                        $lines[] = ['accountId' => $expAcc, 'description' => "Bill {$billNo}", 'projectId' => $body['projectId'] ?? '', 'partyType' => 'VENDOR', 'partyId' => $body['vendorId'] ?? '', 'partyName' => $body['vendorName'] ?? '', 'debit' => $subtotal, 'credit' => 0];
                        $lines[] = ['accountId' => $settings['default_input_gst_account_id'] ?? 'acc-1150', 'description' => "Input GST ITC - {$billNo}", 'projectId' => $body['projectId'] ?? '', 'partyType' => 'VENDOR', 'partyId' => $body['vendorId'] ?? '', 'partyName' => $body['vendorName'] ?? '', 'debit' => $totGst, 'credit' => 0];
                    } else {
                        $lines[] = ['accountId' => $expAcc, 'description' => "Bill {$billNo} (incl. GST)", 'projectId' => $body['projectId'] ?? '', 'partyType' => 'VENDOR', 'partyId' => $body['vendorId'] ?? '', 'partyName' => $body['vendorName'] ?? '', 'debit' => $totalAmt, 'credit' => 0];
                    }
                    $lines[] = ['accountId' => $settings['default_ap_account_id'] ?? 'acc-2010', 'description' => "Payable to " . ($body['vendorName'] ?? 'Vendor'), 'projectId' => $body['projectId'] ?? '', 'partyType' => 'VENDOR', 'partyId' => $body['vendorId'] ?? '', 'partyName' => $body['vendorName'] ?? '', 'debit' => 0, 'credit' => $totalAmt];
                    $jeId = accInsertJournalTxPhp($pdo, ['entryDate' => $billDate, 'referenceType' => 'VENDOR_BILL', 'referenceId' => $id, 'referenceNumber' => $billNo, 'narration' => "Vendor Bill {$billNo} - " . ($body['vendorName'] ?? ''), 'status' => 'POSTED', 'lines' => $lines], $actor);
                }

                $paid = 0;
                $bal = accRound2($totalAmt);
                $pdo->prepare("INSERT INTO `solar_acc_vendor_bills` (`id`,`bill_number`,`vendor_id`,`vendor_name`,`vendor_gst`,`po_id`,`po_number`,`project_id`,`project_title`,`bill_date`,`due_date`,`category`,`subtotal`,`cgst_amount`,`sgst_amount`,`igst_amount`,`gst_amount`,`tds_section`,`tds_rate`,`tds_amount`,`total_amount`,`paid_amount`,`balance_amount`,`itc_eligible`,`status`,`expense_account_id`,`journal_entry_id`,`notes`,`items_json`,`created_by`) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE `bill_number`=VALUES(`bill_number`),`vendor_id`=VALUES(`vendor_id`),`vendor_name`=VALUES(`vendor_name`),`vendor_gst`=VALUES(`vendor_gst`),`po_id`=VALUES(`po_id`),`po_number`=VALUES(`po_number`),`project_id`=VALUES(`project_id`),`project_title`=VALUES(`project_title`),`bill_date`=VALUES(`bill_date`),`due_date`=VALUES(`due_date`),`category`=VALUES(`category`),`subtotal`=VALUES(`subtotal`),`cgst_amount`=VALUES(`cgst_amount`),`sgst_amount`=VALUES(`sgst_amount`),`igst_amount`=VALUES(`igst_amount`),`gst_amount`=VALUES(`gst_amount`),`tds_section`=VALUES(`tds_section`),`tds_rate`=VALUES(`tds_rate`),`tds_amount`=VALUES(`tds_amount`),`total_amount`=VALUES(`total_amount`),`balance_amount`=VALUES(`balance_amount`),`itc_eligible`=VALUES(`itc_eligible`),`status`=VALUES(`status`),`expense_account_id`=VALUES(`expense_account_id`),`journal_entry_id`=VALUES(`journal_entry_id`),`notes`=VALUES(`notes`),`items_json`=VALUES(`items_json`)")
                    ->execute([$id, $billNo, $body['vendorId'] ?? '', $body['vendorName'] ?? 'Vendor', $body['vendorGst'] ?? '', $body['poId'] ?? '', $body['poNumber'] ?? '', $body['projectId'] ?? '', $body['projectTitle'] ?? '', $billDate, $dueDate, $body['category'] ?? 'Material Purchase', $subtotal, $cgst, $sgst, $igst, $totGst, $body['tdsSection'] ?? '', $tdsRate, $tdsAmt, $totalAmt, $paid, $bal, $itc, $status, $expAcc, $jeId, $body['notes'] ?? '', json_encode($items), $actor['name'] ?? 'Admin']);
                accLogAuditPhp($pdo, $actor, 'VENDOR_PAYMENTS', $existing ? 'UPDATE_VENDOR_BILL' : 'SAVE_VENDOR_BILL', $id, $billNo, ($existing ? 'Updated ' : 'Saved ') . "Vendor Bill {$billNo}");
                $pdo->commit();
                echo json_encode(['success' => true, 'data' => ['id' => $id, 'billNumber' => $billNo, 'totalAmount' => $totalAmt, 'balanceAmount' => $bal, 'status' => $status, 'journalEntryId' => $jeId]]);
            } catch (Exception $e) {
                $pdo->rollBack();
                throw $e;
            }
            exit;
        }

        if (preg_match('#^/accounting/vendor-bills/([^/]+)$#', $cleanPath, $m) && $method === 'DELETE') {
            $id = urldecode($m[1]);
            $pdo->beginTransaction();
            try {
                $s = $pdo->prepare('SELECT * FROM `solar_acc_vendor_bills` WHERE `id` = ? LIMIT 1');
                $s->execute([$id]);
                $bill = $s->fetch(PDO::FETCH_ASSOC);
                if (!$bill) throw new Exception('Vendor bill not found.');
                if (floatval($bill['paid_amount']) > 0) throw new Exception('Cannot delete a vendor bill with payments recorded. Reverse vendor payments first.');
                if (floatval($bill['returned_amount'] ?? 0) > 0) throw new Exception('Cannot delete a vendor bill with purchase returns recorded. Reverse purchase returns first.');
                $vpc = $pdo->prepare('SELECT COUNT(*) FROM `solar_acc_vendor_payments` WHERE `bill_id` = ?');
                $vpc->execute([$id]);
                if ((int)$vpc->fetchColumn() > 0) throw new Exception('Cannot delete a vendor bill referenced by vendor payments.');
                try {
                    $prc = $pdo->prepare('SELECT COUNT(*) FROM `solar_purchase_returns` WHERE `vendor_bill_id` = ?');
                    $prc->execute([$id]);
                    if ((int)$prc->fetchColumn() > 0) throw new Exception('Cannot delete a vendor bill referenced by purchase returns.');
                } catch (Exception $e) {
                    if (strpos($e->getMessage(), 'purchase returns') !== false) throw $e;
                }
                if (!empty($bill['journal_entry_id'])) {
                    accAssertNotLockedPhp($pdo, accToSqlDate($bill['bill_date'] ?? '') ?: accTodaySql());
                    $pdo->prepare('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?')->execute([$bill['journal_entry_id']]);
                    accRecalcBalancesPhp($pdo);
                }
                $pdo->prepare('DELETE FROM `solar_acc_vendor_bills` WHERE `id` = ?')->execute([$id]);
                accLogAuditPhp($pdo, $actor, 'VENDOR_PAYMENTS', 'DELETE_VENDOR_BILL', $id, $bill['bill_number'], "Deleted unpaid vendor bill {$bill['bill_number']}");
                $pdo->commit();
                echo json_encode(['success' => true, 'message' => 'Unpaid vendor bill deleted.']);
            } catch (Exception $e) {
                $pdo->rollBack();
                throw $e;
            }
            exit;
        }

        if ($cleanPath === '/accounting/vendor-payments' && $method === 'POST') {
            $amt = accRound2($body['amount'] ?? 0);
            $tds = accRound2($body['tdsDeducted'] ?? 0);
            if ($amt <= 0 || $tds < 0 || $tds >= $amt) throw new Exception('Invalid payment or TDS amount.');
            $net = accRound2($amt - $tds);

            $pdo->beginTransaction();
            try {
                $settings = accGetSettingsRowPhp($pdo);
                $payDate = accToSqlDate($body['paymentDate'] ?? '') ?: accTodaySql();
                accAssertNotLockedPhp($pdo, $payDate);
                $bs = $pdo->prepare('SELECT * FROM `solar_acc_vendor_bills` WHERE `id` = ? LIMIT 1');
                $bs->execute([$body['billId'] ?? '']);
                $bill = $bs->fetch(PDO::FETCH_ASSOC);
                if (!$bill || $bill['status'] === 'DRAFT') throw new Exception('Valid open vendor bill required.');
                if ($amt > accRound2(floatval($bill['balance_amount']) + 0.01)) throw new Exception('Payment exceeds bill balance.');

                $bks = $pdo->prepare('SELECT * FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1');
                $bks->execute([$body['bankAccountId'] ?? '']);
                $bank = $bks->fetch(PDO::FETCH_ASSOC);
                if (!$bank) throw new Exception('Valid bank/cash account required.');
                $bankCoa = $bank['coa_account_id'] ?: (accGetRegisterBaseBehaviorPhp($pdo, $bank['account_type'] ?? 'BANK') === 'CASH' ? 'acc-1010' : 'acc-1020');

                $payId = 'vpay-' . round(microtime(true) * 1000) . '-' . accRandHex(3);
                $payNo = !empty($body['paymentNumber']) ? $body['paymentNumber'] : ('VPAY-' . substr($payDate, 0, 4) . '-' . accRandDigits(4));

                $lines = [
                    ['accountId' => $settings['default_ap_account_id'] ?? 'acc-2010', 'description' => "Settlement {$bill['bill_number']}", 'projectId' => $bill['project_id'] ?? '', 'partyType' => 'VENDOR', 'partyId' => $bill['vendor_id'], 'partyName' => $bill['vendor_name'], 'debit' => $amt, 'credit' => 0],
                    ['accountId' => $bankCoa, 'description' => "Paid via {$bank['account_name']}", 'projectId' => $bill['project_id'] ?? '', 'partyType' => 'VENDOR', 'partyId' => $bill['vendor_id'], 'partyName' => $bill['vendor_name'], 'bankAccountId' => $bank['id'], 'debit' => 0, 'credit' => $net]
                ];
                if ($tds > 0) {
                    $lines[] = ['accountId' => $settings['default_tds_account_id'] ?? 'acc-2150', 'description' => "TDS deducted - {$bill['vendor_name']}", 'projectId' => $bill['project_id'] ?? '', 'partyType' => 'VENDOR', 'partyId' => $bill['vendor_id'], 'partyName' => $bill['vendor_name'], 'debit' => 0, 'credit' => $tds];
                }
                $jeId = accInsertJournalTxPhp($pdo, ['entryDate' => $payDate, 'referenceType' => 'VENDOR_PAYMENT', 'referenceId' => $payId, 'referenceNumber' => $payNo, 'narration' => "Vendor payment {$payNo} to {$bill['vendor_name']}", 'status' => 'POSTED', 'lines' => $lines], $actor);

                $pdo->prepare("INSERT INTO `solar_acc_vendor_payments` (`id`,`payment_number`,`bill_id`,`vendor_id`,`vendor_name`,`payment_date`,`amount`,`tds_deducted`,`net_paid`,`bank_account_id`,`payment_mode`,`reference_no`,`notes`,`journal_entry_id`,`recorded_by`) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
                    ->execute([$payId, $payNo, $bill['id'], $bill['vendor_id'], $bill['vendor_name'], $payDate, $amt, $tds, $net, $bank['id'], $body['paymentMode'] ?? 'Bank NEFT/RTGS', $body['referenceNo'] ?? '', $body['notes'] ?? '', $jeId, $actor['name'] ?? 'Admin']);
                $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?')->execute([$net, $bank['id']]);
                $newPaid = accRound2(floatval($bill['paid_amount']) + $amt);
                $retAmt = accRound2(floatval($bill['returned_amount'] ?? 0));
                $refAmt = accRound2(floatval($bill['refunded_amount'] ?? 0));
                $netBillPaid = accRound2(max(0, $newPaid - $refAmt));
                $newBal = accRound2(max(0, floatval($bill['total_amount']) - $retAmt - $netBillPaid));
                $newStatus = $newBal <= 0.01 ? 'PAID' : 'PARTIAL';
                $pdo->prepare('UPDATE `solar_acc_vendor_bills` SET `paid_amount`=?,`balance_amount`=?,`status`=? WHERE `id`=?')->execute([$newPaid, $newBal, $newStatus, $bill['id']]);
                if (!empty($bill['po_id'])) {
                    $pdo->prepare('UPDATE `solar_purchase_orders` SET `paid_amount`=?,`balance_amount`=?,`payment_status`=?,`bank_account_id`=? WHERE `id`=?')->execute([$newPaid, $newBal, $newStatus === 'PAID' ? 'PAID' : 'PARTIALLY_PAID', $bank['id'], $bill['po_id']]);
                }
                if ($tds > 0) {
                    $vs = $pdo->prepare('SELECT `pan_number` FROM `solar_vendors` WHERE `id` = ? LIMIT 1');
                    $vs->execute([$bill['vendor_id']]);
                    $pan = $vs->fetchColumn() ?: '';
                    $rate = accRound2(($tds / max(1, $amt)) * 100);
                    $pdo->prepare("INSERT INTO `solar_acc_tds_entries` (`id`,`section`,`party_type`,`party_id`,`party_name`,`pan_number`,`source_type`,`source_id`,`source_number`,`deduction_date`,`gross_amount`,`tds_rate`,`tds_amount`,`status`) VALUES (?,?,'VENDOR',?,?,?,'VENDOR_PAYMENT',?,?,?,?,?,?,'DEDUCTED')")
                        ->execute(['tds-' . round(microtime(true) * 1000) . '-' . accRandHex(3), $body['tdsSection'] ?? ($bill['tds_section'] ?: '194C'), $bill['vendor_id'], $bill['vendor_name'], $pan, $payId, $payNo, $payDate, $amt, $rate, $tds]);
                }
                accLogAuditPhp($pdo, $actor, 'VENDOR_PAYMENTS', 'RECORD_VENDOR_PAYMENT', $payId, $payNo, "Paid {$net} (TDS {$tds}) to {$bill['vendor_name']}");
                $pdo->commit();
                http_response_code(201);
                echo json_encode(['success' => true, 'data' => ['id' => $payId, 'paymentNumber' => $payNo, 'journalEntryId' => $jeId]]);
            } catch (Exception $e) {
                $pdo->rollBack();
                throw $e;
            }
            exit;
        }

        if (preg_match('#^/accounting/vendor-payments/([^/]+)$#', $cleanPath, $m) && $method === 'DELETE') {
            $id = urldecode($m[1]);
            $pdo->beginTransaction();
            try {
                $vps = $pdo->prepare('SELECT * FROM `solar_acc_vendor_payments` WHERE `id` = ? LIMIT 1');
                $vps->execute([$id]);
                $vp = $vps->fetch(PDO::FETCH_ASSOC);
                if (!$vp) throw new Exception('Vendor payment not found.');
                accAssertNotLockedPhp($pdo, accToSqlDate($vp['payment_date'] ?? '') ?: accTodaySql());

                $tdss = $pdo->prepare("SELECT * FROM `solar_acc_tds_entries` WHERE `source_type`='VENDOR_PAYMENT' AND `source_id`=?");
                $tdss->execute([$id]);
                foreach ($tdss->fetchAll(PDO::FETCH_ASSOC) ?: [] as $t) {
                    if ($t['status'] === 'DEPOSITED') {
                        throw new Exception('Cannot reverse vendor payment because deducted TDS has already been deposited via challan.');
                    }
                }
                $pdo->prepare("DELETE FROM `solar_acc_tds_entries` WHERE `source_type`='VENDOR_PAYMENT' AND `source_id`=?")->execute([$id]);

                if (!empty($vp['bank_account_id'])) {
                    $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?')->execute([accRound2(floatval($vp['net_paid'] ?? 0)), $vp['bank_account_id']]);
                }

                $bs = $pdo->prepare('SELECT * FROM `solar_acc_vendor_bills` WHERE `id` = ? LIMIT 1');
                $bs->execute([$vp['bill_id']]);
                $bill = $bs->fetch(PDO::FETCH_ASSOC);
                if ($bill) {
                    $newPaid = accRound2(max(0, floatval($bill['paid_amount']) - floatval($vp['amount'])));
                    $retAmt = accRound2(floatval($bill['returned_amount'] ?? 0));
                    $refAmt = accRound2(floatval($bill['refunded_amount'] ?? 0));
                    $netBillPaid = accRound2(max(0, $newPaid - $refAmt));
                    $newBal = accRound2(max(0, floatval($bill['total_amount']) - $retAmt - $netBillPaid));
                    $newStatus = $newBal <= 0.01 ? 'PAID' : ($netBillPaid > 0.01 ? 'PARTIAL' : 'OPEN');
                    $pdo->prepare('UPDATE `solar_acc_vendor_bills` SET `paid_amount`=?,`balance_amount`=?,`status`=? WHERE `id`=?')->execute([$newPaid, $newBal, $newStatus, $bill['id']]);
                    if (!empty($bill['po_id'])) {
                        $poPayStatus = $newStatus === 'PAID' ? 'PAID' : ($newStatus === 'PARTIAL' ? 'PARTIALLY_PAID' : 'PENDING');
                        $pdo->prepare('UPDATE `solar_purchase_orders` SET `paid_amount`=?,`balance_amount`=?,`payment_status`=? WHERE `id`=?')->execute([$newPaid, $newBal, $poPayStatus, $bill['po_id']]);
                    }
                }

                if (!empty($vp['journal_entry_id'])) {
                    $pdo->prepare('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?')->execute([$vp['journal_entry_id']]);
                    accRecalcBalancesPhp($pdo);
                }

                $pdo->prepare('DELETE FROM `solar_acc_vendor_payments` WHERE `id` = ?')->execute([$id]);
                accLogAuditPhp($pdo, $actor, 'VENDOR_PAYMENTS', 'DELETE_VENDOR_PAYMENT', $id, $vp['payment_number'], "Reversed vendor payment {$vp['payment_number']}");
                $pdo->commit();
                echo json_encode(['success' => true, 'message' => 'Vendor payment reversed and deleted.']);
            } catch (Exception $e) {
                $pdo->rollBack();
                throw $e;
            }
            exit;
        }

        // Bank accounts, transfers, reconciliations
        if ($cleanPath === '/accounting/bank-accounts' && $method === 'POST') {
            $name = trim((string)($body['accountName'] ?? ''));
            if (!$name) throw new Exception('Account name is required.', 400);
            $id = !empty($body['id']) ? $body['id'] : ('bank-' . round(microtime(true) * 1000) . '-' . accRandHex(3));
            $rawRegType = strtoupper(trim((string)($body['accountType'] ?? 'BANK')));
            $type = $rawRegType !== '' ? $rawRegType : 'BANK';
            $baseBehavior = ($type === 'CASH') ? 'CASH' : (accIsOverdraftCodePatternPhp($type) ? 'OVERDRAFT' : 'BANK');
            if ($type !== 'CASH' && $type !== 'BANK' && $type !== 'OVERDRAFT') {
                $regStmt = $pdo->prepare("SELECT `code`, `label`, `metadata_json` FROM `solar_acc_master_options` WHERE `option_group` = 'REGISTER_TYPE' AND `code` = ? AND `is_active` = 1 LIMIT 1");
                $regStmt->execute([$type]);
                $regRow = $regStmt->fetch(PDO::FETCH_ASSOC);
                if (!$regRow) {
                    throw new Exception("Register type \"{$type}\" is not registered or active.", 400);
                }
                $regMeta = !empty($regRow['metadata_json']) ? json_decode((string)$regRow['metadata_json'], true) : [];
                if (!is_array($regMeta)) $regMeta = [];
                $behav = strtoupper(trim((string)($regMeta['baseBehavior'] ?? 'BANK')));
                if ($behav === 'OVERDRAFT' || accIsOverdraftCodePatternPhp($regRow['code'] ?? '', $regRow['label'] ?? '', $regMeta)) {
                    $baseBehavior = 'OVERDRAFT';
                } elseif ($behav === 'CASH') {
                    $baseBehavior = 'CASH';
                } else {
                    $baseBehavior = 'BANK';
                }
            }

            if ($baseBehavior !== 'OVERDRAFT' && accIsOverdraftTextPatternPhp($name)) {
                throw new Exception('Overdraft / OD accounts must use Register Type "Overdraft / OD Account" so they are classified under Liabilities → Loans & Borrowings, not Assets.', 400);
            }

            $op = accRound2($body['openingBalance'] ?? 0);
            $exStmt = $pdo->prepare('SELECT * FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1');
            $exStmt->execute([$id]);
            $ex = $exStmt->fetch(PDO::FETCH_ASSOC);
            $cur = $ex ? accRound2(floatval($ex['current_balance']) + ($op - accRound2(floatval($ex['opening_balance'])))) : $op;
            $coaId = trim((string)($body['coaAccountId'] ?? ''));
            if ($coaId === '') {
                $coaId = $baseBehavior === 'OVERDRAFT' ? 'acc-2050' : ($baseBehavior === 'CASH' ? 'acc-1010' : 'acc-1020');
            }

            if (!empty($body['createCoaLedger']) && (!$ex || ($baseBehavior === 'OVERDRAFT' && ($coaId === 'acc-1020' || $coaId === 'acc-1010')))) {
                $code = ($baseBehavior === 'OVERDRAFT') ? accAllocateOverdraftCoaCodePhp($pdo) : ('10' . accRandDigits(2));
                $newCoaId = ($baseBehavior === 'OVERDRAFT') ? ('acc-od-' . $code . '-' . round(microtime(true) * 1000)) : ('acc-' . $code . '-' . round(microtime(true) * 1000));
                $coaType = ($baseBehavior === 'OVERDRAFT') ? 'LIABILITY' : 'ASSET';
                $coaSub = ($baseBehavior === 'OVERDRAFT') ? 'Loans & Borrowings' : ($baseBehavior === 'CASH' ? 'Cash' : 'Bank');
                $coaOp = ($baseBehavior === 'OVERDRAFT') ? accRound2(-$op) : $op;
                $pdo->prepare("INSERT INTO `solar_acc_accounts` (`id`,`code`,`name`,`account_type`,`sub_type`,`opening_balance`,`current_balance`,`is_system`,`is_active`) VALUES (?,?,?,?,?,?,?,0,1)")
                    ->execute([$newCoaId, $code, $name, $coaType, $coaSub, $coaOp, $coaOp]);
                $coaId = $newCoaId;
            } else {
                $coaChk = $pdo->prepare('SELECT `id`, `account_type`, `sub_type` FROM `solar_acc_accounts` WHERE `id` = ? LIMIT 1');
                $coaChk->execute([$coaId]);
                $linkedCoa = $coaChk->fetch(PDO::FETCH_ASSOC);
                if (!$linkedCoa) {
                    throw new Exception('Selected Chart of Accounts ledger was not found.', 400);
                }
                $cls = accResolveAccountBaseGroupPhp($pdo, $linkedCoa['account_type'] ?? '');
                if ($baseBehavior === 'OVERDRAFT') {
                    if ($coaId === 'acc-1010' || $coaId === 'acc-1020' || $cls['baseGroup'] !== 'LIABILITY') {
                        throw new Exception('Overdraft / OD accounts cannot be linked to Asset or Cash/Bank ledgers. Assign a Liabilities → Loans & Borrowings ledger.', 400);
                    }
                } elseif ($cls['baseGroup'] === 'LIABILITY') {
                    throw new Exception('Standard Cash and Bank Asset registers cannot be linked to a Liability ledger. Use Overdraft / OD Account type for borrowing facilities.', 400);
                }
            }

            if (!empty($body['isPrimary'])) $pdo->exec('UPDATE `solar_acc_bank_accounts` SET `is_primary` = 0');
            $pdo->prepare("INSERT INTO `solar_acc_bank_accounts` (`id`,`account_name`,`account_type`,`bank_name`,`account_number`,`ifsc_code`,`branch`,`coa_account_id`,`opening_balance`,`current_balance`,`is_primary`,`is_active`) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE `account_name`=VALUES(`account_name`),`account_type`=VALUES(`account_type`),`bank_name`=VALUES(`bank_name`),`account_number`=VALUES(`account_number`),`ifsc_code`=VALUES(`ifsc_code`),`branch`=VALUES(`branch`),`coa_account_id`=VALUES(`coa_account_id`),`opening_balance`=VALUES(`opening_balance`),`current_balance`=VALUES(`current_balance`),`is_primary`=VALUES(`is_primary`),`is_active`=VALUES(`is_active`)")
                ->execute([$id, $name, $type, $body['bankName'] ?? '', $body['accountNumber'] ?? '', $body['ifscCode'] ?? '', $body['branch'] ?? '', $coaId, $op, $cur, !empty($body['isPrimary']) ? 1 : 0, (isset($body['isActive']) && $body['isActive'] === false) ? 0 : 1]);
            accLogAuditPhp($pdo, $actor, 'CASH_BANK', $ex ? 'UPDATE_BANK_ACCOUNT' : 'CREATE_BANK_ACCOUNT', $id, $name, "Saved {$type} account {$name}");
            echo json_encode(['success' => true, 'data' => ['id' => $id, 'accountName' => $name, 'coaAccountId' => $coaId, 'accountType' => $type, 'currentBalance' => $cur]]);
            exit;
        }

        if (preg_match('#^/accounting/bank-accounts/([^/]+)$#', $cleanPath, $m) && $method === 'DELETE') {
            $id = urldecode($m[1]);
            $bs = $pdo->prepare('SELECT * FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1');
            $bs->execute([$id]);
            $bank = $bs->fetch(PDO::FETCH_ASSOC);
            if (!$bank) throw new Exception('Cash/Bank register not found.');
            if (!empty($bank['is_primary'])) throw new Exception('Cannot delete the primary Cash/Bank account. Assign another primary account or deactivate it instead.');

            $checks = [
                ['solar_payments', 'bank_account_id = ?', [$id]],
                ['solar_acc_vendor_payments', 'bank_account_id = ?', [$id]],
                ['solar_acc_bank_transfers', 'from_account_id = ? OR to_account_id = ?', [$id, $id]],
                ['solar_acc_bank_reconciliations', 'bank_account_id = ?', [$id]],
                ['solar_expenses', 'bank_account_id = ?', [$id]],
                ['solar_acc_fixed_assets', 'payment_bank_account_id = ?', [$id]],
                ['solar_sales_returns', 'bank_account_id = ?', [$id]],
                ['solar_purchase_returns', 'bank_account_id = ?', [$id]],
                ['solar_vendor_sales_payments', 'bank_account_id = ?', [$id]],
                ['solar_acc_suspense_transfers', 'bank_account_id = ?', [$id]],
            ];
            foreach ($checks as $chk) {
                $cs = $pdo->prepare("SELECT COUNT(*) FROM `{$chk[0]}` WHERE {$chk[1]}");
                $cs->execute($chk[2]);
                if ((int)$cs->fetchColumn() > 0) {
                    throw new Exception('Cannot delete a Cash/Bank register with linked transactions or reconciliations. Deactivate it instead.');
                }
            }
            $pdo->prepare('DELETE FROM `solar_acc_bank_accounts` WHERE `id` = ?')->execute([$id]);
            accLogAuditPhp($pdo, $actor, 'CASH_BANK', 'DELETE_BANK_ACCOUNT', $id, $bank['account_name'], "Deleted {$bank['account_type']} account {$bank['account_name']}");
            echo json_encode(['success' => true, 'message' => 'Cash/Bank register deleted.']);
            exit;
        }

        if ($cleanPath === '/accounting/bank-transfers' && $method === 'POST') {
            $amt = accRound2($body['amount'] ?? 0);
            if ($amt <= 0 || empty($body['fromAccountId']) || empty($body['toAccountId']) || $body['fromAccountId'] === $body['toAccountId']) {
                throw new Exception('Valid source, destination, and positive amount required.');
            }
            $pdo->beginTransaction();
            try {
                $tDate = accToSqlDate($body['transferDate'] ?? '') ?: accTodaySql();
                accAssertNotLockedPhp($pdo, $tDate);
                $fs = $pdo->prepare('SELECT * FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1');
                $fs->execute([$body['fromAccountId']]);
                $fromAcc = $fs->fetch(PDO::FETCH_ASSOC);
                $ts = $pdo->prepare('SELECT * FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1');
                $ts->execute([$body['toAccountId']]);
                $toAcc = $ts->fetch(PDO::FETCH_ASSOC);
                if (!$fromAcc || !$toAcc) throw new Exception('Invalid bank accounts.');

                $id = 'xfer-' . round(microtime(true) * 1000) . '-' . accRandHex(3);
                $tNo = 'TRF-' . substr($tDate, 0, 4) . '-' . accRandDigits(4);
                $fBehav = accGetRegisterBaseBehaviorPhp($pdo, $fromAcc['account_type'] ?? 'BANK');
                $tBehav = accGetRegisterBaseBehaviorPhp($pdo, $toAcc['account_type'] ?? 'BANK');
                $fCoa = $fromAcc['coa_account_id'] ?: ($fBehav === 'CASH' ? 'acc-1010' : ($fBehav === 'OVERDRAFT' ? 'acc-2050' : 'acc-1020'));
                $tCoa = $toAcc['coa_account_id'] ?: ($tBehav === 'CASH' ? 'acc-1010' : ($tBehav === 'OVERDRAFT' ? 'acc-2050' : 'acc-1020'));
                $jeId = accInsertJournalTxPhp($pdo, ['entryDate' => $tDate, 'referenceType' => 'CONTRA_TRANSFER', 'referenceId' => $id, 'referenceNumber' => $tNo, 'narration' => "Contra transfer {$fromAcc['account_name']} -> {$toAcc['account_name']}", 'status' => 'POSTED', 'lines' => [['accountId' => $tCoa, 'description' => "Transfer in from {$fromAcc['account_name']}", 'bankAccountId' => $toAcc['id'], 'debit' => $amt, 'credit' => 0], ['accountId' => $fCoa, 'description' => "Transfer out to {$toAcc['account_name']}", 'bankAccountId' => $fromAcc['id'], 'debit' => 0, 'credit' => $amt]]], $actor);
                $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?')->execute([$amt, $fromAcc['id']]);
                $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?')->execute([$amt, $toAcc['id']]);
                $pdo->prepare("INSERT INTO `solar_acc_bank_transfers` (`id`,`transfer_number`,`transfer_date`,`from_account_id`,`to_account_id`,`amount`,`mode`,`reference_no`,`notes`,`journal_entry_id`,`created_by`) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
                    ->execute([$id, $tNo, $tDate, $fromAcc['id'], $toAcc['id'], $amt, $body['mode'] ?? 'Bank Transfer', $body['referenceNo'] ?? '', $body['notes'] ?? '', $jeId, $actor['name'] ?? 'Admin']);
                accLogAuditPhp($pdo, $actor, 'CASH_BANK', 'CONTRA_TRANSFER', $id, $tNo, "Transferred {$amt}");
                $pdo->commit();
                http_response_code(201);
                echo json_encode(['success' => true, 'data' => ['id' => $id, 'transferNumber' => $tNo]]);
            } catch (Exception $e) {
                $pdo->rollBack();
                throw $e;
            }
            exit;
        }

        if (preg_match('#^/accounting/bank-transfers/([^/]+)$#', $cleanPath, $m) && $method === 'DELETE') {
            $id = urldecode($m[1]);
            $pdo->beginTransaction();
            try {
                $ts = $pdo->prepare('SELECT * FROM `solar_acc_bank_transfers` WHERE `id` = ? LIMIT 1');
                $ts->execute([$id]);
                $tr = $ts->fetch(PDO::FETCH_ASSOC);
                if (!$tr) throw new Exception('Bank transfer not found.');
                accAssertNotLockedPhp($pdo, accToSqlDate($tr['transfer_date'] ?? '') ?: accTodaySql());
                $amt = accRound2(floatval($tr['amount'] ?? 0));
                $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?')->execute([$amt, $tr['from_account_id']]);
                $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?')->execute([$amt, $tr['to_account_id']]);
                if (!empty($tr['journal_entry_id'])) {
                    $pdo->prepare('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?')->execute([$tr['journal_entry_id']]);
                    accRecalcBalancesPhp($pdo);
                }
                $pdo->prepare('DELETE FROM `solar_acc_bank_transfers` WHERE `id` = ?')->execute([$id]);
                accLogAuditPhp($pdo, $actor, 'CASH_BANK', 'DELETE_BANK_TRANSFER', $id, $tr['transfer_number'], "Reversed contra transfer {$tr['transfer_number']}");
                $pdo->commit();
                echo json_encode(['success' => true, 'message' => 'Contra transfer reversed and deleted.']);
            } catch (Exception $e) {
                $pdo->rollBack();
                throw $e;
            }
            exit;
        }

        if ($cleanPath === '/accounting/bank-reconciliations' && $method === 'POST') {
            $id = !empty($body['id']) ? $body['id'] : ('brec-' . round(microtime(true) * 1000) . '-' . accRandHex(3));
            $stDate = accToSqlDate($body['statementDate'] ?? '') ?: accTodaySql();
            $bk = accRound2($body['bookBalance'] ?? 0);
            $st = accRound2($body['statementBalance'] ?? 0);
            $diff = accRound2($st - $bk);
            $stat = (($body['status'] ?? '') === 'RECONCILED') ? 'RECONCILED' : 'DRAFT';
            $pdo->prepare("INSERT INTO `solar_acc_bank_reconciliations` (`id`,`bank_account_id`,`statement_date`,`book_balance`,`statement_balance`,`cleared_txn_ids_json`,`difference`,`status`,`notes`,`reconciled_by`,`reconciled_at`) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE `bank_account_id`=VALUES(`bank_account_id`),`statement_date`=VALUES(`statement_date`),`book_balance`=VALUES(`book_balance`),`statement_balance`=VALUES(`statement_balance`),`cleared_txn_ids_json`=VALUES(`cleared_txn_ids_json`),`difference`=VALUES(`difference`),`status`=VALUES(`status`),`notes`=VALUES(`notes`),`reconciled_by`=VALUES(`reconciled_by`),`reconciled_at`=VALUES(`reconciled_at`)")
                ->execute([$id, $body['bankAccountId'] ?? '', $stDate, $bk, $st, json_encode($body['clearedTxnIds'] ?? []), $diff, $stat, $body['notes'] ?? '', $stat === 'RECONCILED' ? ($actor['name'] ?? 'Admin') : '', $stat === 'RECONCILED' ? gmdate('c') : null]);
            accLogAuditPhp($pdo, $actor, 'CASH_BANK', 'BANK_RECONCILIATION', $id, $stDate, "Saved bank reconciliation ({$stat}) diff {$diff}");
            echo json_encode(['success' => true, 'data' => ['id' => $id, 'difference' => $diff, 'status' => $stat]]);
            exit;
        }

        if (preg_match('#^/accounting/bank-reconciliations/([^/]+)$#', $cleanPath, $m) && $method === 'DELETE') {
            $id = urldecode($m[1]);
            $rs = $pdo->prepare('SELECT * FROM `solar_acc_bank_reconciliations` WHERE `id` = ? LIMIT 1');
            $rs->execute([$id]);
            $rec = $rs->fetch(PDO::FETCH_ASSOC);
            if (!$rec) throw new Exception('Bank reconciliation record not found.');
            if ($rec['status'] === 'RECONCILED') throw new Exception('Completed bank reconciliations cannot be deleted.');
            $pdo->prepare('DELETE FROM `solar_acc_bank_reconciliations` WHERE `id` = ?')->execute([$id]);
            accLogAuditPhp($pdo, $actor, 'CASH_BANK', 'DELETE_BANK_RECONCILIATION', $id, accToSqlDate($rec['statement_date'] ?? '') ?: $id, "Deleted draft bank reconciliation {$id}");
            echo json_encode(['success' => true, 'message' => 'Draft bank reconciliation deleted.']);
            exit;
        }

        if ($cleanPath === '/accounting/suspense' && $method === 'POST') {
            $data = accRecordSuspenseReceiptPhp($pdo, is_array($body) ? $body : [], $actor);
            http_response_code(201);
            echo json_encode(['success' => true, 'data' => $data]);
            exit;
        }

        if (preg_match('#^/accounting/suspense/([^/]+)/transfer$#', $cleanPath, $m) && $method === 'POST') {
            $data = accTransferSuspenseToBankPhp($pdo, urldecode($m[1]), is_array($body) ? $body : [], $actor);
            echo json_encode(['success' => true, 'data' => $data]);
            exit;
        }

        // Expense delete / approve / pay
        if (preg_match('#^/accounting/expenses/([^/]+)$#', $cleanPath, $m) && $method === 'DELETE') {
            accDeleteExpensePhp($pdo, urldecode($m[1]), $actor);
            echo json_encode(['success' => true, 'message' => 'Expense deleted.']);
            exit;
        }

        if (preg_match('#^/accounting/expenses/([^/]+)/approve$#', $cleanPath, $m) && $method === 'POST') {
            $dec = (($body['decision'] ?? '') === 'REJECTED') ? 'REJECTED' : 'APPROVED';
            $res = accApproveOrRejectExpensePhp($pdo, urldecode($m[1]), $dec, (string)($body['reason'] ?? ($body['remarks'] ?? '')), $actor);
            echo json_encode(['success' => true, 'data' => $res]);
            exit;
        }

        if (preg_match('#^/accounting/expenses/([^/]+)/pay$#', $cleanPath, $m) && $method === 'POST') {
            $res = accPayExpensePhp($pdo, urldecode($m[1]), is_array($body) ? $body : [], $actor);
            echo json_encode(['success' => true, 'data' => $res]);
            exit;
        }

        // TDS Deposit
        if (preg_match('#^/accounting/tds/([^/]+)/deposit$#', $cleanPath, $m) && $method === 'POST') {
            $id = urldecode($m[1]);
            $pdo->beginTransaction();
            try {
                $settings = accGetSettingsRowPhp($pdo);
                $ts = $pdo->prepare('SELECT * FROM `solar_acc_tds_entries` WHERE `id` = ? LIMIT 1');
                $ts->execute([$id]);
                $tds = $ts->fetch(PDO::FETCH_ASSOC);
                if (!$tds || $tds['status'] === 'DEPOSITED') throw new Exception('Pending TDS entry not found.');
                $dDate = accToSqlDate($body['depositDate'] ?? '') ?: accTodaySql();
                accAssertNotLockedPhp($pdo, $dDate);
                $bs = $pdo->prepare('SELECT * FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1');
                $bs->execute([$body['bankAccountId'] ?? 'bank-main-current']);
                $bank = $bs->fetch(PDO::FETCH_ASSOC);
                if (!$bank) throw new Exception('Bank account required.');
                $amt = accRound2(floatval($tds['tds_amount']));
                $bankCoa = $bank['coa_account_id'] ?: 'acc-1020';
                $jeId = accInsertJournalTxPhp($pdo, ['entryDate' => $dDate, 'referenceType' => 'TDS_CHALLAN', 'referenceId' => $id, 'referenceNumber' => $body['challanNo'] ?? $tds['source_number'], 'narration' => "TDS Challan deposit ({$tds['section']})", 'status' => 'POSTED', 'lines' => [['accountId' => $settings['default_tds_account_id'] ?? 'acc-2150', 'debit' => $amt, 'credit' => 0], ['accountId' => $bankCoa, 'description' => "Challan via {$bank['account_name']}", 'bankAccountId' => $bank['id'], 'debit' => 0, 'credit' => $amt]]], $actor);
                $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?')->execute([$amt, $bank['id']]);
                $pdo->prepare('UPDATE `solar_acc_tds_entries` SET `status`=?,`challan_no`=?,`bsr_code`=?,`deposit_date`=? WHERE `id`=?')->execute(['DEPOSITED', $body['challanNo'] ?? '', $body['bsrCode'] ?? '', $dDate, $id]);
                accLogAuditPhp($pdo, $actor, 'GST_TAX', 'DEPOSIT_TDS', $id, $body['challanNo'] ?? $id, "Deposited TDS Sec {$tds['section']} {$amt}");
                $pdo->commit();
                echo json_encode(['success' => true, 'data' => ['id' => $id, 'status' => 'DEPOSITED', 'journalEntryId' => $jeId]]);
            } catch (Exception $e) {
                $pdo->rollBack();
                throw $e;
            }
            exit;
        }

        // E-Invoice IRN
        if (preg_match('#^/accounting/einvoice/([^/]+)/generate$#', $cleanPath, $m) && $method === 'POST') {
            $invId = urldecode($m[1]);
            $is = $pdo->prepare('SELECT * FROM `solar_sales_invoices` WHERE `id` = ? LIMIT 1');
            $is->execute([$invId]);
            $inv = $is->fetch(PDO::FETCH_ASSOC);
            if (!$inv) throw new Exception('Sales invoice not found.');
            if (strlen(trim((string)($inv['customer_gst'] ?? ''))) < 15) throw new Exception('Valid 15-character Buyer GSTIN required.');
            $irn = hash('sha256', $inv['invoice_number'] . '|' . $inv['customer_gst'] . '|' . $inv['total_amount'] . '|' . $inv['invoice_date']);
            $ackNo = '1126' . random_int(1000000000, 9999999999);
            $ackDate = date('Y-m-d H:i:s');
            $pdo->prepare('UPDATE `solar_sales_invoices` SET `einvoice_irn`=?,`einvoice_ack_no`=?,`einvoice_ack_date`=?,`einvoice_status`=? WHERE `id`=?')->execute([$irn, $ackNo, $ackDate, 'GENERATED', $invId]);
            accLogAuditPhp($pdo, $actor, 'GST_TAX', 'GENERATE_EINVOICE', $invId, $inv['invoice_number'], "Generated E-Invoice IRN for {$inv['invoice_number']}");
            echo json_encode(['success' => true, 'data' => ['invoiceId' => $invId, 'einvoiceIrn' => $irn, 'einvoiceAckNo' => $ackNo, 'einvoiceAckDate' => $ackDate, 'einvoiceStatus' => 'GENERATED']]);
            exit;
        }

        // Budgets
        if ($cleanPath === '/accounting/budgets' && $method === 'POST') {
            $id = !empty($body['id']) ? $body['id'] : ('bud-' . round(microtime(true) * 1000) . '-' . accRandHex(3));
            $amt = accRound2($body['allocatedAmount'] ?? 0);
            if (empty($body['name']) || $amt <= 0) throw new Exception('Budget name and positive amount required.');
            $pdo->prepare("INSERT INTO `solar_acc_budgets` (`id`,`name`,`fiscal_year`,`period_type`,`period_label`,`department`,`category`,`project_id`,`project_title`,`account_id`,`allocated_amount`,`notes`,`status`,`created_by`) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE `name`=VALUES(`name`),`fiscal_year`=VALUES(`fiscal_year`),`period_type`=VALUES(`period_type`),`period_label`=VALUES(`period_label`),`department`=VALUES(`department`),`category`=VALUES(`category`),`project_id`=VALUES(`project_id`),`project_title`=VALUES(`project_title`),`account_id`=VALUES(`account_id`),`allocated_amount`=VALUES(`allocated_amount`),`notes`=VALUES(`notes`),`status`=VALUES(`status`)")
                ->execute([$id, $body['name'], $body['fiscalYear'] ?? '2026-27', $body['periodType'] ?? 'ANNUAL', $body['periodLabel'] ?? 'FY 2026-27', $body['department'] ?? '', $body['category'] ?? '', $body['projectId'] ?? '', $body['projectTitle'] ?? '', $body['accountId'] ?? '', $amt, $body['notes'] ?? '', $body['status'] ?? 'ACTIVE', $actor['name'] ?? 'Admin']);
            accLogAuditPhp($pdo, $actor, 'BUDGETS', 'SAVE_BUDGET', $id, $body['name'], "Saved budget {$body['name']}");
            echo json_encode(['success' => true, 'data' => ['id' => $id, 'allocatedAmount' => $amt]]);
            exit;
        }

        if (preg_match('#^/accounting/budgets/([^/]+)$#', $cleanPath, $m) && $method === 'DELETE') {
            $budId = urldecode($m[1]);
            $pdo->prepare('DELETE FROM `solar_acc_budgets` WHERE `id` = ?')->execute([$budId]);
            accLogAuditPhp($pdo, $actor, 'BUDGETS', 'DELETE_BUDGET', $budId, $budId, "Deleted budget {$budId}");
            echo json_encode(['success' => true, 'message' => 'Budget deleted.']);
            exit;
        }

        // Fixed Assets
        if ($cleanPath === '/accounting/assets' && $method === 'POST') {
            $cost = accRound2($body['purchaseCost'] ?? 0);
            $salv = accRound2($body['salvageValue'] ?? 0);
            $life = max(1, intval($body['usefulLifeYears'] ?? 5));
            if (empty($body['name']) || $cost <= 0 || $salv >= $cost) throw new Exception('Valid asset name, positive cost, and salvage < cost required.');
            $pdo->beginTransaction();
            try {
                $settings = accGetSettingsRowPhp($pdo);
                $id = !empty($body['id']) ? $body['id'] : ('asset-' . round(microtime(true) * 1000) . '-' . accRandHex(3));
                $pDate = accToSqlDate($body['purchaseDate'] ?? '') ?: accTodaySql();
                $meth = (($body['depreciationMethod'] ?? '') === 'WDV') ? 'WDV' : 'SLM';
                $rate = accRound2($body['depreciationRate'] ?? ($meth === 'SLM' ? (100 / $life) : min(60, 200 / $life)));

                $es = $pdo->prepare('SELECT * FROM `solar_acc_fixed_assets` WHERE `id` = ? LIMIT 1');
                $es->execute([$id]);
                $ex = $es->fetch(PDO::FETCH_ASSOC);
                $code = !empty($body['assetCode']) ? $body['assetCode'] : ($ex['asset_code'] ?? ('AST-' . substr($pDate, 0, 4) . '-' . accRandDigits(3)));
                $assetAcc = $body['assetAccountId'] ?? ($ex['asset_account_id'] ?? 'acc-1500');
                $depAcc = $body['depExpenseAccountId'] ?? ($ex['dep_expense_account_id'] ?? ($settings['default_dep_expense_account_id'] ?? 'acc-5060'));
                $pjId = $ex['purchase_journal_id'] ?? null;
                $payBankId = $ex['payment_bank_account_id'] ?? '';

                $reqBankId = !empty($body['paymentBankAccountId']) ? $body['paymentBankAccountId'] : ($body['bankAccountId'] ?? '');
                if (!$ex && !empty($body['postPurchaseJournal']) && !empty($reqBankId)) {
                    accAssertNotLockedPhp($pdo, $pDate);
                    $bs = $pdo->prepare('SELECT * FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1');
                    $bs->execute([$reqBankId]);
                    $bank = $bs->fetch(PDO::FETCH_ASSOC);
                    if (!$bank) throw new Exception('Bank account not found.');
                    $payBankId = $bank['id'];
                    $bankCoa = $bank['coa_account_id'] ?: (accGetRegisterBaseBehaviorPhp($pdo, $bank['account_type'] ?? 'BANK') === 'CASH' ? 'acc-1010' : 'acc-1020');
                    $pjId = accInsertJournalTxPhp($pdo, ['entryDate' => $pDate, 'referenceType' => 'ASSET_PURCHASE', 'referenceId' => $id, 'referenceNumber' => $code, 'narration' => "Capitalization of {$code} - {$body['name']}", 'status' => 'POSTED', 'lines' => [['accountId' => $assetAcc, 'debit' => $cost, 'credit' => 0], ['accountId' => $bankCoa, 'description' => "Paid via {$bank['account_name']}", 'bankAccountId' => $bank['id'], 'debit' => 0, 'credit' => $cost]]], $actor);
                    $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` - ?, 2) WHERE `id` = ?')->execute([$cost, $bank['id']]);
                }

                $accDep = $ex ? floatval($ex['accumulated_depreciation']) : accRound2($body['accumulatedDepreciation'] ?? 0);
                $bv = $ex ? floatval($ex['book_value']) : accRound2(max($salv, $cost - $accDep));
                $pdo->prepare("INSERT INTO `solar_acc_fixed_assets` (`id`,`asset_code`,`name`,`category`,`purchase_date`,`vendor_name`,`purchase_cost`,`salvage_value`,`useful_life_years`,`depreciation_method`,`depreciation_rate`,`accumulated_depreciation`,`book_value`,`asset_account_id`,`dep_expense_account_id`,`location`,`custodian`,`status`,`purchase_journal_id`,`payment_bank_account_id`,`notes`) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'ACTIVE',?,?,?) ON DUPLICATE KEY UPDATE `name`=VALUES(`name`),`category`=VALUES(`category`),`vendor_name`=VALUES(`vendor_name`),`location`=VALUES(`location`),`custodian`=VALUES(`custodian`),`notes`=VALUES(`notes`)")
                    ->execute([$id, $code, $body['name'], $body['category'] ?? 'Solar Equipment & Tools', $pDate, $body['vendorName'] ?? '', $cost, $salv, $life, $meth, $rate, $accDep, $bv, $assetAcc, $depAcc, $body['location'] ?? '', $body['custodian'] ?? '', $pjId, $payBankId, $body['notes'] ?? '']);
                accLogAuditPhp($pdo, $actor, 'ASSETS', $ex ? 'UPDATE_ASSET' : 'CREATE_ASSET', $id, $code, "Saved fixed asset {$code}");
                $pdo->commit();
                echo json_encode(['success' => true, 'data' => ['id' => $id, 'assetCode' => $code, 'bookValue' => $bv]]);
            } catch (Exception $e) {
                $pdo->rollBack();
                throw $e;
            }
            exit;
        }

        if (preg_match('#^/accounting/assets/([^/]+)$#', $cleanPath, $m) && $method === 'DELETE') {
            $id = urldecode($m[1]);
            $pdo->beginTransaction();
            try {
                $as = $pdo->prepare('SELECT * FROM `solar_acc_fixed_assets` WHERE `id` = ? LIMIT 1');
                $as->execute([$id]);
                $asset = $as->fetch(PDO::FETCH_ASSOC);
                if (!$asset) throw new Exception('Fixed asset not found.');
                if ($asset['status'] === 'DISPOSED') throw new Exception('Disposed assets cannot be deleted.');
                $dc = $pdo->prepare('SELECT COUNT(*) FROM `solar_acc_asset_depreciation` WHERE `asset_id` = ?');
                $dc->execute([$id]);
                if ((int)$dc->fetchColumn() > 0 || floatval($asset['accumulated_depreciation'] ?? 0) > 0) {
                    throw new Exception('Fixed assets with depreciation history cannot be deleted.');
                }
                accAssertNotLockedPhp($pdo, accToSqlDate($asset['purchase_date'] ?? '') ?: accTodaySql());
                if (!empty($asset['purchase_journal_id'])) {
                    if (!empty($asset['payment_bank_account_id'])) {
                        $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?')->execute([accRound2(floatval($asset['purchase_cost'] ?? 0)), $asset['payment_bank_account_id']]);
                    }
                    $pdo->prepare('DELETE FROM `solar_acc_journal_entries` WHERE `id` = ?')->execute([$asset['purchase_journal_id']]);
                    accRecalcBalancesPhp($pdo);
                }
                $pdo->prepare('DELETE FROM `solar_acc_fixed_assets` WHERE `id` = ?')->execute([$id]);
                accLogAuditPhp($pdo, $actor, 'ASSETS', 'DELETE_ASSET', $id, $asset['asset_code'], "Deleted fixed asset {$asset['asset_code']}");
                $pdo->commit();
                echo json_encode(['success' => true, 'message' => 'Fixed asset deleted.']);
            } catch (Exception $e) {
                $pdo->rollBack();
                throw $e;
            }
            exit;
        }

        if (preg_match('#^/accounting/assets/([^/]+)/depreciate$#', $cleanPath, $m) && $method === 'POST') {
            $assetId = urldecode($m[1]);
            $pdo->beginTransaction();
            try {
                $as = $pdo->prepare('SELECT * FROM `solar_acc_fixed_assets` WHERE `id` = ? LIMIT 1');
                $as->execute([$assetId]);
                $asset = $as->fetch(PDO::FETCH_ASSOC);
                if (!$asset || $asset['status'] !== 'ACTIVE') throw new Exception('Active asset not found.');
                $runDate = accToSqlDate($body['runDate'] ?? '') ?: accTodaySql();
                accAssertNotLockedPhp($pdo, $runDate);
                $openBv = accRound2(floatval($asset['book_value']));
                $salv = accRound2(floatval($asset['salvage_value']));
                $maxDep = accRound2(max(0, $openBv - $salv));
                if ($maxDep <= 0) throw new Exception('Asset already at salvage value.');
                $months = max(1, min(12, intval($body['months'] ?? 1)));
                if (!empty($body['customAmount']) && floatval($body['customAmount']) > 0) {
                    $calc = accRound2($body['customAmount']);
                } elseif ($asset['depreciation_method'] === 'WDV') {
                    $calc = accRound2(($openBv * floatval($asset['depreciation_rate'] ?: 20) / 100) * $months / 12);
                } else {
                    $calc = accRound2(((floatval($asset['purchase_cost']) - $salv) / max(1, intval($asset['useful_life_years']))) * $months / 12);
                }
                $depAmt = accRound2(min($maxDep, $calc));
                if ($depAmt <= 0) throw new Exception('Zero depreciation amount.');
                $closeBv = accRound2($openBv - $depAmt);
                $newAccum = accRound2(floatval($asset['accumulated_depreciation']) + $depAmt);
                $label = $body['periodLabel'] ?? (substr($runDate, 0, 7) . " ({$months}m)");

                $jeId = accInsertJournalTxPhp($pdo, ['entryDate' => $runDate, 'referenceType' => 'ASSET_DEPRECIATION', 'referenceId' => $assetId, 'referenceNumber' => $asset['asset_code'], 'narration' => "Depreciation on {$asset['asset_code']} ({$label})", 'status' => 'POSTED', 'lines' => [['accountId' => $asset['dep_expense_account_id'] ?: 'acc-5060', 'debit' => $depAmt, 'credit' => 0], ['accountId' => 'acc-1590', 'debit' => 0, 'credit' => $depAmt]]], $actor);
                $logId = 'adep-' . round(microtime(true) * 1000) . '-' . accRandHex(3);
                $pdo->prepare("INSERT INTO `solar_acc_asset_depreciation` (`id`,`asset_id`,`period_label`,`run_date`,`opening_book_value`,`depreciation_amount`,`closing_book_value`,`journal_entry_id`,`run_by`) VALUES (?,?,?,?,?,?,?,?,?)")->execute([$logId, $assetId, $label, $runDate, $openBv, $depAmt, $closeBv, $jeId, $actor['name'] ?? 'Admin']);
                $pdo->prepare('UPDATE `solar_acc_fixed_assets` SET `accumulated_depreciation`=?,`book_value`=?,`last_depreciation_date`=? WHERE `id`=?')->execute([$newAccum, $closeBv, $runDate, $assetId]);
                accLogAuditPhp($pdo, $actor, 'ASSETS', 'RUN_DEPRECIATION', $assetId, $asset['asset_code'], "Posted {$depAmt} depreciation on {$asset['asset_code']}");
                $pdo->commit();
                echo json_encode(['success' => true, 'data' => ['id' => $logId, 'depreciationAmount' => $depAmt, 'closingBookValue' => $closeBv, 'journalEntryId' => $jeId]]);
            } catch (Exception $e) {
                $pdo->rollBack();
                throw $e;
            }
            exit;
        }

        if (preg_match('#^/accounting/assets/([^/]+)/dispose$#', $cleanPath, $m) && $method === 'POST') {
            $assetId = urldecode($m[1]);
            $pdo->beginTransaction();
            try {
                $settings = accGetSettingsRowPhp($pdo);
                $as = $pdo->prepare('SELECT * FROM `solar_acc_fixed_assets` WHERE `id` = ? LIMIT 1');
                $as->execute([$assetId]);
                $asset = $as->fetch(PDO::FETCH_ASSOC);
                if (!$asset || $asset['status'] === 'DISPOSED') throw new Exception('Active asset not found.');
                $dDate = accToSqlDate($body['disposalDate'] ?? '') ?: accTodaySql();
                accAssertNotLockedPhp($pdo, $dDate);
                $proceeds = accRound2($body['disposalProceeds'] ?? 0);
                if ($proceeds < 0) throw new Exception('Disposal proceeds cannot be negative.');
                $cost = accRound2(floatval($asset['purchase_cost']));
                $accum = accRound2(floatval($asset['accumulated_depreciation']));
                $bv = accRound2(floatval($asset['book_value']));
                $gl = accRound2($proceeds - $bv);

                $lines = [];
                if ($proceeds > 0) {
                    $bs = $pdo->prepare('SELECT * FROM `solar_acc_bank_accounts` WHERE `id` = ? LIMIT 1');
                    $bs->execute([$body['bankAccountId'] ?? 'bank-main-current']);
                    $bank = $bs->fetch(PDO::FETCH_ASSOC);
                    if (!$bank) throw new Exception('Bank account required for disposal proceeds.');
                    $lines[] = ['accountId' => $bank['coa_account_id'] ?: 'acc-1020', 'description' => "Disposal proceeds for {$asset['asset_code']}", 'bankAccountId' => $bank['id'], 'debit' => $proceeds, 'credit' => 0];
                    $pdo->prepare('UPDATE `solar_acc_bank_accounts` SET `current_balance` = ROUND(`current_balance` + ?, 2) WHERE `id` = ?')->execute([$proceeds, $bank['id']]);
                }
                if ($accum > 0) $lines[] = ['accountId' => 'acc-1590', 'debit' => $accum, 'credit' => 0];
                if ($gl < 0) $lines[] = ['accountId' => 'acc-5090', 'debit' => accRound2(abs($gl)), 'credit' => 0];
                elseif ($gl > 0) $lines[] = ['accountId' => $settings['default_disposal_gain_loss_account_id'] ?? 'acc-4090', 'debit' => 0, 'credit' => $gl];
                $lines[] = ['accountId' => $asset['asset_account_id'] ?: 'acc-1500', 'debit' => 0, 'credit' => $cost];

                $jeId = accInsertJournalTxPhp($pdo, ['entryDate' => $dDate, 'referenceType' => 'ASSET_DISPOSAL', 'referenceId' => $assetId, 'referenceNumber' => $asset['asset_code'], 'narration' => "Disposal of {$asset['asset_code']}", 'status' => 'POSTED', 'lines' => $lines], $actor);
                $pdo->prepare('UPDATE `solar_acc_fixed_assets` SET `status`=?,`book_value`=0,`disposal_date`=?,`disposal_proceeds`=?,`disposal_gain_loss`=?,`disposal_journal_id`=? WHERE `id`=?')->execute(['DISPOSED', $dDate, $proceeds, $gl, $jeId, $assetId]);
                accLogAuditPhp($pdo, $actor, 'ASSETS', 'DISPOSE_ASSET', $assetId, $asset['asset_code'], "Disposed {$asset['asset_code']} for {$proceeds}");
                $pdo->commit();
                echo json_encode(['success' => true, 'data' => ['assetId' => $assetId, 'disposalProceeds' => $proceeds, 'disposalGainLoss' => $gl, 'disposalJournalId' => $jeId]]);
            } catch (Exception $e) {
                $pdo->rollBack();
                throw $e;
            }
            exit;
        }

        // Settings
        if ($cleanPath === '/accounting/settings' && ($method === 'PUT' || $method === 'POST')) {
            $pdo->prepare("UPDATE `solar_acc_settings` SET `fiscal_year_start_month`=?,`active_fiscal_year`=?,`lock_date`=?,`currency`=?,`approval_threshold`=?,`require_expense_approval`=?,`auto_post_erp_vouchers`=?,`journal_prefix`=?,`bill_prefix`=?,`voucher_prefix`=?,`default_cash_account_id`=?,`default_bank_account_id`=?,`default_ar_account_id`=?,`default_ap_account_id`=?,`default_sales_account_id`=?,`default_cogs_account_id`=?,`default_output_gst_account_id`=?,`default_input_gst_account_id`=?,`default_tds_account_id`=?,`default_payroll_account_id`=?,`default_dep_expense_account_id`=?,`default_disposal_gain_loss_account_id`=?,`updated_by`=? WHERE `id`='default'")
                ->execute([
                    intval($body['fiscalYearStartMonth'] ?? 4), $body['activeFiscalYear'] ?? '2026-27', accToSqlDate($body['lockDate'] ?? null),
                    $body['currency'] ?? 'INR', accRound2($body['approvalThreshold'] ?? 10000),
                    (isset($body['requireExpenseApproval']) && $body['requireExpenseApproval'] === false) ? 0 : 1,
                    (isset($body['autoPostErpVouchers']) && $body['autoPostErpVouchers'] === false) ? 0 : 1,
                    $body['journalPrefix'] ?? 'JV-', $body['billPrefix'] ?? 'BILL-', $body['voucherPrefix'] ?? 'VOU-',
                    $body['defaultCashAccountId'] ?? 'acc-1010', $body['defaultBankAccountId'] ?? 'acc-1020', $body['defaultArAccountId'] ?? 'acc-1100',
                    $body['defaultApAccountId'] ?? 'acc-2010', $body['defaultSalesAccountId'] ?? 'acc-4010', $body['defaultCogsAccountId'] ?? 'acc-5010',
                    $body['defaultOutputGstAccountId'] ?? 'acc-2100', $body['defaultInputGstAccountId'] ?? 'acc-1150', $body['defaultTdsAccountId'] ?? 'acc-2150',
                    $body['defaultPayrollAccountId'] ?? 'acc-5030', $body['defaultDepExpenseAccountId'] ?? 'acc-5060', $body['defaultDisposalGainLossAccountId'] ?? 'acc-4090',
                    $actor['name'] ?? 'Admin'
                ]);
            $ws = accGetWorkspacePhp($pdo);
            echo json_encode(['success' => true, 'data' => $ws['settings']]);
            exit;
        }

        // Sync ERP Vouchers
        if ($cleanPath === '/accounting/sync-erp-vouchers' && $method === 'POST') {
            $pdo->beginTransaction();
            try {
                $settings = accGetSettingsRowPhp($pdo);
                $lock = accToSqlDate($settings['lock_date'] ?? null);
                $safeD = function ($d) use ($lock) {
                    $s = accToSqlDate($d) ?: accTodaySql();
                    return ($lock && $s <= $lock) ? accTodaySql() : $s;
                };
                $refs = $pdo->query("SELECT `reference_type`, `reference_id` FROM `solar_acc_journal_entries` WHERE `status` IN ('POSTED','REVERSED')")->fetchAll(PDO::FETCH_ASSOC) ?: [];
                $posted = [];
                foreach ($refs as $r) $posted[$r['reference_type'] . ':' . $r['reference_id']] = true;

                $bd = ['salesInvoices' => 0, 'vendorSalesInvoices' => 0, 'customerReceipts' => 0, 'vendorSalesReceipts' => 0, 'expenses' => 0, 'payslips' => 0];

                // 1. Sales Invoices (non-DRAFT, non-CANCELLED)
                $invCols = accGetTableColumnsPhp($pdo, 'solar_sales_invoices');
                if ($invCols) {
                    $invConds = [];
                    if (isset($invCols['payment_status'])) {
                        $invConds[] = "COALESCE(NULLIF(UPPER(`payment_status`), ''), 'UNPAID') NOT IN ('DRAFT','CANCELLED')";
                    }
                    if (isset($invCols['status'])) {
                        $invConds[] = "COALESCE(NULLIF(UPPER(`status`), ''), 'ISSUED') NOT IN ('DRAFT','CANCELLED')";
                    }
                    $invWhere = count($invConds) > 0 ? ('WHERE ' . implode(' AND ', $invConds)) : '';
                    $invs = $pdo->query("SELECT * FROM `solar_sales_invoices` {$invWhere}")->fetchAll(PDO::FETCH_ASSOC) ?: [];
                    foreach ($invs as $inv) {
                        if (isset($posted['SALES_INVOICE:' . $inv['id']])) continue;
                        $tot = accRound2(floatval($inv['total_amount'] ?? 0));
                        $gst = accRound2(floatval($inv['gst_amount'] ?? ($inv['tax_amount'] ?? 0)));
                        if ($tot <= 0) continue;
                        $rev = accRound2(($tot - $gst) > 0 ? ($tot - $gst) : floatval($inv['subtotal'] ?? 0));
                        $lines = [
                            ['accountId' => $settings['default_ar_account_id'] ?? 'acc-1100', 'description' => "Sales Invoice {$inv['invoice_number']} - " . ($inv['customer_name'] ?? ''), 'debit' => $tot, 'credit' => 0, 'projectId' => $inv['project_id'] ?? '', 'projectTitle' => $inv['project_title'] ?? '', 'partyType' => 'CUSTOMER', 'partyId' => $inv['customer_id'] ?? '', 'partyName' => $inv['customer_name'] ?? ''],
                            ['accountId' => $settings['default_sales_account_id'] ?? 'acc-4010', 'description' => "Solar EPC Revenue - {$inv['invoice_number']}", 'debit' => 0, 'credit' => $rev, 'projectId' => $inv['project_id'] ?? '', 'projectTitle' => $inv['project_title'] ?? '', 'partyType' => 'CUSTOMER', 'partyId' => $inv['customer_id'] ?? '', 'partyName' => $inv['customer_name'] ?? '']
                        ];
                        if (accRound2($tot - $rev) > 0) $lines[] = ['accountId' => $settings['default_output_gst_account_id'] ?? 'acc-2100', 'description' => "Output GST - {$inv['invoice_number']}", 'projectId' => $inv['project_id'] ?? '', 'debit' => 0, 'credit' => accRound2($tot - $rev)];
                        accInsertJournalTxPhp($pdo, ['entryDate' => $safeD($inv['invoice_date'] ?? null), 'referenceType' => 'SALES_INVOICE', 'referenceId' => $inv['id'], 'referenceNumber' => $inv['invoice_number'], 'narration' => "Sales Invoice {$inv['invoice_number']} (" . ($inv['customer_name'] ?? '') . ")", 'status' => 'POSTED', 'lines' => $lines], $actor);
                        $posted['SALES_INVOICE:' . $inv['id']] = true;
                        $bd['salesInvoices']++;
                    }
                }

                // 2. Vendor Sales Invoices (non-DRAFT, non-CANCELLED)
                $vsiCols = accGetTableColumnsPhp($pdo, 'solar_vendor_sales_invoices');
                if ($vsiCols) {
                    $vsiConds = [];
                    if (isset($vsiCols['status'])) {
                        $vsiConds[] = "COALESCE(NULLIF(UPPER(`status`), ''), 'ISSUED') NOT IN ('DRAFT','CANCELLED')";
                    }
                    if (isset($vsiCols['payment_status'])) {
                        $vsiConds[] = "COALESCE(NULLIF(UPPER(`payment_status`), ''), 'UNPAID') NOT IN ('DRAFT','CANCELLED')";
                    }
                    $vsiWhere = count($vsiConds) > 0 ? ('WHERE ' . implode(' AND ', $vsiConds)) : '';
                    $vsinvs = $pdo->query("SELECT * FROM `solar_vendor_sales_invoices` {$vsiWhere}")->fetchAll(PDO::FETCH_ASSOC) ?: [];
                    foreach ($vsinvs as $vsi) {
                        if (isset($posted['VENDOR_SALES_INVOICE:' . $vsi['id']])) continue;
                        $jeId = accEnsureVendorSalesInvoiceJournalTxPhp($pdo, $vsi, $settings, $actor);
                        if ($jeId) {
                            $posted['VENDOR_SALES_INVOICE:' . $vsi['id']] = true;
                            $bd['vendorSalesInvoices']++;
                        }
                    }
                }

                // 3. Customer Receipts (PAID without journal_entry_id)
                $payCols = accGetTableColumnsPhp($pdo, 'solar_payments');
                if ($payCols) {
                    $payConds = [];
                    if (isset($payCols['status']) && isset($payCols['payment_status'])) {
                        $payConds[] = "(`status`='PAID' OR `payment_status`='PAID')";
                    } elseif (isset($payCols['status'])) {
                        $payConds[] = "`status`='PAID'";
                    } elseif (isset($payCols['payment_status'])) {
                        $payConds[] = "`payment_status`='PAID'";
                    }
                    if (isset($payCols['journal_entry_id'])) {
                        $payConds[] = "(`journal_entry_id` IS NULL OR `journal_entry_id`='')";
                    }
                    $payWhere = count($payConds) > 0 ? ('WHERE ' . implode(' AND ', $payConds)) : '';
                    $pays = $pdo->query("SELECT * FROM `solar_payments` {$payWhere}")->fetchAll(PDO::FETCH_ASSOC) ?: [];
                    foreach ($pays as $p) {
                        if (isset($posted['CUSTOMER_RECEIPT:' . $p['id']])) continue;
                        $amt = accRound2(floatval($p['amount'] ?? 0));
                        if ($amt <= 0) continue;
                        $bankCoa = !empty($p['bank_account_id'])
                            ? accResolveBankCoaTxPhp($pdo, $p['bank_account_id'], $settings)
                            : (stripos($p['payment_mode'] ?? '', 'cash') !== false ? ($settings['default_cash_account_id'] ?? 'acc-1010') : ($settings['default_bank_account_id'] ?? 'acc-1020'));
                        $jeId = accInsertJournalTxPhp($pdo, ['entryDate' => $safeD($p['paid_date'] ?: ($p['due_date'] ?? null)), 'referenceType' => 'CUSTOMER_RECEIPT', 'referenceId' => $p['id'], 'referenceNumber' => $p['receipt_number'] ?? $p['id'], 'narration' => "Receipt " . ($p['receipt_number'] ?? $p['id']) . (!empty($p['customer_name']) ? " from {$p['customer_name']}" : ''), 'status' => 'POSTED', 'lines' => [['accountId' => $bankCoa, 'description' => $p['payment_mode'] ?? 'Receipt', 'debit' => $amt, 'credit' => 0, 'projectId' => $p['project_id'] ?? '', 'partyType' => 'CUSTOMER', 'partyId' => $p['customer_id'] ?? '', 'partyName' => $p['customer_name'] ?? '', 'bankAccountId' => $p['bank_account_id'] ?? ''], ['accountId' => $settings['default_ar_account_id'] ?? 'acc-1100', 'description' => $p['milestone'] ?? 'Customer Receipt', 'debit' => 0, 'credit' => $amt, 'projectId' => $p['project_id'] ?? '', 'partyType' => 'CUSTOMER', 'partyId' => $p['customer_id'] ?? '', 'partyName' => $p['customer_name'] ?? '']]], $actor);
                        if (isset($payCols['journal_entry_id'])) {
                            $pdo->prepare('UPDATE `solar_payments` SET `journal_entry_id`=? WHERE `id`=?')->execute([$jeId, $p['id']]);
                        }
                        $posted['CUSTOMER_RECEIPT:' . $p['id']] = true;
                        $bd['customerReceipts']++;
                    }
                }

                // 4. Vendor Sales Receipts without journal_entry_id
                $vsPayCols = accGetTableColumnsPhp($pdo, 'solar_vendor_sales_payments');
                if ($vsPayCols) {
                    $vsPayWhere = isset($vsPayCols['journal_entry_id'])
                        ? "WHERE (p.`journal_entry_id` IS NULL OR p.`journal_entry_id` = '')"
                        : '';
                    $vsJoin = $vsiCols ? 'LEFT JOIN `solar_vendor_sales_invoices` v ON v.`id` = p.`invoice_id`' : '';
                    $vsSelect = $vsiCols ? 'p.*, v.`invoice_number`, v.`vendor_name`' : 'p.*';
                    $vsiPays = $pdo->query("SELECT {$vsSelect} FROM `solar_vendor_sales_payments` p {$vsJoin} {$vsPayWhere}")->fetchAll(PDO::FETCH_ASSOC) ?: [];
                    foreach ($vsiPays as $vp) {
                        if (isset($posted['VENDOR_SALES_RECEIPT:' . $vp['id']])) continue;
                        $amt = accRound2(floatval($vp['amount'] ?? 0));
                        if ($amt <= 0) continue;
                        $bankCoa = !empty($vp['bank_account_id'])
                            ? accResolveBankCoaTxPhp($pdo, $vp['bank_account_id'], $settings)
                            : (stripos($vp['payment_mode'] ?? '', 'cash') !== false ? ($settings['default_cash_account_id'] ?? 'acc-1010') : ($settings['default_bank_account_id'] ?? 'acc-1020'));
                        $jeId = accInsertJournalTxPhp($pdo, ['entryDate' => $safeD($vp['payment_date'] ?? null), 'referenceType' => 'VENDOR_SALES_RECEIPT', 'referenceId' => $vp['id'], 'referenceNumber' => $vp['invoice_number'] ?? $vp['id'], 'narration' => "Vendor Sales Receipt for " . ($vp['invoice_number'] ?? $vp['invoice_id']), 'status' => 'POSTED', 'lines' => [['accountId' => $bankCoa, 'description' => $vp['payment_mode'] ?? 'Vendor Sales Receipt', 'debit' => $amt, 'credit' => 0, 'partyType' => 'VENDOR', 'partyId' => $vp['vendor_id'] ?? '', 'partyName' => $vp['vendor_name'] ?? '', 'bankAccountId' => $vp['bank_account_id'] ?? ''], ['accountId' => $settings['default_ar_account_id'] ?? 'acc-1100', 'description' => "Receivable settlement - " . ($vp['invoice_number'] ?? ($vp['invoice_id'] ?? '')), 'debit' => 0, 'credit' => $amt, 'partyType' => 'VENDOR', 'partyId' => $vp['vendor_id'] ?? '', 'partyName' => $vp['vendor_name'] ?? '']]], $actor);
                        if (isset($vsPayCols['journal_entry_id'])) {
                            $pdo->prepare('UPDATE `solar_vendor_sales_payments` SET `journal_entry_id`=? WHERE `id`=?')->execute([$jeId, $vp['id']]);
                        }
                        $posted['VENDOR_SALES_RECEIPT:' . $vp['id']] = true;
                        $bd['vendorSalesReceipts']++;
                    }
                }

                // 5. Legacy / PAID Expenses without journal_entry_id (skip payroll-settled claims)
                $expCols = accGetTableColumnsPhp($pdo, 'solar_expenses');
                if ($expCols) {
                    $expConds = [];
                    if (isset($expCols['status'])) {
                        $expConds[] = "(`status` IS NULL OR `status`='' OR `status`='PAID')";
                    }
                    if (isset($expCols['journal_entry_id'])) {
                        $expConds[] = "(`journal_entry_id` IS NULL OR `journal_entry_id`='')";
                    }
                    if (isset($expCols['settlement_method'])) {
                        $expConds[] = "(`settlement_method` IS NULL OR `settlement_method` != 'PAYROLL')";
                    }
                    if (isset($expCols['payslip_id'])) {
                        $expConds[] = "(`payslip_id` IS NULL OR `payslip_id` = '')";
                    }
                    $expWhere = count($expConds) > 0 ? ('WHERE ' . implode(' AND ', $expConds)) : '';
                    $exps = $pdo->query("SELECT * FROM `solar_expenses` {$expWhere}")->fetchAll(PDO::FETCH_ASSOC) ?: [];
                    foreach ($exps as $ex) {
                        if (isset($posted['EXPENSE_PAYMENT:' . $ex['id']])) continue;
                        $amt = accRound2(floatval($ex['amount'] ?? 0));
                        if ($amt <= 0) continue;
                        $tdsAmt = accRound2(max(0.0, min($amt, floatval($ex['tds_amount'] ?? 0))));
                        $netPay = accRound2(max(0.0, $amt - $tdsAmt));
                        $bankCoa = !empty($ex['bank_account_id'])
                            ? accResolveBankCoaTxPhp($pdo, $ex['bank_account_id'], $settings)
                            : (stripos($ex['payment_mode'] ?? '', 'cash') !== false ? ($settings['default_cash_account_id'] ?? 'acc-1010') : ($settings['default_bank_account_id'] ?? 'acc-1020'));
                        $pType = !empty($ex['employee_id']) ? 'EMPLOYEE' : ((!empty($ex['creditor_id']) && empty($ex['vendor_id'])) ? 'CREDITOR' : 'VENDOR');
                        $pId = $ex['employee_id'] ?: ($ex['creditor_id'] ?: ($ex['vendor_id'] ?? ''));
                        $pName = $ex['employee_name'] ?: ($ex['creditor_name'] ?: ($ex['vendor_name'] ?? ''));
                        $hasAccrual = trim((string)($ex['approval_journal_entry_id'] ?? '')) !== '';
                        $syncLines = [[
                            'accountId' => $hasAccrual ? 'acc-2200' : (!empty($ex['expense_account_id']) ? $ex['expense_account_id'] : accResolveEmployeeExpenseCoaIdPhp($ex['category'] ?? '', $settings['default_cogs_account_id'] ?? 'acc-5040')),
                            'description' => $hasAccrual ? ('Reimbursement Payable Cleared - ' . ($ex['expense_number'] ?? $ex['id'])) : ($ex['category'] ?? 'Expense'),
                            'debit' => $hasAccrual ? $netPay : $amt,
                            'credit' => 0,
                            'projectId' => $ex['project_id'] ?? '',
                            'partyType' => $pType,
                            'partyId' => $pId,
                            'partyName' => $pName
                        ]];
                        if ($netPay > 0) {
                            $syncLines[] = [
                                'accountId' => $bankCoa,
                                'description' => $ex['payment_mode'] ?? 'Bank Payment',
                                'projectId' => $ex['project_id'] ?? '',
                                'bankAccountId' => $ex['bank_account_id'] ?? '',
                                'debit' => 0,
                                'credit' => $netPay
                            ];
                        }
                        if ($tdsAmt > 0 && !$hasAccrual) {
                            $syncLines[] = [
                                'accountId' => $settings['default_tds_account_id'] ?? 'acc-2150',
                                'description' => 'TDS Deducted - ' . ($ex['expense_number'] ?? $ex['id']),
                                'projectId' => $ex['project_id'] ?? '',
                                'partyType' => $pType,
                                'partyId' => $pId,
                                'partyName' => $pName,
                                'debit' => 0,
                                'credit' => $tdsAmt
                            ];
                        }
                        $jeId = accInsertJournalTxPhp($pdo, [
                            'entryDate' => $safeD($ex['expense_date'] ?? null),
                            'referenceType' => 'EXPENSE_PAYMENT',
                            'referenceId' => $ex['id'],
                            'referenceNumber' => $ex['expense_number'] ?? $ex['id'],
                            'narration' => "Expense " . ($ex['expense_number'] ?? $ex['id']) . ($pName !== '' ? " - {$pName}" : ''),
                            'status' => 'POSTED',
                            'lines' => $syncLines
                        ], $actor);
                        if (isset($expCols['status']) && isset($expCols['journal_entry_id'])) {
                            $pdo->prepare('UPDATE `solar_expenses` SET `status`=?,`journal_entry_id`=? WHERE `id`=?')->execute(['PAID', $jeId, $ex['id']]);
                        } elseif (isset($expCols['journal_entry_id'])) {
                            $pdo->prepare('UPDATE `solar_expenses` SET `journal_entry_id`=? WHERE `id`=?')->execute([$jeId, $ex['id']]);
                        }
                        $posted['EXPENSE_PAYMENT:' . $ex['id']] = true;
                        $bd['expenses']++;
                    }
                }

                // 6. Paid Payslips (handles accrued claim clearing + salary + TDS without double-debiting Expense)
                $psCols = accGetTableColumnsPhp($pdo, 'solar_payslips');
                if ($psCols) {
                    $psConds = [];
                    if (isset($psCols['payment_status']) && isset($psCols['status'])) {
                        $psConds[] = "(`payment_status`='PAID' OR `status`='PAID')";
                    } elseif (isset($psCols['payment_status'])) {
                        $psConds[] = "`payment_status`='PAID'";
                    } elseif (isset($psCols['status'])) {
                        $psConds[] = "`status`='PAID'";
                    }
                    if (isset($psCols['journal_entry_id'])) {
                        $psConds[] = "(`journal_entry_id` IS NULL OR `journal_entry_id`='')";
                    }
                    $psWhere = count($psConds) > 0 ? ('WHERE ' . implode(' AND ', $psConds)) : '';
                    $pss = $pdo->query("SELECT * FROM `solar_payslips` {$psWhere}")->fetchAll(PDO::FETCH_ASSOC) ?: [];
                    foreach ($pss as $ps) {
                        if (isset($posted['PAYROLL:' . $ps['id']])) continue;
                        $jeId = accPostPayrollJournalTxPhp($pdo, $ps, $settings, $psCols, $actor);
                        if ($jeId !== '') {
                            $posted['PAYROLL:' . $ps['id']] = true;
                            $bd['payslips']++;
                        }
                    }
                }

                $cnt = $bd['salesInvoices'] + $bd['vendorSalesInvoices'] + $bd['customerReceipts'] + $bd['vendorSalesReceipts'] + $bd['expenses'] + $bd['payslips'];
                accLogAuditPhp($pdo, $actor, 'LEDGER', 'SYNC_ERP_VOUCHERS', 'erp-sync', "{$cnt} vouchers", "Synced {$cnt} ERP vouchers into General Ledger", $bd);
                $pdo->commit();
                echo json_encode(['success' => true, 'data' => ['syncedCount' => $cnt, 'breakdown' => $bd]]);
            } catch (Exception $e) {
                if ($pdo->inTransaction()) $pdo->rollBack();
                throw $e;
            }
            exit;
        }

        http_response_code(404);
        echo json_encode(['success' => false, 'error' => 'Accounting API endpoint not found']);
        exit;
    } catch (Exception $e) {
        $errCode = intval($e->getCode());
        $httpStatus = ($errCode >= 400 && $errCode <= 599) ? $errCode : 400;
        if ($httpStatus >= 500 || $errCode === 0) {
            error_log('[RejoyAPI][Accounting] ' . $e->getMessage());
        }
        $rawMsg = trim((string)$e->getMessage());
        $safeMsg = function_exists('scrubErrorMessagePhp')
            ? scrubErrorMessagePhp($rawMsg, 'Unable to process accounting request.')
            : (preg_match('/SQLSTATE|ER_[A-Z0-9_]+|Unknown column|Table .* doesn\'t exist|Duplicate entry|`solar_[a-z0-9_]+`/i', $rawMsg) ? 'Unable to process accounting request.' : ($rawMsg ?: 'Unable to process accounting request.'));
        http_response_code($httpStatus);
        echo json_encode(['success' => false, 'message' => $safeMsg, 'error' => $safeMsg]);
        exit;
    }
}
