<?php
/**
 * josraestadisticas - Estadísticas de ventas a partir de las facturas de cliente.
 * Menú Informes > Estadísticas de ventas.
 *
 * @author josra
 */
require_once 'plugins/josraestadisticas/extras/jest_tools.php';

class josraestadisticas extends fs_controller
{
    /** Columnas que el informe necesita en la base de datos */
    private static $required = [
        'facturascli' => ['idfactura', 'fecha', 'codserie', 'codcliente', 'nombrecliente', 'provincia', 'anulada', 'idfacturarect', 'neto', 'total'],
        'lineasfacturascli' => ['idfactura', 'referencia', 'descripcion', 'cantidad', 'pvpsindto', 'pvptotal', 'iva', 'recargo'],
    ];

    public $cfg;
    public $schema_errors;
    public $catalog_count;
    public $uncatalogued;
    public $last_result;
    public $key_mask;
    public $series;
    public $ps_url;
    public $ps_lang;
    public $otros_refs;
    public $auto_sync;
    public $last_sync_txt;
    public $last_error;
    public $is_admin;
    public $upd;
    public $upd_local = 0;
    public $upd_remote = 0;
    public $upd_available = FALSE;

    public function __construct()
    {
        parent::__construct(__CLASS__, 'Estadísticas de ventas', 'informes');
    }

    protected function private_core()
    {
        $tools = new jest_tools();
        $ajax = filter_input(INPUT_GET, 'ajax');

        if ($ajax) {
            $this->template = FALSE;
            $this->ajax($tools, $ajax);
            return;
        }

        // Aviso de versión nueva (solo administradores; consulta GitHub como mucho cada 12 horas)
        $this->upd = NULL;
        if ($this->user->admin) {
            $this->upd = $tools->check_update((bool) filter_input(INPUT_GET, 'jest_checkupd'));
            $this->upd_local = $this->upd['local'];
            $this->upd_remote = $this->upd['remote'];
            $this->upd_available = $this->upd['available'];
            if (filter_input(INPUT_GET, 'jest_checkupd')) {
                if ($this->upd['error']) {
                    $this->new_error_msg('No se ha podido comprobar si hay versión nueva: ' . $this->upd['error']);
                } elseif (!$this->upd['available']) {
                    $this->new_message('Tienes la última versión de Estadísticas de ventas (' . $this->upd['local'] . ').');
                }
            }
        }

        if (filter_input(INPUT_POST, 'jest_guardar')) {
            $this->save_config($tools);
        }

        // Crea las tablas del catálogo si aún no existen
        $model = new josraestadisticas_catalogo();
        $model->ensure_columns();
        new josraestadisticas_categoria();

        $this->schema_errors = array_map([$this, 'h'], $this->check_schema());
        $this->cfg = $tools->config();
        $this->catalog_count = $model->count();
        $this->uncatalogued = $tools->count_uncatalogued();
        $this->last_result = $this->cfg['jest_last_result'] ? json_decode($this->cfg['jest_last_result'], TRUE) : NULL;
        $this->key_mask = $this->mask($this->cfg['jest_ps_key']);
        $this->series = $this->load_series();
        $this->is_admin = $this->user->admin ? 1 : 0;
        $this->ps_url = $this->h($this->cfg['jest_ps_url']);
        $this->ps_lang = $this->h($this->cfg['jest_ps_lang']);
        $this->otros_refs = $this->h($this->cfg['jest_otros_refs']);
        $this->auto_sync = $this->cfg['jest_auto_sync'] === '1';
        $this->last_error = '';
        $this->last_sync_txt = '';
        if (is_array($this->last_result)) {
            if (isset($this->last_result['error'])) {
                $this->last_error = $this->h($this->last_result['fecha'] . ': ' . $this->last_result['error']);
            } elseif (isset($this->last_result['referencias'])) {
                $r = $this->last_result;
                $this->last_sync_txt = $this->h($r['fecha'] . ': ' . $r['referencias'] . ' referencias (' . $r['nuevas'] . ' nuevas, '
                    . $r['actualizadas'] . ' actualizadas) de ' . $r['productos'] . ' productos y ' . $r['combinaciones'] . ' combinaciones, en '
                    . $r['segundos'] . ' s.');
            }
        }
    }

