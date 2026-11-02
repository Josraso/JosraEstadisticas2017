<?php
/**
 * josraestadisticas - Árbol de categorías de PrestaShop guardado en FacturaScripts.
 *
 * @author josra
 */
class josraestadisticas_categoria extends fs_model
{
    public $id_category;
    public $id_parent;
    public $nombre;
    public $activo;
    public $nivel;
    public $actualizado;

    public function __construct($data = FALSE)
    {
        parent::__construct('josraestadisticas_categorias');
        if ($data) {
            $this->id_category = (int) $data['id_category'];
            $this->id_parent = (int) $data['id_parent'];
            $this->nombre = $data['nombre'];
            $this->activo = (int) $data['activo'];
            $this->nivel = (int) $data['nivel'];
            $this->actualizado = $data['actualizado'];
        } else {
            $this->id_category = NULL;
            $this->id_parent = 0;
            $this->nombre = '';
            $this->activo = 1;
            $this->nivel = 0;
            $this->actualizado = NULL;
        }
    }

    protected function install()
    {
        return '';
    }

    public function exists()
    {
        if (is_null($this->id_category)) {
            return FALSE;
        }
        return (bool) $this->db->select("SELECT id_category FROM " . $this->table_name
                . " WHERE id_category = " . (int) $this->id_category . ";");
    }

    /**
     * Las categorías se guardan desde jest_tools::sync() en bloque.
     */
    public function save()
    {
        return FALSE;
    }

    public function delete()
    {
        return $this->db->exec("DELETE FROM " . $this->table_name . " WHERE id_category = " . (int) $this->id_category . ";");
    }
}
