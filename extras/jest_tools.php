<?php
/**
 * josraestadisticas - Configuración y sincronización del catálogo con PrestaShop.
 * Lo usan el controlador (botones) y el cron.php (actualización diaria).
 *
 * @author josra
 */
class jest_tools
{
    const PAGE = 500;

    /** Versión publicada en GitHub (la misma que lee el actualizador de FacturaScripts) */
    const UPDATE_INI = 'https://raw.githubusercontent.com/Josraso/JosraEstadisticas2017/main/facturascripts.ini';

    /** Horas entre comprobaciones automáticas */
    const UPDATE_HOURS = 12;

    /** @var fs_db2 */
    private $db;

    /** @var fs_var */
    private $vars;

    public static function cut($txt, $start, $len = NULL)
    {
        if (function_exists('mb_substr')) {
            return is_null($len) ? mb_substr((string) $txt, $start, NULL, 'UTF-8') : mb_substr((string) $txt, $start, $len, 'UTF-8');
        }
        return is_null($len) ? substr((string) $txt, $start) : substr((string) $txt, $start, $len);
    }

    public function __construct()
    {
        $this->db = new fs_db2();
        $this->vars = new fs_var();
    }

    /* ------------------------------------------------------------------
     * Configuración (tabla fs_vars)
     * ------------------------------------------------------------------ */

    public static function defaults()
    {
        return [
            'jest_ps_url' => '',
            'jest_ps_key' => '',
            'jest_ps_lang' => '',
            'jest_otros_refs' => '',
            'jest_auto_sync' => '1',
            'jest_last_sync' => '',
            'jest_last_result' => '',
        ];
    }

    public function config()
    {
        $cfg = self::defaults();
        foreach ($cfg as $k => $v) {
            $val = $this->vars->simple_get($k);
            if ($val !== FALSE && !is_null($val)) {
                $cfg[$k] = $val;
            }
        }
        return $cfg;
    }

    public function set($name, $value)
    {
        return $this->vars->simple_save($name, (string) $value);
    }

    /**
     * Lista de referencias que cuentan como "otros ingresos" (portes, ecotasa...).
     * @return array
     */
    public function otros_refs()
    {
        $cfg = $this->config();
        $out = [];
        foreach (preg_split('/[\r\n,;]+/', (string) $cfg['jest_otros_refs']) as $r) {
            $r = trim($r);
            if ($r !== '') {
                $out[] = $r;
            }
        }
        return $out;
    }

    /* ------------------------------------------------------------------
     * Webservice de PrestaShop
     * ------------------------------------------------------------------ */