    private function h($txt)
    {
        return htmlspecialchars((string) $txt, ENT_QUOTES, 'UTF-8');
    }

    /* ------------------------------------------------------------------ */

    private function save_config($tools)
    {
        if (!$this->user->admin) {
            $this->new_error_msg('Solo un administrador de FacturaScripts puede cambiar la configuración del catálogo.');
            return;
        }

        $url = trim((string) filter_input(INPUT_POST, 'jest_ps_url'));
        if ($url !== '' && !preg_match('#^https?://#i', $url)) {
            $url = 'https://' . $url;
        }
        $tools->set('jest_ps_url', $url);

        $key = trim((string) filter_input(INPUT_POST, 'jest_ps_key'));
        if ($key !== '') {
            $tools->set('jest_ps_key', $key);
        }

        $lang = trim((string) filter_input(INPUT_POST, 'jest_ps_lang'));
        $tools->set('jest_ps_lang', $lang === '' ? '' : (string) (int) $lang);
        $tools->set('jest_otros_refs', (string) filter_input(INPUT_POST, 'jest_otros_refs'));
        $tools->set('jest_auto_sync', filter_input(INPUT_POST, 'jest_auto_sync') ? '1' : '0');

        $this->new_message('Configuración guardada.');
    }

    private function mask($key)
    {
        $key = (string) $key;
        if (strlen($key) <= 6) {
            return $key === '' ? '' : str_repeat('•', strlen($key));
        }
        return substr($key, 0, 4) . str_repeat('•', 8) . substr($key, -2);
    }

    private function load_series()
    {
        $out = [];
        $data = $this->db->select("SELECT codserie, descripcion FROM series ORDER BY codserie ASC;");
        if ($data) {
            foreach ($data as $d) {
                $out[] = ['codserie' => $d['codserie'], 'descripcion' => $d['descripcion']];
            }
        }
        return $out;
    }

    private function check_schema()
    {
        $errors = [];
        foreach (self::$required as $table => $cols) {
            if (!$this->db->table_exists($table)) {
                $errors[] = 'No existe la tabla ' . $table . '. ¿Está activado facturacion_base?';
                continue;
            }
            $have = [];
            foreach ($this->db->get_columns($table) as $c) {
                $have[] = strtolower($c['name']);
            }
            foreach ($cols as $col) {
                if (!in_array($col, $have)) {
                    $errors[] = 'Falta la columna ' . $col . ' en la tabla ' . $table . '.';
                }
            }
        }
        return $errors;
    }

    /* ------------------------------------------------------------------
     * Peticiones AJAX (devuelven JSON)
     * ------------------------------------------------------------------ */

    private function ajax($tools, $action)
    {
        header('Content-Type: application/json; charset=utf-8');
        $flags = JSON_UNESCAPED_UNICODE;
        if (defined('JSON_INVALID_UTF8_SUBSTITUTE')) {
            $flags |= JSON_INVALID_UTF8_SUBSTITUTE;
        }

        try {
            switch ($action) {
                case 'datos':
                    $out = $this->ajax_datos();
                    break;

                case 'catalogo':
                    $model = new josraestadisticas_catalogo();
                    $model->ensure_columns();
                    new josraestadisticas_categoria();
                    $out = ['ok' => TRUE, 'refs' => $model->map(), 'cats' => $model->categories(), 'otros' => $tools->otros_refs()];
                    break;

                case 'probar':
                    $this->require_admin();
                    $out = ['ok' => TRUE, 'msg' => $tools->test()];
                    break;

                case 'sync':
                    $this->require_admin();
                    try {
                        $out = ['ok' => TRUE, 'res' => $tools->sync()];
                    } catch (Exception $e) {
                        $tools->set('jest_last_result', json_encode(['error' => $e->getMessage(), 'fecha' => date('d-m-Y H:i')]));
                        throw $e;
                    }
                    break;

                default:
                    $out = ['ok' => FALSE, 'error' => 'Petición desconocida: ' . $action];
            }
        } catch (Exception $e) {
            $out = ['ok' => FALSE, 'error' => $e->getMessage()];
        }

        echo json_encode($out, $flags);
    }

