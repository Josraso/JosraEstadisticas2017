<?php
/**
 * josraestadisticas - Catálogo de PrestaShop guardado en FacturaScripts.
 * Una fila por referencia (de producto o de combinación) con su producto padre,
 * categoría por defecto y marca. Solo se usa para agrupar las ventas.
 *
 * @author josra
 */
class josraestadisticas_catalogo extends fs_model
{
    public $referencia;
    public $id_product;
    public $id_combination;
    public $id_category;
    public $producto;
    public $categoria;
    public $marca;
    public $actualizado;

    public function __construct($data = FALSE)
    {
        parent::__construct('josraestadisticas_catalogo');
        if ($data) {
            $this->referencia = $data['referencia'];
            $this->id_product = (int) $data['id_product'];
            $this->id_combination = (int) $data['id_combination'];
            $this->id_category = isset($data['id_category']) ? (int) $data['id_category'] : 0;
            $this->producto = $data['producto'];
            $this->categoria = $data['categoria'];
            $this->marca = $data['marca'];
            $this->actualizado = $data['actualizado'];
        } else {
            $this->referencia = NULL;
            $this->id_product = 0;
            $this->id_combination = 0;
            $this->id_category = 0;
            $this->producto = '';
            $this->categoria = '';
            $this->marca = '';
            $this->actualizado = NULL;
        }
    }

    protected function install()
    {
        return '';
    }

    public function exists()
    {
        if (is_null($this->referencia)) {
            return FALSE;
        }
        return (bool) $this->db->select("SELECT referencia FROM " . $this->table_name
                . " WHERE referencia = " . $this->sql($this->referencia) . ";");
    }

    public function save()
    {
        if (is_null($this->referencia) || $this->referencia === '') {
            return FALSE;
        }

        if ($this->exists()) {
            $sql = "UPDATE " . $this->table_name . " SET"
                . " id_product = " . $this->sql((int) $this->id_product)
                . ", id_combination = " . $this->sql((int) $this->id_combination)
                . ", producto = " . $this->sql($this->producto)
                . ", categoria = " . $this->sql($this->categoria)
                . ", marca = " . $this->sql($this->marca)
                . ", actualizado = " . $this->sql($this->actualizado)
                . " WHERE referencia = " . $this->sql($this->referencia) . ";";
        } else {
            $sql = "INSERT INTO " . $this->table_name
                . " (referencia,id_product,id_combination,producto,categoria,marca,actualizado) VALUES ("
                . $this->sql($this->referencia) . ","
                . $this->sql((int) $this->id_product) . ","
                . $this->sql((int) $this->id_combination) . ","
                . $this->sql($this->producto) . ","
                . $this->sql($this->categoria) . ","
                . $this->sql($this->marca) . ","
                . $this->sql($this->actualizado) . ");";
        }

        return $this->db->exec($sql);
    }

    public function delete()
    {
        return $this->db->exec("DELETE FROM " . $this->table_name
                . " WHERE referencia = " . $this->sql($this->referencia) . ";");
    }

    /**
     * Número de referencias guardadas.
     * @return int
     */
    public function count()
    {
        $data = $this->db->select("SELECT COUNT(*) AS n FROM " . $this->table_name . ";");
        return $data ? (int) $data[0]['n'] : 0;
    }

    /**
     * Mapa referencia => [producto, categoria, marca].
     * @return array
     */
    public function map()
    {
        $out = [];
        $data = $this->db->select("SELECT referencia, producto, categoria, marca, id_category FROM " . $this->table_name . ";");
        if ($data) {
            foreach ($data as $d) {
                $out[$d['referencia']] = [(string) $d['producto'], (string) $d['categoria'], (string) $d['marca'], (int) $d['id_category']];
            }
        }
        return $out;
    }

    /**
     * Árbol de categorías: [id, padre, nombre, activo, nivel].
     * @return array
     */
    public function categories()
    {
        $out = [];
        if (!$this->db->table_exists('josraestadisticas_categorias')) {
            return $out;
        }
        $data = $this->db->select("SELECT id_category, id_parent, nombre, activo, nivel FROM josraestadisticas_categorias;");
        if ($data) {
            foreach ($data as $d) {
                $out[] = [(int) $d['id_category'], (int) $d['id_parent'], (string) $d['nombre'], (int) $d['activo'], (int) $d['nivel']];
            }
        }
        return $out;
    }

    /**
     * Añade la columna id_category si la tabla es de la versión 1 del plugin
     * (FS guarda en caché las tablas ya comprobadas y podría no añadirla sola).
     */
    public function ensure_columns()
    {
        if (!$this->db->table_exists($this->table_name)) {
            return;
        }
        foreach ($this->db->get_columns($this->table_name) as $c) {
            if (strtolower($c['name']) === 'id_category') {
                return;
            }
        }
        $this->db->exec("ALTER TABLE " . $this->table_name . " ADD id_category INTEGER;");
    }

    /**
     * Escapa un texto para usarlo en SQL desde fuera del modelo.
     * @param mixed $val
     * @return string
     */
    public function sql($val)
    {
        if (is_null($val)) {
            return 'NULL';
        }
        return "'" . $this->db->escape_string((string) $val) . "'";
    }
}