    /**
     * Hace una petición GET al webservice y devuelve el JSON decodificado.
     * Lanza Exception con un mensaje que explica qué ha pasado.
     */
    private function ps_get($cfg, $resource, $params)
    {
        if (!function_exists('curl_init')) {
            throw new Exception('PHP no tiene la extensión cURL activada en este servidor, y sin ella no se puede hablar con PrestaShop.');
        }

        $base = rtrim(trim($cfg['jest_ps_url']), '/');
        if (substr($base, -4) === '/api') {
            $base = substr($base, 0, -4);
        }

        $params['output_format'] = 'JSON';
        $params['ws_key'] = trim($cfg['jest_ps_key']);
        if (trim($cfg['jest_ps_lang']) !== '') {
            $params['language'] = (int) $cfg['jest_ps_lang'];
        }
        $url = $base . '/api/' . $resource . '?' . http_build_query($params);

        $ch = curl_init($url);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, TRUE);
        curl_setopt($ch, CURLOPT_FOLLOWLOCATION, TRUE);
        curl_setopt($ch, CURLOPT_MAXREDIRS, 3);
        curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 15);
        curl_setopt($ch, CURLOPT_TIMEOUT, 120);
        curl_setopt($ch, CURLOPT_USERPWD, trim($cfg['jest_ps_key']) . ':');
        curl_setopt($ch, CURLOPT_HTTPHEADER, ['Accept: application/json']);
        curl_setopt($ch, CURLOPT_USERAGENT, 'josraestadisticas/1 FacturaScripts');
        $body = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err = curl_error($ch);
        curl_close($ch);

        if ($body === FALSE) {
            throw new Exception('No se ha podido conectar con ' . $base . ': ' . $err
            . '. Revisa que la URL sea correcta y que el servidor de FacturaScripts tenga salida a internet.');
        }
        if ($code === 401) {
            throw new Exception('PrestaShop ha rechazado la clave del webservice (error 401). Revisa que la clave esté bien copiada y activada.');
        }
        if ($code === 403) {
            throw new Exception('La clave no tiene permiso para leer "' . $resource . '" (error 403). En PrestaShop > Parámetros avanzados > Webservice, marca GET en products, combinations, categories y manufacturers.');
        }
        if ($code === 404) {
            throw new Exception('No se encuentra el webservice en ' . $base . '/api (error 404). Revisa la URL y que el webservice esté activado en PrestaShop.');
        }
        if ($code === 503) {
            throw new Exception('La tienda responde "servicio no disponible" (error 503). Puede estar en modo mantenimiento.');
        }
        if ($code >= 400) {
            throw new Exception('PrestaShop ha devuelto el error ' . $code . ' al pedir "' . $resource . '". ' . $this->snippet($body));
        }

        $json = json_decode($body, TRUE);
        if ($json === NULL && trim($body) !== '' && trim($body) !== '[]') {
            throw new Exception('La tienda no ha devuelto JSON al pedir "' . $resource . '". Puede ser un PrestaShop anterior a 1.6.1, el modo mantenimiento o un aviso de PHP delante de la respuesta. Empieza por: ' . $this->snippet($body));
        }
        return is_array($json) ? $json : [];
    }

    private function snippet($body)
    {
        $t = trim(strip_tags((string) $body));
        return self::cut(preg_replace('/\s+/', ' ', $t), 0, 160);
    }

    /**
     * Pide todas las filas de un recurso, de 500 en 500.
     */
    private function ps_all($cfg, $resource, $fields)
    {
        $rows = [];
        $offset = 0;
        do {
            $json = $this->ps_get($cfg, $resource, [
                'display' => '[' . implode(',', $fields) . ']',
                'limit' => $offset . ',' . self::PAGE,
                'sort' => '[id_ASC]',
            ]);
            $page = isset($json[$resource]) && is_array($json[$resource]) ? $json[$resource] : [];
            foreach ($page as $r) {
                $rows[] = $r;
            }
            $offset += self::PAGE;
        } while (count($page) === self::PAGE && $offset < 500000);

        return $rows;
    }

    /**
     * Valor de un campo multidioma tal y como lo devuelve el webservice.
     */
    private function ml($val, $lang)
    {
        if (is_array($val)) {
            if (isset($val['value'])) {
                return (string) $val['value'];
            }
            $first = '';
            foreach ($val as $item) {
                if (is_array($item) && isset($item['value'])) {
                    if ($first === '') {
                        $first = (string) $item['value'];
                    }
                    if ($lang !== '' && isset($item['id']) && (string) $item['id'] === (string) $lang) {
                        return (string) $item['value'];
                    }
                } elseif (is_string($item) && $first === '') {
                    $first = $item;
                }
            }
            return $first;
        }
        return (string) $val;
    }

    /**
     * Comprueba la conexión pidiendo un producto.
     * @return string mensaje para el usuario
     */
    public function test()
    {
        $cfg = $this->config();
        if (trim($cfg['jest_ps_url']) === '' || trim($cfg['jest_ps_key']) === '') {
            throw new Exception('Falta la URL de la tienda o la clave del webservice. Rellénalas y guarda antes de probar.');
        }
        $json = $this->ps_get($cfg, 'products', ['display' => '[id,reference,name]', 'limit' => '0,1']);
        $p = isset($json['products'][0]) ? $json['products'][0] : NULL;
        if (!$p) {
            return 'Conexión correcta, pero la tienda no ha devuelto ningún producto.';
        }
        return 'Conexión correcta. Primer producto: #' . $p['id'] . ' ' . $this->ml($p['name'], trim($cfg['jest_ps_lang']))
            . ($p['reference'] !== '' ? ' (ref. ' . $p['reference'] . ')' : '') . '.';
    }

    /**
     * Descarga el catálogo de PrestaShop y lo fusiona con la tabla del plugin.
     * Las referencias que ya no están en PrestaShop se conservan (las facturas antiguas las siguen usando).
     *
     * @return array resumen
     */
    public function sync()
    {
        @set_time_limit(600);
        $t0 = microtime(TRUE);
        $cfg = $this->config();
        if (trim($cfg['jest_ps_url']) === '' || trim($cfg['jest_ps_key']) === '') {
            throw new Exception('Falta la URL de la tienda o la clave del webservice en la configuración del plugin.');
        }
        $lang = trim($cfg['jest_ps_lang']);

        // Se crean las tablas si aún no existen
        $model = new josraestadisticas_catalogo();
        $model->ensure_columns();
        new josraestadisticas_categoria();

        $cats = [];
        $catRows = [];
        foreach ($this->ps_all($cfg, 'categories', ['id', 'id_parent', 'name', 'active', 'level_depth']) as $c) {
            $cats[(int) $c['id']] = $this->ml($c['name'], $lang);
            $catRows[] = [
                'id' => (int) $c['id'],
                'parent' => isset($c['id_parent']) ? (int) $c['id_parent'] : 0,
                'name' => self::cut($this->ml($c['name'], $lang), 0, 255),
                'active' => isset($c['active']) && (string) $c['active'] === '0' ? 0 : 1,
                'depth' => isset($c['level_depth']) ? (int) $c['level_depth'] : 0,
            ];
        }
        $brands = [];
        foreach ($this->ps_all($cfg, 'manufacturers', ['id', 'name']) as $m) {
            $brands[(int) $m['id']] = $this->ml($m['name'], $lang);
        }
        $products = [];
        foreach ($this->ps_all($cfg, 'products', ['id', 'reference', 'name', 'id_category_default', 'id_manufacturer']) as $p) {
            $products[(int) $p['id']] = $p;
        }
        $combos = $this->ps_all($cfg, 'combinations', ['id', 'id_product', 'reference']);

        $now = date('d-m-Y H:i');
        $rows = [];
        $dups = 0;
        $add = function ($ref, $idp, $idc) use (&$rows, &$dups, $products, $cats, $brands, $lang, $now) {
            $ref = trim((string) $ref);
            if ($ref === '' || !isset($products[$idp])) {
                return;
            }
            if (isset($rows[$ref])) {
                $dups++;
                return;
            }
            $p = $products[$idp];
            $rows[$ref] = [
                'referencia' => self::cut($ref, 0, 100),
                'id_product' => $idp,
                'id_combination' => $idc,
                'id_category' => (int) $p['id_category_default'],
                'producto' => self::cut($this->ml($p['name'], $lang), 0, 255),
                'categoria' => self::cut(isset($cats[(int) $p['id_category_default']]) ? $cats[(int) $p['id_category_default']] : '', 0, 255),
                'marca' => self::cut(isset($brands[(int) $p['id_manufacturer']]) ? $brands[(int) $p['id_manufacturer']] : '', 0, 128),
                'actualizado' => $now,
            ];
        };

        // Primero las combinaciones (son las referencias que llevan las facturas), luego los productos
        foreach ($combos as $c) {
            $add($c['reference'], (int) $c['id_product'], (int) $c['id']);
        }
        foreach ($products as $idp => $p) {
            $add($p['reference'], $idp, 0);
        }

        if (empty($rows)) {
            throw new Exception('PrestaShop ha respondido, pero no ha devuelto ninguna referencia. Revisa que los productos tengan referencia y que la clave pueda leer products y combinations.');
        }

        // Cuáles son nuevas
        $existing = [];
        $data = $this->db->select("SELECT referencia FROM josraestadisticas_catalogo;");
        if ($data) {
            foreach ($data as $d) {
                $existing[$d['referencia']] = TRUE;
            }
        }
        $nuevas = 0;
        foreach ($rows as $ref => $r) {
            if (!isset($existing[$ref])) {
                $nuevas++;
            }
        }

        // Fusión por bloques: se borran las referencias del bloque y se insertan con los datos nuevos
        foreach (array_chunk(array_values($rows), 300) as $chunk) {
            $refs = [];
            $vals = [];
            foreach ($chunk as $r) {
                $refs[] = $model->sql($r['referencia']);
                $vals[] = '(' . $model->sql($r['referencia']) . ',' . (int) $r['id_product'] . ',' . (int) $r['id_combination'] . ',' . (int) $r['id_category'] . ','
                    . $model->sql($r['producto']) . ',' . $model->sql($r['categoria']) . ',' . $model->sql($r['marca']) . ','
                    . $model->sql($r['actualizado']) . ')';
            }
            $sql = "DELETE FROM josraestadisticas_catalogo WHERE referencia IN (" . implode(',', $refs) . ");"
                . "INSERT INTO josraestadisticas_catalogo (referencia,id_product,id_combination,id_category,producto,categoria,marca,actualizado) VALUES "
                . implode(',', $vals) . ";";
            if (!$this->db->exec($sql)) {
                throw new Exception('No se ha podido guardar el catálogo en la base de datos de FacturaScripts. El detalle está en el registro de errores de FS.');
            }
        }

        // Árbol de categorías: se fusiona igual que el catálogo
        foreach (array_chunk($catRows, 300) as $chunk) {
            $ids = [];
            $vals = [];
            foreach ($chunk as $c) {
                $ids[] = (int) $c['id'];
                $vals[] = '(' . (int) $c['id'] . ',' . (int) $c['parent'] . ',' . $model->sql($c['name']) . ','
                    . (int) $c['active'] . ',' . (int) $c['depth'] . ',' . $model->sql($now) . ')';
            }
            $sql = "DELETE FROM josraestadisticas_categorias WHERE id_category IN (" . implode(',', $ids) . ");"
                . "INSERT INTO josraestadisticas_categorias (id_category,id_parent,nombre,activo,nivel,actualizado) VALUES "
                . implode(',', $vals) . ";";
            if (!$this->db->exec($sql)) {
                throw new Exception('No se han podido guardar las categorías en la base de datos de FacturaScripts.');
            }
        }

        $result = [
            'fecha' => $now,
            'categorias' => count($catRows),
            'productos' => count($products),
            'combinaciones' => count($combos),
            'referencias' => count($rows),
            'nuevas' => $nuevas,
            'actualizadas' => count($rows) - $nuevas,
            'duplicadas' => $dups,
            'total_catalogo' => $model->count(),
            'sin_catalogar' => $this->count_uncatalogued(),
            'segundos' => round(microtime(TRUE) - $t0, 1),
        ];

        $this->set('jest_last_sync', date('Y-m-d H:i:s'));
        $this->set('jest_last_result', json_encode($result));
        return $result;
    }

    /**
     * Referencias distintas vendidas en facturas que no están en el catálogo.
     */
    public function count_uncatalogued()
    {
        if (!$this->db->table_exists('josraestadisticas_catalogo')) {
            return 0;
        }
        $data = $this->db->select("SELECT COUNT(DISTINCT l.referencia) AS n FROM lineasfacturascli l"
            . " LEFT JOIN josraestadisticas_catalogo c ON c.referencia = l.referencia"
            . " WHERE c.referencia IS NULL AND l.referencia IS NOT NULL AND l.referencia <> '';");
        return $data ? (int) $data[0]['n'] : 0;
    }

    /* ------------------------------------------------------------------
     * Actualizaciones
     * ------------------------------------------------------------------ */

    /**
     * Versión instalada, leída del facturascripts.ini del plugin.
     * @return int
     */
    public static function local_version()
    {
        $ini = @parse_ini_file(dirname(__DIR__) . '/facturascripts.ini');
        return $ini && isset($ini['version']) ? (int) $ini['version'] : 0;
    }

    /**
     * Comprueba en GitHub si hay una versión nueva. Guarda el resultado y no vuelve a
     * preguntar hasta pasadas UPDATE_HOURS horas, salvo que se fuerce.
     * Si hay versión nueva, enciende el aviso de actualizaciones de FacturaScripts
     * (el icono de la barra superior y Admin > Actualizador).
     *
     * @param bool $force
     * @return array [local, remote, available, checked, error]
     */
    public function check_update($force = FALSE)
    {
        $local = self::local_version();
        $saved = json_decode((string) $this->vars->simple_get('jest_upd'), TRUE);
        if (!is_array($saved)) {
            $saved = ['remote' => 0, 'checked' => 0, 'error' => ''];
        }

        if ($force || (time() - (int) $saved['checked']) > self::UPDATE_HOURS * 3600) {
            $saved['checked'] = time();
            $saved['error'] = '';
            try {
                $remote = $this->fetch_remote_version();
                $saved['remote'] = $remote;
            } catch (Exception $e) {
                $saved['error'] = $e->getMessage();
            }
            $this->vars->simple_save('jest_upd', json_encode($saved));
        }

        $available = (int) $saved['remote'] > $local;
        if ($available) {
            $this->vars->simple_save('updates', 'true');
        }

        return [
            'local' => $local,
            'remote' => (int) $saved['remote'],
            'available' => $available,
            'checked' => (int) $saved['checked'],
            'error' => (string) $saved['error'],
        ];
    }

    private function fetch_remote_version()
    {
        if (!function_exists('curl_init')) {
            throw new Exception('PHP no tiene cURL activado y no se puede consultar GitHub.');
        }
        $ch = curl_init(self::UPDATE_INI . '?t=' . time());
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, TRUE);
        curl_setopt($ch, CURLOPT_FOLLOWLOCATION, TRUE);
        curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 4);
        curl_setopt($ch, CURLOPT_TIMEOUT, 8);
        curl_setopt($ch, CURLOPT_USERAGENT, 'josraestadisticas FacturaScripts');
        $body = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err = curl_error($ch);
        curl_close($ch);

        if ($body === FALSE) {
            throw new Exception('No se ha podido conectar con GitHub: ' . $err);
        }
        if ($code !== 200) {
            throw new Exception('GitHub ha respondido con el error ' . $code . ' al pedir la versión publicada.');
        }
        $ini = @parse_ini_string($body);
        if (!$ini || !isset($ini['version'])) {
            throw new Exception('El archivo de versión publicado en GitHub no se puede leer.');
        }
        return (int) $ini['version'];
    }
}