    private function require_admin()
    {
        if (!$this->user->admin) {
            throw new Exception('Solo un administrador de FacturaScripts puede usar esta opción.');
        }
    }

    private function input_date($name)
    {
        $val = (string) filter_input(INPUT_GET, $name);
        if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $val, $m) || !checkdate((int) $m[2], (int) $m[3], (int) $m[1])) {
            throw new Exception('La fecha "' . $val . '" no es válida. Usa el formato dd-mm-aaaa.');
        }
        return $val;
    }

    private function ajax_datos()
    {
        $errors = $this->check_schema();
        if ($errors) {
            throw new Exception(implode(' ', $errors));
        }

        $d0 = $this->input_date('d0');
        $d1 = $this->input_date('d1');
        if ($d1 < $d0) {
            throw new Exception('La fecha final es anterior a la inicial.');
        }
        if ((strtotime($d1) - strtotime($d0)) > 366 * 6 * 86400) {
            throw new Exception('El periodo es demasiado largo. Como máximo, seis años por periodo.');
        }

        $where = " WHERE f.fecha >= '" . $d0 . "' AND f.fecha <= '" . $d1 . "'"
            . " AND (f.anulada IS NULL OR f.anulada = FALSE)";

        // Ventas por día, serie, tipo de factura y referencia
        $sql = "SELECT f.fecha, f.codserie,"
            . " CASE WHEN f.idfacturarect IS NULL THEN 0 ELSE 1 END AS rect,"
            . " l.referencia, l.descripcion,"
            . " SUM(l.cantidad) AS cant, SUM(l.pvptotal) AS base,"
            . " SUM(l.pvptotal * (100 + COALESCE(l.iva,0) + COALESCE(l.recargo,0)) / 100) AS total,"
            . " SUM(COALESCE(l.pvpsindto,0) - COALESCE(l.pvptotal,0)) AS dtolin"
            . " FROM lineasfacturascli l INNER JOIN facturascli f ON f.idfactura = l.idfactura"
            . $where
            . " GROUP BY f.fecha, f.codserie, CASE WHEN f.idfacturarect IS NULL THEN 0 ELSE 1 END, l.referencia, l.descripcion"
            . " ORDER BY f.fecha ASC;";
        $p = [];
        $data = $this->db->select($sql);
        if ($data === FALSE) {
            throw new Exception('No se han podido leer las líneas de factura. El detalle está en el registro de errores de FS.');
        }
        foreach ($data as $d) {
            $p[] = [
                substr((string) $d['fecha'], 0, 10),
                (string) $d['codserie'],
                (int) $d['rect'],
                trim((string) $d['referencia']),
                trim((string) $d['descripcion']),
                round((float) $d['cant'], 3),
                round((float) $d['base'], 4),
                round((float) $d['total'], 4),
                round((float) $d['dtolin'], 4),
            ];
        }

        // Ventas por día, serie, tipo de factura y cliente
        $sql = "SELECT f.fecha, f.codserie,"
            . " CASE WHEN f.idfacturarect IS NULL THEN 0 ELSE 1 END AS rect,"
            . " f.codcliente, f.nombrecliente, f.provincia,"
            . " SUM(f.neto) AS base, SUM(f.total) AS total, COUNT(f.idfactura) AS nfac"
            . " FROM facturascli f"
            . $where
            . " GROUP BY f.fecha, f.codserie, CASE WHEN f.idfacturarect IS NULL THEN 0 ELSE 1 END, f.codcliente, f.nombrecliente, f.provincia"
            . " ORDER BY f.fecha ASC;";
        $c = [];
        $data = $this->db->select($sql);
        if ($data === FALSE) {
            throw new Exception('No se han podido leer las facturas. El detalle está en el registro de errores de FS.');
        }
        foreach ($data as $d) {
            $c[] = [
                substr((string) $d['fecha'], 0, 10),
                (string) $d['codserie'],
                (int) $d['rect'],
                (string) $d['codcliente'],
                trim((string) $d['nombrecliente']),
                trim((string) $d['provincia']),
                round((float) $d['base'], 4),
                round((float) $d['total'], 4),
                (int) $d['nfac'],
            ];
        }

        return ['ok' => TRUE, 'd0' => $d0, 'd1' => $d1, 'p' => $p, 'c' => $c];
    }
}
